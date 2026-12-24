//! Arquivos em disco de verdade: o que o Rust grava é byte a byte o que o JS grava.
//! Com `DADOS_SAIDA=<pasta>` os arquivos ficam lá para `conferir-js.cjs` abrir com o JS.
mod comum;
use comum::*;
use dados::estoque;
use dados::estoque_resumo::{Persistencia, ResumoEstoque};
use dados::history::{self, Opcoes};
use dados::js::Js;
use dados::period_summary::*;
use dados::tempo::{Dia, Fuso};
use std::io::Write;
use std::path::PathBuf;

struct Utc;
impl Fuso for Utc {
    fn deslocamento_ms(&self, _: i64) -> i64 {
        0
    }
}

struct Real;
fn erro(e: std::io::Error) -> ErroDisco {
    ErroDisco { nao_existe: e.kind() == std::io::ErrorKind::NotFound, mensagem: e.to_string() }
}
impl Disco for Real {
    fn tamanho(&mut self, c: &str) -> Result<u64, ErroDisco> {
        std::fs::metadata(c).map(|m| m.len()).map_err(erro)
    }
    fn ler(&mut self, c: &str) -> Result<Vec<u8>, ErroDisco> {
        std::fs::read(c).map_err(erro)
    }
    fn gravar_restrito(&mut self, c: &str, texto: &str) -> Result<(), ErroDisco> {
        let mut opcoes = std::fs::OpenOptions::new();
        opcoes.write(true).create(true).truncate(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut opcoes, 0o600);
        opcoes.open(c).and_then(|mut f| f.write_all(texto.as_bytes())).map_err(erro)
    }
    fn renomear(&mut self, de: &str, para: &str) -> Result<(), ErroDisco> {
        std::fs::rename(de, para).map_err(erro)
    }
}

struct Prefs(String);
impl Persistencia for Prefs {
    fn gravar(&mut self, prefs: &Js) -> Result<(), ()> {
        std::fs::write(&self.0, prefs.stringify()).map_err(drop)
    }
    fn avisar(&mut self, _: &str) {}
}

const T0: i64 = 1_796_947_140_000; // 2026-12-10T23:59:00Z

fn pasta() -> (PathBuf, bool) {
    match std::env::var_os("DADOS_SAIDA") {
        Some(p) => (p.into(), true),
        None => (std::env::temp_dir().join(format!("dados-compat-{}", std::process::id())), false),
    }
}

#[test]
fn arquivos_em_disco_real() {
    let f = fixture(include_str!("fixtures/compatibilidade.json"));
    let (dir, manter) = pasta();
    std::fs::create_dir_all(&dir).unwrap();
    let caminho = |nome: &str| dir.join(nome).to_str().unwrap().to_string();

    // period-stats.json criado do zero pelo Rust.
    let arquivo = caminho("period-stats.json");
    let _ = std::fs::remove_file(&arquivo);
    let mut store = Store::open(&arquivo, &mut Real);
    for i in 0..=6_i64 {
        for conta in 0..2_i64 {
            let sessao = Js::obj([
                ("ms", ((i * 20000) as f64).into()),
                ("gold", ((50 + i * (conta + 1)) as f64).into()),
                ("xpTreinador", ((900 + i * 1000) as f64).into()),
            ]);
            let leitura = Js::obj([("inGame", true.into()), ("nick", "sintético".into()), ("session", sessao)]);
            store.sample(conta, Some(&leitura), true, T0 + i * 20000, 1, &Utc).unwrap();
        }
    }
    store.record(0, 2, T0, &Utc).unwrap();
    store.record(1, 0, T0 + 120_000, &Utc).unwrap();
    store.flush(&mut Real).unwrap();
    assert!(store.claim(Tipo::Diario, &["2026-12-10".into()], &mut Real).unwrap());
    let gravado = std::fs::read_to_string(&arquivo).unwrap();
    assert_eq!(gravado, texto(campo(&f, "periodStats")));
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(std::fs::metadata(&arquivo).unwrap().permissions().mode() & 0o777, 0o600);
    }
    // Reabre o próprio arquivo: a reserva não se repete.
    assert!(!Store::open(&arquivo, &mut Real).claim(Tipo::Diario, &["2026-12-10".into()], &mut Real).unwrap());

    let opcoes = Opcoes { hoje: Dia::de_chave("2026-12-11"), contas: Some(2.0), privado: false };
    let csv = history::csv(&store.snapshot().unwrap().para_js(), opcoes).unwrap();
    assert_eq!(csv, texto(campo(&f, "csv")));
    std::fs::write(caminho("historico.csv"), &csv).unwrap();

    // Arquivos gravados pelas versões antigas, atualizados pelo Rust.
    for (nome, conteudo) in [
        ("period-stats-do-legado.json", include_str!("fixtures/period-stats-legado.json")),
        ("period-stats-da-1.3.json", include_str!("fixtures/period-stats-1.3.json")),
    ] {
        let arquivo = caminho(nome);
        std::fs::write(&arquivo, conteudo).unwrap();
        let mut store = Store::open(&arquivo, &mut Real);
        let dias = store.snapshot().unwrap().dias.len();
        store.record(2, 2, T0 + 10 * 86_400_000, &Utc).unwrap(); // um dia novo
        store.flush(&mut Real).unwrap();
        assert_eq!(Store::open(&arquivo, &mut Real).snapshot().unwrap().dias.len(), dias + 1);
    }

    // preferences.json com o controle do resumo.
    let mut prefs = Js::parse(r#"{"accountCount":2,"names":["Conta 1","Conta 2"]}"#).unwrap();
    let mut disco = Prefs(caminho("preferences.json"));
    let mut resumo = ResumoEstoque::default();
    let t = T0 as f64;
    let token = resumo.marcar_tentativa(&mut prefs, 0, t, &mut disco);
    resumo.confirmar(&mut prefs, 0, token, true, t + 2000.0, &mut disco);
    let token = resumo.marcar_tentativa(&mut prefs, 1, t + 1000.0, &mut disco);
    resumo.confirmar(&mut prefs, 1, token, false, t + 3000.0, &mut disco);
    assert_eq!(prefs.stringify(), texto(campo(&f, "preferencias")));

    // Estado do estoque serializado (com `at` fracionário e nome com aspas).
    let mut estado = estoque::estado_inicial();
    let entrada = |i: f64| {
        Js::parse(&format!(
            r#"{{"balls":{{"1":{}}},"items":{{"10":{}}},"automation":{{"ballIds":[1],"potionIds":[10]}},"catalogoBolas":{{"1":"Poké \"Bola\""}}}}"#,
            500.0 - i * 7.0,
            90.0 - i
        ))
        .unwrap()
    };
    for i in 0..8 {
        let agora = t + f64::from(i) * 240_000.0 + 0.5;
        estado = estoque::registrar(&estado.para_js(), &entrada(f64::from(i)), agora, &Js::Null);
    }
    let serializado = estoque::serializar(&estado.para_js());
    assert_eq!(serializado, texto(campo(&f, "estoque")));
    std::fs::write(caminho("estoque.json"), serializado).unwrap();

    if !manter {
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
