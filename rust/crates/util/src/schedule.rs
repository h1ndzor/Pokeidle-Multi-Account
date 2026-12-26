//! Porta de `src/schedule.js`: hora civil para a agenda; tempo monotônico para carência e adiamentos.
//! A data entra como campos locais (dia da semana, hora, minuto) — no JS ela vinha do relógio do computador.
use serde_json::{json, Value};

const MINUTE: f64 = 60_000.0;
const LIMIT: usize = 8;

fn js_truthy(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().map(|f| f != 0.0).unwrap_or(false),
        Value::String(s) => !s.is_empty(),
        Value::Array(_) | Value::Object(_) => true,
    }
}

/// O objeto tem exatamente essas chaves (qualquer ordem) e nada mais?
fn chaves_exatas(v: &Value, esperadas: &[&str]) -> bool {
    let Some(mapa) = v.as_object() else { return false };
    mapa.len() == esperadas.len() && esperadas.iter().all(|k| mapa.contains_key(*k))
}

/// "HH:MM" com hora 00–23 e minuto 00–59.
fn relogio(s: &Value) -> bool {
    let Some(t) = s.as_str() else { return false };
    let b = t.as_bytes();
    b.len() == 5
        && (b[0] == b'0' || b[0] == b'1' || b[0] == b'2')
        && b[1].is_ascii_digit()
        && (b[0] != b'2' || b[1] <= b'3')
        && b[2] == b':'
        && b[3].is_ascii_digit()
        && b[3] <= b'5'
        && b[4].is_ascii_digit()
}

/// A preferência serve para a agenda?
pub fn valid(v: &Value) -> bool {
    if !chaves_exatas(v, &["enabled", "ranges"]) {
        return false;
    }
    if !v.get("enabled").map(js_truthy_valid_bool).unwrap_or(false) {
        return false;
    }
    let Some(ranges) = v.get("ranges").and_then(Value::as_array) else { return false };
    if ranges.len() > LIMIT || (v.get("enabled") == Some(&Value::Bool(true)) && ranges.is_empty()) {
        return false;
    }
    ranges.iter().all(|r| {
        chaves_exatas(r, &["days", "start", "end"])
            && r.get("days").and_then(Value::as_array).map(|days| {
                days.len() >= 1
                    && days.len() <= 7
                    && days.iter().all(|d| d.as_i64().map(|n| (0..=6).contains(&n)).unwrap_or(false))
                    && {
                        let mut vistos: Vec<i64> = Vec::new();
                        days.iter().all(|d| {
                            let n = d.as_i64().unwrap();
                            if vistos.contains(&n) { false } else { vistos.push(n); true }
                        })
                    }
            }).unwrap_or(false)
            && relogio(r.get("start").unwrap_or(&Value::Null))
            && relogio(r.get("end").unwrap_or(&Value::Null))
            && r.get("start") != r.get("end")
    })
}

fn js_truthy_valid_bool(v: &Value) -> bool {
    matches!(v, Value::Bool(_))
}

fn desligado() -> Value {
    json!({ "enabled": false, "ranges": [] })
}

/// Lista das quatro agendas: só entra a que for válida; o resto vira desligado.
pub fn normalize(list: &Value) -> Vec<Value> {
    let Some(items) = list.as_array() else {
        return (0..4).map(|_| desligado()).collect();
    };
    (0..4)
        .map(|i| {
            match items.get(i) {
                Some(item) if items.len() == 4 && valid(item) => item.clone(),
                _ => desligado(),
            }
        })
        .collect()
}

/// O instante local (dia 0=domingo, hora, minuto) está dentro de alguma faixa?
/// Mesma avaliação do `decision` (inclusive `days` em texto); onde o JS lançaria
/// TypeError em pref inválida, a porta devolve `false` — divergência documentada.
pub fn inside(pref: &Value, wd: u32, h: u32, m: u32) -> bool {
    dentro_lanca(pref, wd, h, m).0
}

/// Lê o marcador de número da fixture ("NaN"/"Infinity"/"-Infinity") ou o número JSON.
fn num_de(v: &Value) -> f64 {
    match v {
        Value::Number(n) => n.as_f64().unwrap_or(f64::NAN),
        Value::String(s) => match s.as_str() {
            "NaN" => f64::NAN,
            "Infinity" => f64::INFINITY,
            "-Infinity" => f64::NEG_INFINITY,
            outro => outro.parse().unwrap_or(f64::NAN),
        },
        _ => f64::NAN,
    }
}

/// A decisão da agenda. Err replica o TypeError que o JS lança, na ordem do original:
/// `pref.enabled` em pref nula (`null.enabled`), `date.getDay()` no inside (date nula com
/// `enabled` verdadeiro) e `ranges`/`days` inválidos até o `some` parar (avaliação preguiçosa).
pub fn decision(
    pref: &Value,
    date: &Value,
    mono: &Value,
    until: &Value,
    locked: bool,
    manual: bool,
    awake: bool,
    busy: bool,
) -> Result<Option<Value>, String> {
    if locked || !manual {
        return Ok(None);
    }
    // A guarda do JS usa `+date`: Date vira timestamp; null vira 0 (FINITO: passa);
    // objeto sem campos e outros tipos viram NaN (guarda segura). Só depois vêm mono/until.
    match date {
        Value::Object(mapa) if mapa.contains_key("wd") => {} // data de verdade
        Value::Object(_) => return Ok(None), // objeto qualquer: +objeto = NaN no JS
        Value::Null => {} // +null = 0: finito, passa da guarda como o JS
        _ => return Ok(None),
    }
    let mono_n = num_de(mono);
    if !mono_n.is_finite() || mono_n < num_de(until) {
        return Ok(None);
    }
    if pref.is_null() {
        return Err("TypeError".into()); // null.enabled lança antes de qualquer coisa
    }
    let habilitado = js_truthy(&pref.get("enabled").cloned().unwrap_or(Value::Null));
    let wanted = if !habilitado {
        true // `!pref.enabled` curto-circuita: inside nem é chamado (date nula não lança aqui)
    } else {
        if date.is_null() {
            return Err("TypeError".into()); // date.getDay() lança no inside
        }
        let (dentro, lanca) = dentro_lanca(
            pref,
            date.get("wd").and_then(Value::as_u64).unwrap_or(0) as u32,
            date.get("h").and_then(Value::as_u64).unwrap_or(0) as u32,
            date.get("m").and_then(Value::as_u64).unwrap_or(0) as u32,
        );
        if lanca {
            return Err("TypeError".into()); // pref.ranges/dias inválidos onde o some passa
        }
        dentro
    };
    if awake == wanted {
        return Ok(None);
    }
    if !wanted && busy {
        return Ok(Some(json!({ "action": "defer", "until": num_json(mono_n + 15.0 * MINUTE) })));
    }
    Ok(Some(json!({
        "action": if wanted { "wake" } else { "sleep" },
        "until": num_json(mono_n + 5.0 * MINUTE)
    })))
}

/// O inside do JS lança TypeError em `ranges`/`days` inválidos, mas o `some` para no
/// primeiro `true`: faixas depois de uma que decide nunca são avaliadas. Devolve
/// `(dentro, lança)`. `days` pode ser LISTA (includes por igualdade) ou TEXTO — o JS
/// chama `String.includes` com o dia convertido para texto (substring); só ausente,
/// número, nulo e objeto lançam.
fn dentro_lanca(pref: &Value, dia: u32, h: u32, m: u32) -> (bool, bool) {
    let at = format!("{:02}:{:02}", h, m);
    let Some(ranges) = pref.get("ranges").and_then(Value::as_array) else {
        return (false, true); // undefined.some lança
    };
    let day = dia as i64;
    for r in ranges {
        let resultado = match r.get("days") {
            Some(Value::Array(itens)) => {
                let tem = |d: i64| itens.iter().any(|x| x.as_i64() == Some(d));
                avalia_faixa(r, &tem, day, &at)
            }
            Some(Value::String(texto)) => {
                // "0123456".includes(3): String.includes com o dia convertido para texto
                let tem = |d: i64| texto.contains(&d.to_string());
                avalia_faixa(r, &tem, day, &at)
            }
            _ => return (false, true), // days.includes lança antes das comparações de hora
        };
        if resultado {
            return (true, false); // some parou: faixas seguintes nem são lidas
        }
    }
    (false, false)
}

/// O predicado do some, na ordem do JS: `start < end ? A&&B&&C : A&&B || D&&E`.
fn avalia_faixa(r: &Value, tem: &impl Fn(i64) -> bool, day: i64, at: &str) -> bool {
    let menor = match (r.get("start"), r.get("end")) {
        (Some(Value::String(a)), Some(Value::String(b))) => a < b,
        _ => false,
    };
    let horas = |v: Option<&Value>, limite: fn((&str, &str)) -> bool| {
        v.and_then(Value::as_str).is_some_and(|s| limite((s, at)))
    };
    if menor {
        tem(day) && horas(r.get("start"), |(s, t)| s <= t) && horas(r.get("end"), |(e, t)| t < e)
    } else {
        (tem(day) && horas(r.get("start"), |(s, t)| s <= t))
            || (tem((day + 6) % 7) && horas(r.get("end"), |(e, t)| t < e))
    }
}

fn num_json(x: f64) -> Value {
    if x.fract() == 0.0 && x.abs() < 9.0e15 {
        serde_json::Number::from(x as i64).into()
    } else {
        serde_json::Number::from_f64(x).into()
    }
}
