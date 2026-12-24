use serde_json::Value;
use util::ui_layout::{COMPACT_WIDTH, VIEW_MODES, focus_rects, frame, normalize_rail, normalize_view_mode, slot_rect};

#[test]
fn igual_ao_original() {
    let cases: Vec<Value> = serde_json::from_str(include_str!("fixtures/ui-layout.json")).unwrap();
    assert!(cases.len() >= 100);
    let mut viu_constantes = false;
    for case in cases {
        match case["op"].as_str().unwrap() {
            "constantes" => {
                assert_eq!(case["COMPACT_WIDTH"].as_i64(), Some(COMPACT_WIDTH));
                assert_eq!(case["VIEW_MODES"], serde_json::json!(VIEW_MODES));
                viu_constantes = true;
            }
            "normalizeRail" => assert_eq!(normalize_rail(&case["entrada"]), case["normalizeRail"], "{case}"),
            "normalizeViewMode" => assert_eq!(normalize_view_mode(&case["entrada"]), case["normalizeViewMode"].as_str().unwrap(), "{case}"),
            "frame" => assert_eq!(frame(&case["entrada"]), case["frame"], "{case}"),
            "slotRect" => match slot_rect(&case["entrada"]) {
                Err(e) => assert_eq!(case["erro"].as_str().unwrap(), e, "{case}"),
                Ok(v) => {
                    assert!(case["erro"].is_null(), "{case}");
                    assert_eq!(v, case["slotRect"], "{case}");
                }
            },
            "focusRects" => assert_eq!(focus_rects(&case["entrada"], &case["entrada"]["collapsed"]), case["focusRects"], "{case}"),
            outra => panic!("op desconhecida: {outra}"),
        }
    }
    assert!(viu_constantes);
}
