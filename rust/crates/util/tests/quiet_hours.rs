use serde_json::Value;
use util::quiet_hours::{
    defaults, in_window, is_quiet, local_minute, minutes_of, options_of, outing, privacy_of,
    private_const, quiet_of, silences, valid_options, with_options,
};

fn opcional(v: Option<Value>) -> Value {
    match v {
        Some(x) => x,
        None => Value::Null,
    }
}

fn marcado(v: Option<i64>) -> Value {
    match v {
        Some(n) => serde_json::json!(n),
        None => serde_json::json!(null),
    }
}

#[test]
fn igual_ao_original() {
    let cases: Vec<Value> = serde_json::from_str(include_str!("fixtures/quiet-hours.json")).unwrap();
    assert!(cases.len() >= 170);
    for case in cases {
        match case["op"].as_str().unwrap() {
            "minutesOf" => assert_eq!(marcado(minutes_of(&case["entrada"])), case["minutesOf"], "{case}"),
            "inWindow" => assert_eq!(in_window(&case["start"], &case["end"], &case["minute"]), case["inWindow"].as_bool().unwrap(), "{case}"),
            "isQuiet" => assert_eq!(is_quiet(&case["settings"], &case["date"]), case["isQuiet"].as_bool().unwrap(), "{case}"),
            "silences" => assert_eq!(silences(&case["settings"], &case["types"], &case["date"]), case["silences"].as_bool().unwrap(), "{case}"),
            "outing" => assert_eq!(outing(&case["privateAlerts"], &case["title"], &case["text"]), case["outing"], "{case}"),
            "quietOf" => assert_eq!(quiet_of(&case["entrada"]), case["quietOf"], "{case}"),
            "privacyOf" => assert_eq!(privacy_of(&case["entrada"]), case["privacyOf"].as_bool().unwrap(), "{case}"),
            "optionsOf" => {
                assert_eq!(opcional(options_of(&case["entrada"])), case["optionsOf"], "{case}");
                assert_eq!(valid_options(&case["entrada"]), case["validOptions"].as_bool().unwrap(), "{case}");
            }
            "withOptions" => assert_eq!(opcional(with_options(&case["settings"], &case["entrada"])), case["withOptions"], "{case}"),
            outra => panic!("op desconhecida: {outra}"),
        }
    }
}

#[test]
fn constantes() {
    assert_eq!(defaults()["start"], "23:00");
    assert_eq!(private_const()["text"], "Aviso de uma conta");
    // localMinute de data inválida é nulo.
    assert_eq!(local_minute(&Value::Null), None);
}

/// Contraprova da revisão (24/12): o JSON real traz 5.0 com casa decimal, e o JS aceita
/// como inteiro (Number.isInteger(5.0) === true). Testa o literal do JSON, não um
/// inteiro normalizado pelo caminho.
#[test]
fn contraprovas_da_revisao() {
    let caso: Value = serde_json::from_str(r#"{"start":"00:00","end":"01:00","minute":5.0}"#).unwrap();
    assert!(in_window(&caso["start"], &caso["end"], &caso["minute"]));
    let teto: Value = serde_json::from_str(r#"{"minute":1439.0}"#).unwrap();
    assert!(in_window(&serde_json::json!("23:00"), &serde_json::json!("07:00"), &teto["minute"]));
    // Continua recusando o que o JS recusa.
    assert!(!in_window(&serde_json::json!("00:00"), &serde_json::json!("01:00"), &serde_json::json!(5.5)));
    assert!(!in_window(&serde_json::json!("00:00"), &serde_json::json!("01:00"), &serde_json::json!("5")));
    assert!(!in_window(&serde_json::json!("00:00"), &serde_json::json!("01:00"), &serde_json::json!(-5.0)));
}
