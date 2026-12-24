//! Porta de src/activity.js (a parte sem DOM): merge, filtros, contagens e agrupamento por dia.
//! NÃO portado: createActivityView (desenha DOM do renderer).
use crate::jsval;
use serde_json::{json, Map, Value};

pub const FILTERS_IDS: &[&str] = &["todos", "farming", "jogo", "contas", "app"];

/// Tipos de cada filtro (null = tudo; [] = nenhum tipo cai aqui, sobra "app").
pub fn tipos_do_filtro(id: &str) -> Option<Option<&'static [&'static str]>> {
    match id {
        "todos" => Some(None),
        "farming" => Some(Some(&["lives", "liveEnded", "kick"])),
        "jogo" => Some(Some(&["shiny", "p5", "drop", "sniper", "estoque"])),
        "contas" => Some(Some(&["quedas", "lenta", "memoria"])),
        "app" => Some(Some(&[])),
        _ => None,
    }
}

/// Ícone por tipo (ICON_OF); sem entrada → sino, na visão.
pub fn icone_de(tipo: &str) -> Option<&'static str> {
    match tipo {
        "shiny" | "p5" | "drop" | "estoque" => Some("pokebola"),
        "sniper" => Some("mira"),
        "quedas" => Some("sino"),
        "lenta" => Some("atividade"),
        "memoria" => Some("memoria"),
        "reminders" => Some("relogio"),
        "lives" | "liveEnded" | "kick" => Some("video"),
        _ => None,
    }
}

/// Verdade do JS: 0, "", false, null, NaN e ausente são falsos; o resto é verdade.
pub fn js_truthy(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().map(|f| f != 0.0 && f.is_finite()).unwrap_or(false),
        Value::String(s) => !s.is_empty(),
        Value::Array(_) | Value::Object(_) => true,
    }
}

/// Categoria do aviso: o primeiro filtro que tem o tipo; sem nenhum → "app".
pub fn category(item: &Value) -> &'static str {
    let tipo = jsval::field(item, "type").and_then(|t| t.as_str()).unwrap_or("");
    for id in FILTERS_IDS {
        if let Some(Some(tipos)) = tipos_do_filtro(id) {
            if tipos.contains(&tipo) {
                return id;
            }
        }
    }
    "app"
}

/// merge(recent, recentKick): junta, filtra e ordena por at desc; guarda até 150.
pub fn merge(recent: &Value, recent_kick: &Value) -> Vec<Value> {
    let mut itens: Vec<Value> = Vec::new();
    for origem in [recent, recent_kick] {
        for item in origem.as_array().cloned().unwrap_or_default() {
            let at = jsval::field(&item, "at").and_then(|a| jsval::as_f64(a));
            let texto_ok = jsval::field(&item, "text").map(|t| t.is_string()).unwrap_or(false);
            if js_truthy(&item) && at.is_some_and(|a| a.is_finite()) && texto_ok {
                itens.push(item);
            }
        }
    }
    itens.sort_by(|a, b| {
        let aa = jsval::as_f64(&a["at"]).unwrap();
        let bb = jsval::as_f64(&b["at"]).unwrap();
        bb.partial_cmp(&aa).unwrap_or(std::cmp::Ordering::Equal)
    });
    itens.truncate(150);
    itens
}

/// filterItems: "todos" e id desconhecido devolvem a lista como veio.
pub fn filter_items(items: &[Value], filter_id: &str) -> Vec<Value> {
    let Some(_regra) = tipos_do_filtro(filter_id) else {
        return items.to_vec();
    };
    if filter_id == "todos" {
        return items.to_vec();
    }
    items
        .iter()
        .filter(|item| category(item) == filter_id)
        .cloned()
        .collect()
}

/// counts: quantos avisos em cada filtro.
pub fn counts(items: &[Value]) -> Value {
    let mut mapa = Map::new();
    for id in FILTERS_IDS {
        mapa.insert((*id).to_string(), Value::from(filter_items(items, id).len()));
    }
    Value::Object(mapa)
}

/// newCount: avisos com at maior que a última marca.
pub fn new_count(items: &[Value], last_seen_at: f64) -> usize {
    items
        .iter()
        .filter(|item| {
            jsval::field(item, "at")
                .and_then(|a| jsval::as_f64(a))
                .map(|a| a > last_seen_at)
                .unwrap_or(false)
        })
        .count()
}

/// groupByDay: agrupa por dia civil da zona; rótulo Hoje/Ontem/DD/MM; None = zona não suportada.
/// ZONAS SUPORTADAS (diferença documentada): "UTC" e "America/Sao_Paulo" (UTC−3 fixo desde
/// 2019; o app usa exatamente esta). Outros nomes IANA jogam RangeError no JS; aqui devolvem
/// None. timeZone ausente no JS usa a zona do computador; aqui considere "UTC".
pub fn group_by_day(items: &[Value], now: i64, time_zone: Option<&str>) -> Option<Vec<Value>> {
    let offset_ms: i64 = match time_zone.unwrap_or("UTC") {
        "UTC" => 0,
        "America/Sao_Paulo" => -3 * 3_600_000,
        _ => return None,
    };
    let key_of = |at: i64| -> String {
        let dias = crate::jsval::floor_div(at + offset_ms, 86_400_000);
        crate::game_clock::civil_de_dias(dias)
    };
    let today = key_of(now);
    // yesterday = ISO de (hojeT12:00Z − 1 dia): mesmo cálculo do JS, sempre em UTC.
    let (y, m, d) = data_do_texto(&today);
    let ontem_dias = crate::game_clock::dias_de_civil(y, m, d) - 1;
    let yesterday = crate::game_clock::civil_de_dias(ontem_dias);
    let mut ordem: Vec<String> = Vec::new();
    let mut grupos: std::collections::HashMap<String, Vec<Value>> = std::collections::HashMap::new();
    for item in items {
        let at = jsval::field(item, "at").and_then(|a| jsval::as_f64(a)).unwrap_or(0.0) as i64;
        let key = key_of(at);
        if !grupos.contains_key(&key) {
            ordem.push(key.clone());
            grupos.insert(key.clone(), Vec::new());
        }
        grupos.get_mut(&key).unwrap().push(item.clone());
    }
    let mut saida: Vec<Value> = Vec::new();
    for key in ordem {
        let label = if key == today {
            "Hoje".to_string()
        } else if key == yesterday {
            "Ontem".to_string()
        } else {
            // key.slice(8,10) + '/' + key.slice(5,7) → "DD/MM".
            format!("{}/{}", &key[8..10], &key[5..7])
        };
        saida.push(json!({
            "key": key,
            "label": label,
            "items": grupos.get(&key).cloned().unwrap_or_default()
        }));
    }
    Some(saida)
}

fn data_do_texto(s: &str) -> (i64, i64, i64) {
    let anos: i64 = s[0..4].parse().unwrap_or(1970);
    let meses: i64 = s[5..7].parse().unwrap_or(1);
    let dias: i64 = s[8..10].parse().unwrap_or(1);
    (anos, meses, dias)
}
