use serde_json::Value;
use util::appearance::{appearance_of, set_appearance, set_palette, valid_appearance};

fn salvar(tipo: &str) -> impl FnOnce() -> Result<(), String> + '_ {
    move || if tipo == "erro" { Err("falha-save".into()) } else { Ok(()) }
}

#[test]
fn igual_ao_original() {
    let cases: Vec<Value> = serde_json::from_str(include_str!("fixtures/appearance.json")).unwrap();
    assert!(cases.len() >= 80);
    for case in cases {
        match case["op"].as_str().unwrap() {
            "appearanceOf" => assert_eq!(appearance_of(&case["entrada"]), case["appearanceOf"], "{case}"),
            "validAppearance" => assert_eq!(valid_appearance(&case["key"], &case["value"]), case["validAppearance"].as_bool().unwrap(), "{case}"),
            "setAppearance" => {
                let mut config = case["config"].clone();
                let mut erro = None;
                let chamada = |config: &mut Value| match case["key"].as_str().unwrap() {
                    "palette" => set_palette(config, &case["value"], salvar(case["save"].as_str().unwrap())),
                    k => set_appearance(config, k, &case["value"], salvar(case["save"].as_str().unwrap())),
                };
                match chamada(&mut config) {
                    Ok(()) => {}
                    Err(e) => erro = Some(e),
                }
                let esperado_erro = case.get("erro").and_then(Value::as_str);
                assert_eq!(erro.as_deref(), esperado_erro, "{case}");
                let depois = config.get("appearance").cloned().unwrap_or(Value::Null);
                assert_eq!(depois, case.get("appearanceDepois").cloned().unwrap_or(Value::Null), "{case}");
            }
            outra => panic!("op desconhecida: {outra}"),
        }
    }
}
