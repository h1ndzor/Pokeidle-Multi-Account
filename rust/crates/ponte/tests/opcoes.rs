//! Os seis pedidos de opções do app (etapa 4, primeira fatia): o mesmo que `src/main.js` faz.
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
        n.tomar_efeitos();
        App { n, pasta, mundo }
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
    assert_eq!(e["memory"], json!({ "enabled": true, "limitMb": 500, "hours": 0 }));
    assert_eq!(e["profile"], json!("Equilibrado"));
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
}

#[test]
fn opcoes_de_memoria_validam_listas_e_gravam_so_os_tres_campos() {
    let mut a = App::novo(false);
    let ruins = [
        json!(null),
        json!(true),
        json!({}),
        json!({ "enabled": true, "limitMb": 450, "hours": 0 }),
        json!({ "enabled": true, "limitMb": 500, "hours": 3 }),
        json!({ "enabled": "true", "limitMb": 500, "hours": 0 }),
        json!({ "enabled": true, "limitMb": "500", "hours": 0 }),
        json!({ "enabled": true, "limitMb": 500, "hours": "1" }),
        json!({ "enabled": true, "limitMb": 500 }),
        json!({ "enabled": true, "hours": 1 }),
        json!([]),
    ];
    recusa(&mut a.n, "memory-options", &ruins);
    let r = ui(&mut a.n, "memory-options", json!({ "enabled": false, "limitMb": 800, "hours": 4, "extra": "não fica" })).unwrap();
    assert_eq!(r["memory"], json!({ "enabled": false, "limitMb": 800, "hours": 4 }));
    assert_eq!(a.pasta.salvo()["memory"], json!({ "enabled": false, "limitMb": 800, "hours": 4 }));
    let r = ui(&mut a.n, "memory-options", json!({ "enabled": true, "limitMb": 1000.0, "hours": 24.0 })).unwrap();
    assert_eq!(r["memory"], json!({ "enabled": true, "limitMb": 1000, "hours": 24 }));
    let r = ui(&mut a.n, "memory-options", json!({ "enabled": true, "limitMb": 400, "hours": 0.5 })).unwrap();
    assert_eq!(r["memory"], json!({ "enabled": true, "limitMb": 400, "hours": 0.5 }));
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
