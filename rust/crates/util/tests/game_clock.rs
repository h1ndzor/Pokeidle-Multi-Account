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

/// Contraprovas da revisão (24/12): o intervalo do toISOString é em milissegundos
/// (±8.64e15), e o Date.UTC do JS mapeia anos 0-99 para 1900-1999. Valores tirados
/// do JS original (node src/game-clock.js).
#[test]
fn contraprovas_da_revisao() {
    // dayKey(8640000010800001): depois do BRT é limite ISO + 1 ms -> RangeError.
    assert_eq!(day_key(8640000010800001), Err(()));
    // No limite exato ainda é válido; a torre desconta 18h e continua dentro.
    assert_eq!(day_key(8640000010800000), Ok("+275760-09".to_string()));
    assert_eq!(torre_day_key(8640000010800001), Ok("+275760-09".to_string()));
    // Por baixo, descontar BRT (e 18h na torre) não pode estourar o i64 silenciosamente.
    assert_eq!(day_key(-8640000010800001), Err(()));
    assert_eq!(torre_day_key(-8640000010800001), Err(()));
    // nextTorreReset(8640000010800000): o instante é válido, mas Date.UTC às 18h
    // passa do limite -> NaN (None).
    assert_eq!(next_torre_reset(8640000010800000), None);
    // Anos 0-99 viram 1900-1999 no Date.UTC; depois entra o +BRT.
    assert_eq!(next_torre_reset(-62135586000000), Some(-2177377200000));
    assert_eq!(next_torre_reset(-62135586000001), Some(-2177463600000));
    assert_eq!(next_torre_reset(8640000000000001), Some(8640000075600000));
}
