//! Porta de `src/ui-layout.js`: geometria das superfícies locais e das contas, em pixels da janela.
use serde_json::{json, Value};

pub const COMPACT_WIDTH: i64 = 1100;
pub const VIEW_MODES: [&str; 2] = ["grid", "colunas"];

fn js_truthy(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().map(|f| f != 0.0).unwrap_or(false),
        Value::String(s) => !s.is_empty(),
        Value::Array(_) | Value::Object(_) => true,
    }
}

fn num(x: f64) -> Value {
    if !x.is_finite() {
        Value::Null
    } else if x.fract() == 0.0 && x.abs() < 9.0e15 {
        serde_json::Number::from(x as i64).into()
    } else {
        serde_json::Number::from_f64(x).into()
    }
}

fn fnum(v: &Value, padrao: f64) -> f64 {
    v.as_f64().unwrap_or(padrao)
}

fn js_round(x: f64) -> f64 {
    let f = x.floor();
    if x - f >= 0.5 { f + 1.0 } else { f }
}

/// Rail: só guarda "colapsada"; qualquer outra coisa vira não colapsada.
pub fn normalize_rail(value: &Value) -> Value {
    let collapsed = !value.is_array() && value.get("collapsed") == Some(&Value::Bool(true));
    json!({ "collapsed": collapsed })
}

pub fn normalize_view_mode(value: &Value) -> &'static str {
    if value == "colunas" { "colunas" } else { "grid" }
}

/// Retângulos da janela: rail, barra de status, barra superior e área de conteúdo.
pub fn frame(input: &Value) -> Value {
    let width = fnum(input.get("width").unwrap_or(&Value::Null), f64::NAN);
    let height = fnum(input.get("height").unwrap_or(&Value::Null), f64::NAN);
    let header_hidden = js_truthy(input.get("headerHidden").unwrap_or(&Value::Bool(false)));
    let settings_open = input.get("settingsOpen").cloned().unwrap_or(Value::Bool(false));
    let collapsed = js_truthy(input.get("collapsed").unwrap_or(&Value::Bool(false)));
    let cheio = json!({ "x": 0, "y": 0, "width": num(width), "height": num(height) });
    if header_hidden {
        return json!({ "rail": null, "status": null, "bar": null, "ui": null, "content": cheio, "overlay": false });
    }
    let x = width.min(if collapsed || width < COMPACT_WIDTH as f64 { 56.0 } else { 208.0 });
    let rail = json!({ "x": 0, "y": 0, "width": num(x), "height": num(height) });
    let right = width - x;
    let bottom = height.min(26.0);
    let status_y = height - bottom;
    let status = json!({ "x": num(x), "y": num(status_y), "width": num(right), "height": num(bottom) });
    let bar_h = status_y.min(if right <= COMPACT_WIDTH as f64 { 74.0 } else { 49.0 });
    let bar = json!({ "x": num(x), "y": 0, "width": num(right), "height": num(bar_h) });
    let content = json!({ "x": num(x), "y": num(bar_h), "width": num(right), "height": num(status_y - bar_h) });
    let aberto = js_truthy(&settings_open);
    let ui = if aberto {
        json!({ "x": num(x), "y": 0, "width": num(right), "height": num(status_y) })
    } else {
        bar.clone()
    };
    json!({ "rail": rail, "status": status, "bar": bar, "content": content, "ui": ui, "overlay": aberto })
}

/// Divide a área sem perder pixels nas bordas. Err replica o RangeError do JS.
pub fn slot_rect(input: &Value) -> Result<Value, String> {
    let count = fnum(input.get("count").unwrap_or(&Value::Null), f64::NAN);
    if count != 3.0 && count != 4.0 {
        return Err("RangeError".into());
    }
    let idx_v = input.get("index").unwrap_or(&Value::Null);
    let Some(index) = idx_v.as_f64().filter(|i| i.fract() == 0.0 && *i >= 0.0 && *i < count) else {
        return Err("RangeError".into());
    };
    let width = fnum(input.get("width").unwrap_or(&Value::Null), f64::NAN);
    let offset = fnum(input.get("left").unwrap_or(&Value::Null), 0.0);
    let top = fnum(input.get("top").unwrap_or(&Value::Null), f64::NAN);
    let height = fnum(input.get("height").unwrap_or(&Value::Null), f64::NAN);
    let mode = input.get("mode").and_then(Value::as_str);
    if mode == Some("colunas") || count == 3.0 {
        let x = (index * width / count).floor();
        let w = ((index + 1.0) * width / count).floor() - x;
        return Ok(json!({ "x": num(offset + x), "y": num(top), "width": num(w), "height": num(height) }));
    }
    let left = (width / 2.0).floor();
    let upper = (height / 2.0).floor();
    let metade = index % 2.0 != 0.0;
    let de_baixo = index > 1.0;
    Ok(json!({
        "x": num(offset + if metade { left } else { 0.0 }),
        "y": num(top + if de_baixo { upper } else { 0.0 }),
        "width": num(if metade { width - left } else { left }),
        "height": num(if de_baixo { height - upper } else { upper }),
    }))
}

/// Área do jogo e coluna de foco com a largura do modo foco.
pub fn focus_rects(content: &Value, collapsed: &Value) -> Value {
    let width_c = fnum(content.get("width").unwrap_or(&Value::Null), f64::NAN);
    let largura = width_c.min(if js_truthy(collapsed) { 28.0 } else { js_round(width_c / 5.0) });
    let mut game = content.clone();
    game["width"] = num(width_c - largura);
    let mut column = content.clone();
    column["x"] = num(fnum(game.get("x").unwrap_or(&Value::Null), f64::NAN) + width_c - largura);
    column["width"] = num(largura);
    json!({ "game": game, "column": column })
}
