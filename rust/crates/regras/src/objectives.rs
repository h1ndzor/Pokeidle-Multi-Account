//! Porta de src/objectives.js: objetivos próprios por período e os automáticos na visão.
use crate::game_clock;
use crate::jsval;
use serde_json::{json, Map, Value};

pub const PERIODS: &[&str] = &["diaria", "semanal"];
pub const MAX_TASKS: usize = 40;
pub const MAX_TEXT: usize = 80;
const WEEK_DAY: i64 = 0;
const WEEK_HOUR: i64 = 0;
const DIA: i64 = 86_400_000;
const BRT: i64 = 10_800_000;

/// validId: 1 a 40 caracteres [a-zA-Z0-9_-].
pub fn valid_id(id: &Value) -> bool {
    let Some(s) = id.as_str() else { return false };
    let n = jsval::js_len(s);
    n >= 1 && n <= 40 && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

/// clean: tira etiquetas <...> fechadas (regex <[^>]*>), controles e espaços das pontas;
/// "<" sem ">" depois fica no texto.
pub fn clean(texto: &Value) -> String {
    let Some(s) = texto.as_str() else { return String::new() };
    let chars: Vec<char> = s.chars().collect();
    let mut sem_etiquetas = String::with_capacity(s.len());
    let mut i = 0;
    while i < chars.len() {
        if chars[i] == '<' {
            if let Some(fim) = chars[i + 1..].iter().position(|c| *c == '>') {
                i += fim + 2;
                continue;
            }
        }
        sem_etiquetas.push(chars[i]);
        i += 1;
    }
    // \x00-\x1f e \x7f-\x9f removidos (por unidade UTF-16; chars bastam nestas faixas).
    let sem_controles: String = sem_etiquetas
        .chars()
        .filter(|c| !(((*c as u32) <= 0x1f) || (0x7f..=0x9f).contains(&(*c as u32))))
        .collect();
    jsval::js_trim(&sem_controles).to_string()
}

/// sanitizeTasks: só tarefas com id único válido, período conhecido e doneAt ≥ 0 entram.
pub fn sanitize_tasks(saved: &Value) -> Vec<Value> {
    let mut result: Vec<Value> = Vec::new();
    let mut ids: Vec<String> = Vec::new();
    let Some(lista) = saved.as_array() else { return result };
    for task in lista {
        let Some(id) = jsval::field(task, "id") else { continue };
        if !valid_id(id) || task.is_null() {
            continue;
        }
        let idt = id.as_str().unwrap().to_string();
        if ids.contains(&idt) {
            continue;
        }
        let Some(periodo) = jsval::field(task, "period").and_then(|p| p.as_str()) else { continue };
        if !PERIODS.contains(&periodo) {
            continue;
        }
        let Some(done_at) = jsval::field(task, "doneAt") else { continue };
        let Some(done) = jsval::as_f64(done_at) else { continue };
        if !done.is_finite() || done < 0.0 {
            continue;
        }
        let texto = clean(&jsval::field(task, "text").cloned().unwrap_or(Value::Null));
        if texto.is_empty() || jsval::js_len(&texto) > MAX_TEXT {
            continue;
        }
        result.push(json!({ "id": idt, "text": texto, "period": periodo, "doneAt": done_at.clone() }));
        ids.push(idt);
        if result.len() == MAX_TASKS {
            break;
        }
    }
    result
}

/// periodStart: começo do período (diária = dia de Brasília; semanal = domingo de Brasília).
/// now é f64 como no JS (ms podem ser fracionários).
pub fn period_start(period: &str, now: f64) -> i64 {
    let hour_offset = if period == "semanal" { (WEEK_HOUR * 3_600_000) as f64 } else { 0.0 };
    let local_day = ((now - BRT as f64 - hour_offset) / DIA as f64).floor() * DIA as f64;
    let days_since_start = if period == "semanal" {
        (get_utc_day(local_day) - WEEK_DAY + 7).rem_euclid(7)
    } else {
        0
    };
    (local_day - days_since_start as f64 * DIA as f64 + BRT as f64 + hour_offset) as i64
}

/// getUTCDay de um ms: 0 = domingo.
pub fn get_utc_day(ms: f64) -> i64 {
    ((ms / DIA as f64).floor() as i64 + 4).rem_euclid(7)
}

/// isDone: feita quando doneAt cai dentro do período atual.
pub fn is_done(task: &Value, now: f64) -> bool {
    let periodo = jsval::field(task, "period").and_then(|p| p.as_str()).unwrap_or("");
    let done_at = jsval::field(task, "doneAt").and_then(|d| jsval::as_f64(d)).unwrap_or(f64::NEG_INFINITY);
    done_at >= period_start(periodo, now) as f64
}

fn mesma_tarefa(tasks: &Value, id: &Value) -> bool {
    tasks
        .as_array()
        .map(|l| {
            l.iter().any(|t| {
                jsval::field(t, "id").map(|i| i == id).unwrap_or(false)
            })
        })
        .unwrap_or(false)
}

/// addTask: com mensagens de erro iguais às do JS (Err com o texto).
pub fn add_task(tasks: &Value, value: &Value, make_id: &mut dyn FnMut() -> String) -> Result<Vec<Value>, String> {
    let texto = clean(&jsval::field(value, "text").cloned().unwrap_or(Value::Null));
    if texto.is_empty() || jsval::js_len(&texto) > MAX_TEXT {
        return Err("Escreva o objetivo (até 80 letras).".into());
    }
    let Some(periodo) = jsval::field(value, "period").and_then(|p| p.as_str()) else {
        return Err("Período inválido.".into());
    };
    if !PERIODS.contains(&periodo) {
        return Err("Período inválido.".into());
    }
    let lista = tasks.as_array().cloned().unwrap_or_default();
    if lista.len() >= MAX_TASKS {
        return Err("Limite de 40 objetivos.".into());
    }
    let base = make_id();
    if !valid_id(&Value::String(base.clone())) {
        return Err("Identificador inválido.".into());
    }
    let mut id = base.clone();
    let mut suffix = 0u64;
    while lista.iter().any(|t| {
        jsval::field(t, "id").and_then(|i| i.as_str()) == Some(id.as_str())
    }) {
        suffix += 1;
        let cortado: String = js_slice(&base, 0, 35);
        id = format!("{corto}_{s}", corto = cortado, s = suffix);
    }
    let mut nova = lista;
    nova.push(json!({ "id": id, "text": texto, "period": periodo, "doneAt": 0 }));
    Ok(nova)
}

/// slice de string do JS por unidades UTF-16 (base é sintético e simples nos testes).
fn js_slice(s: &str, inicio: usize, fim: usize) -> String {
    let mut unidades: Vec<char> = Vec::new();
    for c in s.chars() {
        let largura = if (c as u32) > 0xFFFF { 2 } else { 1 };
        for _ in 0..largura {
            unidades.push(c);
        }
    }
    let fim = fim.min(unidades.len());
    let inicio = inicio.min(fim);
    let mut out = String::new();
    let mut i = 0;
    for c in s.chars() {
        let largura = if (c as u32) > 0xFFFF { 2 } else { 1 };
        if i >= inicio && i + largura <= fim {
            out.push(c);
        }
        i += largura;
        if i >= fim {
            break;
        }
    }
    out
}

/// toggleTask: marca ou desmarca; erro quando o id não existe.
pub fn toggle_task(tasks: &Value, id: &Value, done: bool, now: i64) -> Result<Vec<Value>, String> {
    if !mesma_tarefa(tasks, id) {
        return Err("Objetivo não encontrado.".into());
    }
    Ok(tasks
        .as_array()
        .unwrap()
        .iter()
        .map(|t| {
            if jsval::field(t, "id").map(|i| i == id).unwrap_or(false) {
                let mut novo: Map<String, Value> = t.as_object().cloned().unwrap_or_default();
                novo.insert("doneAt".into(), Value::Number(done.then(|| serde_json::Number::from(now)).unwrap_or_else(|| serde_json::Number::from(0))));
                Value::Object(novo)
            } else {
                t.clone()
            }
        })
        .collect())
}

/// removeTask.
pub fn remove_task(tasks: &Value, id: &Value) -> Result<Vec<Value>, String> {
    if !mesma_tarefa(tasks, id) {
        return Err("Objetivo não encontrado.".into());
    }
    Ok(tasks
        .as_array()
        .unwrap()
        .iter()
        .filter(|t| jsval::field(t, "id").map(|i| i != id).unwrap_or(true))
        .cloned()
        .collect())
}

/// nextResets: as três viradas, em ordem de horário.
pub fn next_resets(now: f64) -> Vec<Value> {
    let mut lista = vec![
        json!({ "id": "passe", "label": "Passe de Batalha", "at": period_start("diaria", now) + DIA }),
        json!({ "id": "torre", "label": "Torre e prêmio do Boss", "at": game_clock::next_torre_reset(now) }),
        json!({ "id": "semana", "label": "Virada semanal", "at": period_start("semanal", now) + 7 * DIA }),
    ];
    lista.sort_by(|a, b| {
        let aa = jsval::as_f64(&a["at"]).unwrap();
        let bb = jsval::as_f64(&b["at"]).unwrap();
        aa.partial_cmp(&bb).unwrap_or(std::cmp::Ordering::Equal)
    });
    lista
}

/// autosOf: Passe, Voto e Torre contados por conta elegível.
pub fn autos_of(accounts: &Value) -> Vec<Value> {
    let pares = [
        ("passe", "Pegar o Passe de Batalha"),
        ("vote", "Votar no IdleHub"),
        ("torre", "Entrar na Torre"),
    ];
    let Some(contas) = accounts.as_array() else { return Vec::new() };
    pares
        .iter()
        .map(|(id, texto)| {
            let elegiveis: Vec<&Value> = contas
                .iter()
                .filter(|a| {
                    let ligada = jsval::field(a, "enabled").and_then(|v| v.as_bool()).unwrap_or(false);
                    let em_modo = jsval::field(a, "inMode").and_then(|v| v.as_bool()).unwrap_or(false);
                    let daily = jsval::field(a, "daily").cloned().unwrap_or(Value::Null);
                    let estado = jsval::field(&daily, id).cloned();
                    let Some(estado) = estado else { return false };
                    let texto_estado = estado.as_str().unwrap_or("");
                    if id == &"torre" {
                        ligada && em_modo && matches!(texto_estado, "livre" | "andamento" | "feita")
                    } else {
                        ligada
                            && em_modo
                            && !texto_estado.is_empty()
                            && !matches!(texto_estado, "fora" | "desconhecido" | "desconhecida")
                    }
                })
                .collect();
            let alvo = if *id == "torre" { "feita" } else { "feito" };
            let done = elegiveis
                .iter()
                .filter(|a| {
                    let daily = jsval::field(a, "daily").cloned().unwrap_or(Value::Null);
                    jsval::field(&daily, id).and_then(|v| v.as_str()) == Some(alvo)
                })
                .count();
            json!({
                "id": id,
                "text": texto,
                "done": done,
                "total": elegiveis.len(),
                "complete": !elegiveis.is_empty() && done == elegiveis.len(),
                "own": false
            })
        })
        .collect()
}

/// viewOf: resets + itens por período + contagem.
pub fn view_of(tasks: &Value, autos: &Value, now: f64) -> Value {
    let mut view = Map::new();
    view.insert("resets".into(), Value::Array(next_resets(now)));
    for period in PERIODS {
        let mut items: Vec<Value> = Vec::new();
        if *period == "diaria" {
            for a in autos.as_array().cloned().unwrap_or_default() {
                if jsval::as_f64(&a["total"]).unwrap_or(0.0) > 0.0 {
                    let mut novo: Map<String, Value> = a.as_object().cloned().unwrap_or_default();
                    let done = jsval::as_f64(&a["done"]).unwrap_or(0.0);
                    let total = jsval::as_f64(&a["total"]).unwrap_or(0.0);
                    novo.insert("complete".into(), Value::Bool(done == total));
                    novo.insert("own".into(), Value::Bool(false));
                    items.push(Value::Object(novo));
                }
            }
        }
        for t in tasks.as_array().cloned().unwrap_or_default() {
            if jsval::field(&t, "period").and_then(|p| p.as_str()) == Some(*period) {
                let done = is_done(&t, now);
                items.push(json!({
                    "id": jsval::field(&t, "id").cloned().unwrap_or(Value::Null),
                    "text": jsval::field(&t, "text").cloned().unwrap_or(Value::Null),
                    "done": done,
                    "own": true
                }));
            }
        }
        let done = items
            .iter()
            .filter(|i| {
                let own = i["own"].as_bool().unwrap_or(false);
                if own {
                    i["done"].as_bool().unwrap_or(false)
                } else {
                    i["complete"].as_bool().unwrap_or(false)
                }
            })
            .count();
        view.insert(
            (*period).into(),
            json!({ "items": items, "done": done, "total": items.len() }),
        );
    }
    Value::Object(view)
}

/// dueToday: pendências do dia, contando a semana quando ela vence junto.
pub fn due_today(view: &Value) -> i64 {
    let resets = jsval::field(view, "resets").cloned().unwrap_or(Value::Array(Vec::new()));
    let acha = |id: &str| -> f64 {
        resets
            .as_array()
            .and_then(|l| l.iter().find(|r| r["id"].as_str() == Some(id)))
            .and_then(|r| jsval::as_f64(&r["at"]))
            .unwrap_or(f64::INFINITY)
    };
    let end = acha("passe");
    let weekly = acha("semana") <= end;
    let pendente = |p: &Value| -> f64 {
        jsval::as_f64(&p["total"]).unwrap_or(0.0) - jsval::as_f64(&p["done"]).unwrap_or(0.0)
    };
    let diaria = jsval::field(view, "diaria").cloned().unwrap_or(Value::Null);
    let mut total = pendente(&diaria);
    if weekly {
        total += pendente(&jsval::field(view, "semanal").cloned().unwrap_or(Value::Null));
    }
    total as i64
}
