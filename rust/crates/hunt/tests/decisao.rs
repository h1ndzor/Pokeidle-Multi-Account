use hunt::decisao::{
    decidir, CARENCIA_MAX, CARENCIA_MIN, PADROES, VETOS,
};
use serde_json::{json, Value};

#[test]
fn constantes_iguais_as_do_original() {
    let dados: Value = serde_json::from_str(include_str!("fixtures/hunt_decisao.json")).unwrap();
    let c = &dados["constantes"];
    assert_eq!(c["PADROES"]["plano"], PADROES.plano);
    assert_eq!(c["PADROES"]["modo"], PADROES.modo);
    assert_eq!(
        c["PADROES"]["limiarXpEvento"].as_f64(),
        Some(PADROES.limiar_xp_evento)
    );
    assert_eq!(
        c["PADROES"]["restanteMinimoEvento"].as_f64(),
        Some(PADROES.restante_minimo_evento)
    );
    assert_eq!(
        c["PADROES"]["carenciaMinima"].as_f64(),
        Some(PADROES.carencia_minima)
    );
    assert_eq!(c["CARENCIA_MIN"].as_f64(), Some(CARENCIA_MIN));
    assert_eq!(c["CARENCIA_MAX"].as_f64(), Some(CARENCIA_MAX));
    assert_eq!(json!(VETOS), c["VETOS"]);
}

#[test]
fn igual_ao_original() {
    let dados: Value = serde_json::from_str(include_str!("fixtures/hunt_decisao.json")).unwrap();
    let casos = dados["casos"].as_array().unwrap();
    assert!(casos.len() >= 400);
    for caso in casos {
        let entrada = caso.get("entrada").unwrap_or(&Value::Null);
        let saida = decidir(entrada);
        assert_eq!(saida, caso["saida"], "entrada: {}", entrada);
        assert_eq!(
            saida.as_object().map(|o| o.len()),
            Some(3),
            "forma: {}",
            entrada
        );
        assert!(saida["motivo"].as_str().map(|s| !s.is_empty()).unwrap_or(false));
    }
}
