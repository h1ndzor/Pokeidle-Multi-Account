//! Os cinco pedidos de opções do app (etapa 4, primeira fatia): o mesmo que `src/main.js` faz.
use ponte::nucleo::{Efeito, Mundo, Nucleo};
use ponte::telas::Tela;
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

const AGORA: f64 = 1_766_600_000_000.0;
static PASTAS: AtomicU32 = AtomicU32::new(0);

#[derive(Clone)]
struct TesteMundo {
    mono: Arc<AtomicU64>,
    inicio_suportado: bool,
    chamadas_inicio: Arc<Mutex<Vec<bool>>>,
    falhar_inicio: Arc<AtomicBool>,
    sorteios: Arc<AtomicU32>,
}

impl Mundo for TesteMundo {
    fn agora(&self) -> f64 {
        AGORA + self.mono.load(Ordering::SeqCst) as f64
    }
    fn mono(&self) -> f64 {
        self.mono.load(Ordering::SeqCst) as f64
    }
    fn fuso(&self) -> i32 {
        -180
    }
    fn sorteio(&mut self, n: usize) -> String {
        self.sorteios.fetch_add(1, Ordering::SeqCst);
        format!("{:0>1$}", self.sorteios.load(Ordering::SeqCst), n * 2)
    }
    fn inicio_windows_suportado(&self) -> bool {
        self.inicio_suportado
    }
    fn definir_inicio_com_windows(&self, ligado: bool) -> Result<(), String> {
        self.chamadas_inicio.lock().unwrap().push(ligado);
        if self.falhar_inicio.load(Ordering::SeqCst) {
            Err("acesso negado".into())
        } else {
            Ok(())
        }
    }
}

struct Pasta(PathBuf);
impl Pasta {
    fn nova() -> Pasta {
        let p = std::env::temp_dir().join(format!("ponte-opcoes-{}-{}", std::process::id(), PASTAS.fetch_add(1, Ordering::SeqCst)));
        std::fs::create_dir_all(&p).unwrap();
        Pasta(p)
    }
    fn arquivo(&self) -> PathBuf {
        self.0.join("preferences.json")
    }
    fn salvo(&self) -> Value {
        serde_json::from_str(&std::fs::read_to_string(self.arquivo()).unwrap()).unwrap()
    }
}
impl Drop for Pasta {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

struct App {
    n: Nucleo,
    pasta: Pasta,
    mundo: TesteMundo,
    abertura: Vec<Efeito>,
}

impl App {
    fn novo(suportado: bool) -> App {
        App::com(json!({ "setupDone": true }), suportado, false)
    }
    fn com(prefs: Value, suportado: bool, falhar_inicio: bool) -> App {
        let pasta = Pasta::nova();
        std::fs::write(pasta.arquivo(), prefs.to_string()).unwrap();
        let mundo = TesteMundo {
            mono: Arc::new(AtomicU64::new(0)),
            inicio_suportado: suportado,
            chamadas_inicio: Arc::default(),
            falhar_inicio: Arc::new(AtomicBool::new(falhar_inicio)),
            sorteios: Arc::default(),
        };
        let mut n = Nucleo::abrir(&pasta.0, "0.1.0", Box::new(mundo.clone()));
        n.janela_medida(1360.0, 900.0);
        let abertura = n.tomar_efeitos();
        App { n, pasta, mundo, abertura }
    }
    fn chamadas(&self) -> Vec<bool> {
        self.mundo.chamadas_inicio.lock().unwrap().clone()
    }
    fn limpar_chamadas(&self) {
        self.mundo.chamadas_inicio.lock().unwrap().clear();
    }
    fn falhar(&self, sim: bool) {
        self.mundo.falhar_inicio.store(sim, Ordering::SeqCst);
    }
}

fn ui(n: &mut Nucleo, nome: &str, valor: Value) -> Result<Value, String> {
    n.comando(Tela::Principal, nome, Some(&valor))
}

fn log(n: &mut Nucleo) -> String {
    n.comando(Tela::Principal, "log-read", None).unwrap().as_str().unwrap_or_default().to_string()
}

fn recusa(n: &mut Nucleo, nome: &str, valores: &[Value]) {
    let (antes, efeitos) = (n.estado(), n.tomar_efeitos());
    for v in valores {
        assert!(ui(n, nome, v.clone()).is_err(), "{nome} aceitou {v}");
        assert_eq!((n.estado(), n.tomar_efeitos()), (antes.clone(), Vec::new()), "{nome} mudou com {v}");
    }
    assert!(efeitos.is_empty());
}

#[test]
fn opcoes_do_app_comecam_desligadas_e_a_memoria_no_padrao() {
    let a = App::novo(false);
    let e = a.n.estado();
    for campo in ["keepAwake", "trayMode", "startWithWindows", "economy", "hiddenEconomy", "startWithWindowsSupported"] {
        assert_eq!(e[campo], json!(false), "{campo}");
    }
    assert_eq!(e["memory"], json!({ "enabled": false, "limitMb": 500, "hours": 0 }), "a recarga por memória ainda não existe");
    // A junção: os perfis valem pelos valores que agem de verdade (modo leve, economia, impedir suspensão). O padrão
    // bate com o Equilibrado nesses três, e a recarga por memória não entra na conta porque não existe neste app.
    assert_eq!(e["profile"], json!("Equilibrado"), "o padrão continua Equilibrado, agora só com o que age");
    assert!(!serde_json::to_string(&e["performanceProfiles"]).unwrap().contains("Recarga por memória"), "nenhuma prévia promete a recarga");
    // A opção já é gravada, mas desligada: não abre junto com o Windows.
    assert!(a.chamadas().is_empty(), "sem suporte não mexe no registro: {:?}", a.chamadas());
}

#[test]
fn keep_awake_liga_e_desliga_e_avisa_a_janela() {
    let mut a = App::novo(false);
    recusa(&mut a.n, "keep-awake", &[json!(null), json!(1), json!("true"), json!({})]);
    let r = ui(&mut a.n, "keep-awake", json!(true)).unwrap();
    assert_eq!((&r["keepAwake"], &a.pasta.salvo()["keepAwake"]), (&json!(true), &json!(true)));
    assert!(a.n.tomar_efeitos().contains(&Efeito::ManterAcordado(true)));
    let r = ui(&mut a.n, "keep-awake", json!(false)).unwrap();
    assert_eq!((&r["keepAwake"], &a.pasta.salvo()["keepAwake"]), (&json!(false), &json!(false)));
    assert!(a.n.tomar_efeitos().contains(&Efeito::ManterAcordado(false)));
}

#[test]
fn tray_mode_liga_e_desliga_e_avisa_a_janela() {
    let mut a = App::novo(false);
    recusa(&mut a.n, "tray-mode", &[json!(null), json!(1), json!("true"), json!({})]);
    let r = ui(&mut a.n, "tray-mode", json!(true)).unwrap();
    assert_eq!((&r["trayMode"], &a.pasta.salvo()["trayMode"]), (&json!(true), &json!(true)));
    assert!(a.n.tomar_efeitos().contains(&Efeito::Bandeja(true)));
    let r = ui(&mut a.n, "tray-mode", json!(false)).unwrap();
    assert_eq!((&r["trayMode"], &a.pasta.salvo()["trayMode"]), (&json!(false), &json!(false)));
    assert!(a.n.tomar_efeitos().contains(&Efeito::Bandeja(false)));
}

#[test]
fn falha_ao_impedir_suspensao_desfaz_a_opcao_e_recupera() {
    let mut a = App::novo(false);
    let r = ui(&mut a.n, "keep-awake", json!(true)).unwrap();
    assert_eq!(r["keepAwake"], json!(true));
    assert!(a.n.tomar_efeitos().contains(&Efeito::ManterAcordado(true)));
    a.n.manter_acordado_resultado(true, Err("o Windows recusou".into()));
    let e = a.n.estado();
    assert_eq!(e["keepAwake"], json!(false), "não pode dizer que está ligado se o Windows recusou");
    assert_eq!(a.pasta.salvo()["keepAwake"], json!(false));
    let texto = log(&mut a.n);
    assert!(texto.contains("Não foi possível impedir a suspensão do Windows (o Windows recusou)"), "{texto}");
    // Tentar de novo e conseguir.
    ui(&mut a.n, "keep-awake", json!(true)).unwrap();
    a.n.tomar_efeitos();
    a.n.manter_acordado_resultado(true, Ok(()));
    assert_eq!(a.n.estado()["keepAwake"], json!(true));
    // Falha ao soltar: a tela mostra ligado, que é o estado real; a escolha continua gravada, e o app insiste até o Windows soltar.
    ui(&mut a.n, "keep-awake", json!(false)).unwrap();
    a.n.tomar_efeitos();
    a.n.manter_acordado_resultado(false, Err("recusou soltar".into()));
    assert_eq!(a.n.estado()["keepAwake"], json!(true));
    assert_eq!(a.pasta.salvo()["keepAwake"], json!(false));
    let pediu = |a: &mut App| a.n.tomar_efeitos().contains(&Efeito::ManterAcordado(false));
    a.n.bater();
    assert!(!pediu(&mut a), "não a cada batida");
    for _ in 0..2 {
        a.mundo.mono.fetch_add(5_000, Ordering::SeqCst);
        a.n.bater();
        assert!(pediu(&mut a));
        a.n.manter_acordado_resultado(false, Err("recusou soltar".into()));
    }
    // Ligar de novo no meio: o app para de pedir para soltar.
    ui(&mut a.n, "keep-awake", json!(true)).unwrap();
    a.n.tomar_efeitos();
    a.n.manter_acordado_resultado(true, Ok(()));
    a.mundo.mono.fetch_add(5_000, Ordering::SeqCst);
    a.n.bater();
    assert!(!pediu(&mut a));
    assert_eq!(a.n.estado()["keepAwake"], json!(true));
    assert_eq!(log(&mut a.n).matches("Não foi possível soltar").count(), 1, "o registro recebe só a primeira recusa");
}

#[test]
fn falha_na_abertura_ao_manter_acordado_nao_mente_o_estado() {
    let mut a = App::com(json!({ "setupDone": true, "keepAwake": true }), false, false);
    assert!(a.abertura.contains(&Efeito::ManterAcordado(true)));
    assert_eq!(a.n.estado()["keepAwake"], json!(true));
    a.n.manter_acordado_resultado(true, Err("recusado".into()));
    assert_eq!(a.n.estado()["keepAwake"], json!(false));
    assert_eq!(a.pasta.salvo()["keepAwake"], json!(false));
}

#[test]
fn falha_ao_criar_a_bandeja_desliga_a_opcao_e_recupera() {
    let mut a = App::novo(false);
    let r = ui(&mut a.n, "tray-mode", json!(true)).unwrap();
    assert_eq!(r["trayMode"], json!(true));
    assert!(a.n.tomar_efeitos().contains(&Efeito::Bandeja(true)));
    a.n.bandeja_resultado(true, Err("sem ícone".into()));
    let e = a.n.estado();
    assert_eq!(e["trayMode"], json!(false), "sem ícone, o X fecha de verdade: a opção não pode ficar ligada");
    assert_eq!(a.pasta.salvo()["trayMode"], json!(false));
    let texto = log(&mut a.n);
    assert!(texto.contains("Não foi possível criar o ícone da bandeja (sem ícone)"), "{texto}");
    // Tentar de novo e conseguir.
    ui(&mut a.n, "tray-mode", json!(true)).unwrap();
    a.n.tomar_efeitos();
    a.n.bandeja_resultado(true, Ok(()));
    assert_eq!(a.n.estado()["trayMode"], json!(true));
    // Desligar segue normal.
    ui(&mut a.n, "tray-mode", json!(false)).unwrap();
    a.n.tomar_efeitos();
    a.n.bandeja_resultado(false, Ok(()));
    assert_eq!(a.n.estado()["trayMode"], json!(false));
}

#[test]
fn falha_na_abertura_da_bandeja_desliga_a_opcao() {
    let mut a = App::com(json!({ "setupDone": true, "trayMode": true }), false, false);
    assert!(a.abertura.contains(&Efeito::Bandeja(true)));
    assert_eq!(a.n.estado()["trayMode"], json!(true));
    a.n.bandeja_resultado(true, Err("sem ícone".into()));
    assert_eq!(a.n.estado()["trayMode"], json!(false));
    assert_eq!(a.pasta.salvo()["trayMode"], json!(false));
    let texto = log(&mut a.n);
    assert!(texto.contains("Não foi possível criar o ícone da bandeja (sem ícone)"), "{texto}");
}

#[test]
fn falha_ao_esconder_a_janela_nao_muda_a_visibilidade() {
    let mut a = App::novo(false);
    ui(&mut a.n, "hidden-economy", json!(true)).unwrap();
    a.n.tomar_efeitos();
    assert!(!a.n.jogos_escondidos(), "janela à vista");
    a.n.janela_nao_escondeu("recusado");
    assert!(!a.n.jogos_escondidos(), "a janela continua à vista: os jogos não podem sumir");
    let texto = log(&mut a.n);
    assert!(texto.contains("Não foi possível esconder a janela na bandeja (recusado)"), "{texto}");
}

#[test]
fn economia_grava_e_desfaz_a_mudanca_ao_sair() {
    let mut a = App::novo(false);
    recusa(&mut a.n, "economy", &[json!(null), json!(1), json!("true"), json!({})]);
    let r = ui(&mut a.n, "economy", json!(true)).unwrap();
    assert_eq!((&r["economy"], &a.pasta.salvo()["economy"]), (&json!(true), &json!(true)));
    let e = a.n.tomar_efeitos();
    assert!(e.contains(&Efeito::Organizar) && e.contains(&Efeito::Publicar));
    let texto = log(&mut a.n);
    assert!(texto.contains("Modo econômico: a mudança vale ao reabrir o programa nesta versão."), "{texto}");
    let r = ui(&mut a.n, "economy", json!(false)).unwrap();
    assert_eq!((&r["economy"], &a.pasta.salvo()["economy"]), (&json!(false), &json!(false)));
}

#[test]
fn ocultar_jogos_vale_so_com_a_janela_fora_de_vista() {
    let mut a = App::novo(false);
    recusa(&mut a.n, "hidden-economy", &[json!(null), json!(1), json!("true"), json!({})]);
    assert!(a.n.comando(Tela::Trilho, "hidden-economy", Some(&json!(true))).is_err(), "só a tela principal pede");
    let r = ui(&mut a.n, "hidden-economy", json!(true)).unwrap();
    assert_eq!((&r["hiddenEconomy"], &a.pasta.salvo()["hiddenEconomy"]), (&json!(true), &json!(true)));
    assert!(a.n.tomar_efeitos().contains(&Efeito::Organizar));
    assert!(!a.n.jogos_escondidos(), "à vista, os jogos continuam");
    assert!(a.n.janela_visivel(false));
    assert!(a.n.jogos_escondidos(), "minimizada ou escondida, os jogos somem");
    assert!(a.n.janela_visivel(true));
    assert!(!a.n.jogos_escondidos());
    let r = ui(&mut a.n, "hidden-economy", json!(false)).unwrap();
    assert_eq!((&r["hiddenEconomy"], &a.pasta.salvo()["hiddenEconomy"]), (&json!(false), &json!(false)));
    a.n.janela_visivel(false);
    assert!(!a.n.jogos_escondidos(), "desligada, não esconde");
    a.n.janela_visivel(true);
}

/// Política ÚNICA de ocultação fora da vista: a bandeja oculta o desenho SEMPRE (é a escolha de rodar
/// escondido), e minimizar só esconde com "Ocultar jogos" ligado. Restaurar volta ao estado da opção.
/// A janela não pode decidir isso sozinha: quem manda é o núcleo, com o motivo da ocultação.
#[test]
fn bandeja_esconde_o_desenho_sem_ocultar_jogos_e_minimizar_respeita_a_escolha() {
    let mut a = App::novo(false);
    // Desligada: minimizada não esconde (a escolha da pessoa manda).
    a.n.janela_visivel(false);
    assert!(a.n.mostrar_jogos(), "minimizada sem a opção: mostrar");
    // Bandeja: esconde mesmo sem a opção.
    a.n.ocultado_pela_bandeja(true);
    assert!(!a.n.mostrar_jogos(), "bandeja esconde o desenho mesmo sem a opção");
    // De volta à vista: mostra e limpa o motivo da bandeja.
    a.n.janela_visivel(true);
    assert!(a.n.mostrar_jogos(), "à vista: mostrar");
    // Ligada: minimizada também esconde; restauração volta.
    ui(&mut a.n, "hidden-economy", json!(true)).unwrap();
    a.n.janela_visivel(false);
    assert!(!a.n.mostrar_jogos(), "minimizada com a opção: esconder");
    a.n.janela_visivel(true);
    assert!(a.n.mostrar_jogos(), "restaurada: mostrar");
    // E a bandeja deixa de valer de volta: sem ela e sem a opção, minimizada não esconde.
    ui(&mut a.n, "hidden-economy", json!(false)).unwrap();
    a.n.ocultado_pela_bandeja(false);
    a.n.janela_visivel(false);
    assert!(a.n.mostrar_jogos(), "sem bandeja e sem opção, minimizada: mostrar");
}

#[test]
fn inicio_com_windows_desligado_por_padrao_e_sincronizado_na_abertura() {
    // App instalado: abrir com a opção desligada tira uma entrada antiga, como o autostart.apply(false).
    let a = App::novo(true);
    assert_eq!(a.chamadas(), [false]);
    let e = a.n.estado();
    assert_eq!((&e["startWithWindows"], &e["startWithWindowsSupported"]), (&json!(false), &json!(true)));
    // Sem suporte (desenvolvimento ou conferência), não toca no registro.
    let b = App::novo(false);
    assert!(b.chamadas().is_empty());
    assert_eq!(b.n.estado()["startWithWindowsSupported"], json!(false));
}

#[test]
fn inicio_com_windows_liga_desliga_e_recusa_sem_suporte() {
    let mut a = App::novo(true);
    a.limpar_chamadas();
    recusa(&mut a.n, "start-with-windows", &[json!(null), json!(1), json!("true"), json!({})]);
    let r = ui(&mut a.n, "start-with-windows", json!(true)).unwrap();
    assert_eq!((&r["startWithWindows"], &a.pasta.salvo()["startWithWindows"]), (&json!(true), &json!(true)));
    assert_eq!(a.chamadas(), [true]);
    let r = ui(&mut a.n, "start-with-windows", json!(false)).unwrap();
    assert_eq!((&r["startWithWindows"], &a.pasta.salvo()["startWithWindows"]), (&json!(false), &json!(false)));
    assert_eq!(a.chamadas(), [true, false]);

    let mut b = App::novo(false);
    let antes = b.n.estado();
    assert_eq!(ui(&mut b.n, "start-with-windows", json!(true)).unwrap_err(), "Disponível só no app instalado no Windows");
    assert_eq!((b.n.estado(), b.chamadas(), b.n.tomar_efeitos()), (antes, Vec::new(), Vec::new()));
}

#[test]
fn inicio_com_windows_falha_desfaz_a_mudanca_e_avisa_no_registro() {
    let mut a = App::novo(true);
    a.limpar_chamadas();
    a.falhar(true);
    let antes = a.n.estado();
    assert_eq!(ui(&mut a.n, "start-with-windows", json!(true)).unwrap_err(), "acesso negado");
    assert_eq!(a.chamadas(), [true, false], "tenta voltar ao valor anterior");
    assert_eq!(a.n.estado(), antes);
    assert_ne!(a.pasta.salvo()["startWithWindows"], json!(true), "não ficou ligado no arquivo");
    let texto = log(&mut a.n);
    assert!(texto.contains("Falha ao restaurar início com o Windows: acesso negado"), "{texto}");
}

#[test]
fn inicio_com_windows_falha_ao_salvar_desfaz_o_registro() {
    let mut a = App::novo(true);
    a.limpar_chamadas();
    // O destino vira uma pasta com conteúdo: o temporário é escrito, mas a troca falha.
    std::fs::remove_file(a.pasta.arquivo()).unwrap();
    std::fs::create_dir(a.pasta.arquivo()).unwrap();
    std::fs::write(a.pasta.arquivo().join("x"), "").unwrap();
    let antes = a.n.estado();
    let erro = ui(&mut a.n, "start-with-windows", json!(true)).unwrap_err();
    assert!(erro.starts_with("Não foi possível salvar"), "{erro}");
    assert_eq!(a.chamadas(), [true, false]);
    assert_eq!(a.n.estado(), antes);
    assert!(a.n.tomar_efeitos().is_empty(), "nada fica ligado se não gravou");
}

#[test]
fn inicio_com_windows_ligado_no_arquivo_e_aplicado_ao_abrir() {
    let a = App::com(json!({ "setupDone": true, "startWithWindows": true }), true, false);
    assert_eq!(a.chamadas(), [true]);
    assert_eq!(a.n.estado()["startWithWindows"], json!(true));
    // Se o Windows recusar, o app abre igual, registra e mantém a preferência.
    let b = App::com(json!({ "setupDone": true, "startWithWindows": true }), true, true);
    assert_eq!(b.chamadas(), [true]);
    assert_eq!(b.n.estado()["startWithWindows"], json!(true));
    let mut b = b;
    let texto = log(&mut b.n);
    assert!(texto.contains("Falha ao sincronizar início com o Windows: acesso negado"), "{texto}");
    drop(a);
}

// ---- Achados da revisão de 26/12: M1 (preferências ilegíveis), M2 (menu da bandeja) e B1 (falhas do Windows).

#[test]
fn preferencias_ilegiveis_nao_mexem_no_inicio_com_windows() {
    // App instalado e um registro que já dizia "ligado", mas o arquivo de preferências não pode ser lido.
    let pasta = Pasta::nova();
    std::fs::write(pasta.arquivo(), "{quebrado").unwrap();
    let mundo = TesteMundo {
        mono: Arc::new(AtomicU64::new(0)),
        inicio_suportado: true,
        chamadas_inicio: Arc::default(),
        falhar_inicio: Arc::new(AtomicBool::new(false)),
        sorteios: Arc::default(),
    };
    let mut n = Nucleo::abrir(&pasta.0, "0.1.0", Box::new(mundo.clone()));
    assert!(n.preferencias_suspensas());
    assert!(mundo.chamadas_inicio.lock().unwrap().is_empty(), "sem decisão válida, o registro não é tocado");
    assert_eq!(n.estado()["startWithWindows"], json!(false));
    // A pessoa clica em Cancelar e depois marca ou desmarca a opção: nada pode ser gravado, então o registro nem é tocado.
    // Antes, a volta usava o "desligado" dos padrões e apagava um início que podia estar ligado.
    for ligar in [true, false] {
        let erro = ui(&mut n, "start-with-windows", json!(ligar)).unwrap_err();
        assert!(erro.contains("gravações automáticas estão suspensas"), "{erro}");
        assert!(mundo.chamadas_inicio.lock().unwrap().is_empty(), "{:?}", mundo.chamadas_inicio.lock().unwrap());
        assert_eq!(n.estado()["startWithWindows"], json!(false));
    }
    assert_eq!(std::fs::read_to_string(pasta.arquivo()).unwrap(), "{quebrado");
    // Aceitar começar com os padrões: agora sim a decisão é válida e o valor antigo sai.
    n.recriar_preferencias().unwrap();
    assert_eq!(mundo.chamadas_inicio.lock().unwrap().as_slice(), [false]);
    assert_eq!(n.estado()["startWithWindows"], json!(false));
    assert_eq!(n.estado()["memory"]["enabled"], json!(false), "a recarga por memória ainda não existe");
    // Junção: o nome do perfil segue os valores que agem (aqui, o Equilibrado de fábrica); a memória não entra.
    assert_eq!(n.estado()["profile"], json!("Equilibrado"));
}

#[test]
fn bandeja_registra_o_menu_uma_vez_so() {
    let app = include_str!("../../../app/src/app.rs");
    let criar = app.split_once("fn criar_bandeja").expect("criar_bandeja").1.split_once("/// Manda o estado para cada tela").expect("fim de criar_bandeja").0;
    assert!(!criar.contains("on_menu_event"), "recriar a bandeja não pode registrar outro ouvinte global de menu");
    assert_eq!(app.matches("app.on_menu_event(").count(), 1, "o menu da bandeja tem um ouvinte global registrado uma vez");
    assert_eq!(app.matches(".on_menu_event(").count(), 1, "nenhum outro ouvinte de menu");
}

#[test]
fn app_confere_os_retornos_do_windows() {
    let sistema = include_str!("../../../app/src/sistema.rs");
    let app = include_str!("../../../app/src/app.rs");
    assert!(sistema.contains("pub fn manter_acordado(ligado: bool) -> Result<(), String>"), "SetThreadExecutionState precisa devolver o resultado");
    assert!(!sistema.contains("let _ = SetThreadExecutionState"), "o retorno de SetThreadExecutionState não pode ser ignorado");
    assert!(app.contains("manter_acordado_resultado"), "falha ao impedir a suspensão precisa voltar ao núcleo");
    assert!(app.contains("bandeja_resultado"), "falha ao criar a bandeja precisa voltar ao núcleo");
    let marcador = "\"Fechar = esconder na bandeja\"";
    let i = app.find(marcador).expect("trecho de fechar na bandeja");
    let trecho = &app[i..(i + 700).min(app.len())];
    assert!(!trecho.contains("let _ = ctx.janela.hide()"), "não pode avisar invisibilidade quando hide falhar");
    assert!(trecho.contains("JanelaNaoEscondeu"), "a falha ao esconder precisa ser informada");
    assert!(app.contains("janela_nao_escondeu"), "a falha ao esconder vira registro no núcleo");
}

// ---- Achados da segunda revisão de 26/12: M3 (a resposta contradizia o núcleo), B1 (esconder a janela) e a tela.

/// O que `atender` de `app.rs` faz com um pedido: o núcleo decide, a janela aplica e só então a tela recebe a resposta.
fn como_o_app(a: &mut App, nome: &str, valor: Value, recusa: Option<&str>) -> Result<Value, String> {
    let r = ui(&mut a.n, nome, valor);
    for e in a.n.tomar_efeitos() {
        let resultado = recusa.map_or(Ok(()), |m| Err(m.to_string()));
        match e {
            Efeito::ManterAcordado(ligado) => a.n.manter_acordado_resultado(ligado, resultado),
            Efeito::Bandeja(ligada) => a.n.bandeja_resultado(ligada, resultado),
            Efeito::Recarregar { conta, .. } if recusa.is_some() => a.n.recarga_falhou(conta, recusa.unwrap()),
            _ => {}
        }
    }
    a.n.resposta_depois_dos_efeitos(r)
}

#[test]
fn a_tela_recebe_o_motivo_quando_o_windows_recusa_a_opcao() {
    for (nome, campo, motivo) in [
        ("tray-mode", "trayMode", "Não foi possível criar o ícone da bandeja (sem ícone)."),
        ("keep-awake", "keepAwake", "Não foi possível impedir a suspensão do Windows (sem ícone)."),
    ] {
        let mut a = App::novo(false);
        let erro = como_o_app(&mut a, nome, json!(true), Some("sem ícone")).expect_err("a tela recebeu sucesso com a opção recusada");
        assert!(erro.starts_with(motivo), "{erro}");
        // Com o erro, a tela pede o estado e desmarca a caixa. Esse pedido não repete a recusa.
        assert_eq!(como_o_app(&mut a, "state", json!(null), None).unwrap()[campo], json!(false), "{nome}");
        assert_eq!(como_o_app(&mut a, nome, json!(true), None).unwrap()[campo], json!(true), "{nome}: tentar de novo funciona");
        assert_eq!(como_o_app(&mut a, nome, json!(false), None).unwrap()[campo], json!(false), "{nome}");
    }
    // Soltar o impedimento também pode falhar: a tela sabe que ele continua ligado.
    let mut a = App::novo(false);
    como_o_app(&mut a, "keep-awake", json!(true), None).unwrap();
    assert!(como_o_app(&mut a, "keep-awake", json!(false), Some("recusou")).unwrap_err().contains("O app continua tentando"));
    assert_eq!(a.n.estado()["keepAwake"], json!(true));
}

/// O perfil é desfeito, mas o Windows recusa soltar a suspensão: o app insiste sozinho, e no fim tudo volta ao que era.
#[test]
fn desfazer_perfil_com_recusa_de_energia_acaba_liberando_a_suspensao() {
    let mut a = App::novo(false);
    como_o_app(&mut a, "profile-apply", json!("Noite"), None).unwrap();
    let r = a.n.comando(Tela::Principal, "profile-undo", None);
    assert!(a.n.tomar_efeitos().contains(&Efeito::ManterAcordado(false)));
    a.n.manter_acordado_resultado(false, Err("recusou".into()));
    assert!(a.n.resposta_depois_dos_efeitos(r).unwrap_err().contains("O app continua tentando"));
    let e = a.n.estado();
    assert_eq!((&e["keepAwake"], &e["profile"], &e["lightMode"], &e["economy"]), (&json!(true), &Value::Null, &json!(false), &json!(false)), "a tela não diz que soltou");
    assert_eq!(a.pasta.salvo()["keepAwake"], json!(false), "e ao reabrir a suspensão já está livre");
    a.mundo.mono.fetch_add(5_000, Ordering::SeqCst);
    a.n.bater();
    assert!(a.n.tomar_efeitos().contains(&Efeito::ManterAcordado(false)));
    a.n.manter_acordado_resultado(false, Ok(()));
    assert!(a.n.tomar_efeitos().contains(&Efeito::Publicar));
    let e = a.n.estado();
    assert_eq!((&e["keepAwake"], &e["profile"]), (&json!(false), &json!("Equilibrado")));
    a.mundo.mono.fetch_add(60_000, Ordering::SeqCst);
    a.n.bater();
    assert!(!a.n.tomar_efeitos().contains(&Efeito::ManterAcordado(false)), "solto, não pede mais");
}

#[test]
fn a_resposta_e_o_estado_depois_dos_efeitos() {
    let mut a = App::novo(false);
    let r = como_o_app(&mut a, "refresh", json!({ "id": 0 }), Some("0x1")).unwrap();
    assert_eq!(r["accounts"][0]["status"], json!("Falha ao recarregar."), "e não o \"Recarregando…\" de antes da falha");
    // Respostas que não são o estado e erros passam como estão.
    let registro = a.n.comando(Tela::Principal, "log-read", None);
    assert!(a.n.resposta_depois_dos_efeitos(registro).unwrap().is_string());
    assert_eq!(como_o_app(&mut a, "tray-mode", json!(1), None).unwrap_err(), "Valor inválido");
}

#[test]
fn recusa_do_windows_na_abertura_nao_vira_erro_de_outro_pedido() {
    let mut a = App::com(json!({ "setupDone": true, "trayMode": true }), false, false);
    a.n.bandeja_resultado(true, Err("sem ícone".into()));
    assert_eq!(como_o_app(&mut a, "economy", json!(true), None).unwrap()["trayMode"], json!(false));
}

/// O núcleo não vê a janela: aqui o fonte do app é conferido, como nos testes acima.
#[test]
fn o_app_responde_depois_dos_efeitos_e_confere_a_janela_escondida() {
    let app = include_str!("../../../app/src/app.rs");
    let atender = app.split_once("Pedido::Comando { tela, nome, valor, resposta, .. } =>").expect("atender").1.split_once("Pedido::Escolheu").expect("fim").0;
    let (aplicar, resposta) = (atender.rfind("self.aplicar();").unwrap(), atender.find("resposta_depois_dos_efeitos(r)").expect("resposta de antes dos efeitos"));
    assert!(aplicar < resposta);
    // `hide` só põe o pedido na fila do Windows: quem diz que a janela saiu de vista é uma leitura feita depois.
    let fechar = app.split_once("\"Fechar = esconder na bandeja\"").expect("fechar na bandeja").1.split_once("std::thread::spawn").unwrap().0;
    assert!(fechar.contains("Pedido::ConferirEscondida") && !fechar.contains("Visibilidade(false)"), "{fechar}");
    assert!(app.contains("matches!(self.janela.is_visible(), Ok(false))"));
}

/// As opções prontas ficam livres em Ajustes > Desempenho; a recarga por memória fica parada, com o aviso no painel.
#[test]
fn a_tela_libera_as_opcoes_prontas_e_diz_que_a_recarga_por_memoria_nao_existe() {
    let painel = include_str!("../../../app/ponte.js").split_once("'performance': [").expect("painel").1.split_once("'log-panel'").unwrap().0;
    for id in ["#economy", "#hidden-economy", "#keep-awake", "#tray-mode", "#start-with-windows"] {
        assert!(!painel.contains(id), "{id} continua parado na tela");
    }
    assert!(painel.contains("'#memory-enabled < .card'"));
    assert!(painel.contains("Liberar memória recarregando a conta") && painel.contains("ainda não"), "{painel}");
}
