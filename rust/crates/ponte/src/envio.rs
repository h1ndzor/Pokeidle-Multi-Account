//! Um envio pela internet que pode ser abandonado a qualquer momento, sem depender do Windows: `rust/app/src/internet.rs`
//! só traz as chamadas do WinHTTP, em modo assíncrono.
//!
//! A regra do WinHTTP (learn.microsoft.com, "Concurrency in WinHTTP" e `WinHttpCloseHandle`): nenhuma thread pode fechar um
//! pedido enquanto outra está dentro de uma chamada com ele, nem usá-lo depois de fechado; e a memória entregue ao Windows
//! precisa existir até o último aviso, o de que ele fechou. Por isso só a thread dona do envio chama o Windows: começa um
//! passo, espera o aviso, começa o próximo, e é ela que fecha. Quem desiste só a acorda.
//!
//! O ponto sem volta de um passo é a autorização, em `Linha::entrar`: na mesma trava, ou a desistência já estava marcada e a
//! chamada não acontece, ou a chamada fica anotada como em curso. Quem desiste por [`Envios`] espera as anotadas voltarem.
//! Então, depois que [`Envios::cancelar`] volta, a única chamada que ainda acontece nesses envios é a que fecha.
use crate::celular::RespostaLeitura;
use std::collections::HashMap;
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::time::{Duration, Instant};

/// A leitura das mensagens do bot traz até 100 delas. Acima disto a resposta não serve.
pub const MAX_RESPOSTA: usize = 4 << 20;

/// O que o Windows avisa sobre o passo começado.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Sinal {
    Enviado,
    Cabecalhos,
    /// Quantos bytes chegaram. Zero: a resposta acabou.
    Lido(usize),
    Falhou,
    /// O último: daqui em diante o Windows não usa mais nada do envio.
    Fechado,
}

/// As chamadas de um envio. Cada passo só COMEÇA aqui (`false`: nem começou) e termina com um [`Sinal`]. Todas são feitas
/// por uma thread só, uma de cada vez, e nenhuma depois de `fechar`.
pub trait Conexao {
    fn enviar(&mut self) -> bool;
    fn receber(&mut self) -> bool;
    /// O número da resposta. Só depois de [`Sinal::Cabecalhos`].
    fn status(&mut self) -> Option<u16>;
    fn ler(&mut self) -> bool;
    /// O que a última leitura trouxe. Só depois de [`Sinal::Lido`].
    fn lido(&self, quantos: usize) -> &[u8];
    /// Fecha o pedido, mesmo com um passo em andamento: é o que derruba a conexão. O fim chega como [`Sinal::Fechado`].
    fn fechar(&mut self);
}

fn trancar<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

#[derive(Default)]
struct Estado {
    desistiu: bool,
    /// A thread dona está autorizada a fazer uma chamada, ou dentro dela.
    chamando: bool,
    sinal: Option<Sinal>,
    fechado: bool,
}

/// Por onde a thread dona de um envio fica sabendo do Windows e de quem desistiu.
#[derive(Default)]
pub struct Linha {
    estado: Mutex<Estado>,
    mudou: Condvar,
}

/// A chamada autorizada terminou, também se quebrou no meio.
struct Chamando<'a>(&'a Linha);

impl Drop for Chamando<'_> {
    fn drop(&mut self) {
        trancar(&self.0.estado).chamando = false;
        self.0.mudou.notify_all();
    }
}

impl Linha {
    /// Não espera nada: a thread dona acorda e fecha o pedido. Sozinho não é barreira: uma chamada já autorizada ainda pode
    /// começar depois da volta. Quem precisa da barreira espera também por `esperar_chamada`.
    pub fn desistir(&self) {
        trancar(&self.estado).desistiu = true;
        self.mudou.notify_all();
    }

    pub fn desistiu(&self) -> bool {
        trancar(&self.estado).desistiu
    }

    /// Aviso do Windows, de qualquer thread, inclusive de dentro da chamada que começou o passo.
    pub fn avisar(&self, sinal: Sinal) {
        let mut e = trancar(&self.estado);
        match sinal {
            Sinal::Fechado => e.fechado = true,
            _ => e.sinal = Some(sinal),
        }
        self.mudou.notify_all();
    }

    /// Faz uma chamada ao Windows, se ninguém desistiu. A trava é solta antes dela: o Windows pode avisar lá de dentro.
    fn entrar<T>(&self, chamada: impl FnOnce() -> T) -> Option<T> {
        let mut e = trancar(&self.estado);
        if e.desistiu {
            return None;
        }
        e.chamando = true;
        drop(e);
        let _chamando = Chamando(self);
        Some(chamada())
    }

    /// Depois de [`Linha::desistir`]: quando volta, nenhuma chamada está em curso e nenhuma outra começa, fora a de fechar.
    /// Espera só a chamada voltar, não o aviso dela nem o fechamento. Nunca chamar de dentro de um aviso do Windows.
    fn esperar_chamada(&self) {
        drop(self.mudou.wait_while(trancar(&self.estado), |e| e.chamando));
    }

    /// O mesmo, até `fim`. `false`: a chamada não voltou a tempo.
    fn esperar_chamada_ate(&self, fim: Instant) -> bool {
        let falta = fim.saturating_duration_since(Instant::now());
        !self.mudou.wait_timeout_while(trancar(&self.estado), falta, |e| e.chamando).unwrap_or_else(|e| e.into_inner()).0.chamando
    }

    /// Começa um passo e espera o aviso dele. None: não começou ou desistiram, antes ou durante.
    fn passo(&self, comecar: impl FnOnce() -> bool) -> Option<Sinal> {
        if !self.entrar(comecar)? {
            return None;
        }
        let mut e = self.mudou.wait_while(trancar(&self.estado), |e| !e.desistiu && e.sinal.is_none()).unwrap_or_else(|e| e.into_inner());
        if e.desistiu { None } else { e.sinal.take() }
    }

    fn esperar_fechar(&self) {
        drop(self.mudou.wait_while(trancar(&self.estado), |e| !e.fechado));
    }
}

/// Fecha o pedido e segura a memória dele até o Windows avisar que acabou, também se algo aqui dentro quebrar.
struct Aberta<'a, C: Conexao>(C, &'a Linha);

impl<C: Conexao> Drop for Aberta<'_, C> {
    fn drop(&mut self) {
        self.0.fechar();
        self.1.esperar_fechar();
    }
}

/// Faz o envio inteiro na thread que chamou, e fecha. `com_corpo`: o texto da resposta interessa.
pub fn conduzir(conexao: impl Conexao, linha: &Linha, com_corpo: bool) -> RespostaLeitura {
    let mut aberta = Aberta(conexao, linha);
    let resposta = passos(&mut aberta.0, linha, com_corpo);
    drop(aberta);
    resposta.unwrap_or_else(|| sem_resposta(linha))
}

pub fn sem_resposta(linha: &Linha) -> RespostaLeitura {
    if linha.desistiu() { RespostaLeitura::Abortado } else { RespostaLeitura::SemConexao }
}

fn passos(c: &mut impl Conexao, linha: &Linha, com_corpo: bool) -> Option<RespostaLeitura> {
    linha.passo(|| c.enviar()).filter(|s| *s == Sinal::Enviado)?;
    linha.passo(|| c.receber()).filter(|s| *s == Sinal::Cabecalhos)?;
    let status = linha.entrar(|| c.status())??;
    let mut corpo = Vec::new();
    while com_corpo {
        let Sinal::Lido(quantos) = linha.passo(|| c.ler())? else { return None };
        if quantos == 0 {
            break;
        }
        corpo.extend_from_slice(c.lido(quantos));
        if corpo.len() > MAX_RESPOSTA {
            return None;
        }
    }
    Some(RespostaLeitura::Http { status, corpo })
}

/// Quem espera a resposta de um envio, e a linha para desistir dele.
type EmCurso = (Sender<Option<RespostaLeitura>>, Arc<Linha>);

/// Os envios em curso, cada um na sua thread.
#[derive(Default)]
pub struct Envios {
    em_curso: Arc<Mutex<HashMap<u64, EmCurso>>>,
    vivos: Arc<()>,
}

impl Envios {
    /// Faz `trabalho` noutra thread e chama `pronto` uma vez, no máximo depois de `prazo`, mesmo que o trabalho demore a
    /// voltar. A exceção é uma chamada ao Windows em curso no fim do prazo: `pronto` espera ela voltar. Sem isso, a ficha
    /// sairia da lista com uma chamada por começar, e uma troca de destino logo depois não a alcançaria.
    pub fn enviar(&self, ficha: u64, prazo: Duration, trabalho: impl FnOnce(&Arc<Linha>) -> RespostaLeitura + Send + 'static, pronto: impl FnOnce(RespostaLeitura) + Send + 'static) {
        let (avisar, chegou) = mpsc::channel();
        let linha = Arc::new(Linha::default());
        trancar(&self.em_curso).insert(ficha, (avisar.clone(), linha.clone()));
        let (em_curso, da_dona, vivo) = (self.em_curso.clone(), linha.clone(), self.vivos.clone());
        std::thread::spawn(move || {
            let _ = avisar.send(Some(trabalho(&da_dona)));
            drop(vivo);
        });
        std::thread::spawn(move || {
            // Sem resposta no prazo, ou a pessoa mudou o destino. O que já saiu do computador não volta.
            let r = chegou.recv_timeout(prazo).ok().flatten().unwrap_or_else(|| {
                linha.desistir();
                linha.esperar_chamada();
                RespostaLeitura::Abortado
            });
            trancar(&em_curso).remove(&ficha);
            pronto(r);
        });
    }

    /// Quando volta, nenhum destes envios faz mais uma chamada ao Windows, fora a de fechar. Uma já autorizada termina antes:
    /// é por ela, e só por ela, que isto espera, sem prazo. O que ela entregou ao Windows ainda pode sair até a conexão
    /// cair. Uma resposta que já tinha chegado continua valendo. Nunca chamar de dentro de um aviso do Windows.
    pub fn cancelar(&self, fichas: &[u64]) {
        for (quem, linha) in self.desistir_de(fichas) {
            linha.esperar_chamada();
            let _ = quem.send(None);
        }
    }

    /// Para o bloqueio por senha, em que as contas ainda estão na tela durante a espera: igual a [`Envios::cancelar`], mas
    /// espera no máximo `prazo`. `false`: uma chamada autorizada antes ainda não voltou do Windows. Mesmo aí nenhuma outra
    /// começa, porque a desistência é marcada em todos antes da espera.
    pub fn cancelar_ate(&self, fichas: &[u64], prazo: Duration) -> bool {
        let fim = Instant::now() + prazo;
        let mut voltaram = true;
        for (quem, linha) in self.desistir_de(fichas) {
            voltaram &= linha.esperar_chamada_ate(fim);
            let _ = quem.send(None);
        }
        voltaram
    }

    /// Sem esperar nada: nenhum envio começa outra chamada ao Windows. Uma já autorizada ainda pode acontecer; quem precisa
    /// dessa barreira chama também [`Envios::cancelar`] ou [`Envios::cancelar_ate`].
    pub fn desistir_de_todos(&self) {
        trancar(&self.em_curso).values().for_each(|(_, linha)| linha.desistir());
    }

    /// Marca todos antes de qualquer espera: enquanto se espera um, outro não começa um passo.
    fn desistir_de(&self, fichas: &[u64]) -> Vec<EmCurso> {
        // Uma cópia: a lista não fica presa durante a espera.
        let deles: Vec<EmCurso> = trancar(&self.em_curso).iter().filter(|(f, _)| fichas.contains(f)).map(|(_, e)| e.clone()).collect();
        deles.iter().for_each(|(_, linha)| linha.desistir());
        deles
    }

    /// Envios cuja thread ainda não terminou, inclusive os abandonados que o Windows ainda não acabou de fechar.
    pub fn trabalhando(&self) -> usize {
        Arc::strong_count(&self.vivos) - 1
    }
}
