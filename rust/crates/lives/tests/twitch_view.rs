//! Paridade com `src/twitch-view.js`.
mod comum;
use comum::*;
use lives::twitch_view::*;
use serde_json::{json, Value};

#[test]
fn modelo_da_tela() {
    let f = fixture(include_str!("fixtures/twitch_view.json"));
    for caso in lista(&f, "casos") {
        let estado = caso.get("v").cloned().unwrap_or(json!({}));
        igual(&view_of(&estado, -180), &caso["saida"], &caso.to_string());
        igual(&config_from(&estado), &caso["config"], &caso.to_string());
    }
    assert_eq!(message_of(None), "");
    assert_eq!(view_of(&Value::Null, -180), view_of(&json!({}), -180));
}
