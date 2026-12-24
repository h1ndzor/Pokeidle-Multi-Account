use hunt::auto_hunt::{decide, history, valid_prefs, valid_slug, ErroDecidir, FRESH};
use serde_json::Value;

fn fixture() -> Value {
    serde_json::from_str(include_str!("fixtures/hunt_auto_hunt.json")).unwrap()
}

#[test]
fn constantes_iguais_as_do_original() {
    let dados = fixture();
    assert_eq!(dados["constantes"]["FRESH"].as_f64(), Some(FRESH));
}

#[test]
fn slug_e_preferencias_iguais_ao_original() {
    let dados = fixture();

    let slugs = dados["validSlug"].as_array().unwrap();
    assert!(slugs.len() >= 20);
    for c in slugs {
        assert_eq!(
            valid_slug(&c["valor"]),
            c["esperado"].as_bool().unwrap(),
            "validSlug({})",
            c["valor"]
        );
    }

    let prefs = dados["validPrefs"].as_array().unwrap();
    assert!(prefs.len() >= 10);
    for c in prefs {
        assert_eq!(
            valid_prefs(&c["valor"]),
            c["esperado"].as_bool().unwrap(),
            "validPrefs({})",
            c["valor"]
        );
    }
}

#[test]
fn history_igual_ao_original() {
    let dados = fixture();
    let casos = dados["history"].as_array().unwrap();
    assert!(casos.len() >= 25);
    for c in casos {
        let agora = c["agora"].as_f64().unwrap();
        let resultado = match c.get("linhas") {
            Some(linhas) => history(Some(linhas), agora),
            None => history(None, agora),
        };
        assert_eq!(resultado, c["esperado"], "history({:?}, {agora})", c.get("linhas"));
    }
}

#[test]
fn coercao_invalida_vira_err_sem_autorizar_troca() {
    let base = serde_json::json!({
        "enabled": true, "active": true, "inSchedule": true, "online": true,
        "place": "hunt", "slug": "rota-1", "xp": 0, "ready": true,
        "supplies": true, "access": true, "clear": true,
        "frameAt": 300000, "readAt": 300000, "placeFor": 300000,
        "switchEnabled": true, "connection": {}, "welcomed": true,
        "document": {}, "shortcut": true
    });
    let destino = serde_json::json!("rota-2");

    for attempts in [
        serde_json::json!([0, 1, {"toString": 0}]),
        serde_json::json!([0, 1, [{"toString": null}]]),
        serde_json::json!([0, 1, {"toString": "x"}]),
    ] {
        let mut s = base.clone();
        s["memory"] = serde_json::json!({ "attempts": attempts });
        assert_eq!(
            decide(&s, 300000.0, Some(&destino)),
            Err(ErroDecidir::CoercaoInvalida),
            "attempts={attempts}"
        );
    }

    // NaN comum (objeto sem `toString` proprio) nao vira erro: o elemento e
    // descartado e a troca acontece como nos controles.
    for attempts in [
        serde_json::json!([0, 1]),
        serde_json::json!([0, 1, {}]),
        serde_json::json!([0, 1, {"valueOf": 0}]),
    ] {
        let mut s = base.clone();
        s["memory"] = serde_json::json!({ "attempts": attempts });
        let saida = decide(&s, 300000.0, Some(&destino)).unwrap();
        assert_eq!(saida["action"].as_str(), Some("agir"));
        assert_eq!(saida["slug"].as_str(), Some("rota-2"));
        assert_eq!(
            saida["memory"]["attempts"],
            serde_json::json!([0, 1, 300000])
        );
    }

    // Controle: tres tentativas validas pausam, como no JS.
    let mut s = base;
    s["memory"] = serde_json::json!({ "attempts": [0, 1, 2] });
    assert_eq!(
        decide(&s, 300000.0, Some(&destino)).unwrap()["action"].as_str(),
        Some("pausar")
    );
}

#[test]
fn coercao_invalida_na_comparacao_de_since_vira_err() {
    let base = serde_json::json!({
        "enabled": true, "active": true, "inSchedule": true, "online": true,
        "place": "centro", "slug": "rota-1", "xp": 0, "ready": true,
        "supplies": true, "access": true, "clear": true,
        "frameAt": 300000, "readAt": 300000, "placeFor": 300000
    });
    let memoria = serde_json::json!({
        "attempts": [], "used": false, "failed": false, "since": 0,
        "readAt": 299000, "frameAt": 299000, "xp": 0, "slug": "rota-1"
    });

    for since in [
        serde_json::json!({"toString": 0}),
        serde_json::json!([{"toString": null}]),
    ] {
        let mut s = base.clone();
        s["memory"] = memoria.clone();
        s["memory"]["since"] = since.clone();
        assert_eq!(
            decide(&s, 300000.0, None),
            Err(ErroDecidir::CoercaoInvalida),
            "since={since}"
        );
    }

    for entered_at in [
        serde_json::json!({"toString": 0}),
        serde_json::json!([{"toString": null}]),
    ] {
        let mut s = base.clone();
        s["memory"] = memoria.clone();
        s["enteredAt"] = entered_at.clone();
        assert_eq!(
            decide(&s, 300000.0, None),
            Err(ErroDecidir::CoercaoInvalida),
            "enteredAt={entered_at}"
        );
        // Mesmo sem `prev.since`, o JS converte `entered` e lanca.
        s["memory"].as_object_mut().unwrap().remove("since");
        assert_eq!(
            decide(&s, 300000.0, None),
            Err(ErroDecidir::CoercaoInvalida),
            "since ausente, enteredAt={entered_at}"
        );
    }

    // NaN comum: objeto sem `toString` proprio nao lanca; segue o fluxo normal.
    for since in [serde_json::json!({}), serde_json::json!({"valueOf": 0})] {
        let mut s = base.clone();
        s["memory"] = memoria.clone();
        s["memory"]["since"] = since.clone();
        let saida = decide(&s, 300000.0, None).unwrap();
        assert_eq!(saida["action"].as_str(), Some("esperar"));
    }
}

#[test]
fn decisoes_diretas_iguais_as_do_original() {
    let dados = fixture();
    let casos = dados["casos"].as_array().unwrap();
    assert!(casos.len() >= 300);
    for c in casos {
        let s = c.get("s").unwrap_or(&Value::Null);
        let agora = c["agora"].as_f64().unwrap();
        let destino = c.get("destination");
        let resultado = decide(s, agora, destino);
        if c.get("erro").is_some() {
            assert!(resultado.is_err(), "esperava erro em s={}", s);
        } else {
            assert_eq!(
                resultado.unwrap(),
                c["saida"],
                "decide({}, {agora}, {:?})",
                s,
                destino
            );
        }
    }
}

#[test]
fn roteiros_com_memoria_encadeada() {
    let dados = fixture();
    let roteiros = dados["roteiros"].as_array().unwrap();
    assert!(roteiros.len() >= 5);
    let mut passos = 0usize;
    for roteiro in roteiros {
        let mut memoria = Value::Null;
        for passo in roteiro["passos"].as_array().unwrap() {
            let mut s = passo["s"].clone();
            match &mut s {
                Value::Object(mapa) => {
                    mapa.insert("memory".to_string(), memoria.clone());
                }
                _ => panic!("estado do roteiro não é objeto"),
            }
            let agora = passo["agora"].as_f64().unwrap();
            let destino = passo.get("destination");
            let resultado = decide(&s, agora, destino);
            let saida_esperada = &passo["saida"];
            if saida_esperada.get("erro").is_some() {
                assert!(resultado.is_err(), "{}: esperava erro", roteiro["nome"]);
                break;
            }
            let saida = resultado.unwrap_or_else(|e| panic!("{}: erro {e:?}", roteiro["nome"]));
            assert_eq!(
                saida, *saida_esperada,
                "{} passo {passos}: s={}",
                roteiro["nome"],
                s
            );
            memoria = saida["memory"].clone();
            passos += 1;
        }
    }
    assert!(passos >= 30);
}
