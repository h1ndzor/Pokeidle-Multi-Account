//! A trava da senha vista pelas outras threads: a das notificações e as das janelas do Windows. O núcleo a fecha no mesmo
//! instante em que o app trava, antes de qualquer efeito. Cada bloqueio começa outra geração, e o que nasceu numa geração
//! anterior não vale mais, nem depois de a pessoa destravar.
use crate::avisador::Notificacao;
use std::sync::mpsc::{Receiver, RecvTimeoutError};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, OnceLock};
use std::time::Duration;

#[derive(Default)]
struct Estado {
    travada: bool,
    /// O app está fechando com senha: daqui em diante é como travado, sem volta.
    encerrada: bool,
    geracao: u64,
    /// Falta tirar as notificações da tela e da central.
    recolher: bool,
    caixas: Vec<Caixa>,
    serie: u64,
}

/// Uma janela do Windows (mensagem ou salvar) prometida ou aberta.
struct Caixa {
    id: u64,
    geracao: u64,
    /// A thread que a abriu; None enquanto não abriu.
    thread: Option<u32>,
}

#[derive(Default)]
pub struct Trava {
    estado: Mutex<Estado>,
    mudou: Condvar,
    ao_travar: OnceLock<Box<dyn Fn() + Send + Sync>>,
}

impl Trava {
    fn abrir(&self) -> MutexGuard<'_, Estado> {
        self.estado.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// O que revogar no instante em que o app trava, antes de ele gravar, publicar ou mexer em qualquer coisa. Vale a
    /// primeira chamada. `f` roda na thread do app e não pode esperar ninguém.
    pub fn ao_travar(&self, f: impl Fn() + Send + Sync + 'static) {
        let _ = self.ao_travar.set(Box::new(f));
    }

    pub(crate) fn travar(&self) {
        if let Some(revogar) = self.ao_travar.get() {
            revogar();
        }
        let mut e = self.abrir();
        e.travada = true;
        e.geracao += 1;
        e.recolher = true;
    }

    pub(crate) fn destravar(&self) {
        let mut e = self.abrir();
        e.travada = false;
        e.recolher = e.encerrada;
    }

    /// O app vai fechar e só abre de novo com a senha: nenhum aviso com detalhe sai mais, e os de antes saem da central.
    pub fn encerrar(&self) {
        let mut e = self.abrir();
        e.encerrada = true;
        e.recolher = true;
    }

    pub fn geracao(&self) -> u64 {
        self.abrir().geracao
    }

    /// Algo feito nesta geração ainda pode aparecer ou agir?
    pub fn vale(&self, geracao: u64) -> bool {
        let e = self.abrir();
        !e.travada && !e.encerrada && e.geracao == geracao
    }

    // ---- notificações ----

    fn a_recolher(&self) -> Option<u64> {
        let e = self.abrir();
        e.recolher.then_some(e.geracao)
    }

    fn recolhidas(&self, geracao: u64) {
        let mut e = self.abrir();
        // Se travou de novo no meio, a ordem é outra.
        e.recolher &= e.geracao != geracao;
        self.mudou.notify_all();
    }

    /// Espera as notificações saírem da central. `false`: passou do prazo.
    pub fn esperar_recolher(&self, prazo: Duration) -> bool {
        let r = self.mudou.wait_timeout_while(self.abrir(), prazo, |e| e.recolher);
        !r.unwrap_or_else(|e| e.into_inner()).0.recolher
    }

    // ---- janelas do Windows ----

    /// Antes de abrir uma janela do Windows, inclusive antes de criar a thread dela. None: o app está travado.
    pub fn prometer(self: &Arc<Self>) -> Option<Promessa> {
        let mut e = self.abrir();
        if e.travada || e.encerrada {
            return None;
        }
        e.serie += 1;
        let (id, geracao) = (e.serie, e.geracao);
        e.caixas.push(Caixa { id, geracao, thread: None });
        Some(Promessa { trava: self.clone(), id, geracao })
    }

    /// As threads com janelas abertas antes do último bloqueio, visíveis ou ainda por aparecer. As abertas depois de a pessoa
    /// destravar não entram.
    pub fn caixas_antigas(&self) -> Vec<u32> {
        let e = self.abrir();
        e.caixas.iter().filter(|c| c.geracao != e.geracao).filter_map(|c| c.thread).collect()
    }
}

/// O direito de abrir uma janela do Windows. Guardar até ela fechar.
pub struct Promessa {
    trava: Arc<Trava>,
    id: u64,
    pub geracao: u64,
}

impl Promessa {
    /// Na thread que vai abrir a janela, logo antes. `false`: o app travou depois da promessa, e ela não pode abrir. Depois
    /// de `true`, um bloqueio a encontra em [`Trava::caixas_antigas`] mesmo que ela ainda não tenha aparecido.
    pub fn cumprir(&self, thread: u32) -> bool {
        let mut e = self.trava.abrir();
        let vale = !e.travada && !e.encerrada && e.geracao == self.geracao;
        if let Some(c) = e.caixas.iter_mut().find(|c| c.id == self.id && vale) {
            c.thread = Some(thread);
        }
        vale
    }
}

impl Drop for Promessa {
    fn drop(&mut self) {
        self.trava.abrir().caixas.retain(|c| c.id != self.id);
    }
}

// ---- a thread das notificações ----

pub enum Ordem {
    Mostrar(Notificacao),
    /// Só acorda a thread: o que há para recolher está na [`Trava`], e passa na frente da fila.
    Recolher,
}

/// O que a notificação conta de volta.
pub enum Retorno {
    Mostrada { espera: Option<u64>, resultado: Result<(), String> },
    Clicada(Option<usize>),
    /// A pessoa clicou num botão da notificação; o texto é o argumento que o programa pôs no XML.
    Acao(String),
    /// Os avisos de antes do bloqueio continuam na central. Novas tentativas seguem sozinhas; só a primeira falha é contada.
    NaoRecolheu(String),
}

/// O serviço de notificações do Windows. Cada chamada pode demorar.
pub trait Central {
    /// Preparar pode demorar: perguntar a `vale` logo antes de entregar ao Windows, e desistir se ele disser que não.
    fn mostrar(&mut self, n: &Notificacao, vale: &dyn Fn() -> bool) -> Result<(), String>;
    /// Tira da tela e da central tudo que este programa mostrou, também antes de ser fechado. `Ok` só depois de conferir.
    fn recolher(&mut self) -> Result<(), String>;
}

/// Atende as notificações, uma de cada vez, até a fila acabar. Travado o app, recolher vem antes de tudo que esperava, e um
/// aviso com detalhe de antes do bloqueio não é mais entregue. O que já estava dentro do Windows sai assim que ele voltar.
pub fn atender(fila: &Receiver<Ordem>, trava: &Trava, central: &mut impl Central, repetir: Duration, ouvir: impl Fn(Retorno)) {
    let mut avisei = None;
    loop {
        let falta = trava.a_recolher().is_some_and(|geracao| match central.recolher() {
            Ok(()) => {
                trava.recolhidas(geracao);
                false
            }
            Err(e) => {
                if avisei.replace(geracao) != Some(geracao) {
                    ouvir(Retorno::NaoRecolheu(e));
                }
                true
            }
        });
        let ordem = if falta { fila.recv_timeout(repetir) } else { fila.recv().map_err(|_| RecvTimeoutError::Disconnected) };
        let vale = |n: &Notificacao| n.geracao.is_none_or(|g| trava.vale(g));
        match ordem {
            Ok(Ordem::Mostrar(n)) if vale(&n) => {
                let resultado = central.mostrar(&n, &|| vale(&n));
                ouvir(Retorno::Mostrada { espera: n.espera, resultado });
            }
            Ok(Ordem::Mostrar(n)) if n.espera.is_some() => ouvir(Retorno::Mostrada { espera: n.espera, resultado: Err("o app foi bloqueado antes".into()) }),
            Ok(_) | Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => return,
        }
    }
}
