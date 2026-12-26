//! Relatório flutuante: lugar da janela igual ao de `src/report.js`, abrir, fechar, faixa mini e o que ele mostra.
use ponte::nucleo::{Efeito, Mundo, Nucleo};
use ponte::relatorio::{normalizar, Lugar};
use ponte::telas::Tela;
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};
use std::sync::Arc;

const TELA: [f64; 4] = [0.0, 0.0, 1920.0, 1040.0];

struct Relogio(Arc<AtomicU64>);
impl Mundo for Relogio {
    fn agora(&self) -> f64 {
        1_766_600_000_000.0 + self.mono()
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
    pasta: PathBuf,
    passou: Arc<AtomicU64>,
}
impl App {
    fn novo(preferencias: Value) -> App {
        static PASTAS: AtomicU32 = AtomicU32::new(0);
        let pasta = std::env::temp_dir().join(format!("ponte-relatorio-{}-{}", std::process::id(), PASTAS.fetch_add(1, Ordering::SeqCst)));
        std::fs::create_dir_all(&pasta).unwrap();
        std::fs::write(pasta.join("preferences.json"), preferencias.to_string()).unwrap();
        App::abrir(pasta)
    }
    fn abrir(pasta: PathBuf) -> App {
        let passou = Arc::new(AtomicU64::new(0));
        let mut n = Nucleo::abrir(&pasta, "0.1.0", Box::new(Relogio(passou.clone())));
        n.janela_medida(1360.0, 900.0);
        for i in 0..4 {
            n.conta_pronta(i);
        }
        n.tomar_efeitos();
        App { n, pasta, passou }
    }
    fn pedir(&mut self, t: Tela, nome: &str, v: Option<Value>) -> Result<Value, String> {
        self.n.comando(t, nome, v.as_ref())
    }
    fn salvo(&self) -> Value {
        serde_json::from_str(&std::fs::read_to_string(self.pasta.join("preferences.json")).unwrap()).unwrap()
    }
    /// Só o que mexe em janela.
    fn janelas(&mut self) -> Vec<Efeito> {
        let mut e = self.n.tomar_efeitos();
        e.retain(|x| !matches!(x, Efeito::Publicar | Efeito::Organizar | Efeito::Zoom { .. }));
        e
    }
    fn ver(&self) -> Value {
        self.n.publicacao(Tela::Relatorio)
    }
}
impl Drop for App {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.pasta);
    }
}
fn lugar(x: f64, y: f64, largura: f64, altura: f64) -> Lugar {
    Lugar { x, y, largura, altura }
}

/// Igual em tudo, menos na escolha do monitor quando o modo muda: ver [`normalizar`]. Os casos diferentes são contados, e em
/// todos a janela fica no monitor que ela ocupava com o tamanho salvo (ou no principal, se não ocupava nenhum).
#[test]
fn lugar_da_janela_igual_ao_do_report_js() {
    let f: Value = serde_json::from_str(include_str!("fixtures/relatorio.json")).unwrap();
    let casos = f["lugares"].as_array().unwrap();
    assert!(casos.len() > 500);
    let mut diferentes = 0;
    for c in casos {
        let areas: Vec<[f64; 4]> = serde_json::from_value(c["areas"].clone()).unwrap();
        let l = normalizar(&c["salvo"], &areas, c["mini"] == true, c["contas"].as_u64().unwrap() as usize);
        let e = &c["esperado"];
        let n = |k: &str| e[k].as_f64().unwrap();
        let js = lugar(n("x"), n("y"), n("width"), n("height"));
        if l == js {
            continue;
        }
        diferentes += 1;
        let s = &c["salvo"];
        assert!((s["mini"] == true) != (c["mini"] == true), "mesmo modo: {c} {l:?}");
        assert_eq!((l.largura, l.altura), (js.largura, js.altura), "{c}");
        let [x, y, largura, altura] = ["x", "y", "width", "height"].map(|k| s[k].as_f64().unwrap());
        let ocupava = areas.iter().find(|[ax, ay, al, aa]| x < ax + al && x + largura > *ax && y < ay + aa && y + altura > *ay);
        let [ax, ay, al, aa] = *ocupava.unwrap_or(&areas[0]);
        assert!(l.x >= ax && l.x + l.largura <= ax + al && l.y >= ay && l.y + l.altura <= ay + aa, "{c} {l:?}");
    }
    assert_eq!(diferentes, 36);
}

#[test]
fn as_tres_telas_abrem_e_fecham_o_mesmo_relatorio() {
    let mut a = App::novo(json!({}));
    for (t, outra) in [(Tela::Trilho, Tela::Rodape), (Tela::Rodape, Tela::Principal), (Tela::Principal, Tela::Trilho)] {
        a.pedir(t, "report-toggle", None).unwrap();
        assert_eq!(a.janelas(), [Efeito::AbrirRelatorio]);
        assert_eq!((&a.n.estado()["reportOpen"], &a.n.publicacao(Tela::Rodape)["reportOpen"]), (&json!(true), &json!(true)));
        a.pedir(outra, "report-toggle", None).unwrap();
        assert_eq!(a.janelas(), [Efeito::FecharRelatorio]);
        assert_eq!((&a.n.estado()["reportOpen"], &a.n.publicacao(Tela::Rodape)["reportOpen"]), (&json!(false), &json!(false)));
        assert!(a.pedir(t, "report-toggle", Some(json!(true))).is_err());
    }
    // O X da janela, e um X que chega atrasado.
    a.pedir(Tela::Trilho, "report-toggle", None).unwrap();
    a.janelas();
    a.n.fechar_relatorio();
    a.n.fechar_relatorio();
    assert_eq!(a.janelas(), [Efeito::FecharRelatorio]);
}

#[test]
fn faixa_mini_troca_a_janela_e_guarda_o_lugar_de_antes() {
    let mut a = App::novo(json!({}));
    a.pedir(Tela::Principal, "report-toggle", None).unwrap();
    assert_eq!(a.n.lugar_do_relatorio(&[TELA]), (lugar(1620.0, 0.0, 300.0, 260.0), false));
    a.n.relatorio_movido(lugar(500.0, 400.0, 420.0, 300.0), &[TELA]);
    a.janelas();
    a.pedir(Tela::Relatorio, "report-mini", Some(json!(true))).unwrap();
    assert_eq!(a.janelas(), [Efeito::FecharRelatorio, Efeito::AbrirRelatorio]);
    let s = a.salvo();
    assert_eq!((&s["miniReport"], &s["reportBounds"]), (&json!(true), &json!({ "x": 500, "y": 400, "width": 420, "height": 300, "mini": false })));
    assert_eq!((a.ver()["mini"].clone(), a.n.estado()["miniReport"].clone()), (json!(true), json!(true)));
    // Mesma posição, com a altura da faixa e a largura das 4 contas.
    assert_eq!(a.n.lugar_do_relatorio(&[TELA]), (lugar(500.0, 400.0, 686.0, 28.0), true));
    // Pedir o modo em que já está não recria a janela; fechado, abre.
    a.pedir(Tela::Principal, "report-mini", Some(json!(true))).unwrap();
    assert_eq!(a.janelas(), []);
    a.pedir(Tela::Principal, "report-toggle", None).unwrap();
    a.janelas();
    a.pedir(Tela::Principal, "report-mini", Some(json!(false))).unwrap();
    assert_eq!(a.janelas(), [Efeito::AbrirRelatorio]);
    assert_eq!(a.n.estado()["reportOpen"], true);
}

#[test]
fn lugar_e_gravado_um_segundo_depois_do_ultimo_movimento_e_ao_fechar() {
    let mut a = App::novo(json!({}));
    a.pedir(Tela::Trilho, "report-toggle", None).unwrap();
    let passar = |a: &mut App, ms: u64| {
        a.passou.fetch_add(ms, Ordering::SeqCst);
        a.n.bater();
    };
    a.n.relatorio_movido(lugar(10.0, 10.0, 300.0, 260.0), &[TELA]);
    passar(&mut a, 900);
    a.n.relatorio_movido(lugar(20.0, 10.0, 300.0, 260.0), &[TELA]);
    passar(&mut a, 900);
    assert_eq!(a.salvo()["reportBounds"], Value::Null);
    passar(&mut a, 100);
    assert_eq!(a.salvo()["reportBounds"], json!({ "x": 20, "y": 10, "width": 300, "height": 260, "mini": false }));
    a.n.relatorio_movido(lugar(30.0, 10.0, 300.0, 260.0), &[TELA]);
    a.n.fechar_relatorio();
    assert_eq!(a.salvo()["reportBounds"]["x"], 30);
    // Fechar o app com o relatório aberto também guarda; um movimento depois de fechado não conta.
    a.n.relatorio_movido(lugar(99.0, 10.0, 300.0, 260.0), &[TELA]);
    a.pedir(Tela::Trilho, "report-toggle", None).unwrap();
    a.n.relatorio_movido(lugar(40.0, 10.0, 300.0, 260.0), &[TELA]);
    a.n.encerrar();
    assert_eq!(a.salvo()["reportBounds"]["x"], 40);
    // Aberto de novo, o app volta sem o relatório, que reabre no mesmo lugar.
    let mut b = App::abrir(a.pasta.clone());
    assert_eq!(b.n.estado()["reportOpen"], false);
    assert_eq!(b.n.lugar_do_relatorio(&[TELA]).0.x, 40.0);
    assert_eq!(b.janelas(), []);
}

#[test]
fn falha_ao_gravar_o_modo_nao_troca_a_janela() {
    let mut a = App::novo(json!({}));
    a.pedir(Tela::Trilho, "report-toggle", None).unwrap();
    a.janelas();
    let arquivo = a.pasta.join("preferences.json");
    std::fs::remove_file(&arquivo).unwrap();
    std::fs::create_dir(&arquivo).unwrap();
    std::fs::write(arquivo.join("x"), "").unwrap();
    assert!(a.pedir(Tela::Relatorio, "report-mini", Some(json!(true))).is_err());
    assert_eq!((a.janelas(), a.ver()["mini"].clone()), (vec![], json!(false)));
    // Fechar funciona mesmo sem conseguir gravar o lugar.
    a.n.relatorio_movido(lugar(1.0, 1.0, 300.0, 260.0), &[TELA]);
    a.n.fechar_relatorio();
    assert_eq!(a.janelas(), [Efeito::FecharRelatorio]);
}

#[test]
fn janela_que_nao_abre_nao_fica_marcada_como_aberta() {
    let mut a = App::novo(json!({}));
    a.pedir(Tela::Trilho, "report-toggle", None).unwrap();
    a.n.relatorio_nao_abriu("tempo esgotado");
    assert!(!a.n.relatorio_aberto() && a.n.estado()["reportOpen"] == false);
    assert!(a.pedir(Tela::Principal, "log-read", None).unwrap().as_str().unwrap().contains("O relatório flutuante não abriu (tempo esgotado)"));
}

#[test]
fn relatorio_mostra_as_contas_ligadas_e_so_faz_o_que_e_dele() {
    let mut a = App::novo(json!({ "names": ["Ana", "Bia", "Caio", "Duda"], "order": [2, 0, 1, 3], "enabled": [true, false, true, true], "privateAlerts": true }));
    // Fechado, a tela dele não manda em nada.
    for (nome, v) in [("report-open", None), ("report-mini", Some(json!(true))), ("report-focus", Some(json!(0)))] {
        assert_eq!(a.pedir(Tela::Relatorio, nome, v), Err("Comando inválido".into()), "{nome}");
    }
    a.pedir(Tela::Trilho, "report-toggle", None).unwrap();
    a.janelas();
    let r = a.ver();
    let nomes: Vec<&str> = r["accounts"].as_array().unwrap().iter().map(|c| c["name"].as_str().unwrap()).collect();
    assert_eq!(nomes, ["Caio", "Ana", "Duda"]);
    // Sem leitura, o indicador diz "aguardando" (o 0 ao lado é o do `cardOf` do app atual); memória sem medida é nula.
    assert_eq!((&r["accounts"][0]["pulse"], &r["accounts"][0]["memoryMb"], &r["totalMb"]), (&json!("waiting"), &Value::Null, &Value::Null));
    // O modo privado do arquivo vale: é ele que faz a faixa esconder as contas.
    assert_eq!(r["privateAlerts"], true);

    a.pedir(Tela::Relatorio, "report-focus", Some(json!(2))).unwrap();
    assert_eq!(a.janelas(), [Efeito::MostrarJanela, Efeito::FocarConta(2)]);
    assert_eq!(a.n.estado()["selected"], 2);
    // Pela faixa, a janela aparece sem mudar a conta escolhida.
    a.pedir(Tela::Relatorio, "report-open", None).unwrap();
    assert_eq!((a.janelas(), a.n.estado()["selected"].clone()), (vec![Efeito::MostrarJanela], json!(2)));
    for (nome, v) in [("report-focus", Some(json!(1))), ("report-focus", None), ("report-focus", Some(json!(0.5))), ("report-open", Some(json!(1))), ("report-mini", Some(json!(1))), ("report-mini", None),
        ("report-toggle", None), ("state", None), ("grid", None), ("enabled", Some(json!({ "id": 0, "enabled": false }))), ("refresh", Some(json!({ "id": 0 }))), ("open-section", Some(json!("settings")))] {
        assert!(a.pedir(Tela::Relatorio, nome, v).is_err(), "{nome}");
    }
    assert_eq!(a.janelas(), []);
}
