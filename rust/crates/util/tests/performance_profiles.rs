use serde_json::Value;
use util::performance_profiles::{active, apply, describe, restore, snapshot, valid};

#[test]
fn igual_ao_original() {
    let cases: Vec<Value> = serde_json::from_str(include_str!("fixtures/performance-profiles.json")).unwrap();
    assert!(cases.len() >= 100);
    for case in cases {
        match case["op"].as_str().unwrap() {
            "valid" => assert_eq!(valid(&case["id"]), case["valid"].as_bool().unwrap(), "{case}"),
            "active" | "describe" | "snapshot" => {
                let saida = match case["op"].as_str().unwrap() {
                    "active" => active(&case["config"]).map(|o| o.map(Value::from).unwrap_or(Value::Null)),
                    "describe" => describe(&case["config"]),
                    _ => snapshot(&case["config"]),
                };
                conferir(&saida, case.get("saida"), case.get("erro"), case.get("erroMsg"), "{case}");
            }
            "apply" => {
                let mut config = case["config"].clone();
                let saida = apply(&mut config, &case["id"]).map(|_| config.clone());
                conferir(&saida, case.get("configDepois"), case.get("erro"), case.get("erroMsg"), "{case}");
                if saida.is_ok() {
                    let esperado = case["id"].as_str().map(|s| Value::from(s)).unwrap_or(Value::Null);
                    assert_eq!(config.get("performanceProfile"), Some(&esperado), "{case}");
                }
            }
            "restore" => {
                let mut config = case["config"].clone();
                let saida = restore(&mut config, &case["snapshot"]).map(|_| config.clone());
                conferir(&saida, case.get("configDepois"), case.get("erro"), case.get("erroMsg"), "{case}");
            }
            outra => panic!("op desconhecida: {outra}"),
        }
    }
}

/// Esperado: valor de sucesso quando não há erro; senão a mensagem de erro do JS.
fn conferir(saida: &Result<Value, String>, esperado: Option<&Value>, erro: Option<&Value>, erro_msg: Option<&Value>, rotulo: &str) {
    // Convenção: o Rust devolve o nome do tipo do erro do JS (TypeError, RangeError)
    // ou a mensagem quando o original lança Error com texto.
    if let Some(erro_tipo) = erro.and_then(Value::as_str) {
        let esperado_erro = if erro_tipo == "Error" {
            erro_msg.and_then(Value::as_str).unwrap_or(erro_tipo)
        } else {
            erro_tipo
        };
        assert_eq!(saida.as_ref().err().map(String::as_str), Some(esperado_erro), "{rotulo}");
    } else {
        assert_eq!(saida.as_ref().ok(), esperado, "{rotulo}");
    }
}
