use hunt::evento::{parse_evento, MAX_BONUS, MAX_RESTA};
use serde_json::Value;

#[test]
fn igual_ao_original() {
    let dados: Value = serde_json::from_str(include_str!("fixtures/hunt_evento.json")).unwrap();
    let casos = dados["casos"].as_array().unwrap();
    assert!(casos.len() >= 100);
    for caso in casos {
        let entrada = caso.get("entrada").unwrap_or(&Value::Null);
        assert_eq!(
            parse_evento(entrada),
            caso["esperado"],
            "entrada: {}",
            entrada
        );
    }
    assert_eq!(dados["maximos"]["bonus"].as_f64(), Some(MAX_BONUS));
    assert_eq!(dados["maximos"]["resta"].as_f64(), Some(MAX_RESTA));
}
