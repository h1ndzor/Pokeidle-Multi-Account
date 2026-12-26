//! Recarga automática por memória (`checkMemory` de `src/monitor.js`): opções de memória e o que elas fazem.
use ponte::nucleo::{Efeito, Mundo, Nucleo};
use ponte::telas::Tela;
use ponte::uso::{Processo, Processos, Tempo};
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};
use std::sync::Arc;

const INICIO: u64 = 1_766_600_000_000;
static PASTAS: AtomicU32 = AtomicU32::new(0);

#[derive(Clone)]
struct Relogio(Arc<AtomicU64>);
impl Mundo for Relogio {
    fn agora(&self) -> f64 {
        INICIO as f64 + self.mono()
    }
    fn mono(&self) -> f64 {
        self.0.load(Ordering::SeqCst) as f64
    }
    fn fuso(&self) -> i32 {
        -180
    }
    fn sorteio(&mut self, n: usize) -> String {
        "0".repeat(n * 2)
    }
}

struct App {
    n: Nucleo,
    mono: Arc<AtomicU64>,
    pasta: PathBuf,
}
impl Drop for App {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.pasta);
    }
}
impl App {
    fn novo() -> App {
        let pasta = std::env::temp_dir().join(format!("ponte-memoria-{}-{}", std::process::id(), PASTAS.fetch_add(1, Ordering::SeqCst)));
        std::fs::create_dir_all(&pasta).unwrap();
        // Só a conta 1: as consultas e as medidas do teste falam só dela.
        std::fs::write(pasta.join("preferences.json"), json!({ "setupDone": true, "enabled": [true, false, false, false] }).to_string()).unwrap();
        let mono = Arc::new(AtomicU64::new(0));
        let mut n = Nucleo::abrir(&pasta, "0.1.0", Box::new(Relogio(mono.clone())));
        n.janela_medida(1360.0, 900.0);
        for i in 0..4 {
            n.leitura_ligada(i, Ok(()));
            n.conta_pronta(i);
            n.pagina_abriu(i, 200);
        }
        n.tomar_efeitos();
        App { n, mono, pasta }
    }
    fn avancar(&mut self, ms: u64) {
        self.mono.fetch_add(ms, Ordering::SeqCst);
    }
    fn conectar(&mut self, estado: Value) {
        let criado = json!({ "requestId": "a", "url": "wss://pokeidle.io/ws" }).to_string();
        self.n.rede(0, "Network.webSocketCreated", &criado);
        let quadro = json!({ "requestId": "a", "response": { "opcode": 1, "payloadData": json!({ "t": "welcome", "estado": estado }).to_string() } }).to_string();
        self.n.rede(0, "Network.webSocketFrameReceived", &quadro);
        self.n.tomar_efeitos();
    }
    fn pagina() -> Value {
        json!({ "inGame": true, "taken": false, "alert": null, "vote": false, "nick": "Ana", "session": { "ms": 3_600_000, "xpTreinador": 1_234_567, "gold": 5000, "abates": 10 }, "purchases": [] })
    }
    fn sonda(&mut self) {
        self.n.comando(Tela::Trilho, "open-section", Some(&json!("summary"))).unwrap();
        let texto = App::pagina().to_string();
        let fichas: Vec<(usize, u64)> = self.n.tomar_efeitos().into_iter().filter_map(|e| if let Efeito::Consultar { conta, ficha } = e { Some((conta, ficha)) } else { None }).collect();
        for (conta, ficha) in fichas {
            if conta == 0 {
                self.n.consulta(conta, ficha, Some(&texto));
            }
        }
        self.n.comando(Tela::Trilho, "close-panels", None).unwrap();
        self.n.tomar_efeitos();
    }
    /// Conta 1 com o jogo conectado e a página segura para recarregar.
    fn pronto_para_recarregar() -> App {
        let mut a = App::novo();
        a.conectar(json!({ "nick": "Ana", "huntSlug": "rota-1" }));
        a.sonda();
        a
    }
    fn medir(&mut self, memoria_mb: u64) {
        let pid = 700u32;
        let p = Processo { pid, tempo: Some(Tempo { criado: 1, cpu_ms: 0.0 }), memoria: Some(memoria_mb << 20) };
        self.n.medida(Ok(Processos { todos: vec![p], contas: [Some(pid), None, None, None] }), 4);
    }
    fn recargas(&mut self) -> usize {
        self.n.tomar_efeitos().iter().filter(|e| matches!(e, Efeito::Recarregar { .. })).count()
    }
}

fn base_baixa(a: &mut App) {
    // A memória "de base" é a de 5 min depois de a página abrir.
    a.avancar(5 * 60_000);
    a.medir(300);
    assert_eq!(a.recargas(), 0);
}

#[test]
fn memoria_alta_recarrega_uma_conta_e_avisa() {
    let mut a = App::pronto_para_recarregar();
    base_baixa(&mut a);
    a.avancar(16 * 60_000);
    a.medir(600);
    let efeitos = a.n.tomar_efeitos();
    assert!(efeitos.contains(&Efeito::Recarregar { conta: 0, sem_cache: false }), "{efeitos:?}");
    let e = a.n.estado();
    assert_eq!(e["accounts"][0]["status"], json!("Recarregando…"));
    assert_eq!(e["accounts"][0]["linkStatus"], json!("Recarregada para liberar memória (600 MB)."));
    let recente = &e["game"]["recent"][0];
    assert_eq!((&recente["type"], &recente["account"]), (&json!("memoria"), &json!(0)));
    assert!(recente["text"].as_str().unwrap().contains("Recarregada para liberar memória (600 MB)."));
}

#[test]
fn nao_recarrega_antes_de_20_minutos_aberta() {
    let mut a = App::pronto_para_recarregar();
    base_baixa(&mut a);
    a.avancar(14 * 60_000); // 19 min no total
    a.medir(900);
    assert_eq!(a.recargas(), 0);
}

#[test]
fn limite_acima_do_comeco_vale_60_por_cento_do_que_a_conta_ja_usava() {
    let mut a = App::pronto_para_recarregar();
    a.avancar(5 * 60_000);
    a.medir(700); // base de 700 MB -> limite 1120 MB
    assert_eq!(a.recargas(), 0);
    a.avancar(16 * 60_000);
    a.medir(1000); // abaixo de 1120
    assert_eq!(a.recargas(), 0);
    a.medir(1200); // acima de 1120
    assert_eq!(a.recargas(), 1);
}

#[test]
fn tempo_escolhido_recarrega_mesmo_com_pouca_memoria() {
    let mut a = App::novo();
    a.n.comando(Tela::Principal, "memory-options", Some(&json!({ "enabled": true, "limitMb": 500, "hours": 0.5 }))).unwrap();
    a.n.tomar_efeitos();
    a.conectar(json!({ "nick": "Ana", "huntSlug": "rota-1" }));
    a.sonda();
    base_baixa(&mut a);
    a.avancar(26 * 60_000); // 31 min no total
    a.medir(100);
    let efeitos = a.n.tomar_efeitos();
    assert!(efeitos.contains(&Efeito::Recarregar { conta: 0, sem_cache: false }), "{efeitos:?}");
    assert_eq!(a.n.estado()["accounts"][0]["linkStatus"], json!("Recarregada após 30 min aberta, para liberar memória."));
}

#[test]
fn tempo_escolhido_de_horas_usa_horas_no_texto() {
    let mut a = App::novo();
    a.n.comando(Tela::Principal, "memory-options", Some(&json!({ "enabled": true, "limitMb": 500, "hours": 1 }))).unwrap();
    a.n.tomar_efeitos();
    a.conectar(json!({ "nick": "Ana", "huntSlug": "rota-1" }));
    a.sonda();
    base_baixa(&mut a);
    a.avancar(56 * 60_000); // 61 min no total
    a.medir(100);
    let efeitos = a.n.tomar_efeitos();
    assert!(efeitos.contains(&Efeito::Recarregar { conta: 0, sem_cache: false }), "{efeitos:?}");
    assert_eq!(a.n.estado()["accounts"][0]["linkStatus"], json!("Recarregada após 1 h aberta, para liberar memória."));
}

#[test]
fn entre_duas_recargas_espera_tres_minutos() {
    let mut a = App::pronto_para_recarregar();
    base_baixa(&mut a);
    a.avancar(16 * 60_000);
    a.medir(600);
    assert_eq!(a.recargas(), 1);
    a.avancar(60_000);
    a.medir(700);
    assert_eq!(a.recargas(), 0);
    a.avancar(121_000);
    a.medir(700);
    assert_eq!(a.recargas(), 1);
}

#[test]
fn conta_ampliada_espera_sair_do_foco() {
    let mut a = App::pronto_para_recarregar();
    base_baixa(&mut a);
    a.n.comando(Tela::Principal, "focus", Some(&json!({ "id": 0 }))).unwrap();
    a.n.tomar_efeitos();
    a.avancar(16 * 60_000);
    a.medir(600);
    assert_eq!(a.recargas(), 0, "a conta ampliada não é recarregada");
    a.n.comando(Tela::Principal, "focus", Some(&json!({ "id": 0 }))).unwrap();
    a.n.tomar_efeitos();
    a.medir(600);
    assert_eq!(a.recargas(), 1);
}

#[test]
fn pagina_fora_da_hunt_nao_e_recarregada() {
    let mut a = App::novo();
    a.conectar(json!({ "nick": "Ana", "huntSlug": "rota-1", "torre": { "andar": 3 } }));
    a.sonda();
    base_baixa(&mut a);
    a.avancar(16 * 60_000);
    a.medir(900);
    assert_eq!(a.recargas(), 0, "na Torre não recarrega");
}

#[test]
fn sem_leitura_do_jogo_nao_recarrega() {
    let mut a = App::novo();
    base_baixa(&mut a);
    a.avancar(16 * 60_000);
    a.medir(900);
    assert_eq!(a.recargas(), 0);
}

#[test]
fn desligadas_as_opcoes_de_memoria_nao_recarregam() {
    let mut a = App::pronto_para_recarregar();
    a.n.comando(Tela::Principal, "memory-options", Some(&json!({ "enabled": false, "limitMb": 500, "hours": 0 }))).unwrap();
    a.n.tomar_efeitos();
    base_baixa(&mut a);
    a.avancar(16 * 60_000);
    a.medir(900);
    assert_eq!(a.recargas(), 0);
}

#[test]
fn janela_escondida_continua_lendo_a_memoria_a_cada_minuto() {
    let mut a = App::pronto_para_recarregar();
    a.n.janela_visivel(false);
    a.n.tomar_efeitos();
    a.n.bater();
    assert!(a.n.tomar_efeitos().iter().any(|e| *e == Efeito::Medir), "a primeira leitura sai na hora");
    a.avancar(30_000);
    a.n.bater();
    assert!(!a.n.tomar_efeitos().iter().any(|e| *e == Efeito::Medir), "30 s depois ainda não");
    a.avancar(30_000);
    a.n.bater();
    assert!(a.n.tomar_efeitos().iter().any(|e| *e == Efeito::Medir), "60 s depois mede de novo");
}

#[test]
fn janela_escondida_recarrega_por_memoria_sem_mostrar_o_rodape() {
    let mut a = App::pronto_para_recarregar();
    base_baixa(&mut a);
    a.n.janela_visivel(false);
    a.n.tomar_efeitos();
    a.avancar(16 * 60_000);
    a.medir(600);
    let efeitos = a.n.tomar_efeitos();
    assert!(efeitos.contains(&Efeito::Recarregar { conta: 0, sem_cache: false }), "{efeitos:?}");
    assert!(a.n.estado()["usage"].is_null(), "a janela escondida não ganha números no rodapé");
}

#[test]
fn sem_a_recarga_por_memoria_a_janela_escondida_nao_mede() {
    let mut a = App::pronto_para_recarregar();
    a.n.comando(Tela::Principal, "memory-options", Some(&json!({ "enabled": false, "limitMb": 500, "hours": 0 }))).unwrap();
    a.n.janela_visivel(false);
    a.n.tomar_efeitos();
    a.n.bater();
    let e = a.n.tomar_efeitos();
    assert!(!e.iter().any(|x| *x == Efeito::Medir), "{e:?}");
}
