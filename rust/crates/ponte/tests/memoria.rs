//! A recarga automática por memória (`checkMemory` de `src/monitor.js`) ainda não existe no app em Rust: nenhuma leitura,
//! medida, conexão ou arquivo de preferências pode recarregar uma conta sozinho nem anunciar que recarregou.
use ponte::catalogo::NAO_DISPONIVEL;
use ponte::nucleo::{Efeito, Mundo, Nucleo};
use ponte::telas::Tela;
use ponte::uso::{Processo, Processos, Tempo};
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};
use std::sync::Arc;

const INICIO: u64 = 1_766_600_000_000;
const MINUTO: u64 = 60_000;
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
    /// Só a conta 1 aberta, com o arquivo dizendo que a recarga está ligada: o pior caso.
    fn novo() -> App {
        App::com(json!({ "enabled": true, "limitMb": 400, "hours": 0.5 }))
    }
    fn com(memoria: Value) -> App {
        let pasta = std::env::temp_dir().join(format!("ponte-memoria-{}-{}", std::process::id(), PASTAS.fetch_add(1, Ordering::SeqCst)));
        std::fs::create_dir_all(&pasta).unwrap();
        let salvo = json!({ "setupDone": true, "enabled": [true, false, false, false], "memory": memoria });
        std::fs::write(pasta.join("preferences.json"), salvo.to_string()).unwrap();
        let mono = Arc::new(AtomicU64::new(0));
        let mut n = Nucleo::abrir(&pasta, "0.1.0", Box::new(Relogio(mono.clone())));
        n.janela_medida(1360.0, 900.0);
        n.leitura_ligada(0, Ok(()));
        n.conta_pronta(0);
        n.pagina_abriu(0, 200);
        n.tomar_efeitos();
        App { n, mono, pasta }
    }
    fn salvo(&self) -> Value {
        serde_json::from_str(&std::fs::read_to_string(self.pasta.join("preferences.json")).unwrap()).unwrap()
    }
    fn abrir_conexao(&mut self, id: &str) {
        self.n.rede(0, "Network.webSocketCreated", &json!({ "requestId": id, "url": "wss://pokeidle.io/ws" }).to_string());
    }
    fn fechar_conexao(&mut self, id: &str) {
        self.n.rede(0, "Network.webSocketClosed", &json!({ "requestId": id }).to_string());
    }
    fn welcome(&mut self, id: &str) {
        let dados = json!({ "t": "welcome", "estado": { "nick": "Ana", "huntSlug": "rota-1" } }).to_string();
        self.n.rede(0, "Network.webSocketFrameReceived", &json!({ "requestId": id, "response": { "opcode": 1, "payloadData": dados } }).to_string());
    }
    fn sonda(&mut self) {
        self.n.comando(Tela::Trilho, "open-section", Some(&json!("summary"))).unwrap();
        self.responder();
        self.n.comando(Tela::Trilho, "close-panels", None).unwrap();
        self.efeitos();
    }
    /// A página responde às consultas pedidas: jogo aberto e sessão desta conta.
    fn responder(&mut self) {
        let pagina = json!({ "inGame": true, "taken": false, "alert": null, "vote": false, "nick": "Ana", "purchases": [],
            "session": { "ms": 3_600_000, "xpTreinador": 1_234_567, "gold": 5000, "abates": 10 } });
        for e in self.efeitos() {
            if let Efeito::Consultar { conta, ficha, .. } = e {
                self.n.consulta(conta, ficha, Some(&pagina.to_string()));
            }
        }
    }
    fn medir(&mut self, mb: u64) {
        let p = Processo { pid: 700, tempo: Some(Tempo { criado: 1, cpu_ms: 0.0 }), memoria: Some(mb << 20) };
        self.n.medida(Ok((Processos { todos: vec![p], contas: [Some(700), None, None, None] }, Vec::new(), None)), 4);
    }
    /// Os efeitos pendentes; uma recarga entre eles é sempre um erro.
    fn efeitos(&mut self) -> Vec<Efeito> {
        let e = self.n.tomar_efeitos();
        assert!(!e.iter().any(|e| matches!(e, Efeito::Recarregar { .. })), "recarregou sozinho: {e:?}");
        e
    }
    fn passar(&mut self, ms: u64) {
        self.mono.fetch_add(ms, Ordering::SeqCst);
        self.n.bater();
        self.responder();
    }
    /// Nada foi recarregado e nada diz que foi: nem sucesso, nem volta à caça, nem MB liberados.
    fn conferir_silencio(&mut self, caso: &str) {
        self.efeitos();
        let e = self.n.estado();
        assert_eq!(e["accounts"][0]["game"]["reload"], Value::Null, "{caso}");
        assert_eq!((&e["accounts"][0]["status"], &e["accounts"][0]["linkStatus"]), (&json!("Pronta"), &json!("")), "{caso}");
        let atividade = e["game"]["recent"].to_string();
        for texto in ["memória", "liberados", "Recarregada", "Voltou para a hunt", "não voltou"] {
            assert!(!atividade.contains(texto), "{caso}: {atividade}");
        }
    }
}

/// As reproduções dos dois pareceres (A1 e A2) e o caso em que tudo parece certo.
#[test]
fn nada_recarrega_sozinho_por_memoria_nem_anuncia_sucesso() {
    type Passo = fn(&mut App);
    let casos: [(&str, Passo); 7] = [
        ("tudo em ordem", |_| {}),
        ("conexão encerrada", |a| a.fechar_conexao("a")),
        ("conexão nova sem welcome", |a| {
            a.fechar_conexao("a");
            a.abrir_conexao("b");
        }),
        ("conexão nova com welcome", |a| {
            a.fechar_conexao("a");
            a.abrir_conexao("b");
            a.welcome("b");
        }),
        ("documento novo sem jogo novo", |a| {
            a.n.pagina_comecou(0);
            a.n.pagina_abriu(0, 200);
        }),
        ("página caiu e voltou", |a| {
            a.n.pagina_caiu(0);
            a.n.pagina_comecou(0);
            a.n.pagina_abriu(0, 200);
        }),
        ("janela escondida", |a| {
            a.n.janela_visivel(false);
        }),
    ];
    for (caso, mudar) in casos {
        let mut a = App::novo();
        a.abrir_conexao("a");
        a.welcome("a");
        a.sonda();
        a.passar(5 * MINUTO);
        a.sonda();
        a.medir(300);
        a.passar(16 * MINUTO);
        mudar(&mut a);
        a.sonda();
        a.medir(900);
        a.conferir_silencio(caso);
        // Passa do prazo da conferência de volta (3 min) e do tempo escolhido no arquivo (30 min).
        for _ in 0..12 {
            a.passar(181_000);
            a.sonda();
            a.medir(1_500);
        }
        a.conferir_silencio(caso);
    }
}

#[test]
fn o_pedido_da_tela_e_recusado_sem_gravar_nada() {
    let mut a = App::com(json!({ "enabled": false, "limitMb": 800, "hours": 2 }));
    let (antes, arquivo) = (a.n.estado(), a.salvo());
    for enabled in [true, false] {
        let r = a.n.comando(Tela::Principal, "memory-options", Some(&json!({ "enabled": enabled, "limitMb": 500, "hours": 0 })));
        assert_eq!(r, Err(NAO_DISPONIVEL.into()));
    }
    assert_eq!((a.n.estado(), a.salvo(), a.efeitos()), (antes, arquivo, Vec::new()));
}

/// As versões anteriores deste app gravavam "ligada" sem ninguém escolher: isso não pode virar uma recarga no futuro.
#[test]
fn ligada_no_arquivo_abre_desligada_e_guarda_os_limites() {
    for ligada in [json!(true), json!(false), json!(null), json!("true")] {
        let mut a = App::com(json!({ "enabled": ligada, "limitMb": 800, "hours": 2 }));
        let certo = json!({ "enabled": false, "limitMb": 800, "hours": 2 });
        assert_eq!(a.n.estado()["memory"], certo);
        a.n.comando(Tela::Principal, "set-palette", Some(&json!("brasa"))).unwrap();
        assert_eq!(a.salvo()["memory"], certo, "a próxima gravação também guarda desligada");
    }
}

#[test]
fn janela_escondida_nao_mede_nem_guarda_memoria() {
    let mut a = App::novo();
    a.n.janela_visivel(false);
    a.efeitos();
    for _ in 0..3 {
        a.mono.fetch_add(MINUTO, Ordering::SeqCst);
        a.n.bater();
        assert!(!a.efeitos().contains(&Efeito::Medir));
    }
    a.medir(900); // Resposta atrasada.
    assert!(a.n.estado()["usage"].is_null());
}

#[test]
fn a_memoria_e_o_limite_continuam_aparecendo_na_tela() {
    let mut a = App::novo();
    a.abrir_conexao("a");
    a.welcome("a");
    a.sonda();
    a.passar(5 * MINUTO);
    a.medir(700); // A base de 700 MB leva o limite a 60% acima dela.
    let jogo = a.n.estado()["accounts"][0]["game"].clone();
    assert_eq!((&jogo["memory"], &jogo["memoryLimit"]), (&json!(700), &json!(1120)));
}
