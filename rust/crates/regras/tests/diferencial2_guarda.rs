//! Diferencial aleatório (semente 20261225): command-guard, políticas de endereço e a
//! decisão de navegação do guardAccount contra o JS original, via fixture congelada.
use regras::command_guard::allowed;
use regras::site_policy::{check, janela_nova, JanelaNova, Navegacao};
use regras::url_policy::{account_url, game_start, game_url, is_twitch_url, login_url, web_url};
use serde_json::{json, Value};

fn indefinido(v: &Value) -> Option<&Value> {
    if v.get("__undefined__") == Some(&Value::Bool(true)) { None } else { Some(v) }
}

#[test]
fn guarda_igual_ao_original() {
    let f: Value = serde_json::from_str(include_str!("fixtures/diferencial2_guarda.json")).unwrap();
    assert_eq!(f["seed"], 20261225);
    assert_eq!(f["jsFalhasGuarda"], 0, "o original lançou em algum caso");
    let casos = f["guarda"].as_array().unwrap();
    let mut verdadeiros = 0;
    for (i, c) in casos.iter().enumerate() {
        let tido = allowed(
            c[0].as_str().expect("origem"),
            &c[1],
            indefinido(&c[2]),
            c[3].as_bool().expect("travado"),
        );
        let esperado = c[4].as_bool().expect("saida");
        if esperado { verdadeiros += 1; }
        assert_eq!(tido, esperado, "guarda {i}: {}", c);
    }
    assert!(casos.len() >= 2500, "guarda: {}", casos.len());
    assert!(verdadeiros >= 100, "permitidos: {verdadeiros}");
}

#[test]
fn urls_iguais_ao_original() {
    let f: Value = serde_json::from_str(include_str!("fixtures/diferencial2_guarda.json")).unwrap();
    for (i, c) in f["urls"].as_array().unwrap().iter().enumerate() {
        let u = &c["u"];
        assert_eq!(game_url(u), c["game"].as_bool().unwrap(), "game {i}: {u}");
        assert_eq!(login_url(u), c["login"].as_bool().unwrap(), "login {i}: {u}");
        assert_eq!(is_twitch_url(u), c["twitch"].as_bool().unwrap(), "twitch {i}: {u}");
        assert_eq!(account_url(u), c["account"].as_bool().unwrap(), "account {i}: {u}");
        let config = json!({ "estritoSites": c["estrito"], "url": u });
        assert_eq!(game_start(&config), c["start"], "start {i}: {u}");
        match (u.as_str(), c["web"].as_object()) {
            (Some(s), Some(w)) => {
                let tido = web_url(s).unwrap_or_else(|_| panic!("web {i}: {s} devia ler"));
                assert_eq!(tido.protocol, w["protocol"].as_str().unwrap(), "web protocol {i}: {s}");
                assert_eq!(tido.username, w["username"].as_str().unwrap(), "web username {i}: {s}");
                assert_eq!(tido.password, w["password"].as_str().unwrap(), "web password {i}: {s}");
                assert_eq!(tido.hostname, w["hostname"].as_str().unwrap(), "web hostname {i}: {s}");
                assert_eq!(tido.port, w["port"].as_str().unwrap(), "web port {i}: {s}");
            }
            (Some(s), None) => assert!(web_url(s).is_err(), "web {i}: {s} devia falhar"),
            (None, None) => {}
            (None, Some(_)) => panic!("web {i}: caso estranho"),
        }
    }
}

fn navegacao_de(tido: &Navegacao) -> (String, Option<String>) {
    match tido {
        Navegacao::Segue => ("segue".into(), None),
        Navegacao::Bloqueia => ("bloqueia".into(), None),
        Navegacao::Voto(u) => ("voto".into(), Some(u.clone())),
        Navegacao::Link(u) => ("link".into(), Some(u.clone())),
    }
}

#[test]
fn navegacao_igual_ao_original() {
    let f: Value = serde_json::from_str(include_str!("fixtures/diferencial2_guarda.json")).unwrap();
    let votos: Vec<String> = f["votos"].as_array().unwrap().iter().map(|v| v.as_str().unwrap().to_string()).collect();
    let eh_voto = |u: &str| votos.iter().any(|v| v == u);
    for (i, c) in f["navegacao"].as_array().unwrap().iter().enumerate() {
        let mf = if c["mf"].is_null() { None } else { Some(c["mf"].as_bool().unwrap()) };
        let tido = check(
            c["ev"].as_str(),
            c["u"].as_str().unwrap(),
            c["redir"].as_bool().unwrap(),
            mf,
            c["locked"].as_bool().unwrap(),
            c["strict"].as_bool().unwrap(),
            c["external"].as_bool().unwrap(),
            &eh_voto,
        );
        let (dec, url) = navegacao_de(&tido);
        let esp = &c["saida"];
        assert_eq!(dec, esp[0].as_str().unwrap(), "navegacao {i}: {c}");
        match (url.as_deref(), esp.get(1)) {
            (None, None) => {}
            (Some(t), Some(e)) => assert_eq!(t, e.as_str().unwrap(), "navegacao {i}: url {c}"),
            _ => panic!("navegacao {i}: url desalinhada {c}"),
        }
    }
    for (i, c) in f["janela"].as_array().unwrap().iter().enumerate() {
        let tido = janela_nova(c["u"].as_str().unwrap(), c["locked"].as_bool().unwrap(), &eh_voto);
        let esp = &c["saida"];
        let ok = match (&tido, esp[0].as_str().unwrap()) {
            (JanelaNova::SoNega, "nega") => true,
            (JanelaNova::RespondeVoto, "voto") => true,
            (JanelaNova::AbreLink(u), "link") => esp.get(1).is_some_and(|e| e.as_str().unwrap() == u),
            _ => false,
        };
        assert!(ok, "janela {i}: {tido:?} vs {esp}");
    }
}