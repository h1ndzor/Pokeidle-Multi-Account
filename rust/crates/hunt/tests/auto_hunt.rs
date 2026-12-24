use hunt::auto_hunt::{decide, history, valid_prefs, valid_slug, FRESH};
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
