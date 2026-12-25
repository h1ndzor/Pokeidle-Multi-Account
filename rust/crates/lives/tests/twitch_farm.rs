//! Paridade com `src/twitch-farm.js`.
mod comum;
use comum::*;
use lives::twitch_farm::*;
use monitor::js::numero_json_opt;
use serde_json::{json, Value};

fn f() -> Value {
    fixture(include_str!("fixtures/twitch_farm.json"))
}

/// `undefined` (campo ausente) equivale a `null` em todas as entradas deste módulo.
fn v(caso: &Value) -> &Value {
    caso.get("v").unwrap_or(&Value::Null)
}

#[test]
fn configuracao_e_constantes() {
    let f = f();
    assert_eq!(f["constantes"]["PARTITION"], PARTITION);
    assert_eq!(f["constantes"]["CONSENT_TEXT"], CONSENT_TEXT);
    for caso in lista(&f, "configs") {
        assert_eq!(caso["valido"], valid_command_config(v(caso)), "{caso}");
        let c = normalize_config(v(caso));
        let obtido = json!({ "enabled": c.enabled, "acceptedRisk": c.accepted_risk, "autoClaim": c.auto_claim, "channel": c.channel });
        igual(&obtido, &caso["normal"], &caso.to_string());
    }
}

#[test]
fn pontos_e_leituras() {
    let f = f();
    let casos = lista(&f, "pontos");
    assert!(casos.iter().filter(|c| !c["saida"].is_null()).count() > 100, "a fixture precisa ter saldos válidos");
    for caso in casos {
        igual(&numero_json_opt(parse_points(v(caso))), &caso["saida"], &caso.to_string());
    }
    for caso in lista(&f, "leituras") {
        let l = sanitize_reading(v(caso));
        let obtido = json!({ "playing": l.playing, "points": numero_json_opt(l.points), "claimable": l.claimable });
        igual(&obtido, &caso["saida"], &caso.to_string());
    }
}

#[test]
fn roteiros_do_estado() {
    let f = f();
    for (n, roteiro) in lista(&f, "roteiros").iter().enumerate() {
        let mut farm = TwitchFarm::novo();
        for (k, p) in roteiro.as_array().unwrap().iter().enumerate() {
            let agora = p["agora"].as_f64().unwrap_or(f64::NAN);
            let mudou = match texto(&p["op"]) {
                "state" => false,
                "configure" => farm.configure(v(p)),
                "setConnected" => farm.set_connected(v(p) == &json!(true)),
                "startWatching" => farm.start_watching(),
                "stopWatching" => farm.stop_watching(),
                "applyReading" => farm.apply_reading(v(p), agora),
                "claimed" => farm.claimed(agora),
                "readingFailed" => farm.reading_failed(),
                op => panic!("{op}"),
            };
            assert_eq!(p["mudou"], mudou, "roteiro {n} passo {k}: {p}");
            igual(&farm.state().valor(), &p["estado"], &format!("roteiro {n} passo {k}: {}", p["op"]));
        }
    }
}
