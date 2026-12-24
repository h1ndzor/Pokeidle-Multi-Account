//! Porta de `src/auto-hunt.js`: memória por conta do retorno/troca de hunt.
//!
//! `decide` devolve `Result` porque o original lança `TypeError` em estado
//! nulo, `memory.attempts` que não seja lista ou coerção de objeto com
//! `toString` próprio não chamável. O relógio é `f64` e `history` recebe o
//! `now` explícito (o original usa `Date.now()` quando omitido).

use crate::js::{
    igual_estrito, maior_ou_igual_resultado, num_val, numero_finito,
    numero_por_coercao, valor_inteiro_seguro, verdadeiro,
};
use serde_json::{Map, Value};

const GRACE: f64 = 300_000.0;
pub const FRESH: f64 = 60_000.0;
const HOUR: f64 = 3_600_000.0;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ErroDecidir {
    /// `s` era nulo (no JS, ler `s.memory` lança TypeError).
    EstadoInvalido,
    /// `memory.attempts` existia e não era lista (no JS, `.filter` lança TypeError).
    TentativasInvalidas,
    /// Um valor precisou de coerção e o JS lançaria TypeError (objeto com
    /// `toString` próprio não chamável em `memory.attempts` ou em `since`).
    CoercaoInvalida,
}

fn prop<'a>(v: &'a Value, chave: &str) -> Option<&'a Value> {
    v.as_object().and_then(|m| m.get(chave))
}

fn prop_verdadeiro(v: &Value, chave: &str) -> bool {
    prop(v, chave).map(verdadeiro).unwrap_or(false)
}

fn bool_true(v: Option<&Value>) -> bool {
    matches!(v, Some(Value::Bool(true)))
}

fn recent_em(at: Option<&Value>, now: f64) -> bool {
    let Some(at) = at.and_then(numero_finito) else {
        return false;
    };
    at <= now && now - at < FRESH
}

/// `validSlug`: 1 a 40 caracteres ASCII `[a-zA-Z0-9_-]`, começando por alfanumérico.
pub fn valid_slug(v: &Value) -> bool {
    let Some(s) = v.as_str() else {
        return false;
    };
    let b = s.as_bytes();
    if b.is_empty() || b.len() > 40 || !b[0].is_ascii_alphanumeric() {
        return false;
    }
    b[1..]
        .iter()
        .all(|c| c.is_ascii_alphanumeric() || *c == b'_' || *c == b'-')
}

/// `validPrefs`: lista de exatamente 4 booleanos.
pub fn valid_prefs(v: &Value) -> bool {
    match v {
        Value::Array(a) => a.len() == 4 && a.iter().all(|x| x.is_boolean()),
        _ => false,
    }
}

fn indice_js(rows: &Value, i: usize) -> Option<&Value> {
    match rows {
        Value::Array(a) => a.get(i),
        Value::Object(m) => m.get(&i.to_string()),
        _ => None,
    }
}

/// `history(rows, now)`: as quatro linhas de tentativas dos últimos 60 min
/// (instantes seguros e não negativos), com fallback `[now, now, now]`.
/// `rows = None` é o `undefined` do JS e devolve quatro listas vazias.
pub fn history(rows: Option<&Value>, now: f64) -> Value {
    let mut saida = Vec::with_capacity(4);
    if rows.is_none() {
        for _ in 0..4 {
            saida.push(Value::Array(Vec::new()));
        }
        return Value::Array(saida);
    }
    let rows = rows.unwrap();
    for i in 0..4 {
        let row = indice_js(rows, i);
        let valida = match row {
            Some(Value::Array(a)) => {
                a.len() <= 3
                    && a.iter()
                        .all(|t| valor_inteiro_seguro(t) && numero_finito(t).unwrap_or(-1.0) >= 0.0)
            }
            _ => false,
        };
        if !valida {
            saida.push(Value::Array(vec![
                num_val(now),
                num_val(now),
                num_val(now),
            ]));
            continue;
        }
        let a = row.unwrap().as_array().unwrap();
        let filtradas: Vec<Value> = a
            .iter()
            .filter(|t| match numero_finito(t) {
                Some(x) => now - x < HOUR,
                None => false,
            })
            .cloned()
            .collect();
        saida.push(Value::Array(filtradas));
    }
    Value::Array(saida)
}

struct Extras {
    since: Value,
    read_at: Value,
    frame_at: Value,
    xp: Value,
    slug: Value,
}

struct Memoria {
    attempts: Vec<Value>,
    used: bool,
    failed: bool,
    extras: Option<Extras>,
}

impl Memoria {
    fn para_value(&self) -> Value {
        let mut m = Map::new();
        m.insert("attempts".to_string(), Value::Array(self.attempts.clone()));
        m.insert("used".to_string(), Value::Bool(self.used));
        m.insert("failed".to_string(), Value::Bool(self.failed));
        if let Some(e) = &self.extras {
            m.insert("since".to_string(), e.since.clone());
            m.insert("readAt".to_string(), e.read_at.clone());
            m.insert("frameAt".to_string(), e.frame_at.clone());
            m.insert("xp".to_string(), e.xp.clone());
            m.insert("slug".to_string(), e.slug.clone());
        }
        Value::Object(m)
    }
}

fn resultado(acao: &str, motivo: &str, memoria: &Memoria, slug: Option<Value>) -> Value {
    let mut m = Map::new();
    m.insert("action".to_string(), Value::String(acao.to_string()));
    m.insert("reason".to_string(), Value::String(motivo.to_string()));
    m.insert("memory".to_string(), memoria.para_value());
    if let Some(s) = slug {
        m.insert("slug".to_string(), s);
    }
    Value::Object(m)
}

fn tentativas_previas(prev: &Value, now: f64) -> Result<Vec<Value>, ErroDecidir> {
    match prop(prev, "attempts") {
        None | Some(Value::Null) => Ok(Vec::new()),
        Some(Value::Array(a)) => {
            let mut filtradas = Vec::new();
            for t in a {
                let x = numero_por_coercao(t).map_err(|_| ErroDecidir::CoercaoInvalida)?;
                if now - x < HOUR {
                    filtradas.push(t.clone());
                }
            }
            Ok(filtradas)
        }
        Some(_) => Err(ErroDecidir::TentativasInvalidas),
    }
}

/// `decide(s, now, destination)` do original.
///
/// `destination = None` e `Some(Null)` equivalem ao destino ausente/nulo.
pub fn decide(s: &Value, now: f64, destination: Option<&Value>) -> Result<Value, ErroDecidir> {
    if s.is_null() {
        return Err(ErroDecidir::EstadoInvalido);
    }
    let switching = matches!(destination, Some(v) if !v.is_null());
    let vazio = Value::Null;
    let prev = prop(s, "memory").unwrap_or(&vazio);
    let attempts = tentativas_previas(prev, now)?;
    let mut memoria = Memoria {
        attempts,
        used: prop_verdadeiro(prev, "used"),
        failed: prop_verdadeiro(prev, "failed") || prop_verdadeiro(s, "failed"),
        extras: None,
    };
    let cancel = |motivo: &str, memoria: &Memoria| resultado("cancelar", motivo, memoria, None);
    let pause = |motivo: &str, memoria: &Memoria| resultado("pausar", motivo, memoria, None);

    if !bool_true(prop(s, "enabled")) {
        memoria.failed = false;
        return Ok(cancel("Desligado", &memoria));
    }
    if bool_true(prop(s, "suspended")) {
        return Ok(cancel("Pausado pelo celular", &memoria));
    }
    if memoria.failed {
        return Ok(pause(
            "Falha no retorno. Confira a conta e religue a opção.",
            &memoria,
        ));
    }
    if prop_verdadeiro(s, "locked") {
        return Ok(cancel("Aplicativo bloqueado", &memoria));
    }
    if !prop_verdadeiro(s, "active") {
        return Ok(cancel("Conta desligada ou suspensa", &memoria));
    }
    if !prop_verdadeiro(s, "inSchedule") {
        return Ok(cancel("Fora do horário", &memoria));
    }
    if prop_verdadeiro(s, "expanded") {
        return Ok(cancel("Conta ampliada", &memoria));
    }
    if !prop_verdadeiro(s, "online") || !recent_em(prop(s, "frameAt"), now) {
        return Ok(cancel("Sem conexão recente", &memoria));
    }
    if !recent_em(prop(s, "readAt"), now) {
        return Ok(cancel("Sem leitura recente", &memoria));
    }
    let lugar = prop(s, "place").and_then(|v| v.as_str());
    if lugar == Some("hunt") {
        memoria.used = false;
    }
    if prop_verdadeiro(s, "tower")
        || prop_verdadeiro(s, "towerPending")
        || lugar == Some("torre")
    {
        return Ok(cancel("Torre em andamento ou pendente", &memoria));
    }
    let lugar_esperado = if switching { "hunt" } else { "centro" };
    if prop_verdadeiro(s, "arena")
        || prop_verdadeiro(s, "safari")
        || prop_verdadeiro(s, "mystic")
        || prop_verdadeiro(s, "home")
        || lugar != Some(lugar_esperado)
    {
        return Ok(cancel("Fora do Centro ou em outra atividade", &memoria));
    }
    let problema_verdadeiro = prop_verdadeiro(s, "problem");
    let problema_stuck = prop(s, "problem").and_then(|v| v.as_str()) == Some("stuck");
    if prop_verdadeiro(s, "busy")
        || prop_verdadeiro(s, "manual")
        || prop_verdadeiro(s, "modal")
        || (problema_verdadeiro && (switching || !problema_stuck))
    {
        return Ok(cancel("Conta ocupada ou com aviso", &memoria));
    }
    let slug = prop(s, "slug");
    let slug_str = match slug.and_then(|v| v.as_str()) {
        Some(t) if valid_slug(&Value::String(t.to_string())) => t.to_string(),
        _ => return Ok(cancel("Ainda não vi uma hunt válida nesta conexão", &memoria)),
    };
    if memoria.used {
        return Ok(cancel("Retorno já solicitado nesta visita", &memoria));
    }
    if memoria.attempts.len() >= 3 {
        return Ok(pause("Limite de três retornos por hora", &memoria));
    }
    let xp = prop(s, "xp");
    let xp_ok = xp
        .map(|v| valor_inteiro_seguro(v) && numero_finito(v).unwrap_or(-1.0) >= 0.0)
        .unwrap_or(false);
    if !xp_ok {
        return Ok(cancel("Sem leitura de XP", &memoria));
    }

    if switching {
        let dest = destination.unwrap_or(&Value::Null);
        let dest_valido = valid_slug(dest);
        let dest_str = dest.as_str();
        let autorizado = prop_verdadeiro(s, "switchEnabled")
            && prop_verdadeiro(s, "connection")
            && bool_true(prop(s, "welcomed"))
            && prop_verdadeiro(s, "document")
            && dest_valido
            && dest_str != Some(slug_str.as_str())
            && prop_verdadeiro(s, "shortcut");
        if !autorizado {
            return Ok(cancel("Troca não autorizada", &memoria));
        }
        memoria.attempts.push(num_val(now));
        return Ok(resultado(
            "agir",
            "Trocar de hunt",
            &memoria,
            Some(dest.clone()),
        ));
    }

    let grace = match prop(s, "graceMs") {
        None | Some(Value::Null) => GRACE,
        Some(v) => match numero_finito(v) {
            Some(n) if valor_inteiro_seguro(v) && n > 0.0 => n,
            _ => return Ok(cancel("Tempo de espera inválido", &memoria)),
        },
    };
    let place_for = match prop(s, "placeFor").and_then(numero_finito) {
        Some(n) if n >= 0.0 => n,
        _ => return Ok(cancel("Tempo de espera inválido", &memoria)),
    };
    let entered = match prop(s, "enteredAt") {
        Some(v) if !v.is_null() => v.clone(),
        _ => num_val(now - place_for),
    };
    let read_at = prop(s, "readAt").and_then(numero_finito).unwrap_or(f64::NAN);
    let frame_at = prop(s, "frameAt").and_then(numero_finito).unwrap_or(f64::NAN);
    let prev_read = prop(prev, "readAt");
    let prev_frame = prop(prev, "frameAt");
    let prev_xp = prop(prev, "xp");
    let prev_slug = prop(prev, "slug");
    let prev_since = prop(prev, "since");
    let continuous = if recent_em(prev_read, read_at)
        && recent_em(prev_frame, frame_at)
        && prev_xp.map(|v| igual_estrito(v, xp.unwrap())).unwrap_or(false)
        && prev_slug.map(|v| igual_estrito(v, slug.unwrap())).unwrap_or(false)
    {
        match prev_since {
            Some(v) => maior_ou_igual_resultado(v, &entered)
                .map_err(|_| ErroDecidir::CoercaoInvalida)?,
            None => {
                // `undefined >= entered`: mesmo sem `prev.since`, o JS ainda
                // converte `entered` e lança se ele não puder virar primitivo.
                numero_por_coercao(&entered).map_err(|_| ErroDecidir::CoercaoInvalida)?;
                false
            }
        }
    } else {
        false
    };
    let since = if continuous {
        prev_since.cloned().unwrap_or(Value::Null)
    } else {
        num_val(now)
    };
    memoria.extras = Some(Extras {
        since: since.clone(),
        read_at: prop(s, "readAt").cloned().unwrap_or(Value::Null),
        frame_at: prop(s, "frameAt").cloned().unwrap_or(Value::Null),
        xp: xp.cloned().unwrap_or(Value::Null),
        slug: slug.cloned().unwrap_or(Value::Null),
    });
    let since_num = numero_por_coercao(&since).map_err(|_| ErroDecidir::CoercaoInvalida)?;
    if place_for < grace || read_at - since_num < grace {
        return Ok(resultado(
            "esperar",
            "Aguardando tempo no Centro sem ganhar XP",
            &memoria,
            None,
        ));
    }
    if !bool_true(prop(s, "shortcut"))
        && !(bool_true(prop(s, "ready"))
            && bool_true(prop(s, "supplies"))
            && bool_true(prop(s, "access"))
            && bool_true(prop(s, "clear")))
    {
        return Ok(pause(
            "XP parado. Confira equipe, itens, janelas e acesso à hunt.",
            &memoria,
        ));
    }
    memoria.used = true;
    memoria.attempts.push(num_val(now));
    Ok(resultado(
        "agir",
        "Voltar à última hunt",
        &memoria,
        Some(Value::String(slug_str)),
    ))
}
