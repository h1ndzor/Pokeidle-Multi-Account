//! Desistir de um envio, contra um Windows de mentira que cobra as regras do WinHTTP: só uma thread chama, uma chamada de
//! cada vez, nenhuma depois de fechar, e a memória do envio só some depois do último aviso.
use ponte::celular::RespostaLeitura::{self, Abortado, Http, SemConexao};
use ponte::envio::{conduzir, Conexao, Envios, Linha, Sinal, MAX_RESPOSTA};
use std::sync::mpsc::{self, Receiver};
use std::sync::{Arc, Mutex};
use std::thread::{self, ThreadId};
use std::time::{Duration, Instant};

const LONGE: Duration = Duration::from_secs(30);

fn ms(n: u64) -> Duration {
    Duration::from_millis(n)
}

#[derive(Default)]
struct Registro {
    dona: Option<ThreadId>,
    dentro: bool,
    fechada: bool,
    ultimo_aviso: bool,
    solta: bool,
    pendente: Option<Sinal>,
    passos: Vec<&'static str>,
    infracoes: Vec<String>,
}

/// O lado do Windows de um envio. A segunda trava é de quem está entregando avisos de outra thread: como no Windows, o último
/// não passa na frente de um que já estava a caminho.
#[derive(Clone, Default)]
struct Windows(Arc<Mutex<Registro>>, Arc<Mutex<()>>);

impl Windows {
    fn com<T>(&self, f: impl FnOnce(&mut Registro) -> T) -> T {
        f(&mut self.0.lock().unwrap())
    }

    fn entrar(&self, nome: &'static str) {
        self.com(|r| {
            let eu = thread::current().id();
            let outra = *r.dona.get_or_insert(eu) != eu;
            for (infracao, o_que) in [(outra, "de outra thread"), (r.dentro, "durante outra chamada"), (r.fechada, "depois de fechar"), (r.pendente.is_some() && nome != "fechar", "com um passo em andamento")] {
                if infracao {
                    r.infracoes.push(format!("{nome} {o_que}"));
                }
            }
            r.dentro = true;
            r.passos.push(nome);
        });
    }

    fn sair(&self) {
        self.com(|r| r.dentro = false);
    }

    fn avisar(&self, linha: &Linha, sinal: Sinal) {
        self.com(|r| {
            if r.solta || r.ultimo_aviso {
                r.infracoes.push(format!("{sinal:?} depois do fim"));
            }
            r.ultimo_aviso |= sinal == Sinal::Fechado;
        });
        linha.avisar(sinal);
    }

    fn passos(&self) -> Vec<&'static str> {
        self.com(|r| r.passos.clone())
    }

    /// Tudo certo e acabado: fechou uma vez, soltou a memória depois do último aviso e não quebrou nenhuma regra.
    fn conferir(&self, caso: &str) {
        self.com(|r| {
            assert!(r.infracoes.is_empty(), "{caso}: {:?}", r.infracoes);
            assert!(r.fechada && r.ultimo_aviso && r.solta && r.passos.last() == Some(&"fechar"), "{caso}: {:?}", r.passos);
        });
    }
}

type Gancho = Box<dyn FnOnce() + Send>;

struct Falsa {
    w: Windows,
    linha: Arc<Linha>,
    /// Quanto o Windows leva para avisar. Zero: avisa de dentro da própria chamada.
    demora: Duration,
    /// O aviso deste passo nunca chega sozinho.
    parada_em: &'static str,
    /// Este passo nem começa.
    recusa: &'static str,
    /// Roda dentro da chamada com este nome.
    gancho: Option<(&'static str, Gancho)>,
    /// Roda com o passo já autorizado, antes de a chamada com este nome entrar no Windows.
    na_porta: Option<(&'static str, Gancho)>,
    /// Quanto o Windows leva para acabar de fechar.
    fecha_em: Duration,
    partes: Vec<Vec<u8>>,
    parte: Vec<u8>,
}

impl Falsa {
    fn nova(w: &Windows, linha: &Arc<Linha>) -> Falsa {
        Falsa {
            w: w.clone(),
            linha: linha.clone(),
            demora: ms(0),
            parada_em: "",
            recusa: "",
            gancho: None,
            na_porta: None,
            fecha_em: ms(0),
            partes: vec![b"abc".to_vec(), b"de".to_vec()],
            parte: Vec::new(),
        }
    }

    fn entrar(&mut self, nome: &'static str) {
        if let Some((_, f)) = self.na_porta.take_if(|g| g.0 == nome) {
            f();
        }
        self.w.entrar(nome);
    }

    fn chamar(&mut self, nome: &'static str, fim: Sinal) -> bool {
        self.entrar(nome);
        if let Some((_, f)) = self.gancho.take_if(|g| g.0 == nome) {
            f();
        }
        let comeca = self.recusa != nome;
        if comeca && self.demora.is_zero() && self.parada_em != nome {
            self.w.avisar(&self.linha, fim);
        } else if comeca {
            self.w.com(|r| r.pendente = Some(fim));
            if self.parada_em != nome {
                let (w, linha, demora) = (self.w.clone(), self.linha.clone(), self.demora);
                thread::spawn(move || {
                    thread::sleep(demora);
                    let _entrega = w.1.lock().unwrap();
                    // Se fecharam antes, quem avisa é o fechamento.
                    if let Some(s) = w.com(|r| if r.fechada { None } else { r.pendente.take() }) {
                        w.avisar(&linha, s);
                    }
                });
            }
        }
        self.w.sair();
        comeca
    }
}

impl Conexao for Falsa {
    fn enviar(&mut self) -> bool {
        self.chamar("enviar", Sinal::Enviado)
    }

    fn receber(&mut self) -> bool {
        self.chamar("receber", Sinal::Cabecalhos)
    }

    fn status(&mut self) -> Option<u16> {
        self.entrar("status");
        if let Some((_, f)) = self.gancho.take_if(|g| g.0 == "status") {
            f();
        }
        self.w.sair();
        Some(200)
    }

    fn ler(&mut self) -> bool {
        self.parte = if self.partes.is_empty() { Vec::new() } else { self.partes.remove(0) };
        self.chamar("ler", Sinal::Lido(self.parte.len()))
    }

    fn lido(&self, quantos: usize) -> &[u8] {
        &self.parte[..quantos]
    }

    fn fechar(&mut self) {
        self.w.entrar("fechar");
        let pendente = self.w.com(|r| {
            r.fechada = true;
            r.pendente.take().is_some()
        });
        let (w, linha, demora) = (self.w.clone(), self.linha.clone(), self.fecha_em);
        thread::spawn(move || {
            thread::sleep(demora);
            let _entrega = w.1.lock().unwrap();
            if pendente {
                w.avisar(&linha, Sinal::Falhou);
            }
            w.avisar(&linha, Sinal::Fechado);
        });
        self.w.sair();
    }
}

impl Drop for Falsa {
    fn drop(&mut self) {
        self.w.com(|r| {
            if !r.ultimo_aviso {
                r.infracoes.push("memória solta antes do último aviso".into());
            }
            r.solta = true;
        });
    }
}

/// Um envio inteiro nesta thread.
fn envio(com_corpo: bool, preparar: impl FnOnce(&mut Falsa, &Arc<Linha>)) -> (RespostaLeitura, Windows) {
    let (w, linha) = (Windows::default(), Arc::new(Linha::default()));
    let mut f = Falsa::nova(&w, &linha);
    preparar(&mut f, &linha);
    (conduzir(f, &linha, com_corpo), w)
}

/// Um envio pelos [`Envios`]. As respostas chegam ao canal; uma segunda também chegaria.
fn em_segundo_plano(envios: &Envios, ficha: u64, prazo: Duration, preparar: impl FnOnce(&mut Falsa) + Send + 'static) -> (Windows, Receiver<RespostaLeitura>) {
    let (tx, rx) = mpsc::channel();
    let w = Windows::default();
    let janela = w.clone();
    let trabalho = move |linha: &Arc<Linha>| {
        let mut f = Falsa::nova(&janela, linha);
        preparar(&mut f);
        conduzir(f, linha, true)
    };
    envios.enviar(ficha, prazo, trabalho, move |r| drop(tx.send(r)));
    (w, rx)
}

fn ate(o_que: &str, f: impl Fn() -> bool) {
    let fim = Instant::now() + ms(10_000);
    while !f() {
        assert!(Instant::now() < fim, "{o_que}");
        thread::sleep(ms(1));
    }
}

#[test]
fn envio_completo_segue_a_ordem_e_fecha() {
    for demora in [ms(0), ms(3)] {
        let (r, w) = envio(true, |f, _| f.demora = demora);
        assert_eq!(r, Http { status: 200, corpo: b"abcde".to_vec() });
        assert_eq!(w.passos(), ["enviar", "receber", "status", "ler", "ler", "ler", "fechar"]);
        w.conferir("com corpo");
        let (r, w) = envio(false, |f, _| f.demora = demora);
        assert_eq!((r, w.passos()), (Http { status: 200, corpo: vec![] }, vec!["enviar", "receber", "status", "fechar"]));
        w.conferir("sem corpo");
    }
}

#[test]
fn falha_do_windows_em_qualquer_passo_vira_sem_conexao_e_fecha() {
    for passo in ["enviar", "receber", "ler"] {
        let (r, w) = envio(true, |f, _| f.recusa = passo);
        assert_eq!((r, w.passos().iter().filter(|p| **p == passo).count()), (SemConexao, 1), "{passo} nem começou");
        w.conferir(passo);
        // Começou, e o Windows avisou depois que deu errado.
        let (r, w) = envio(true, |f, linha| {
            f.parada_em = passo;
            let linha = linha.clone();
            f.gancho = Some((passo, Box::new(move || drop(thread::spawn(move || linha.avisar(Sinal::Falhou))))));
        });
        assert_eq!(r, SemConexao, "{passo} falhou");
        w.conferir(passo);
    }
    let (r, w) = envio(true, |f, _| f.partes = vec![vec![0; MAX_RESPOSTA / 2]; 3]);
    assert_eq!(r, SemConexao, "resposta grande demais");
    w.conferir("grande");
}

#[test]
fn desistir_antes_do_envio_nao_deixa_nada_sair() {
    let (r, w) = envio(true, |_, linha| linha.desistir());
    assert_eq!((r, w.passos()), (Abortado, vec!["fechar"]));
    w.conferir("antes");
}

/// A desistência chega de outra thread DURANTE a chamada, que ainda por cima dá certo na hora. A chamada termina em paz, o
/// pedido é fechado só depois dela, e o passo seguinte não começa. Era a corrida da revisão final da etapa 3.
#[test]
fn desistir_durante_uma_chamada_ou_entre_as_fases_so_fecha_depois_dela() {
    for (passo, antes) in [("enviar", vec![]), ("receber", vec!["enviar"]), ("status", vec!["enviar", "receber"]), ("ler", vec!["enviar", "receber", "status"])] {
        let (r, w) = envio(true, |f, linha| {
            let linha = linha.clone();
            // O join prova que desistir não espera a chamada acabar.
            f.gancho = Some((passo, Box::new(move || thread::spawn(move || linha.desistir()).join().unwrap())));
        });
        assert_eq!(r, Abortado, "{passo}");
        assert_eq!(w.passos(), [antes, vec![passo, "fechar"]].concat(), "{passo}");
        w.conferir(passo);
    }
}

/// O Windows nunca responde: na conexão, à espera da resposta ou no meio da leitura.
#[test]
fn desistir_com_um_passo_parado_derruba_na_hora() {
    for passo in ["enviar", "receber", "ler"] {
        let envios = Envios::default();
        let (w, rx) = em_segundo_plano(&envios, 1, LONGE, move |f| f.parada_em = passo);
        ate(passo, || w.com(|r| r.pendente.is_some() && !r.dentro));
        assert!(rx.try_recv().is_err(), "{passo}: sozinho, continua esperando");
        envios.cancelar(&[1]);
        assert_eq!(rx.recv_timeout(ms(5_000)), Ok(Abortado), "{passo}");
        ate("a thread termina", || envios.trabalhando() == 0);
        w.conferir(passo);
        envios.cancelar(&[1]); // De novo, e tarde: nada acontece.
        assert!(rx.recv().is_err(), "{passo}: uma resposta só");
    }
}

/// A thread dona para entre a autorização do passo e a entrada no Windows, e a desistência chega nesse intervalo: de quem
/// cancela ou do prazo. Ninguém é dado como desistido antes de essa chamada voltar, e depois nenhuma outra começa. O aviso
/// do Windows vem de dentro da chamada, com o cancelamento à espera: nenhuma trava dele pode estar presa.
#[test]
fn passo_ja_autorizado_entra_antes_de_a_desistencia_voltar() {
    for (passo, antes) in [("enviar", vec![]), ("receber", vec!["enviar"]), ("status", vec!["enviar", "receber"]), ("ler", vec!["enviar", "receber", "status"])] {
        for pelo_prazo in [false, true] {
            let caso = format!("{passo}, pelo prazo: {pelo_prazo}");
            let envios = Arc::new(Envios::default());
            let (chegou, na_porta) = mpsc::channel();
            let (abrir, porta) = mpsc::channel::<()>();
            let prazo = if pelo_prazo { ms(300) } else { LONGE };
            let (w, rx) = em_segundo_plano(&envios, 1, prazo, move |f| {
                f.na_porta = Some((passo, Box::new(move || {
                    chegou.send(()).unwrap();
                    porta.recv().unwrap();
                })));
            });
            na_porta.recv_timeout(ms(10_000)).unwrap();
            let (voltou, cancelou) = mpsc::channel();
            if !pelo_prazo {
                let (envios, w) = (envios.clone(), w.clone());
                thread::spawn(move || {
                    envios.cancelar(&[1]);
                    voltou.send(w.passos()).unwrap();
                });
            }
            assert!(rx.recv_timeout(ms(600)).is_err(), "{caso}: respondeu com uma chamada por começar");
            assert!(cancelou.try_recv().is_err(), "{caso}: voltou com uma chamada por começar");
            // Enquanto isso, outro envio começa e termina.
            let (_, outro) = em_segundo_plano(&envios, 2, LONGE, |_| ());
            assert!(matches!(outro.recv_timeout(ms(5_000)), Ok(Http { .. })), "{caso}: o outro envio ficou preso");
            abrir.send(()).unwrap();
            let ate_ali = [antes.clone(), vec![passo]].concat();
            if !pelo_prazo {
                let vistos = cancelou.recv_timeout(ms(5_000)).unwrap();
                assert!(vistos == ate_ali || vistos == [ate_ali.clone(), vec!["fechar"]].concat(), "{caso}: {vistos:?}");
            }
            assert_eq!(rx.recv_timeout(ms(5_000)), Ok(Abortado), "{caso}");
            ate("a thread termina", || envios.trabalhando() == 0);
            assert_eq!(w.passos(), [ate_ali, vec!["fechar"]].concat(), "{caso}");
            w.conferir(&caso);
        }
    }
}

/// O Windows pode demorar a fechar. Quem desistiu não espera por isso, e a memória do envio continua lá até o fim.
#[test]
fn fechamento_demorado_nao_segura_a_resposta_nem_outro_envio() {
    let envios = Envios::default();
    let (w, rx) = em_segundo_plano(&envios, 1, ms(30), |f| (f.parada_em, f.fecha_em) = ("enviar", ms(1_500)));
    assert_eq!(rx.recv_timeout(ms(1_000)), Ok(Abortado), "o prazo vale mesmo sem ninguém cancelar");
    let (outro, resposta) = em_segundo_plano(&envios, 2, LONGE, |_| ());
    assert!(matches!(resposta.recv_timeout(ms(1_000)), Ok(Http { status: 200, .. })), "o envio novo não espera o velho fechar");
    assert!(w.com(|r| !r.solta && !r.ultimo_aviso) && envios.trabalhando() >= 1, "o velho ainda está fechando");
    ate("a thread termina", || envios.trabalhando() == 0);
    w.conferir("velho");
    outro.conferir("novo");
}

/// Muitos envios, com a desistência caindo antes, durante e depois da resposta, e envios novos no meio.
#[test]
fn desistir_junto_com_a_resposta_e_com_envios_novos() {
    let envios = Envios::default();
    let mut todos = Vec::new();
    for i in 0..240u64 {
        // A cada quatro, um fica até o fim. A demora dos outros cruza com a hora da desistência.
        todos.push((i, em_segundo_plano(&envios, i, LONGE, move |f| f.demora = ms(i % 5))));
        if i % 4 != 0 {
            envios.cancelar(&[i]);
        }
        if i >= 8 && i % 8 == 0 {
            thread::sleep(ms(i % 3));
            envios.cancelar(&[i - 7, i - 6, i - 5]);
        }
    }
    // Estes já responderam, ou quase: a desistência disputa com o sucesso.
    let (mut atrasados, mut abortados) = (Vec::new(), 0);
    for i in 1_000..1_120u64 {
        atrasados.push((i, em_segundo_plano(&envios, i, LONGE, |f| f.demora = ms(1))));
        thread::sleep(Duration::from_micros((i % 12) * 700));
        envios.cancelar(&[i]);
    }
    for (i, (w, rx)) in todos.iter().chain(&atrasados) {
        let r = rx.recv_timeout(ms(10_000)).unwrap();
        let inteira = r == Http { status: 200, corpo: b"abcde".to_vec() };
        assert!(inteira || r == Abortado, "{i}: {r:?}");
        assert!(inteira || *i >= 1_000 || i % 4 != 0, "{i}: ninguém desistiu deste");
        abortados += u32::from(!inteira);
        assert!(rx.recv().is_err(), "{i}: uma resposta só");
        ate("o envio fecha", || w.com(|r| r.solta));
        w.conferir(&i.to_string());
    }
    assert!(abortados > 0);
    ate("as threads terminam", || envios.trabalhando() == 0);
}

/// Um trabalho que quebra não deixa o pedido aberto nem quem espera sem resposta.
#[test]
fn quebra_no_meio_fecha_e_responde_no_prazo() {
    let envios = Envios::default();
    let (w, rx) = em_segundo_plano(&envios, 1, ms(200), |f| f.gancho = Some(("receber", Box::new(|| panic!("de propósito")))));
    assert_eq!(rx.recv_timeout(ms(5_000)), Ok(Abortado));
    ate("a thread termina", || envios.trabalhando() == 0);
    w.com(|r| assert!(r.fechada && r.ultimo_aviso && r.solta, "{:?}", r.passos));
}
