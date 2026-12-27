//! Diferencial aleatório (semente 20261225) das operações assinadas do celular contra o
//! JS original, via fixture congelada.
use remoto::mobile_actions::{parse_confirm_op, parse_intent_op, valid_op};
use serde_json::Value;

#[test]
fn ops_iguais_ao_original() {
    let f: Value = serde_json::from_str(include_str!("fixtures/diferencial2_mobile_ops.json")).unwrap();
    assert_eq!(f["seed"], 20261225);
    let casos = f["ops"].as_array().unwrap();
    let mut validos = 0;
    for (i, c) in casos.iter().enumerate() {
        let op = c[0].as_str().unwrap_or_else(|| panic!("op {i} não é texto"));
        let tido = parse_intent_op(op);
        match (&tido, &c[1]) {
            (None, Value::Null) => {}
            (Some((acao, conta)), esp) => {
                let esp = esp.as_array().unwrap_or_else(|| panic!("intent {i}: esperava lista"));
                assert_eq!(esp.len(), 2, "intent {i}: {op}");
                assert_eq!(esp[0].as_str().unwrap(), *acao, "intent {i}: {op}");
                assert_eq!(esp[1].as_u64().unwrap() as u8, *conta, "intent {i}: {op}");
            }
            _ => panic!("intent {i}: {op} => {tido:?} vs {}", c[1]),
        }
        match (parse_confirm_op(op), &c[2]) {
            (None, Value::Null) => {}
            (Some(id), esp) => assert_eq!(esp.as_str().unwrap(), id, "confirm {i}: {op}"),
            _ => panic!("confirm {i}: {op}")
        }
        let valido = valid_op(op);
        if valido { validos += 1; }
        assert_eq!(valido, c[3].as_bool().unwrap(), "valid {i}: {op}");
    }
    assert!(casos.len() >= 2000, "ops: {}", casos.len());
    assert!(validos >= 900, "ops validos: {validos}");
}