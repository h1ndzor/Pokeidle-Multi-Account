//! Leitura do jogo: os mesmos roteiros que o `createMonitor` de `src/monitor.js` recebeu, com o mesmo resultado; e o que
//! não pode acontecer com respostas atrasadas, páginas de login e a hora do voto.
use ponte::leitura::{como_consultar, como_consultar_com_extensoes, do_jogo, Consulta, CONSULTA, CONSULTA_COM_EXTENSOES, SONDA, SONDA_SEM_EXTENSOES};
use ponte::navegacao::EmCurso;
use ponte::nucleo::{Efeito, Mundo, Nucleo};
use ponte::telas::Tela;
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};
use std::sync::Arc;

struct Relogio(Arc<AtomicU64>);
impl Mundo for Relogio {
    fn agora(&self) -> f64 {
        self.0.load(Ordering::SeqCst) as f64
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

static PASTAS: AtomicU32 = AtomicU32::new(0);
struct App {
    n: Nucleo,
    relogio: Arc<AtomicU64>,
    pasta: PathBuf,
}
impl App {
    fn novo(inicio: u64) -> App {
        let pasta = std::env::temp_dir().join(format!("leitura-{}-{}", std::process::id(), PASTAS.fetch_add(1, Ordering::SeqCst)));
        std::fs::create_dir_all(&pasta).unwrap();
        let relogio = Arc::new(AtomicU64::new(inicio));
        let mut n = Nucleo::abrir(&pasta, "0.1.0", Box::new(Relogio(relogio.clone())));
        n.janela_medida(1360.0, 900.0);
        for i in 0..4 {
            n.leitura_ligada(i, Ok(()));
            n.conta_pronta(i);
            n.pagina_abriu(i, 200);
        }
        n.tomar_efeitos();
        App { n, relogio, pasta }
    }
    fn passar(&self, ms: u64) {
        self.relogio.fetch_add(ms, Ordering::SeqCst);
    }
    /// As fichas das consultas pedidas agora, por conta.
    fn fichas(&mut self) -> Vec<(usize, u64)> {
        self.n.tomar_efeitos().into_iter().filter_map(|e| if let Efeito::Consultar { conta, ficha, .. } = e { Some((conta, ficha)) } else { None }).collect()
    }
    /// Uma consulta em todas as contas, respondida só pela conta `i`.
    fn sonda(&mut self, i: usize, resposta: Option<&Value>) {
        self.fichas();
        self.n.comando(Tela::Trilho, "open-section", Some(&json!("summary"))).unwrap();
        for (conta, ficha) in self.fichas() {
            let texto = resposta.filter(|_| conta == i).map(Value::to_string);
            self.n.consulta(conta, ficha, texto.as_deref());
        }
        self.n.comando(Tela::Trilho, "close-panels", None).unwrap();
    }
    fn rede(&mut self, i: usize, metodo: &str, dados: Value) {
        self.n.rede(i, metodo, &dados.to_string());
    }
    fn quadro(&mut self, i: usize, m: Value) {
        self.rede(i, "Network.webSocketFrameReceived", json!({ "requestId": "a", "response": { "opcode": 1, "payloadData": m.to_string() } }));
    }
    fn jogo(&self, i: usize) -> Value {
        self.n.estado()["accounts"][i]["game"].clone()
    }
}
impl Drop for App {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.pasta);
    }
}

fn pagina(extra: Value) -> Value {
    let mut p = json!({ "inGame": true, "taken": false, "alert": null, "vote": false, "nick": "Ana", "session": { "ms": 3_600_000, "xpTreinador": 1_234_567, "gold": 5000, "abates": 10 }, "purchases": [] });
    p.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
    p
}

#[test]
fn a_consulta_e_a_do_app_atual() {
    let js = include_str!("../../../../src/game-watch.js").replace('\r', "");
    let (_, resto) = js.split_once("const PROBE = `").unwrap();
    let (original, _) = resto.split_once('`').unwrap();
    assert!(!original.contains(['\\', '$']), "o texto precisaria ser interpretado");
    assert_eq!(SONDA.replace('\r', "").trim_end(), original);
}

#[test]
fn mesma_leitura_do_monitor_js() {
    let f: Value = serde_json::from_str(include_str!("fixtures/leitura.json")).unwrap();
    let mut passos = 0;
    for r in f["roteiros"].as_array().unwrap() {
        let mut app = App::novo(f["inicio"].as_u64().unwrap());
        for (k, p) in r["passos"].as_array().unwrap().iter().enumerate() {
            if let Some(ms) = p["passar"].as_u64() {
                app.passar(ms);
            } else if let Some([metodo, dados]) = p["rede"].as_array().map(Vec::as_slice) {
                app.rede(2, metodo.as_str().unwrap(), dados.clone());
            } else {
                app.sonda(2, Some(&p["sonda"]).filter(|_| p["falhou"] != true));
            }
            let onde = format!("{} passo {k}: {p}", r["nome"]);
            let e = app.n.estado();
            let mut jogo = e["accounts"][2]["game"].clone();
            if jogo.is_null() {
                // Antes da primeira leitura o Rust diz "sem dado", e o JS mostra campos vazios.
                assert!(p["ver"]["estado"]["summary"].is_null() && p["ver"]["estado"]["nick"] == "", "{onde}");
            } else {
                // Aqui ninguém mede a memória (ver tests/uso.rs): sem dado, com o limite padrão.
                for (extra, valor) in [("memory", Value::Null), ("memoryLimit", json!(500)), ("reload", Value::Null)] {
                    assert_eq!(jogo.as_object_mut().unwrap().remove(extra), Some(valor));
                }
                assert_eq!(jogo, p["ver"]["estado"], "{onde}");
            }
            let mut recentes = p["ver"]["recentes"].clone();
            recentes.as_array_mut().unwrap().iter_mut().for_each(|x| x["account"] = 2.into());
            assert_eq!(e["game"]["recent"], recentes, "{onde}");
            for i in [0, 1, 3] {
                assert_eq!(e["accounts"][i]["game"], Value::Null, "a leitura de uma conta não aparece em outra");
            }
            passos += 1;
        }
    }
    assert!(passos > 400, "{passos}");
}

#[test]
fn numeros_chegam_as_telas_e_somem_com_a_conta() {
    let mut app = App::novo(1_766_600_000_000);
    app.n.comando(Tela::Principal, "setup-finish", None).unwrap();
    let trilho = |a: &App, i: usize| a.n.publicacao(Tela::Trilho)["accounts"][i].clone();
    assert_eq!((&trilho(&app, 1)["xpText"], &trilho(&app, 1)["pulse"]), (&json!("—"), &json!("waiting")));
    app.rede(1, "Network.webSocketCreated", json!({ "requestId": "a", "url": "wss://pokeidle.io/ws" }));
    app.quadro(1, json!({ "t": "welcome", "estado": { "nick": "Ana", "huntSlug": "rota-1" } }));
    app.sonda(1, Some(&pagina(json!({}))));
    assert_eq!(app.jogo(1)["summary"]["xpH"], 1_234_567);
    let t = trilho(&app, 1);
    assert_eq!(t["pulse"], "ok");
    assert!(t["xpText"].as_str().unwrap().contains('1'), "{t}");
    assert_eq!(trilho(&app, 0)["xpText"], "—");
    // Coluna do foco e cartão do modo leve.
    app.n.comando(Tela::Principal, "focus", Some(&json!({ "id": 0 }))).unwrap();
    let linhas = app.n.publicacao(Tela::Cartao(0))["column"]["rows"].clone();
    assert_eq!((&linhas[0]["xpH"], &linhas[1]["xpH"]), (&json!(1_234_567), &Value::Null), "sem leitura não é zero");
    app.n.comando(Tela::Principal, "grid", None).unwrap();
    app.n.comando(Tela::Principal, "light-mode", Some(&json!(true))).unwrap();
    assert_eq!(app.n.publicacao(Tela::Cartao(1))["cards"][0]["xpH"], 1_234_567);
    // Conta desligada: nada fica, nem com aviso atrasado da página antiga.
    app.n.comando(Tela::Principal, "enabled", Some(&json!({ "id": 1, "enabled": false }))).unwrap();
    app.quadro(1, json!({ "t": "estado", "estado": { "huntSlug": "rota-9" } }));
    assert_eq!(app.jogo(1), Value::Null);
    app.n.comando(Tela::Principal, "enabled", Some(&json!({ "id": 1, "enabled": true }))).unwrap();
    assert_eq!(app.jogo(1), Value::Null);
}

#[test]
fn consulta_a_cada_20_s_sem_acumular_nem_aceitar_resposta_velha() {
    let mut app = App::novo(1_766_600_000_000);
    app.n.bater();
    assert!(app.fichas().is_empty(), "a página ainda está abrindo");
    app.passar(20_000);
    app.n.bater();
    let primeira = app.fichas();
    assert_eq!(primeira.iter().map(|x| x.0).collect::<Vec<_>>(), [0, 1, 2, 3]);
    app.passar(19_999);
    app.n.bater();
    assert!(app.fichas().is_empty());
    app.n.consulta(0, primeira[0].1, None);
    app.passar(1);
    app.n.bater();
    let segunda = app.fichas();
    assert_eq!(segunda.iter().map(|x| x.0).collect::<Vec<_>>(), [0], "quem não respondeu não recebe outra consulta");
    // A página da conta 2 foi trocada: a resposta da antiga é ignorada e a nova pode ser consultada.
    app.n.pagina_comecou(1);
    app.n.consulta(1, primeira[1].1, Some(&pagina(json!({})).to_string()));
    assert_eq!(app.jogo(1), Value::Null);
    app.passar(20_000);
    app.n.bater();
    assert!(app.fichas().iter().any(|x| x.0 == 1));
    // Respostas que não são de uma página do jogo não viram leitura.
    for ruim in ["", "null", "[]", "{}", r#"{"inGame":"sim"}"#, &format!("{{\"inGame\":true,\"x\":\"{}\"}}", "a".repeat(1_000_001))] {
        app.sonda(3, None);
        app.n.comando(Tela::Trilho, "open-section", Some(&json!("summary"))).unwrap();
        for (i, ficha) in app.fichas() {
            app.n.consulta(i, ficha, Some(ruim));
        }
        assert_eq!(app.jogo(3), Value::Null, "{}", &ruim[..ruim.len().min(40)]);
    }
}

/// Ler nunca pede para a janela clicar, recarregar, abrir ou trocar nada, mesmo com o jogo caído. No máximo, avisa.
#[test]
fn ler_nao_age() {
    let mut app = App::novo(1_766_600_000_000);
    app.rede(0, "Network.webSocketCreated", json!({ "requestId": "a", "url": "wss://pokeidle.io/ws" }));
    app.quadro(0, json!({ "t": "welcome", "estado": { "huntSlug": "rota-1", "torre": { "andar": 3 } } }));
    app.rede(0, "Network.webSocketClosed", json!({ "requestId": "a" }));
    let mut vistos = Vec::new();
    for passo in 0..400 {
        app.passar(20_000);
        app.n.bater();
        for e in app.n.tomar_efeitos() {
            if let Efeito::Consultar { conta, ficha, .. } = e {
                app.n.consulta(conta, ficha, Some(&pagina(json!({ "taken": passo % 7 == 0, "vote": passo % 5 == 0 })).to_string()));
            } else {
                vistos.push(e);
            }
        }
    }
    assert!(vistos.iter().all(|e| matches!(e, Efeito::Publicar | Efeito::Organizar | Efeito::Medir | Efeito::Notificar(_))), "{vistos:?}");
    assert!(app.n.estado()["game"]["recent"].as_array().unwrap().len() <= 150);
}

#[test]
fn so_o_endereco_do_jogo_e_lido() {
    for u in ["https://pokeidle.io/", "wss://pokeidle.io/ws", "https://beta.pokeidle.io/x"] {
        assert!(do_jogo(u), "{u}");
    }
    for u in ["", "about:blank", "http://pokeidle.io/", "ws://pokeidle.io/", "https://accounts.google.com/", "https://pokeidle.io.evil.com/", "https://evilpokeidle.io/", "https://evil.com/?pokeidle.io",
        "https://pokeidle.io@evil.com/", "http://tauri.localhost/index.html"] {
        assert!(!do_jogo(u), "{u}");
    }
}

#[test]
fn voto_lido_da_pagina_guarda_so_a_hora() {
    let mut app = App::novo(1_766_600_000_000);
    let voto = |a: &App| a.n.estado()["accounts"][0]["daily"]["vote"].clone();
    app.sonda(0, Some(&pagina(json!({ "vote": true }))));
    assert_eq!(voto(&app), "pendente");
    // Sair para o login, ou recarregar, faz o botão sumir: isso não é um voto.
    app.sonda(0, Some(&json!({ "inGame": false, "vote": false })));
    app.sonda(0, Some(&pagina(json!({}))));
    assert_eq!(voto(&app), "desconhecido");
    app.sonda(0, Some(&pagina(json!({ "vote": true }))));
    app.n.pagina_comecou(0);
    app.sonda(0, Some(&pagina(json!({}))));
    assert_eq!(voto(&app), "desconhecido");
    app.sonda(0, Some(&pagina(json!({ "vote": true }))));
    app.sonda(0, Some(&pagina(json!({}))));
    assert_eq!(voto(&app), "feito");
    let salvo: Value = serde_json::from_str(&std::fs::read_to_string(app.pasta.join("preferences.json")).unwrap()).unwrap();
    assert_eq!(salvo["votedAt"], json!([1_766_600_000_000u64, 0, 0, 0]));
    app.passar(24 * 3_600_000);
    assert_eq!(voto(&app), "desconhecido");
}

#[test]
fn leitura_que_nao_liga_fica_no_registro() {
    let mut app = App::novo(1_766_600_000_000);
    app.n.leitura_ligada(3, Err("código 0x1".into()));
    let log = app.n.comando(Tela::Principal, "log-read", None).unwrap();
    assert!(log.as_str().unwrap().contains("Conta 04: a leitura do jogo não ligou (código 0x1)"), "{log}");
    app.sonda(3, Some(&pagina(json!({}))));
    assert_eq!(app.jogo(3)["watching"], false);
}

impl App {
    fn ui(&mut self, nome: &str, valor: Option<Value>) -> Result<Value, String> {
        self.n.comando(Tela::Principal, nome, valor.as_ref())
    }
    fn ler(&self, arquivo: &str) -> Option<String> {
        std::fs::read_to_string(self.pasta.join(arquivo)).ok()
    }
    fn conectar(&mut self, i: usize) {
        self.rede(i, "Network.webSocketCreated", json!({ "requestId": "a", "url": "wss://pokeidle.io/ws" }));
        self.quadro(i, json!({ "t": "welcome", "estado": { "nick": "Ana", "huntSlug": "rota-1" } }));
    }
}

/// O cartão de queda só aparece com falha confirmada, e só a pessoa recarrega.
#[test]
fn conexao_caida_vira_cartao_e_so_o_clique_recarrega() {
    let mut app = App::novo(1_766_600_000_000);
    app.ui("setup-finish", None).unwrap();
    app.conectar(1);
    app.rede(1, "Network.webSocketClosed", json!({ "requestId": "a" }));
    let refazer = |a: &mut App| a.n.comando(Tela::Cartao(1), "recovery-refresh", None);
    let mut efeitos = Vec::new();
    for _ in 0..3 {
        assert!(app.n.publicacao(Tela::Cartao(1))["issue"].is_null());
        assert_eq!(refazer(&mut app), Err("Comando inválido".into()), "sem queda não há cartão");
        assert_eq!(app.n.comando(Tela::Cartao(1), "recovery-browser", None), Err("Comando inválido".into()));
        app.passar(35_000);
        app.sonda(1, Some(&pagina(json!({}))));
        efeitos.extend(app.n.tomar_efeitos());
    }
    let cartao = app.n.publicacao(Tela::Cartao(1))["issue"].clone();
    assert_eq!((&cartao["reason"], &cartao["id"]), (&json!("Sem conexão com o servidor do jogo há mais de 1 minuto."), &json!(1)));
    assert_eq!(app.n.estado()["accounts"][1]["recovery"]["since"], cartao["since"]);
    let d = app.n.desenho();
    assert!(d.contas[1].is_none() && d.contas[0].is_some());
    assert!(d.telas.iter().any(|(t, a)| *t == Tela::Cartao(1) && a.is_some()));
    assert!(!efeitos.iter().any(|e| matches!(e, Efeito::Recarregar { .. } | Efeito::Abrir(_))), "{efeitos:?}");
    // O cartão de outra conta não recarrega esta, e o de foco não vale no lugar do de queda.
    assert!(app.n.comando(Tela::Cartao(0), "recovery-refresh", None).is_err());
    assert!(app.n.comando(Tela::Cartao(1), "recovery-refresh", Some(&json!(1))).is_err());
    // Abrir no navegador só abre o jogo lá fora: a conta daqui continua como está.
    app.n.tomar_efeitos();
    assert!(app.n.comando(Tela::Cartao(0), "recovery-browser", None).is_err());
    assert!(app.n.comando(Tela::Cartao(1), "recovery-browser", Some(&json!("https://outro.com"))).is_err(), "o cartão não escolhe o endereço");
    app.n.comando(Tela::Cartao(1), "recovery-browser", None).unwrap();
    assert_eq!(app.n.tomar_efeitos(), [Efeito::AbrirNavegador("https://pokeidle.io".into())]);
    refazer(&mut app).unwrap();
    assert!(app.n.tomar_efeitos().contains(&Efeito::Recarregar { conta: 1, sem_cache: false }));
    app.n.pagina_abriu(1, 200);
    app.conectar(1);
    app.sonda(1, Some(&pagina(json!({}))));
    app.n.tomar_efeitos();
    assert!(app.n.publicacao(Tela::Cartao(1))["issue"].is_null() && app.n.desenho().contas[1].is_some());
    // Tela de login continua à vista: é nela que a pessoa resolve.
    for _ in 0..3 {
        app.sonda(2, Some(&json!({ "inGame": false })));
    }
    app.n.tomar_efeitos();
    assert_eq!(app.jogo(2)["problem"], "Na tela de login: entre de novo nesta conta.");
    assert!(app.n.desenho().contas[2].is_some());
}

#[test]
fn historico_soma_so_o_que_leu_e_volta_na_abertura_seguinte() {
    let mut app = App::novo(1_766_600_000_000);
    app.ui("setup-finish", None).unwrap();
    let sessao = |min: u64, xp: u64| pagina(json!({ "session": { "ms": min * 60_000, "xpTreinador": xp, "gold": 5, "abates": 1 } }));
    app.conectar(0);
    app.sonda(0, Some(&sessao(1, 100)));
    app.passar(20_000);
    app.sonda(0, Some(&sessao(2, 350)));
    app.quadro(0, json!({ "t": "batalha", "ev": [{ "k": "capturado", "pokemon": { "nome": "Raro", "level": 9, "shiny": true } }, { "k": "morte", "quem": "selvagem" }] }));
    assert!(app.ler("period-stats.json").is_none(), "só grava a cada 5 s");
    app.passar(5_000);
    app.n.bater();
    let visao = app.ui("history-read", None).unwrap();
    let hoje = visao["daily"].as_array().unwrap().iter().find(|d| d["accounts"][0]["xp"] == 250).unwrap_or_else(|| panic!("{visao}"));
    assert_eq!((&hoje["accounts"][0]["shinies"], &hoje["accounts"][1]["xp"]), (&json!(1), &Value::Null), "sem leitura não é zero");
    assert!(app.ui("history-read", Some(json!(1))).is_err());
    assert!(app.n.comando(Tela::Trilho, "history-read", None).is_err());
    assert_eq!(app.ler("rare-tracker.json").unwrap(), "[[1,0,1],[0,0,0],[0,0,0],[0,0,0]]");
    assert!(app.n.estado()["rareLines"][0].as_str().unwrap().starts_with("1 shinies · 0 lendários · 1 abates"));
    let nomes: Vec<_> = std::fs::read_dir(&app.pasta).unwrap().map(|e| e.unwrap().file_name()).filter(|n| n.to_string_lossy().contains("tmp")).collect();
    assert!(nomes.is_empty(), "{nomes:?}");

    // O app atual lê o mesmo arquivo com o mesmo formato, e a abertura seguinte também.
    let relogio = app.relogio.clone();
    let mut outra = Nucleo::abrir(&app.pasta, "0.1.0", Box::new(Relogio(relogio)));
    assert_eq!(outra.comando(Tela::Principal, "history-read", None).unwrap(), visao);
    outra.comando(Tela::Principal, "rare-reset", None).unwrap();
    assert_eq!(app.ler("rare-tracker.json").unwrap(), "[[0,0,0],[0,0,0],[0,0,0],[0,0,0]]");
}

#[test]
fn arquivo_ilegivel_de_historico_ou_raros_fica_intocado() {
    let pasta = std::env::temp_dir().join(format!("leitura-ruim-{}", std::process::id()));
    std::fs::create_dir_all(&pasta).unwrap();
    for nome in ["period-stats.json", "rare-tracker.json"] {
        std::fs::write(pasta.join(nome), "{quebrado").unwrap();
    }
    let relogio = Arc::new(AtomicU64::new(1_766_600_000_000));
    let mut app = App { n: Nucleo::abrir(&pasta, "0.1.0", Box::new(Relogio(relogio.clone()))), relogio, pasta };
    app.conectar(0);
    app.quadro(0, json!({ "t": "batalha", "ev": [{ "k": "morte", "quem": "selvagem" }] }));
    app.sonda(0, Some(&pagina(json!({}))));
    app.passar(60_000);
    app.n.bater();
    app.n.encerrar();
    for nome in ["period-stats.json", "rare-tracker.json"] {
        assert_eq!(app.ler(nome).unwrap(), "{quebrado");
    }
    assert!(app.ui("history-read", None).is_err());
    assert!(app.n.estado()["rareLines"][0].as_str().unwrap().contains("Arquivo inválido"));
    // Só a pessoa, na tela, recomeça os contadores.
    app.ui("rare-reset", None).unwrap();
    assert!(app.ler("rare-tracker.json").unwrap().starts_with("[[0,0,0]"));
}

#[test]
fn resposta_velha_nao_vale_com_outra_consulta_no_ar() {
    let mut app = App::novo(1_766_600_000_000);
    app.n.comando(Tela::Trilho, "open-section", Some(&json!("summary"))).unwrap();
    let velha = app.fichas()[0].1;
    app.n.pagina_comecou(0);
    app.n.comando(Tela::Trilho, "open-section", Some(&json!("summary"))).unwrap();
    let nova = app.fichas()[0].1;
    app.n.consulta(0, velha, Some(&pagina(json!({ "nick": "Velha" })).to_string()));
    assert_eq!(app.jogo(0), Value::Null);
    app.n.consulta(0, nova, Some(&pagina(json!({ "nick": "Nova" })).to_string()));
    assert_eq!(app.jogo(0)["nick"], "Nova");
}

/// O `monitor` só volta a confiar no estado guardado depois de o jogo mandar tudo de novo.
#[test]
fn mensagem_que_nao_se_le_marca_o_estado_como_velho() {
    let mut app = App::novo(1_766_600_000_000);
    app.conectar(0);
    app.n.rede(0, "Network.webSocketFrameReceived", r#"{"requestId":"a","response":{"opcode":1,"payloadData":"\ud800"}}"#);
    assert_eq!(app.jogo(0)["stats"]["invalidJson"], 1);
}

#[test]
fn historico_nao_mistura_sessoes_nem_conta_janela_minimizada() {
    let mut app = App::novo(1_766_600_000_000);
    app.ui("setup-finish", None).unwrap();
    let sessao = |min: u64, xp: u64| pagina(json!({ "session": { "ms": min * 60_000, "xpTreinador": xp } }));
    let hoje = |a: &mut App| a.ui("history-read", None).unwrap()["daily"].as_array().unwrap().iter().find(|d| d["partial"] == true).unwrap()["accounts"][0].clone();
    app.sonda(0, Some(&sessao(1, 100)));
    app.ui("enabled", Some(json!({ "id": 0, "enabled": false }))).unwrap();
    app.ui("enabled", Some(json!({ "id": 0, "enabled": true }))).unwrap();
    app.passar(20_000);
    app.sonda(0, Some(&sessao(2, 300)));
    assert_eq!(hoje(&mut app)["xp"], Value::Null, "a conta foi fechada no meio");
    // A sonda deste teste abre um painel, mas a conta continua no lugar dela por baixo.
    app.n.janela_visivel(false);
    for _ in 0..2 {
        app.passar(20_000);
        app.sonda(0, Some(&sessao(3, 400)));
    }
    assert_eq!((&hoje(&mut app)["xp"], &hoje(&mut app)["ms"]), (&json!(100), &json!(0)));
    app.n.janela_visivel(true);
    for _ in 0..2 {
        app.passar(20_000);
        app.sonda(0, Some(&sessao(3, 400)));
    }
    assert_eq!(hoje(&mut app)["ms"], 20_000);
}

#[test]
fn raros_que_nao_gravam_avisam_tentam_de_novo_e_sao_gravados_ao_fechar() {
    let mut app = App::novo(1_766_600_000_000);
    let abate = json!({ "t": "batalha", "ev": [{ "k": "morte", "quem": "selvagem" }] });
    let avisa = |a: &App| a.n.estado()["rareLines"].as_array().unwrap().iter().any(|l| l.as_str().unwrap().contains("Falha ao salvar"));
    app.conectar(0);
    app.quadro(0, abate.clone());
    let arquivo = app.pasta.join("rare-tracker.json");
    std::fs::create_dir(&arquivo).unwrap();
    std::fs::write(arquivo.join("x"), "").unwrap();
    for _ in 0..3 {
        app.passar(5_000);
        app.n.bater();
        assert!(avisa(&app));
    }
    let log = app.ui("log-read", None).unwrap();
    assert_eq!(log.as_str().unwrap().matches("Falha ao salvar o histórico ou os raros").count(), 1, "{log}");
    std::fs::remove_dir_all(&arquivo).unwrap();
    app.passar(5_000);
    app.n.bater();
    assert!(!avisa(&app));
    assert_eq!(app.ler("rare-tracker.json").unwrap(), "[[0,0,1],[0,0,0],[0,0,0],[0,0,0]]");
    // Sem novidade, nada é regravado.
    std::fs::remove_file(&arquivo).unwrap();
    app.passar(5_000);
    app.n.bater();
    assert!(!arquivo.exists());
    app.quadro(0, abate);
    app.n.encerrar();
    assert_eq!(app.ler("rare-tracker.json").unwrap(), "[[0,0,2],[0,0,0],[0,0,0],[0,0,0]]");
}

// ---- quedas de processo e de página (pré-revisão de 25/12, M1, M2 e B1) ----

use ponte::processo::{self, Queda};

impl App {
    /// As 4 contas no jogo, com uma consulta respondida: os 4 jogos à vista.
    fn quatro_no_jogo(&mut self) {
        self.ui("setup-finish", None).unwrap();
        for i in 0..4 {
            self.conectar(i);
        }
        self.consultar_todas(1);
        assert!((0..4).all(|i| self.n.desenho().contas[i].is_some()));
    }
    /// 20 s depois, consulta todas as contas e cada uma responde que está caçando.
    fn consultar_todas(&mut self, abates: u64) {
        self.n.bater(); // A primeira batida só começa a contar os 20 s.
        self.passar(20_000);
        self.n.bater();
        for (conta, ficha) in self.fichas() {
            let p = pagina(json!({ "session": { "ms": 3_600_000 + abates * 1000, "xpTreinador": 1000, "gold": 5, "abates": abates } }));
            self.n.consulta(conta, ficha, Some(&p.to_string()));
        }
        self.n.tomar_efeitos();
    }
    fn registro(&mut self) -> String {
        self.ui("log-read", None).unwrap().as_str().unwrap().to_string()
    }
}

/// Os tipos de `COREWEBVIEW2_PROCESS_FAILED_KIND`. Os números são os do WebView2 (webview2-com-sys 0.39.1).
#[test]
fn cada_tipo_de_processo_tem_uma_decisao() {
    let esperado = [
        (0, Queda::Pagina),       // navegador inteiro: a página morreu com ele
        (1, Queda::Pagina),       // a página principal da conta
        (2, Queda::SemResponder), // a página principal travou
        (3, Queda::SoRegistro),   // quadro dentro do jogo: a página continua
        (4, Queda::SoRegistro),   // utilitário (áudio, rede…)
        (5, Queda::SoRegistro),   // auxiliar do isolamento
        (6, Queda::SoRegistro),   // placa de vídeo: volta sozinho
        (7, Queda::SoRegistro),
        (8, Queda::SoRegistro),
        // Desconhecido, ou um tipo que o WebView2 venha a criar: só registro. A página principal tem tipos próprios
        // (0, 1 e 2), e se ela tiver mesmo parado a conexão some e o cartão "Sem sinal" vem pela leitura.
        (9, Queda::SoRegistro),
        (10, Queda::SoRegistro),
        (-1, Queda::SoRegistro),
    ];
    for (tipo, queda) in esperado {
        assert_eq!(processo::queda(tipo), queda, "tipo {tipo}");
    }
}

/// M1: a placa de vídeo cai, o WebView2 avisa as 4 contas, e os 4 jogos continuam à vista.
#[test]
fn processo_de_video_que_cai_nao_cobre_os_jogos() {
    let mut app = App::novo(1_766_600_000_000);
    app.quatro_no_jogo();
    for i in 0..4 {
        assert_eq!(app.n.processo_falhou(i, 6, Some(3), Some(-1)), Queda::SoRegistro);
    }
    app.n.tomar_efeitos();
    for k in 0..30 {
        for i in 0..4 {
            app.quadro(i, json!({ "t": "estado", "estado": { "huntSlug": "rota-1" } }));
        }
        app.consultar_todas(2 + k);
    }
    let d = app.n.desenho();
    assert!((0..4).all(|i| d.contas[i].is_some()), "{:?}", d.contas);
    for i in 0..4 {
        assert!(app.n.publicacao(Tela::Cartao(i))["issue"].is_null());
        assert_ne!(app.n.estado()["accounts"][i]["status"], "Página interrompida. Use ↻.");
    }
    // Uma linha no registro, e não uma por conta.
    let log = app.registro();
    assert_eq!(log.matches("Processo auxiliar encerrado (tipo: gpu, motivo: crashed, código: -1)").count(), 1, "{log}");
    assert!(!log.contains("Página interrompida"), "{log}");
}

/// M1: tipo desconhecido e quadro interno também só vão para o registro; o quadro diz de qual conta é.
#[test]
fn processo_desconhecido_ou_quadro_interno_so_registra() {
    let mut app = App::novo(1_766_600_000_000);
    app.quatro_no_jogo();
    assert_eq!(app.n.processo_falhou(2, 9, None, None), Queda::SoRegistro);
    assert_eq!(app.n.processo_falhou(3, 3, Some(5), Some(7)), Queda::SoRegistro);
    app.n.tomar_efeitos();
    assert!((0..4).all(|i| app.n.desenho().contas[i].is_some()));
    let log = app.registro();
    assert!(log.contains("Processo auxiliar encerrado (tipo: desconhecido, motivo: desconhecido, código: desconhecido)"), "{log}");
    assert!(log.contains("Conta 04: quadro dentro do jogo encerrado (tipo: quadro, motivo: oom, código: 7)"), "{log}");
}

/// M1: a página principal que cai continua virando cartão, só na conta dela.
#[test]
fn pagina_principal_que_cai_vira_cartao_so_nela() {
    let mut app = App::novo(1_766_600_000_000);
    app.quatro_no_jogo();
    assert_eq!(app.n.processo_falhou(1, 1, Some(3), Some(-1)), Queda::Pagina);
    app.n.tomar_efeitos();
    let d = app.n.desenho();
    assert!(d.contas[1].is_none() && d.contas[0].is_some() && d.contas[2].is_some() && d.contas[3].is_some());
    assert_eq!(app.n.publicacao(Tela::Cartao(1))["issue"]["reason"], "Página interrompida");
    assert_eq!(app.n.estado()["accounts"][1]["status"], "Página interrompida. Use ↻.");
    assert!(app.registro().contains("Conta 02: Página interrompida (tipo: pagina, motivo: crashed, código: -1)"));
}

/// M1: página sem responder vira problema, como no app atual, e sai sozinho quando ela volta a responder.
#[test]
fn pagina_sem_responder_vira_cartao_e_sai_quando_responde() {
    let mut app = App::novo(1_766_600_000_000);
    app.quatro_no_jogo();
    assert_eq!(app.n.processo_falhou(0, 2, Some(1), None), Queda::SemResponder);
    let efeitos = app.n.tomar_efeitos();
    let pergunta: Vec<_> = efeitos.iter().filter_map(|e| if let Efeito::Consultar { conta, ficha, .. } = e { Some((*conta, *ficha)) } else { None }).collect();
    assert!(efeitos.iter().all(|e| !matches!(e, Efeito::Recarregar { .. })), "não recarrega sozinho");
    assert_eq!(app.n.publicacao(Tela::Cartao(0))["issue"]["reason"], "Página sem responder");
    assert!(app.n.desenho().contas[0].is_none() && app.n.desenho().contas[1].is_some());
    assert!(app.n.tomar_efeitos().iter().all(|e| !matches!(e, Efeito::Recarregar { .. })), "não recarrega sozinho");
    // A página respondeu à pergunta feita na hora: voltou, sem esperar os 20 s.
    assert!(pergunta.len() == 1 && pergunta[0].0 == 0, "{pergunta:?}");
    app.n.consulta(0, pergunta[0].1, Some(&pagina(json!({})).to_string()));
    app.n.tomar_efeitos();
    assert!(app.n.publicacao(Tela::Cartao(0))["issue"].is_null());
    assert!(app.n.desenho().contas[0].is_some());
    // Resposta vazia (a página não respondeu) não tira o cartão.
    app.n.processo_falhou(0, 2, Some(1), None);
    app.passar(20_000);
    app.n.bater();
    for (conta, ficha) in app.fichas() {
        app.n.consulta(conta, ficha, None);
    }
    app.n.tomar_efeitos();
    assert_eq!(app.n.publicacao(Tela::Cartao(0))["issue"]["reason"], "Página sem responder");
}

/// M2: a página cai sem avisar que a conexão fechou, e a conexão nova chega antes de a escuta voltar
/// (sem webSocketCreated). O app atual apaga o estado e adota a conexão pela primeira mensagem; aqui também.
#[test]
fn depois_da_queda_a_leitura_adota_a_conexao_nova() {
    let mut app = App::novo(1_766_600_000_000);
    app.ui("setup-finish", None).unwrap();
    app.conectar(0);
    app.consultar_todas(1);
    let abate = json!({ "t": "batalha", "ev": [{ "k": "morte", "quem": "selvagem" }] });
    app.quadro(0, abate.clone());
    assert_eq!(app.jogo(0)["hunt"], "rota-1");
    app.n.pagina_caiu(0);
    app.n.tomar_efeitos();
    app.n.pagina_comecou(0);
    app.n.pagina_abriu(0, 200);
    app.n.tomar_efeitos();
    // Nada da página que caiu fica na tela como se fosse de agora.
    assert!(app.jogo(0).is_null() || app.jogo(0)["hunt"].is_null(), "{}", app.jogo(0));
    // O jogo manda "t" primeiro; o json! ordenaria as chaves.
    let quadro_b = |a: &mut App, m: &str| a.rede(0, "Network.webSocketFrameReceived", json!({ "requestId": "b", "response": { "opcode": 1, "payloadData": m } }));
    quadro_b(&mut app, r#"{"t":"welcome","estado":{"nick":"Ana","huntSlug":"rota-2"}}"#);
    for k in 0..9 {
        for j in 0..5 {
            quadro_b(&mut app, &format!(r#"{{"t":"estado","estado":{{"nick":"Ana","huntSlug":"rota-2","n":{j}}}}}"#));
        }
        app.consultar_todas(2 + k);
    }
    let jogo = app.jogo(0);
    assert_eq!(jogo["hunt"], "rota-2", "{jogo}");
    // 2 antes da queda (contadores não zeram, como no app atual) + 46 da conexão nova.
    assert_eq!(jogo["stats"]["frames"], 48, "{jogo}");
    assert!(jogo["problem"].is_null(), "{jogo}");
    assert!(app.n.desenho().contas[0].is_some() && app.n.publicacao(Tela::Cartao(0))["issue"].is_null());
    // O raro contado antes da queda não se perde, e a conexão velha não volta a valer.
    quadro_b(&mut app, &abate.to_string()); // Já adotada: a ordem das chaves não importa mais.
    app.n.encerrar();
    assert_eq!(app.ler("rare-tracker.json").unwrap(), "[[0,0,2],[0,0,0],[0,0,0],[0,0,0]]");
    app.quadro(0, json!({ "t": "estado", "estado": { "huntSlug": "rota-velha" } }));
    assert_eq!(app.jogo(0)["hunt"], "rota-2");
}

/// M2: a queda de uma conta não apaga a leitura das outras.
#[test]
fn queda_de_uma_pagina_nao_mexe_nas_outras() {
    let mut app = App::novo(1_766_600_000_000);
    app.quatro_no_jogo();
    app.n.pagina_caiu(2);
    for i in [0, 1, 3] {
        assert_eq!(app.jogo(i)["hunt"], "rota-1", "conta {i}");
    }
    assert!(app.jogo(2).is_null() || app.jogo(2)["hunt"].is_null());
}

/// B1: consulta que falha ou fica sem resposta aparece no registro, uma vez por mudança, como no app atual.
#[test]
fn consulta_que_falha_ou_nao_responde_fica_no_registro() {
    let mut app = App::novo(1_766_600_000_000);
    app.ui("setup-finish", None).unwrap();
    app.conectar(0);
    let linhas = |a: &mut App, s: &str| a.registro().lines().filter(|l| l.contains(&format!("Conta 01: {s};"))).count();
    app.consultar_todas(1);
    assert_eq!(linhas(&mut app, "sessão disponível"), 1);
    // Falhou duas vezes seguidas: uma linha só.
    for _ in 0..2 {
        app.passar(20_000);
        app.n.bater();
        for (conta, ficha) in app.fichas() {
            app.n.consulta(conta, ficha, if conta == 0 { None } else { Some("{\"inGame\":false}") });
        }
    }
    assert_eq!(linhas(&mut app, "consulta falhou"), 1);
    // Não respondeu a tempo da seguinte: "consulta pendente", uma vez.
    app.passar(20_000);
    app.n.bater();
    app.fichas();
    for _ in 0..2 {
        app.passar(20_000);
        app.n.bater();
        app.fichas();
    }
    assert_eq!(linhas(&mut app, "consulta pendente"), 1);
    let log = app.registro();
    assert!(log.contains("Conta 02: fora do jogo;"), "{log}");
    assert!(log.contains("vigia=true"), "{log}");
}

// ---- a página troca no meio de uma consulta (revisão de 26/12) ----

/// A guarda vem antes de tudo, e o `PROBE` vai inteiro depois dela. O que ela faz é provado em app/ci/sonda.test.cjs.
#[test]
fn o_que_roda_na_pagina_comeca_pela_guarda() {
    let (guarda, resto) = CONSULTA.split_once(SONDA_SEM_EXTENSOES).unwrap();
    assert!(guarda.contains("location") && guarda.contains("return { inGame: false }"), "{guarda}");
    for acesso in ["localStorage", "document", "window", "addEventListener"] {
        assert!(!guarda.contains(acesso), "{acesso}");
    }
    assert!(guarda.ends_with("return "), "uma quebra de linha aqui faria a consulta não devolver nada");
    assert_eq!(resto, "\n})()");
}

/// Entre o começo da navegação e a troca do endereço, o navegador ainda diz que a página é a do jogo.
/// No uso real as extensões estão desligadas: a sonda não instala ouvinte de mensagens nem fila do Rotom Sniper.
/// A sonda com o ouvinte continua existindo para os testes e a conferência, quando as extensões podem rodar.
#[test]
fn sonda_do_uso_normal_nao_instala_ouvinte_do_sniper() {
    for proibido in ["addEventListener", "__pokeMultiRotom", "ROTOM_SNIPER", "SNIPER_LOG"] {
        assert!(!SONDA_SEM_EXTENSOES.contains(proibido), "a sonda normal não pode ter {proibido}");
        assert!(!CONSULTA.contains(proibido), "a consulta normal não pode ter {proibido}");
    }
    for esperado in ["addEventListener", "__pokeMultiRotom", "ROTOM_SNIPER", "purchases"] {
        assert!(SONDA.contains(esperado), "a sonda com extensões mantém {esperado}");
    }
    let jogo = "https://pokeidle.io/";
    assert_eq!(como_consultar_com_extensoes(false, jogo, false), Consulta::Rodar(CONSULTA));
    assert_eq!(como_consultar_com_extensoes(false, jogo, true), Consulta::Rodar(CONSULTA_COM_EXTENSOES));
    assert_eq!(como_consultar_com_extensoes(true, jogo, true), Consulta::Abrindo);
    assert_eq!(como_consultar_com_extensoes(false, "https://exemplo.invalid/", true), Consulta::ForaDoJogo);
    assert!(SONDA_SEM_EXTENSOES.contains("purchases: []"));
}

#[test]
fn com_outra_pagina_abrindo_nada_roda_nem_com_o_endereco_do_jogo() {
    let (jogo, login) = ("https://pokeidle.io/", "https://accounts.google.com/x");
    assert_eq!(como_consultar(true, jogo), Consulta::Abrindo);
    assert_eq!(como_consultar(true, login), Consulta::Abrindo);
    assert_eq!(como_consultar(false, jogo), Consulta::Rodar(CONSULTA));
    for u in [login, "about:blank", "", "http://pokeidle.io/", "https://pokeidle.io.evil.com/"] {
        assert_eq!(como_consultar(false, u), Consulta::ForaDoJogo, "{u}");
    }
}

#[test]
fn navegacao_em_curso_termina_so_com_o_proprio_fim() {
    let n = EmCurso::default();
    assert!(!n.pendente());
    n.terminou(0); // O fim de uma que começou antes de as travas ligarem.
    n.comecou(0);
    assert!(n.pendente(), "zero também é um número");
    n.comecou(0); // Redirecionamento.
    n.terminou(0);
    assert!(!n.pendente());
    // A segunda toma o lugar da primeira; o fim da primeira (cancelada) chega depois.
    n.comecou(1);
    n.comecou(2);
    n.terminou(1);
    assert!(n.pendente());
    n.terminou(3); // Uma terceira, barrada, que não chegou a começar.
    assert!(n.pendente());
    n.terminou(2);
    assert!(!n.pendente());
}

/// Do jogo para o login, com o Painel aberto no meio: a consulta fica para depois, e nada muda na tela por causa dela.
#[test]
fn consulta_no_meio_da_troca_fica_para_depois() {
    let mut app = App::novo(1_766_600_000_000);
    app.quatro_no_jogo();
    app.n.pagina_comecou(0);
    let antes = app.jogo(0);
    app.fichas();
    app.ui("open-section", Some(json!("summary"))).unwrap();
    let ficha = app.fichas().into_iter().find(|f| f.0 == 0).unwrap().1;
    app.n.consulta_adiada(0, ficha);
    assert_eq!(app.jogo(0), antes);
    let log = app.registro();
    assert!(log.contains("Conta 01: página abrindo;"), "{log}");
    assert!(!log.contains("Conta 01: fora do jogo") && !log.contains("Conta 01: consulta falhou"), "{log}");
    // Uma resposta com a ficha adiada não vale mais, e a consulta seguinte sai normalmente.
    app.n.consulta(0, ficha, Some(&pagina(json!({ "nick": "sintetico42" })).to_string()));
    assert_eq!(app.jogo(0), antes);
    app.n.pagina_abriu(0, 200);
    app.passar(20_000);
    app.n.bater();
    let nova = app.fichas().into_iter().find(|f| f.0 == 0).expect("volta a consultar").1;
    // O aviso atrasado de outra consulta não derruba a atual.
    app.n.consulta_adiada(0, ficha);
    app.n.consulta(0, nova, Some(&pagina(json!({ "nick": "Bia" })).to_string()));
    assert_eq!(app.jogo(0)["nick"], "Bia");
}

/// Um erro dentro da consulta chega como `null`. "Fora do jogo" é só para quem respondeu que está fora.
#[test]
fn resposta_sem_estrutura_e_falha_e_nao_fora_do_jogo() {
    for ruim in ["null", "[]", "{}", "1", "true", "\"x\"", "", "{", r#"{"inGame":null}"#, r#"{"inGame":0}"#, r#"{"inGame":"false"}"#, r#"[{"inGame":false}]"#] {
        let mut app = App::novo(1_766_600_000_000);
        app.quatro_no_jogo();
        let antes = app.jogo(0);
        app.passar(20_000);
        app.n.bater();
        for (conta, ficha) in app.fichas() {
            app.n.consulta(conta, ficha, Some(if conta == 0 { ruim } else { r#"{"inGame":false}"# }));
        }
        let log = app.registro();
        assert!(log.contains("Conta 01: consulta falhou;") && !log.contains("Conta 01: fora do jogo"), "{ruim}: {log}");
        assert!(log.contains("Conta 02: fora do jogo;") && !log.contains("Conta 02: consulta falhou"), "{ruim}: {log}");
        assert_eq!(app.jogo(0)["nick"], antes["nick"], "{ruim}");
    }
}
