//! Paridade com a fixture congelada do JS original (mesma de exp/rust-nucleo-regras, 2bcab3d).
use nucleo_real::{site_policy, url_policy};
use serde_json::Value;

fn indefinido(v: &Value) -> bool {
    v.as_str() == Some("__undefined__")
}

/// Host internacionalizado: o Rust recusa sempre, mesmo quando o JS permite (lado seguro).
fn idn(u: &str) -> bool {
    url::Url::parse(u).ok().and_then(|u| u.host_str().map(|h| h.split('.').any(|l| l.starts_with("xn--")))).unwrap_or(false)
}

#[test]
fn site_policy_igual_ao_original() {
    let fx: Value = serde_json::from_str(include_str!("fixtures/site_policy.json")).unwrap();
    let mut tolerados = [0usize; 3];
    for (k, (nome, f)) in [("login", url_policy::login_url as fn(&Value) -> bool), ("account", url_policy::account_url)].into_iter().enumerate() {
        for caso in fx[nome].as_array().unwrap() {
            let url = if indefinido(&caso["url"]) { Value::Null } else { caso["url"].clone() };
            let (rust, js) = (f(&url), caso["saida"].as_bool().unwrap());
            if js && !rust && idn(url.as_str().unwrap_or("")) {
                tolerados[k] += 1;
            } else {
                assert_eq!(rust, js, "{nome} {caso}");
            }
        }
    }
    let votos: Vec<&str> = fx["votos"].as_array().unwrap().iter().filter_map(Value::as_str).collect();
    let eh_voto = |u: &str| votos.contains(&u);
    for caso in fx["checks"].as_array().unwrap() {
        let evento = if indefinido(&caso["urlEvento"]) { None } else { caso["urlEvento"].as_str() };
        let alvo = caso["alvo"].as_str().unwrap();
        let quadro = caso["mainFrame"].as_bool();
        let b = |k: &str| caso[k].as_bool().unwrap();
        for (redireciona, campo) in [(false, "navegacao"), (true, "redirect_saida")] {
            let rust = match site_policy::check(evento, alvo, redireciona, quadro, b("locked"), b("strict"), b("external"), &eh_voto) {
                site_policy::Navegacao::Segue => "segue".to_string(),
                site_policy::Navegacao::Bloqueia => "bloqueia".into(),
                site_policy::Navegacao::Voto(u) => format!("voto:{u}"),
                site_policy::Navegacao::Link(u) => format!("link:{u}"),
            };
            let js = caso["saida"][campo].as_str().unwrap();
            if rust != js && rust == "bloqueia" && idn(evento.unwrap_or(alvo)) {
                tolerados[2] += 1;
            } else {
                assert_eq!(rust, js, "{campo} {caso}");
            }
        }
    }
    assert_eq!(tolerados, [0, 3, 52], "recusas toleradas (login, conta, navegação)");
}
