//! A passagem para o app travado: o que já tinha saído do núcleo (envio, aviso, janela, resposta) não pode agir depois dela.
//! Nada aqui usa a internet nem o Windows. As senhas são inventadas.
mod apoio;
use apoio::App;
use ponte::avisador::Notificacao;
use ponte::celular::RespostaLeitura;
use ponte::envio::{conduzir, Conexao, Envios, Linha, Sinal};
use ponte::nucleo::{Efeito, Nucleo};
use ponte::telas::Tela;
use ponte::trava::{atender, Central, Ordem, Retorno, Trava};
use serde_json::{json, Value};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::Duration;

const SENHA: &str = "ficticia-SECRETA-1";

fn com_senha(minutos: u32) -> App {
    let mut a = App::novo(json!({ "setupDone": true }));
    a.ui("password-save", json!({ "current": "", "password": SENHA, "confirmation": SENHA, "minutes": minutos })).unwrap();
    a.colher();
    a.feitos.clear();
    a
}
fn destravar(a: &mut App) {
    a.n.comando(Tela::Bloqueio, "password-unlock", Some(&SENHA.into())).unwrap();
}

/// Um envio que o Windows aceita na hora. Conta quantas vezes ele começou a transmitir.
struct Conta(Arc<Linha>, Arc<AtomicU32>);
impl Conexao for Conta {
    fn enviar(&mut self) -> bool {
        self.1.fetch_add(1, Ordering::SeqCst);
        self.0.avisar(Sinal::Falhou);
        true
    }
    fn receber(&mut self) -> bool {
        false
    }
    fn status(&mut self) -> Option<u16> {
        None
    }
    fn ler(&mut self) -> bool {
        false
    }
    fn lido(&self, _: usize) -> &[u8] {
        &[]
    }
    fn fechar(&mut self) {
        self.0.avisar(Sinal::Fechado);
    }
}

/// Faz o papel da thread do app, com a fila de efeitos de verdade e os envios de verdade: cada operação de janela, tela ou
/// som demora, e o envio, já entregue à thread dele, só vai começar a transmitir no meio dessa demora.
#[test]
fn travar_cancela_o_envio_antes_de_qualquer_operacao_demorada() {
    let mut a = com_senha(5);
    a.ui("remote-options", json!({ "channel": "ntfy", "secret": "https://ntfy.invalid/topico" })).unwrap();
    a.sem_valor("remote-test").unwrap();
    let d = a.envios().remove(0);
    let (envios, transmitiu) = (Envios::default(), Arc::new(AtomicU32::new(0)));
    let (comecar, pode) = mpsc::channel::<()>();
    let (avisar, respondeu) = mpsc::channel();
    let vezes = transmitiu.clone();
    envios.enviar(d.ficha, Duration::from_secs(10), move |linha| { pode.recv().unwrap(); conduzir(Conta(linha.clone(), vezes), linha, false) }, move |r| drop(avisar.send(r)));

    a.feitos.clear();
    a.sem_valor("password-now").unwrap();
    let mut ordem = Vec::new();
    for e in a.n.tomar_efeitos() {
        if let Efeito::CancelarEnvios(f) = &e {
            envios.cancelar(f);
        } else {
            let _ = comecar.send(()); // A janela está ocupada, e a thread do envio ganha a vez.
            std::thread::sleep(Duration::from_millis(50));
        }
        ordem.push(e);
    }
    assert_eq!(respondeu.recv_timeout(Duration::from_secs(5)), Ok(RespostaLeitura::Abortado));
    assert_eq!(transmitiu.load(Ordering::SeqCst), 0, "transmitiu depois de travar: {ordem:?}");
    assert_eq!(ordem[0], Efeito::CancelarEnvios(vec![d.ficha]));
}

/// O que ainda não tinha saído do núcleo, seja o que for, também fica atrás do cancelamento, e um envio nem chega a sair.
#[test]
fn travar_passa_na_frente_do_que_estava_na_vez() {
    let mut a = com_senha(5);
    a.ui("remote-options", json!({ "channel": "ntfy", "secret": "https://ntfy.invalid/topico" })).unwrap();
    a.colher();
    a.ui("mute", json!({ "id": 0 })).unwrap();
    a.sem_valor("remote-test").unwrap(); // Na vez, junto com o som.
    a.sem_valor("password-now").unwrap();
    let e = a.n.tomar_efeitos();
    assert!(matches!(e[0], Efeito::CancelarEnvios(_)), "{e:?}");
    assert!(!e.iter().any(|x| matches!(x, Efeito::Enviar(_))), "{e:?}");
    let onde = |f: &dyn Fn(&Efeito) -> bool| e.iter().position(f).unwrap_or_else(|| panic!("{e:?}"));
    let som = onde(&|x| matches!(x, Efeito::Som { .. }));
    assert!(onde(&|x| *x == Efeito::Organizar) < som && onde(&|x| *x == Efeito::Publicar) < som, "mudar o som pode demorar: {e:?}");
}

/// O app foi fechado com um aviso na central. Aberto de novo, já travado, manda tirá-lo antes de qualquer outra coisa.
#[test]
fn abrir_travado_recolhe_os_avisos_da_vez_anterior() {
    let mut a = com_senha(5);
    a.n.encerrar();
    let mut n = Nucleo::abrir(&a.pasta, "0.1.0", Box::new(a.mundo.clone()));
    assert!(n.bloqueado());
    assert!(n.tomar_efeitos().contains(&Efeito::RecolherNotificacoes));
    a.n = n;
    // Sem senha não há por que mexer neles.
    let mut livre = App::novo(json!({ "setupDone": true }));
    livre.n = Nucleo::abrir(&livre.pasta, "0.1.0", Box::new(livre.mundo.clone()));
    assert!(!livre.n.tomar_efeitos().contains(&Efeito::RecolherNotificacoes));
}

/// O computador dormiu 40 min com o app parado. Quem o acorda mexe no mouse antes da primeira conferência, e o Windows passa a
/// dizer "zero segundos": o tempo dormindo conta mesmo assim, já antes de atender o primeiro pedido.
#[test]
fn dormir_mais_que_o_limite_trava_ao_acordar() {
    let mut a = com_senha(30);
    a.mundo.ocioso.store(60, Ordering::SeqCst);
    a.passar(2_000);
    a.mundo.relogio.fetch_add(40 * 60_000, Ordering::SeqCst);
    a.mundo.ocioso.store(0, Ordering::SeqCst);
    a.passar(1_000);
    assert!(a.n.bloqueado());
    // Ele não trava de novo por causa do mesmo intervalo, nem do tempo que ficou travado.
    a.mundo.relogio.fetch_add(3_600_000, Ordering::SeqCst);
    a.passar(1_000);
    destravar(&mut a);
    a.passar(5_000);
    assert!(!a.n.bloqueado());
    // Dormir menos que o limite não trava.
    a.mundo.relogio.fetch_add(20 * 60_000, Ordering::SeqCst);
    a.passar(5_000);
    assert!(!a.n.bloqueado());
}

/// A busca do chat começou, o app travou e foi destravado, e só então a resposta chegou: ela não muda nada nem manda teste.
#[test]
fn busca_do_chat_de_antes_da_trava_nao_vale_depois() {
    let mut a = com_senha(5);
    a.ui("remote-options", json!({ "channel": "telegram", "secret": "12345:SEGREDO_sintetico_0123456789" })).unwrap();
    a.sem_valor("remote-discover").unwrap();
    let espera = a.n.tomar_espera().unwrap();
    let ficha = a.envios()[0].ficha;
    a.sem_valor("password-now").unwrap();
    destravar(&mut a);
    let corpo = br#"{"ok":true,"result":[{"message":{"chat":{"id":777888}}}]}"#.to_vec();
    a.n.envio_respondido(ficha, RespostaLeitura::Http { status: 200, corpo });
    assert_eq!(a.salvo()["remote"]["chat"], "");
    assert!(a.envios().is_empty());
    let r: Vec<Result<Value, String>> = a.respostas().into_iter().filter(|(e, _)| *e == espera).map(|(_, r)| r).collect();
    assert_eq!(r, [Err("Aplicativo bloqueado.".into())], "a tela que esperava recebe uma recusa, uma vez só");
    // Qualquer outro pedido à espera é igual: a recusa sai ao travar, e o resultado que chega depois não encontra ninguém.
    a.sem_valor("notify-test").unwrap();
    let espera = a.n.tomar_espera().unwrap();
    a.sem_valor("password-now").unwrap();
    assert_eq!(a.respostas(), [(espera, Err("Aplicativo bloqueado.".into()))]);
    destravar(&mut a);
    a.n.notificacao_mostrada(Some(espera), Ok(()));
    assert_eq!(a.respostas(), []);
}

/// Antes mesmo de o núcleo devolver o primeiro efeito, a autorização dos envios já caiu.
#[test]
fn travar_revoga_os_envios_no_mesmo_instante() {
    let mut a = com_senha(5);
    let envios = Arc::new(Envios::default());
    let revogar = envios.clone();
    a.n.trava().ao_travar(move || revogar.desistir_de_todos());
    let (transmitiu, (comecar, pode), (avisar, respondeu)) = (Arc::new(AtomicU32::new(0)), mpsc::channel::<()>(), mpsc::channel());
    let vezes = transmitiu.clone();
    envios.enviar(1, Duration::from_secs(10), move |linha| { pode.recv().unwrap(); conduzir(Conta(linha.clone(), vezes), linha, false) }, move |r| drop(avisar.send(r)));
    a.sem_valor("password-now").unwrap();
    comecar.send(()).unwrap();
    assert_eq!(respondeu.recv_timeout(Duration::from_secs(5)), Ok(RespostaLeitura::Abortado));
    assert_eq!(transmitiu.load(Ordering::SeqCst), 0);
}

/// Uma chamada presa dentro do Windows não pode deixar as contas na tela: a espera do bloqueio tem prazo, e nada mais começa.
#[test]
fn uma_chamada_presa_no_windows_nao_segura_o_bloqueio() {
    struct Presa(Arc<Linha>, mpsc::Sender<()>, mpsc::Receiver<()>, Arc<AtomicU32>);
    impl Conexao for Presa {
        fn enviar(&mut self) -> bool {
            self.1.send(()).unwrap();
            self.2.recv().unwrap();
            self.0.avisar(Sinal::Enviado);
            true
        }
        fn receber(&mut self) -> bool {
            self.3.fetch_add(1, Ordering::SeqCst);
            false
        }
        fn status(&mut self) -> Option<u16> {
            None
        }
        fn ler(&mut self) -> bool {
            false
        }
        fn lido(&self, _: usize) -> &[u8] {
            &[]
        }
        fn fechar(&mut self) {
            self.0.avisar(Sinal::Fechado);
        }
    }
    let envios = Envios::default();
    let ((entrou, dentro), (soltar, preso), (avisar, respondeu)) = (mpsc::channel(), mpsc::channel(), mpsc::channel());
    let depois = Arc::new(AtomicU32::new(0));
    let vezes = depois.clone();
    envios.enviar(1, Duration::from_secs(10), move |linha| conduzir(Presa(linha.clone(), entrou, preso, vezes), linha, false), move |r| drop(avisar.send(r)));
    dentro.recv().unwrap();
    let inicio = std::time::Instant::now();
    assert!(!envios.cancelar_ate(&[1], Duration::from_millis(100)), "a chamada ainda não voltou, e isso é dito");
    assert!(inicio.elapsed() < Duration::from_secs(5));
    soltar.send(()).unwrap();
    assert_eq!(respondeu.recv_timeout(Duration::from_secs(5)), Ok(RespostaLeitura::Abortado));
    assert!(envios.cancelar_ate(&[1], Duration::from_millis(100)));
    while envios.trabalhando() > 0 {
        std::thread::sleep(Duration::from_millis(5));
    }
    assert_eq!(depois.load(Ordering::SeqCst), 0);
}

// ---- notificações ----

/// A central do Windows, com o que está nela e com o poder de demorar e de falhar.
#[derive(Clone, Default)]
struct Falsa {
    na_tela: Arc<Mutex<Vec<String>>>,
    ja_mostrou: Arc<Mutex<Vec<String>>>,
    falhas: Arc<AtomicU32>,
    /// Cada `mostrar` conta que começou e espera ser solto.
    porta: Option<Arc<(mpsc::Sender<String>, Mutex<mpsc::Receiver<()>>)>>,
}
impl Central for Falsa {
    fn mostrar(&mut self, n: &Notificacao, vale: &dyn Fn() -> bool) -> Result<(), String> {
        if let Some(p) = &self.porta {
            p.0.send(n.texto.clone()).unwrap();
            p.1.lock().unwrap().recv().unwrap();
        }
        // Como no Windows: a espera acima é a preparação, e a entrega vem depois.
        if !vale() {
            return Err("o app foi bloqueado antes".into());
        }
        self.na_tela.lock().unwrap().push(n.texto.clone());
        self.ja_mostrou.lock().unwrap().push(n.texto.clone());
        Ok(())
    }
    fn recolher(&mut self) -> Result<(), String> {
        if self.falhas.try_update(Ordering::SeqCst, Ordering::SeqCst, |f| f.checked_sub(1)).is_ok() {
            return Err("serviço ocupado".into());
        }
        self.na_tela.lock().unwrap().clear();
        Ok(())
    }
}

/// A thread das notificações de verdade, com a central falsa. Devolve a fila e o que ela contou de volta.
fn ligar(trava: &Arc<Trava>, mut central: Falsa) -> (mpsc::Sender<Ordem>, mpsc::Receiver<Retorno>, std::thread::JoinHandle<()>) {
    let ((ordens, fila), (contar, contado), trava) = (mpsc::channel(), mpsc::channel(), trava.clone());
    let t = std::thread::spawn(move || atender(&fila, &trava, &mut central, Duration::from_millis(5), |r| drop(contar.send(r))));
    (ordens, contado, t)
}
/// O que `Contexto::aplicar` faz com os efeitos das notificações.
fn repassar(a: &mut App, ordens: &mpsc::Sender<Ordem>) {
    for e in a.n.tomar_efeitos() {
        match e {
            Efeito::Notificar(n) => ordens.send(Ordem::Mostrar(n)).unwrap(),
            Efeito::RecolherNotificacoes => ordens.send(Ordem::Recolher).unwrap(),
            _ => {}
        }
    }
}
fn cair(a: &mut App, i: usize) {
    a.n.pagina_caiu(i);
    a.mundo.relogio.fetch_add(5_000, Ordering::SeqCst);
    a.n.bater();
}

/// Um aviso ainda está sendo preparado, e outros esperam na fila. O app trava: nenhum deles aparece, nem travado nem depois de
/// destravar.
#[test]
fn aviso_atrasado_na_fila_nao_aparece_depois_de_travar() {
    for destrava in [false, true] {
        let mut a = com_senha(5);
        let ((entrou, entrando), (soltar, solto)) = (mpsc::channel(), mpsc::channel());
        let central = Falsa { porta: Some(Arc::new((entrou, Mutex::new(solto)))), ..Falsa::default() };
        let (ordens, contado, t) = ligar(a.n.trava(), central.clone());
        for i in 0..3 {
            a.n.site_bloqueado(i, "x.invalid"); // Só para variar o que há na vez.
            cair(&mut a, i);
        }
        a.sem_valor("notify-test").unwrap();
        let espera = a.n.tomar_espera().unwrap();
        repassar(&mut a, &ordens);
        let primeiro = entrando.recv().unwrap();
        a.sem_valor("password-now").unwrap();
        repassar(&mut a, &ordens);
        if destrava {
            destravar(&mut a);
        } else {
            cair(&mut a, 3);
        }
        repassar(&mut a, &ordens);
        drop(ordens);
        for _ in 0..10 {
            let _ = soltar.send(());
        }
        t.join().unwrap();
        let mostrou = central.ja_mostrou.lock().unwrap().clone();
        assert!(!mostrou.contains(&primeiro), "{mostrou:?}");
        assert!(mostrou.iter().all(|t| t == "Há uma atualização de atividade no aplicativo."), "{mostrou:?}");
        if !destrava {
            assert!(!mostrou.is_empty(), "o aviso sem detalhe continua saindo");
        }
        // Quem clicou em Testar fica sabendo que o dele não saiu.
        assert!(contado.iter().any(|r| matches!(r, Retorno::Mostrada { espera: Some(e), resultado: Err(_) } if e == espera)));
    }
}

/// Recolher passa na frente do que espera na fila, e uma falha é contada uma vez e tentada de novo até dar certo.
#[test]
fn recolher_vem_primeiro_e_insiste_ate_conseguir() {
    let mut a = com_senha(5);
    let central = Falsa::default();
    let (ordens, contado, t) = ligar(a.n.trava(), central.clone());
    cair(&mut a, 0);
    repassar(&mut a, &ordens);
    while central.na_tela.lock().unwrap().is_empty() {
        std::thread::sleep(Duration::from_millis(2));
    }
    central.falhas.store(4, Ordering::SeqCst);
    a.sem_valor("password-now").unwrap();
    repassar(&mut a, &ordens);
    assert!(a.n.trava().esperar_recolher(Duration::from_secs(5)));
    assert!(central.na_tela.lock().unwrap().is_empty());
    drop(ordens);
    t.join().unwrap();
    let falhas: Vec<String> = contado.iter().filter_map(|r| if let Retorno::NaoRecolheu(e) = r { Some(e) } else { None }).collect();
    assert_eq!(falhas, ["serviço ocupado"]);
    a.n.notificacoes_ficaram(&falhas[0]);
    destravar(&mut a);
    assert!(a.registro().contains("Não foi possível tirar as notificações da central do Windows (serviço ocupado)"));
}

/// Aberto já travado, com um aviso da vez anterior na central. E, ao fechar com senha, nada fica para trás.
#[test]
fn a_central_fica_limpa_ao_reabrir_travado_e_ao_fechar() {
    let mut a = com_senha(5);
    a.n = Nucleo::abrir(&a.pasta, "0.1.0", Box::new(a.mundo.clone()));
    let central = Falsa::default();
    central.na_tela.lock().unwrap().push("Ana capturou um shiny".into());
    let (ordens, _, t) = ligar(a.n.trava(), central.clone());
    repassar(&mut a, &ordens);
    assert!(a.n.trava().esperar_recolher(Duration::from_secs(5)));
    assert!(central.na_tela.lock().unwrap().is_empty());
    destravar(&mut a);
    a.n.tomar_efeitos();

    assert!(a.n.protegido());
    cair(&mut a, 0);
    repassar(&mut a, &ordens);
    while central.na_tela.lock().unwrap().is_empty() {
        std::thread::sleep(Duration::from_millis(2));
    }
    a.n.trava().encerrar();
    cair(&mut a, 1); // Um aviso durante o fechamento.
    repassar(&mut a, &ordens);
    ordens.send(Ordem::Recolher).unwrap();
    assert!(a.n.trava().esperar_recolher(Duration::from_secs(5)));
    cair(&mut a, 2); // E outro depois de a central ficar limpa.
    repassar(&mut a, &ordens);
    drop(ordens);
    t.join().unwrap();
    assert_eq!(central.ja_mostrou.lock().unwrap().len(), 1, "fechando, nada mais sai");
    assert!(central.na_tela.lock().unwrap().is_empty(), "{:?}", central.na_tela);
}

// ---- janelas ----

/// Uma janela do Windows pedida antes de travar: se ainda não abriu, não abre; se já abriu e não apareceu, continua marcada
/// para fechar até sumir. As abertas depois de destravar não são tocadas.
#[test]
fn janelas_do_windows_de_antes_da_trava_sao_achadas_e_as_de_depois_nao() {
    let mut a = com_senha(5);
    let trava = a.n.trava().clone();
    let (abriu, atrasada) = (trava.prometer().unwrap(), trava.prometer().unwrap());
    assert!(abriu.cumprir(11));
    assert!(trava.caixas_antigas().is_empty(), "destravado, ninguém fecha nada");
    a.sem_valor("password-now").unwrap();
    a.colher();
    assert!(!atrasada.cumprir(12), "a thread dela só acordou agora");
    assert!(trava.prometer().is_none());
    assert_eq!(trava.caixas_antigas(), [11]);
    assert!(!a.n.bloqueio_completo() && a.n.titulo("App").contains("BLOQUEIO INCOMPLETO"));

    destravar(&mut a);
    let nova = trava.prometer().unwrap();
    assert!(nova.cumprir(13) && !atrasada.cumprir(12));
    assert_eq!(trava.caixas_antigas(), [11], "a de depois não entra");
    // A pergunta das preferências respondida numa janela de antes não vale.
    assert_eq!(a.n.recriar_preferencias(abriu.geracao), Err("Aplicativo bloqueado.".into()));
    drop(abriu);
    a.sem_valor("password-now").unwrap();
    a.colher();
    assert_eq!(trava.caixas_antigas(), [13]);
    drop(nova);
    assert!(a.n.bloqueio_completo());
    assert_eq!(a.n.titulo("App"), "App");
}

/// Esconder as contas falhou: não conta como bloqueio completo, a janela sai da tela, e o pedido se repete até dar certo.
#[test]
fn falha_ao_esconder_nao_conta_como_bloqueio_feito() {
    let mut a = com_senha(5);
    let pedidos = |a: &mut App| a.n.tomar_efeitos().into_iter().filter(|e| matches!(e, Efeito::Esconder(_) | Efeito::Minimizar)).collect::<Vec<_>>();
    a.sem_valor("password-now").unwrap();
    assert_eq!(pedidos(&mut a), [Efeito::Esconder(true)]);
    assert!(a.n.bloqueado() && !a.n.bloqueio_completo(), "sem resposta ainda não vale");
    a.n.escondeu(true, Err("tempo esgotado".into()));
    assert_eq!(pedidos(&mut a), [Efeito::Minimizar]);
    for _ in 0..2 {
        assert!(!a.n.bloqueio_completo() && a.n.titulo("App").contains("BLOQUEIO INCOMPLETO"));
        assert!(a.n.resposta_do_bloqueio(Ok(json!({}))).is_err());
        a.n.bater();
        assert_eq!(pedidos(&mut a), [Efeito::Esconder(true)]);
        a.n.escondeu(true, Err("tempo esgotado".into()));
    }
    a.n.escondeu(false, Ok(())); // Resposta que não é deste estado.
    assert!(!a.n.bloqueio_completo());
    a.n.escondeu(true, Ok(()));
    assert!(a.n.bloqueio_completo() && a.n.resposta_do_bloqueio(Ok(json!({}))).is_ok());
    a.n.bater();
    assert_eq!(pedidos(&mut a), []);
    destravar(&mut a);
    assert_eq!(pedidos(&mut a), [Efeito::Esconder(false)]);
    assert_eq!(a.registro().matches("Não foi possível esconder as contas").count(), 1);
}

/// O pedido que chega junto com o acordar do computador já encontra o app travado.
#[test]
fn o_primeiro_pedido_depois_de_acordar_e_recusado() {
    let mut a = com_senha(5);
    a.passar(1_000);
    a.mundo.relogio.fetch_add(3_600_000, Ordering::SeqCst);
    a.n.conferir_ociosidade();
    assert_eq!(a.sem_valor("state"), Err("Aplicativo bloqueado.".into()));
}
