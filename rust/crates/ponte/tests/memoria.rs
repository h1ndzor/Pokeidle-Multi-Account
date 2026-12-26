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
    /// Conta 1 com a recarga por memória ligada pela pessoa (o padrão do app em Rust é desligado).
    fn novo_com_recarga() -> App {
        let mut a = App::novo();
        a.n.comando(Tela::Principal, "memory-options", Some(&json!({ "enabled": true, "limitMb": 500, "hours": 0 }))).unwrap();
        a.n.tomar_efeitos();
        a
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
        self.sonda_valor(App::pagina());
    }
    fn sonda_valor(&mut self, valor: Value) {
        self.n.comando(Tela::Trilho, "open-section", Some(&json!("summary"))).unwrap();
        let texto = valor.to_string();
        let fichas: Vec<(usize, u64)> = self.n.tomar_efeitos().into_iter().filter_map(|e| if let Efeito::Consultar { conta, ficha } = e { Some((conta, ficha)) } else { None }).collect();
        for (conta, ficha) in fichas {
            if conta == 0 {
                self.n.consulta(conta, ficha, Some(&texto));
            }
        }
        self.n.comando(Tela::Trilho, "close-panels", None).unwrap();
        self.n.tomar_efeitos();
    }
    fn sonda_sem_resposta(&mut self) {
        self.n.comando(Tela::Trilho, "open-section", Some(&json!("summary"))).unwrap();
        let fichas: Vec<(usize, u64)> = self.n.tomar_efeitos().into_iter().filter_map(|e| if let Efeito::Consultar { conta, ficha } = e { Some((conta, ficha)) } else { None }).collect();
        for (conta, ficha) in fichas {
            if conta == 0 {
                self.n.consulta(conta, ficha, None);
            }
        }
        self.n.comando(Tela::Trilho, "close-panels", None).unwrap();
        self.n.tomar_efeitos();
    }
    /// Conta 1 com o jogo conectado e a página segura para recarregar.
    fn pronto_para_recarregar() -> App {
        let mut a = App::novo_com_recarga();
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
    a.sonda();
    a.medir(300);
    assert_eq!(a.recargas(), 0);
}

#[test]
fn memoria_alta_recarrega_uma_conta_e_avisa() {
    let mut a = App::pronto_para_recarregar();
    base_baixa(&mut a);
    a.avancar(16 * 60_000);
    a.sonda();
    a.medir(600);
    let efeitos = a.n.tomar_efeitos();
    assert!(efeitos.contains(&Efeito::Recarregar { conta: 0, sem_cache: false, por_memoria: true }), "{efeitos:?}");
    let e = a.n.estado();
    assert_eq!(e["accounts"][0]["status"], json!("Recarregando…"));
    assert_eq!(e["accounts"][0]["linkStatus"], json!(""), "o sucesso ainda não foi confirmado pelo app");
    assert_eq!(e["accounts"][0]["game"]["reload"]["mb"], json!(600));
    assert!(e["accounts"][0]["game"]["reload"]["at"].is_number());
    assert!(!e["game"]["recent"].as_array().unwrap().iter().any(|r| r["text"].as_str().is_some_and(|t| t.contains("Recarregada"))));
    // O app aceitou a recarga: agora sim o aviso de sucesso.
    a.n.recarga_de_memoria_confirmada(0);
    let e = a.n.estado();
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
    a.sonda();
    a.medir(900);
    assert_eq!(a.recargas(), 0);
}

#[test]
fn limite_acima_do_comeco_vale_60_por_cento_do_que_a_conta_ja_usava() {
    let mut a = App::pronto_para_recarregar();
    a.avancar(5 * 60_000);
    a.sonda();
    a.medir(700); // base de 700 MB -> limite 1120 MB
    assert_eq!(a.recargas(), 0);
    a.avancar(16 * 60_000);
    a.sonda();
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
    a.sonda();
    a.medir(100);
    let efeitos = a.n.tomar_efeitos();
    assert!(efeitos.contains(&Efeito::Recarregar { conta: 0, sem_cache: false, por_memoria: true }), "{efeitos:?}");
    a.n.recarga_de_memoria_confirmada(0);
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
    a.sonda();
    a.medir(100);
    let efeitos = a.n.tomar_efeitos();
    assert!(efeitos.contains(&Efeito::Recarregar { conta: 0, sem_cache: false, por_memoria: true }), "{efeitos:?}");
    a.n.recarga_de_memoria_confirmada(0);
    assert_eq!(a.n.estado()["accounts"][0]["linkStatus"], json!("Recarregada após 1 h aberta, para liberar memória."));
}

#[test]
fn entre_duas_recargas_espera_tres_minutos() {
    let mut a = App::pronto_para_recarregar();
    base_baixa(&mut a);
    a.avancar(16 * 60_000);
    a.sonda();
    a.medir(600);
    assert_eq!(a.recargas(), 1);
    a.n.recarga_de_memoria_confirmada(0);
    a.avancar(60_000);
    a.sonda();
    a.medir(700);
    assert_eq!(a.recargas(), 0);
    a.avancar(121_000);
    a.sonda();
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
    a.sonda();
    a.medir(600);
    assert_eq!(a.recargas(), 0, "a conta ampliada não é recarregada");
    a.n.comando(Tela::Principal, "focus", Some(&json!({ "id": 0 }))).unwrap();
    a.n.tomar_efeitos();
    a.medir(600);
    assert_eq!(a.recargas(), 1);
}

#[test]
fn pagina_fora_da_hunt_nao_e_recarregada() {
    let mut a = App::novo_com_recarga();
    a.conectar(json!({ "nick": "Ana", "huntSlug": "rota-1", "torre": { "andar": 3 } }));
    a.sonda();
    base_baixa(&mut a);
    a.avancar(16 * 60_000);
    a.sonda();
    a.medir(900);
    assert_eq!(a.recargas(), 0, "na Torre não recarrega");
}

#[test]
fn sem_leitura_do_jogo_nao_recarrega() {
    let mut a = App::novo_com_recarga();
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
    a.sonda();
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
    a.sonda();
    a.medir(600);
    let efeitos = a.n.tomar_efeitos();
    assert!(efeitos.contains(&Efeito::Recarregar { conta: 0, sem_cache: false, por_memoria: true }), "{efeitos:?}");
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

// ---- Achados da revisão de 26/12 (A1): a recarga automática só nas atividades permitidas, com leitura atual e válida.

#[test]
fn recarga_por_memoria_vem_desligada_de_fabrica() {
    let mut a = App::novo();
    assert_eq!(a.n.estado()["memory"]["enabled"], json!(false), "o app em Rust entrega a recarga desligada");
    a.conectar(json!({ "nick": "Ana", "huntSlug": "rota-1" }));
    a.sonda();
    base_baixa(&mut a);
    a.avancar(16 * 60_000);
    a.sonda();
    a.medir(900);
    assert_eq!(a.recargas(), 0, "sem a pessoa ligar, nada é recarregado");
}

#[test]
fn recarga_nao_acontece_no_login() {
    // Reprodução da revisão: consulta inGame=false, base aos 5 min (300 MB) e 900 MB depois de mais 16 min.
    let mut a = App::novo_com_recarga();
    let login = json!({ "inGame": false, "taken": false, "alert": null, "vote": false, "purchases": [] });
    a.sonda_valor(login.clone());
    assert_eq!(a.n.estado()["accounts"][0]["game"]["place"], json!("login"));
    a.avancar(5 * 60_000);
    a.sonda_valor(login.clone());
    a.medir(300);
    assert_eq!(a.recargas(), 0);
    a.avancar(16 * 60_000);
    a.sonda_valor(login);
    a.medir(900);
    assert_eq!(a.n.estado()["accounts"][0]["game"]["place"], json!("login"));
    assert_eq!(a.recargas(), 0, "a tela de login não pode ser interrompida pela recarga");
    assert!(!a.n.estado()["game"]["recent"].as_array().unwrap().iter().any(|r| r["text"].as_str().is_some_and(|t| t.contains("Recarregada"))));
}

#[test]
fn login_volta_a_permitir_depois_de_nova_confirmacao_valida() {
    let mut a = App::novo_com_recarga();
    let login = json!({ "inGame": false, "taken": false, "alert": null, "vote": false, "purchases": [] });
    a.sonda_valor(login.clone());
    a.avancar(5 * 60_000);
    a.sonda_valor(login.clone());
    a.medir(300);
    a.avancar(16 * 60_000);
    a.sonda_valor(login);
    a.medir(900);
    assert_eq!(a.recargas(), 0);
    // A pessoa entrou de novo: nova consulta válida em caça.
    a.conectar(json!({ "nick": "Ana", "huntSlug": "rota-1" }));
    a.sonda();
    a.medir(900);
    assert_eq!(a.recargas(), 1, "com nova confirmação válida, a recarga é permitida");
}

#[test]
fn recarga_nao_acontece_em_outro_lugar() {
    let mut a = App::novo_com_recarga();
    // Sem huntSlug, sem Centro, sem casa, sem Torre: o jogo está em "outro".
    a.conectar(json!({ "nick": "Ana" }));
    a.sonda();
    assert_eq!(a.n.estado()["accounts"][0]["game"]["place"], json!("outro"));
    base_baixa(&mut a);
    a.avancar(16 * 60_000);
    a.sonda();
    a.medir(900);
    assert_eq!(a.recargas(), 0, "fora de caça, Centro ou casa não recarrega");
}

#[test]
fn recarga_nao_acontece_com_leitura_falha() {
    // Reprodução: consulta válida em caça, base e avanço, depois a consulta volta null antes dos 900 MB.
    let mut a = App::pronto_para_recarregar();
    base_baixa(&mut a);
    a.avancar(16 * 60_000);
    a.sonda();
    a.sonda_sem_resposta();
    assert_eq!(a.n.estado()["accounts"][0]["game"]["place"], json!("hunt"), "a tela ainda mostra a leitura antiga");
    a.medir(900);
    assert_eq!(a.recargas(), 0, "leitura que falhou não autoriza recarga");
}

#[test]
fn recarga_nao_acontece_com_leitura_velha() {
    let mut a = App::pronto_para_recarregar();
    base_baixa(&mut a);
    a.avancar(16 * 60_000);
    a.sonda();
    a.avancar(60_001); // mais de um minuto sem consulta válida
    a.medir(900);
    assert_eq!(a.recargas(), 0, "leitura velha não autoriza recarga");
    a.sonda(); // nova confirmação válida
    a.medir(900);
    assert_eq!(a.recargas(), 1, "com leitura nova e válida volta a poder recarregar");
}

#[test]
fn troca_de_documento_invalida_a_recarga_ate_nova_confirmacao() {
    let mut a = App::pronto_para_recarregar();
    base_baixa(&mut a);
    a.avancar(16 * 60_000);
    a.sonda();
    a.n.pagina_comecou(0);
    a.n.tomar_efeitos();
    a.medir(900);
    assert_eq!(a.recargas(), 0, "página nova ainda sem leitura não autoriza recarga");
    a.sonda(); // nova consulta válida no documento novo
    a.medir(900);
    assert_eq!(a.recargas(), 1, "depois de nova leitura válida, a recarga é permitida");
}

#[test]
fn pagina_em_erro_nao_recarrega() {
    let mut a = App::pronto_para_recarregar();
    base_baixa(&mut a);
    a.avancar(16 * 60_000);
    a.sonda();
    a.n.pagina_falhou(0, -6);
    a.n.tomar_efeitos();
    a.medir(900);
    assert_eq!(a.recargas(), 0, "página que não abriu não é recarregada por memória");
}

#[test]
fn locais_autorizados_recarregam() {
    for (nome, estado) in [
        ("caça", json!({ "nick": "Ana", "huntSlug": "rota-1" })),
        ("Centro", json!({ "nick": "Ana", "noCentro": true })),
        ("casa", json!({ "nick": "Ana", "casa": { "dentro": true } })),
    ] {
        let mut a = App::novo_com_recarga();
        a.conectar(estado);
        a.sonda();
        base_baixa(&mut a);
        a.avancar(16 * 60_000);
        a.sonda();
        a.medir(900);
        assert_eq!(a.recargas(), 1, "{nome} é lugar permitido");
    }
}

#[test]
fn atividades_protegidas_nao_recarregam() {
    for (nome, estado) in [
        ("Torre", json!({ "nick": "Ana", "huntSlug": "rota-1", "torre": { "andar": 3 } })),
        ("arena", json!({ "nick": "Ana", "huntSlug": "rota-1", "boss": { "arena": true } })),
        ("Místico", json!({ "nick": "Ana", "huntSlug": "rota-1", "mistico": true })),
        ("Safari", json!({ "nick": "Ana", "huntSlug": "rota-1", "safari": { "dentro": true } })),
    ] {
        let mut a = App::novo_com_recarga();
        a.conectar(estado);
        a.sonda();
        assert_ne!(a.n.estado()["accounts"][0]["game"]["place"], json!("hunt"), "{nome}");
        base_baixa(&mut a);
        a.avancar(16 * 60_000);
        a.sonda();
        a.medir(900);
        assert_eq!(a.recargas(), 0, "{nome} é atividade protegida");
    }
}

#[test]
fn lugar_desconhecido_nao_recarrega() {
    let mut a = App::novo_com_recarga();
    // Consulta diz que está no jogo, mas ainda não há campos (lugar desconhecido).
    a.sonda();
    assert!(a.n.estado()["accounts"][0]["game"]["place"].is_null());
    base_baixa(&mut a);
    a.avancar(16 * 60_000);
    a.sonda();
    a.medir(900);
    assert_eq!(a.recargas(), 0);
}

#[test]
fn sessao_tomada_nao_recarrega_ate_nova_confirmacao() {
    let mut a = App::pronto_para_recarregar();
    base_baixa(&mut a);
    a.avancar(16 * 60_000);
    let mut tomada = App::pagina();
    tomada["taken"] = json!(true);
    a.sonda_valor(tomada);
    a.medir(900);
    assert_eq!(a.recargas(), 0, "sessão tomada não é recarregada");
    a.sonda(); // o jogo confirmou de novo que a sessão é desta conta
    a.medir(900);
    assert_eq!(a.recargas(), 1, "nova leitura válida volta a permitir");
}

#[test]
fn consulta_adiada_invalida_a_recarga() {
    let mut a = App::pronto_para_recarregar();
    base_baixa(&mut a);
    a.avancar(16 * 60_000);
    a.sonda();
    // A página começou a trocar de documento bem na hora da consulta: a leitura anterior não vale mais.
    a.n.comando(Tela::Trilho, "open-section", Some(&json!("summary"))).unwrap();
    let ficha = a
        .n
        .tomar_efeitos()
        .into_iter()
        .find_map(|e| if let Efeito::Consultar { conta: 0, ficha } = e { Some(ficha) } else { None })
        .expect("consulta da conta 1");
    a.n.consulta_adiada(0, ficha);
    a.n.comando(Tela::Trilho, "close-panels", None).unwrap();
    a.n.tomar_efeitos();
    a.medir(900);
    assert_eq!(a.recargas(), 0, "consulta adiada pela página abrindo não autoriza recarga");
}

// ---- A2: conferir se a conta voltou à caça e avisar uma vez se não voltou; erro de recarga sem sucesso falso.

fn recarregar_por_memoria(a: &mut App, mb: u64) {
    base_baixa(a);
    a.avancar(16 * 60_000);
    a.sonda();
    a.medir(mb);
    let efeitos = a.n.tomar_efeitos();
    assert!(
        efeitos.contains(&Efeito::Recarregar { conta: 0, sem_cache: false, por_memoria: true }),
        "sem pedido de recarga por memória: {efeitos:?}"
    );
    a.n.recarga_de_memoria_confirmada(0);
}

fn recentes(a: &App) -> Vec<Value> {
    a.n.estado()["game"]["recent"].as_array().cloned().unwrap_or_default()
}

fn textos(a: &App) -> Vec<String> {
    recentes(a).iter().map(|r| r["text"].as_str().unwrap_or_default().to_string()).collect()
}

#[test]
fn falha_ao_recarregar_nao_anuncia_sucesso_nem_confere_retorno() {
    let mut a = App::pronto_para_recarregar();
    base_baixa(&mut a);
    a.avancar(16 * 60_000);
    a.sonda();
    a.medir(900);
    let efeitos = a.n.tomar_efeitos();
    assert!(efeitos.contains(&Efeito::Recarregar { conta: 0, sem_cache: false, por_memoria: true }));
    assert!(!textos(&a).iter().any(|t| t.contains("Recarregada")), "não anuncia antes de o app confirmar");
    a.n.recarga_de_memoria_falhou(0, "código 0x1");
    let e = a.n.estado();
    assert_eq!(e["accounts"][0]["status"], json!("Falha ao recarregar."));
    assert_eq!(e["accounts"][0]["linkStatus"], json!(""));
    assert_eq!(e["accounts"][0]["game"]["reload"], Value::Null);
    assert!(!textos(&a).iter().any(|t| t.contains("Recarregada")), "falha não pode virar sucesso");
    let log = a.n.comando(Tela::Principal, "log-read", None).unwrap().as_str().unwrap().to_string();
    assert!(log.contains("Conta 01: não foi possível recarregar (código 0x1)"), "{log}");
    // Três minutos depois, nada de conferência de volta: a recarga nem aconteceu.
    a.avancar(181_000);
    let login = json!({ "inGame": false, "taken": false, "alert": null, "vote": false, "purchases": [] });
    a.sonda_valor(login);
    a.n.bater();
    assert!(!textos(&a).iter().any(|t| t.contains("não voltou")), "{:?}", textos(&a));
}

#[test]
fn aviso_unico_quando_a_conta_nao_volta_para_a_hunt() {
    let mut a = App::pronto_para_recarregar();
    recarregar_por_memoria(&mut a, 900);
    assert!(textos(&a).iter().any(|t| t.contains("Recarregada para liberar memória (900 MB).")));
    // O app recarregou a página; três minutos depois a conta está no login.
    a.n.pagina_comecou(0);
    a.n.pagina_abriu(0, 200);
    a.avancar(181_000);
    let login = json!({ "inGame": false, "taken": false, "alert": null, "vote": false, "purchases": [] });
    a.sonda_valor(login.clone());
    a.n.bater();
    let lista = recentes(&a);
    let aviso = lista.iter().find(|r| r["text"].as_str().is_some_and(|t| t.contains("não voltou para a hunt"))).expect("aviso de não retorno");
    assert_eq!((&aviso["type"], &aviso["account"]), (&json!("quedas"), &json!(0)));
    assert_eq!(aviso["text"], json!("Recarregada para liberar memória, mas não voltou para a hunt rota-1. Confira a conta."));
    // A notificação do Windows sai em lote, depois de 4 s.
    a.avancar(4_000);
    a.n.bater();
    let notificacoes: Vec<_> = a
        .n
        .tomar_efeitos()
        .into_iter()
        .filter_map(|e| if let Efeito::Notificar(n) = e { Some(n) } else { None })
        .collect();
    assert!(
        notificacoes.iter().any(|n| n.conta == Some(0) && n.texto.contains("não voltou para a hunt rota-1")),
        "{notificacoes:?}"
    );
    // Insistir no tempo não repete o aviso.
    for _ in 0..3 {
        a.avancar(60_000);
        a.sonda_valor(login.clone());
        a.n.bater();
    }
    assert_eq!(textos(&a).iter().filter(|t| t.contains("não voltou para a hunt")).count(), 1);
}

#[test]
fn aviso_de_nao_retorno_sai_com_a_janela_escondida_na_bandeja() {
    let mut a = App::pronto_para_recarregar();
    a.n.comando(Tela::Principal, "tray-mode", Some(&json!(true))).unwrap();
    a.n.tomar_efeitos();
    recarregar_por_memoria(&mut a, 900);
    a.n.janela_visivel(false);
    a.n.tomar_efeitos();
    a.n.pagina_comecou(0);
    a.n.pagina_abriu(0, 200);
    a.avancar(181_000);
    let login = json!({ "inGame": false, "taken": false, "alert": null, "vote": false, "purchases": [] });
    a.sonda_valor(login);
    a.n.bater();
    a.avancar(4_000);
    a.n.bater();
    let notificacoes: Vec<_> = a
        .n
        .tomar_efeitos()
        .into_iter()
        .filter_map(|e| if let Efeito::Notificar(n) = e { Some(n) } else { None })
        .collect();
    assert!(
        notificacoes.iter().any(|n| n.conta == Some(0) && n.texto.contains("não voltou para a hunt")),
        "na bandeja o aviso continua saindo: {notificacoes:?}"
    );
}

#[test]
fn volta_para_a_hunt_avisa_uma_vez_e_nao_manda_notificacao() {
    let mut a = App::pronto_para_recarregar();
    recarregar_por_memoria(&mut a, 900);
    a.n.pagina_comecou(0);
    a.n.pagina_abriu(0, 200);
    a.avancar(181_000);
    a.sonda(); // de novo em caça
    a.n.bater();
    let lista = recentes(&a);
    let voltou = lista.iter().find(|r| r["text"].as_str().is_some_and(|t| t.contains("Voltou para a hunt"))).expect("aviso de volta");
    assert_eq!((&voltou["type"], &voltou["account"]), (&json!("memoria"), &json!(0)));
    assert_eq!(voltou["text"], json!("Voltou para a hunt depois da recarga (900 MB liberados)."));
    assert!(!textos(&a).iter().any(|t| t.contains("não voltou")));
    a.avancar(4_000);
    a.n.bater();
    let notificacoes = a.n.tomar_efeitos().into_iter().filter(|e| matches!(e, Efeito::Notificar(_))).count();
    assert_eq!(notificacoes, 0, "o retorno à caça fica só em Atividade");
    for _ in 0..3 {
        a.avancar(60_000);
        a.sonda();
        a.n.bater();
    }
    assert_eq!(textos(&a).iter().filter(|t| t.contains("Voltou para a hunt")).count(), 1);
}

#[test]
fn recarga_no_centro_nao_confere_retorno_a_hunt() {
    let mut a = App::novo_com_recarga();
    a.conectar(json!({ "nick": "Ana", "noCentro": true }));
    a.sonda();
    recarregar_por_memoria(&mut a, 900);
    a.n.pagina_comecou(0);
    a.n.pagina_abriu(0, 200);
    a.avancar(181_000);
    let login = json!({ "inGame": false, "taken": false, "alert": null, "vote": false, "purchases": [] });
    a.sonda_valor(login);
    a.n.bater();
    assert!(!textos(&a).iter().any(|t| t.contains("não voltou") || t.contains("Voltou para a hunt")));
}
