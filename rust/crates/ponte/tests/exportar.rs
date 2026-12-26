//! Exportar o histórico: a janela de salvar, o arquivo escolhido e as falhas (`src/history-command.js`).
use ponte::nucleo::{Dialogo, Efeito, Escolha, Mundo, Nucleo};
use ponte::telas::Tela;
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};

struct Fixo;
impl Mundo for Fixo {
    fn agora(&self) -> f64 {
        1_766_600_000_000.0 // 24/12/2025, 15:13 em Brasília.
    }
    fn mono(&self) -> f64 {
        self.agora()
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
    operacao: u64,
    aberto: Option<(u64, Dialogo)>,
    pasta: PathBuf,
}
impl App {
    /// Com um shiny da conta 2 no histórico de hoje.
    fn novo(preferencias: Value) -> App {
        static PASTAS: AtomicU32 = AtomicU32::new(0);
        let pasta = std::env::temp_dir().join(format!("ponte-exportar-{}-{}", std::process::id(), PASTAS.fetch_add(1, Ordering::SeqCst)));
        std::fs::create_dir_all(&pasta).unwrap();
        std::fs::write(pasta.join("preferences.json"), preferencias.to_string()).unwrap();
        let mut n = Nucleo::abrir(&pasta, "0.1.0", Box::new(Fixo));
        n.rede(1, "Network.webSocketCreated", &json!({ "requestId": "a", "url": "wss://pokeidle.io/ws" }).to_string());
        for m in [json!({ "t": "welcome", "estado": { "nick": "Ana" } }), json!({ "t": "batalha", "ev": [{ "k": "capturado", "pokemon": { "nome": "Raro", "level": 9, "shiny": true } }] })] {
            n.rede(1, "Network.webSocketFrameReceived", &json!({ "requestId": "a", "response": { "opcode": 1, "payloadData": m.to_string() } }).to_string());
        }
        n.tomar_efeitos();
        App { n, pasta, operacao: 0, aberto: None }
    }
    fn pedir(&mut self) -> Result<Value, String> {
        let r = self.n.comando(Tela::Principal, "history-export", None);
        self.aberto = self.n.tomar_efeitos().into_iter().find_map(|e| if let Efeito::EscolherArquivo { operacao, dialogo } = e { Some((operacao, dialogo)) } else { None });
        self.operacao = self.aberto.as_ref().map_or(self.operacao, |(o, _)| *o);
        r
    }
    fn dialogo(&mut self) -> Option<Dialogo> {
        self.aberto.take().map(|(_, d)| d)
    }
    fn escolher(&mut self, nome: &str) -> Result<Value, String> {
        let caminho = self.pasta.join(nome).to_string_lossy().into_owned();
        self.n.exportar(self.operacao, Ok(Escolha { cancelado: false, caminho: Some(caminho) }))
    }
    fn linhas(&self, nome: &str) -> Vec<String> {
        std::fs::read_to_string(self.pasta.join(nome)).unwrap().split("\r\n").map(String::from).collect()
    }
    fn arquivos(&self) -> Vec<String> {
        let mut v: Vec<String> = std::fs::read_dir(&self.pasta).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
        v.sort();
        v
    }
    fn registro(&mut self) -> String {
        self.n.comando(Tela::Principal, "log-read", None).unwrap().as_str().unwrap().into()
    }
}
impl Drop for App {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.pasta);
    }
}

#[test]
fn grava_so_depois_de_a_pessoa_escolher_o_arquivo() {
    let mut a = App::novo(json!({}));
    let antes = a.arquivos();
    assert_eq!(a.pedir(), Ok(Value::Null));
    let d = a.dialogo().expect("janela de salvar");
    assert_eq!((d.titulo, d.caminho_padrao.as_str(), d.filtro_nome, d.extensoes), ("Exportar histórico", "pokeidle-historico-2025-12-24.csv", "CSV", ["csv"]));
    assert_eq!(a.arquivos(), antes, "abrir a janela não grava nada");
    std::fs::write(a.pasta.join("meu.CSV"), "velho ".repeat(10_000)).unwrap();
    assert_eq!(a.escolher("meu.CSV"), Ok(json!(true)));
    let l = a.linhas("meu.CSV");
    assert_eq!(l[0], "\u{feff}dias,inicio,fim,conta,xp,xp_h,gold,gold_h,abates,shinies,tempo_ligado_ms");
    assert!(l.contains(&"1,2025-12-24,2025-12-24,2,,,,,0,1,0".to_string()), "{l:#?}");
    // Um período tem as 4 contas e o total (conta 0).
    assert_eq!(l.iter().filter(|x| x.starts_with("1,2025-12-24,")).count(), 5);
}

#[test]
fn desistir_ou_extensao_errada_nao_grava() {
    let mut a = App::novo(json!({}));
    let antes = a.arquivos();
    a.pedir().unwrap();
    assert_eq!(a.n.exportar(a.operacao, Ok(Escolha { cancelado: true, caminho: None })), Ok(json!(false)));
    a.pedir().unwrap();
    assert_eq!(a.escolher("historico.txt"), Err("Extensão inválida".into()));
    a.pedir().unwrap();
    assert!(a.n.exportar(a.operacao, Err("a janela de salvar falhou, código 0x1".into())).is_err());
    assert_eq!(a.arquivos(), antes);
    assert!(a.registro().contains("O CSV não foi gravado (a janela de salvar falhou, código 0x1)"));
}

#[test]
fn falha_de_disco_vai_para_o_registro_sem_o_caminho() {
    let mut a = App::novo(json!({}));
    a.pedir().unwrap();
    assert_eq!(a.escolher("pasta-secreta/x.csv"), Err("ENOENT".into()));
    let r = a.registro();
    assert!(r.contains("O CSV não foi gravado (ENOENT)") && !r.contains("secreta"), "{r}");
    // Dá para tentar de novo.
    a.pedir().unwrap();
    assert_eq!(a.escolher("x.csv"), Ok(json!(true)));
}

#[test]
fn uma_janela_por_vez_e_resposta_sem_pedido_nao_grava() {
    let mut a = App::novo(json!({}));
    assert!(a.escolher("x.csv").is_err());
    a.pedir().unwrap();
    assert!(a.dialogo().is_some());
    assert!(a.pedir().is_err() && a.dialogo().is_none());
    a.escolher("x.csv").unwrap();
    assert!(a.escolher("y.csv").is_err() && !a.pasta.join("y.csv").exists());
    assert!(a.n.comando(Tela::Principal, "history-export", Some(&json!("C:/x.csv"))).is_err(), "a tela não escolhe o caminho");
    for t in Tela::todas().filter(|t| *t != Tela::Principal) {
        assert!(a.n.comando(t, "history-export", None).is_err(), "{t:?}");
    }
    assert!(a.dialogo().is_none());
}

#[test]
fn modo_privado_exporta_so_os_totais() {
    let mut a = App::novo(json!({ "privateAlerts": true }));
    a.pedir().unwrap();
    a.escolher("x.csv").unwrap();
    let l = a.linhas("x.csv");
    assert!(l.contains(&"1,2025-12-24,2025-12-24,0,,,,,0,1,0".to_string()), "{l:#?}");
    assert!(l[1..].iter().filter(|x| !x.is_empty()).all(|x| x.split(',').nth(3) == Some("0")), "{l:#?}");
}
