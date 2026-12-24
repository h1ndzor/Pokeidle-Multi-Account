use monitor::js::numero_json;
use monitor::monitor::{is_slow, memory_limit, next_daily, place_name, place_names};
use serde_json::{json, Value};

fn fixture() -> Value {
    serde_json::from_str(include_str!("fixtures/monitor.json")).unwrap()
}

#[test]
fn next_daily_igual_ao_original() {
    let dados = fixture();
    let casos = dados["nextDaily"].as_array().unwrap();
    assert!(casos.len() >= 1000, "casos: {}", casos.len());
    for caso in casos {
        let hour = caso["hour"].as_f64().unwrap();
        let from = caso["from"].as_f64().unwrap();
        let esperado = caso["saida"].as_f64().unwrap();
        let obtido = next_daily(hour, from);
        assert_eq!(
            numero_json(obtido),
            numero_json(esperado),
            "hour {hour} from {from}: obtido {obtido} esperado {esperado}"
        );
        assert_eq!(obtido.fract(), 0.0, "hour {hour} from {from}");
    }
}

#[test]
fn memory_limit_igual_ao_original() {
    let dados = fixture();
    let casos = dados["memoryLimit"].as_array().unwrap();
    assert!(casos.len() >= 25);
    for caso in casos {
        let limit = caso.get("limitMb");
        let baseline = caso.get("baseline");
        let obtido = memory_limit(limit, baseline);
        assert_eq!(&obtido, &caso["saida"], "caso: {caso}");
    }
}

#[test]
fn nomes_dos_lugares_iguais_ao_original() {
    let dados = fixture();
    assert_eq!(place_names(), dados["placeNames"]);
    for (chave, nome) in dados["placeNames"].as_object().unwrap() {
        assert_eq!(
            place_name(chave).map(|s| s.to_string()),
            nome.as_str().map(|s| s.to_string()),
            "chave {chave}"
        );
    }
    assert_eq!(place_name("desconhecido"), None);
}

#[test]
fn ritmo_lento_igual_ao_original() {
    let dados = fixture();
    let casos = dados["isSlow"].as_array().unwrap();
    assert!(casos.len() >= 25);
    for caso in casos {
        let entrada = &caso["entrada"];
        let obtido = if caso["presente"].as_bool().unwrap() {
            is_slow(Some(entrada))
        } else {
            is_slow(None)
        };
        assert_eq!(json!(obtido), caso["saida"], "caso: {caso}");
    }
    assert_eq!(
        dados["isSlowFonte"].as_str().unwrap(),
        "pace => Boolean(pace && pace.prev >= PACE_MIN && pace.last < pace.prev * PACE_DROP)",
        "a expressão original de isSlow mudou"
    );
}

#[test]
fn next_daily_viradas_e_limites() {
    // 18h em Brasília (UTC-3) = 21h UTC do mesmo dia.
    let from = 1_798_070_400_000.0; // 2026-12-24 00:00 UTC = 2026-12-23 21:00 BRT
    let alvo = next_daily(18.0, from);
    // 2026-12-24 18:00 BRT = 2026-12-24 21:00 UTC
    assert_eq!(alvo, 1_798_146_000_000.0);
    // A 1001 ms do alvo ainda é o mesmo dia; a 1000 ms dele a guarda de 1 s pula para o próximo.
    assert_eq!(next_daily(18.0, alvo - 1001.0), alvo);
    assert_eq!(next_daily(18.0, alvo - 1000.0), alvo + 86_400_000.0);
    // No alvo exato já passou: próximo dia.
    assert_eq!(next_daily(18.0, alvo), alvo + 86_400_000.0);
    // from inválido não vira alvo.
    assert!(next_daily(18.0, f64::NAN).is_nan());
}
