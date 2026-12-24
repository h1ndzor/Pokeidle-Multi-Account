use serde_json::Value;
use util::game_clock::{day_key, hour_of, next_torre_reset, resultado, torre_day_key, TORRE_RESET_HOUR};

#[test]
fn igual_ao_original() {
    let cases: Vec<Value> = serde_json::from_str(include_str!("fixtures/game-clock.json")).unwrap();
    assert!(cases.len() >= 25);
    let mut viu_constante = false;
    for case in cases {
        if let Some(torre) = case.get("TORRE_RESET_HOUR") {
            assert_eq!(torre.as_i64(), Some(TORRE_RESET_HOUR));
            viu_constante = true;
            continue;
        }
        let ms = case["ms"].as_i64().unwrap();
        assert_eq!(resultado(day_key(ms)), case["day"], "{case}");
        assert_eq!(resultado(torre_day_key(ms)), case["torre"], "{case}");
        let esperado = case["hour"].as_f64();
        assert_eq!(hour_of(ms).map(|h| (h * 1e9).round() / 1e9), esperado.map(|h| (h * 1e9).round() / 1e9), "{case}");
        assert_eq!(next_torre_reset(ms), case["reset"].as_i64(), "{case}");
    }
    assert!(viu_constante);
}
