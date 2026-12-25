//! O que o celular lê (`src/mobile-snapshot.js`): contrato fechado, só campos validados.
//!
//! As fontes do app (estado das views, leitura do jogo, monitor, diárias, estoque), o relógio e o
//! "Não incomodar" (`silences`, que depende do fuso local) entram por trait. A saída é JSON com
//! inteiros sem sinal; a ordem das chaves não é a do JS.
use std::collections::VecDeque;
use std::sync::OnceLock;

use serde_json::{json, Map, Value};

use crate::js::{self, is_true, out, prop, prop_i, safe, truthy};

pub const PLACES: [&str; 8] = ["hunt", "centro", "casa", "arena", "torre", "mistico", "safari", "outro"];
pub const TYPES: [&str; 4] = ["shiny", "drop", "quedas", "estoque"];
pub const MAX_EVENTS: usize = 20;
/// `FRESH` de `src/auto-hunt.js`.
pub const FRESH: f64 = 60_000.0;
const CATEGORIES: [&str; 12] = [
    "bossTokens",
    "fragChave",
    "fragShiny",
    "fragBicicleta",
    "ossoSacrificio",
    "fragMega",
    "fragMegaShiny",
    "tmPeca",
    "tmPecaAoe",
    "ticketMistico",
    "ticketSafari",
    "fragOvoShiny",
];

/// Nomes canônicos locais (`src/mobile-species.json`, lido do próprio app na compilação).
pub fn species() -> &'static [String] {
    static S: OnceLock<Vec<String>> = OnceLock::new();
    S.get_or_init(|| serde_json::from_str(include_str!("../../../../src/mobile-species.json")).expect("lista de espécies"))
}

/// `silences(cfg.quietHours, tipo, new Date(at))` de `src/quiet-hours.js`.
pub trait Silencio {
    fn silencia(&self, quiet_hours: Option<&Value>, tipo: &str, at: f64) -> bool;
}

/// As fontes da conta `i` (0 a 3). `None` é `undefined` (função ou valor ausente).
pub trait Fonte {
    /// `input.now?.()`.
    fn agora(&self) -> Option<f64>;
    /// `viewState?.(i, gameStates.get(i))`.
    fn view_state(&self, i: usize) -> Option<Value>;
    /// `game?.autoHuntSnapshot?.()`.
    fn auto_hunt_snapshot(&self, i: usize) -> Option<Value>;
    /// `game?.probeAge?.()`.
    fn probe_age(&self, i: usize) -> Option<Value>;
    /// `game.mobileReading?.()`.
    fn mobile_reading(&self, i: usize) -> Option<Value>;
    /// `game.summary?.()`.
    fn summary(&self, i: usize) -> Option<Value>;
    /// `monitor?.problemOf?.(i)`.
    fn problem_of(&self, i: usize) -> Option<Value>;
    /// `dailyOf?.(i)`.
    fn daily_of(&self, i: usize) -> Option<Value>;
    /// `estoque?.(i)`.
    fn estoque(&self, i: usize) -> Option<Value>;
}

/// `buffer?.read(asOf)`.
pub trait LeitorEventos {
    fn ler(&self, as_of: f64) -> Option<Value>;
}

fn pick(v: Option<&Value>, allowed: &[&str]) -> Value {
    match v {
        Some(Value::String(s)) if allowed.contains(&s.as_str()) => Value::String(s.clone()),
        _ => Value::Null,
    }
}

fn valid(v: Option<&Value>) -> Option<f64> {
    safe(v).filter(|n| *n >= 0.0)
}

fn number(v: Option<&Value>) -> Value {
    valid(v).map(out).unwrap_or(Value::Null)
}

fn positive(v: Option<&Value>) -> Option<f64> {
    valid(v).filter(|n| *n > 0.0)
}

fn active(cfg: Option<&Value>, i: f64) -> bool {
    if !(js::safe_f(i) && i >= 0.0 && i < 4.0) {
        return false;
    }
    let Some(count) = valid(prop(cfg, "accountCount")) else { return false };
    i < count && is_true(prop_i(prop(cfg, "enabled"), i as usize))
}

fn is_plain_object(v: Option<&Value>) -> bool {
    matches!(v, Some(Value::Object(_)))
}

fn session_of(s: Option<&Value>, reading: Option<&Value>) -> Value {
    if !is_plain_object(s) {
        return Value::Null;
    }
    if truthy(reading) {
        let raw = prop(reading, "session");
        if !truthy(raw) {
            return Value::Null;
        }
        let drops = prop(raw, "drops");
        let known: Vec<f64> = CATEGORIES.iter().filter_map(|k| valid(prop(drops, k))).collect();
        let total = if known.is_empty() {
            Value::Null
        } else {
            let sum = known.iter().fold(0.0, |a, b| a + b);
            if js::safe_f(sum) {
                out(sum)
            } else {
                Value::Null
            }
        };
        return json!({
            "minutes": valid(prop(raw, "ms")).map(|ms| out(js::round(ms / 60000.0))).unwrap_or(Value::Null),
            "xpH": number(prop(s, "xpH")), "goldH": number(prop(s, "goldH")),
            "kills": number(prop(raw, "kills")), "shinies": number(prop(raw, "shinies")),
            "drops": total,
        });
    }
    json!({
        "minutes": number(prop(s, "minutes")), "xpH": number(prop(s, "xpH")), "goldH": number(prop(s, "goldH")),
        "kills": number(prop(s, "kills")), "shinies": number(prop(s, "shinies")), "drops": number(prop(s, "drops")),
    })
}

fn team_of(rows: Option<&Value>) -> (Value, Value) {
    let none = (Value::Null, Value::Null);
    let Some(Value::Array(rows)) = rows else { return none };
    if rows.len() > 6 {
        return none;
    }
    let mut slots = Vec::with_capacity(rows.len());
    for m in rows {
        match valid(prop(Some(m), "slot")) {
            Some(slot) if slot <= 6.0 && !slots.contains(&slot) => slots.push(slot),
            _ => return none,
        }
    }
    let mut sorted: Vec<(f64, &Value)> = slots.into_iter().zip(rows.iter()).collect();
    sorted.sort_by(|a, b| a.0.total_cmp(&b.0));
    let actives = sorted.iter().filter(|(_, m)| is_true(prop(Some(m), "active"))).count();
    let active_index =
        if actives == 1 { Value::from(sorted.iter().position(|(_, m)| is_true(prop(Some(m), "active"))).expect("um ativo") as u64) } else { Value::Null };
    let names = species();
    let team = sorted
        .iter()
        .map(|(_, m)| {
            let m = Some(*m);
            let species = match positive(prop(m, "speciesId")) {
                Some(id) if id <= names.len() as f64 => Value::String(names[id as usize - 1].clone()),
                _ => Value::Null,
            };
            let hp = valid(prop(m, "hp"));
            let max = positive(prop(m, "maxHp"));
            let hp_pct = match (hp, max) {
                (Some(hp), Some(max)) if hp <= max => out(js::round(100.0 * (hp / max))),
                _ => Value::Null,
            };
            json!({ "species": species, "level": positive(prop(m, "level")).map(out), "hpPct": hp_pct, "xpH": null })
        })
        .collect();
    (Value::Array(team), active_index)
}

fn is_hunt_slug(slug: Option<&Value>) -> bool {
    let Some(Value::String(s)) = slug else { return false };
    let Some(n) = s.strip_prefix("rota-") else { return false };
    let b = n.as_bytes();
    (1..=3).contains(&b.len()) && (b'1'..=b'9').contains(&b[0]) && b.iter().all(u8::is_ascii_digit)
}

/// Só é chamado com a conta no ar, e aí `frameAt` já foi validado (é o que deu `ageMs`).
fn detail_of(place: &Value, sample: &Value, reading: Option<&Value>, as_of: f64, last_frame_at: f64) -> Value {
    let Some(state_at) = positive(prop(reading, "stateAt")) else { return Value::Null };
    if state_at > as_of || as_of - state_at >= FRESH {
        return Value::Null;
    }
    let (team, active_index) = team_of(prop(reading, "team"));
    let s = prop(reading, "session");
    let drops = if truthy(s) {
        let d = prop(s, "drops");
        Value::Object(CATEGORIES.iter().map(|k| (k.to_string(), number(prop(d, k)))).collect::<Map<_, _>>())
    } else {
        Value::Null
    };
    let slug = prop(Some(sample), "slug");
    json!({
        "lastFrameAt": out(last_frame_at), "stateAt": out(state_at),
        "problem": pick(prop(Some(sample), "problem"), &["alert", "stuck", "semAbates"]),
        "hunt": if place == "hunt" && is_hunt_slug(slug) { slug.cloned().expect("conferido") } else { Value::Null },
        "team": team, "activeIndex": active_index,
        "captures": number(prop(s, "captures")), "shiniesSeen": number(prop(s, "seen")), "drops": drops,
        "tower": if place == "torre" {
            json!({ "floor": positive(prop(reading, "floor")).map(out), "goal": positive(prop(reading, "goal")).map(out) })
        } else { Value::Null },
        "twitchPoints": null, "kickPoints": null,
    })
}

fn stock_of(panel: Option<&Value>) -> Value {
    let grupos = prop(panel, "grupos");
    let group = |key: &str| {
        let g = prop(grupos, key);
        if !is_true(prop(g, "disponivel")) {
            return Value::Null;
        }
        json!({
            "ativo": match prop(g, "ativo") { Some(Value::Bool(b)) => Value::Bool(*b), _ => Value::Null },
            "duracaoMs": number(prop(g, "duracaoMs")),
            "aviso": pick(prop(g, "aviso"), &["baixo", "zerado", "desligado"]),
        })
    };
    let (bolas, pocoes, revives) = (group("bolas"), group("pocoes"), group("revives"));
    if bolas.is_null() && pocoes.is_null() && revives.is_null() {
        Value::Null
    } else {
        json!({ "bolas": bolas, "pocoes": pocoes, "revives": revives })
    }
}

fn offline(kind: Option<&Value>) -> bool {
    matches!(kind, Some(Value::String(k)) if ["login", "offline", "taken"].contains(&k.as_str()))
}

fn account_of(i: usize, as_of: f64, fonte: &dyn Fonte) -> Value {
    let view = fonte.view_state(i);
    let presence = if matches!(&view, Some(Value::String(v)) if v == "absent") { "inactive" } else { "unknown" };
    let mut row = json!({
        "id": i + 1, "presence": presence, "place": null, "ageMs": null, "session": null,
        "daily": { "vote": null, "passe": null, "torre": null }, "stock": null, "detail": null,
    });
    if !matches!(&view, Some(Value::String(v)) if v == "current") {
        return row;
    }
    let daily = fonte.daily_of(i);
    row["daily"] = json!({
        "vote": pick(prop(daily.as_ref(), "vote"), &["pendente", "feito"]),
        "passe": pick(prop(daily.as_ref(), "passe"), &["pendente", "feito", "fora"]),
        "torre": pick(prop(daily.as_ref(), "torre"), &["andamento", "feita", "livre", "sem-tokens", "fechada"]),
    });
    let sample = fonte.auto_hunt_snapshot(i);
    let probe = fonte.probe_age(i);
    let (Some(sample), Some(probe)) = (sample.filter(|s| truthy(Some(s))), valid(probe.as_ref())) else { return row };
    if probe > as_of {
        return row;
    }
    let frame = prop(Some(&sample), "frameAt");
    let frame = valid(frame).filter(|f| *f > 0.0 && *f <= as_of);
    let age = frame.map(|f| probe.max(as_of - f));
    if let Some(a) = age {
        row["ageMs"] = out(a);
    }
    if probe >= FRESH {
        return row;
    }
    let place_login = matches!(prop(Some(&sample), "place"), Some(Value::String(p)) if p == "login");
    if place_login || offline(prop(Some(&sample), "problem")) || offline(prop(fonte.problem_of(i).as_ref(), "kind")) {
        row["presence"] = "offline".into();
    } else if let (true, Some(frame), Some(true)) = (is_true(prop(Some(&sample), "online")), frame, age.map(|a| a < FRESH)) {
        row["presence"] = "online".into();
        let place = pick(prop(Some(&sample), "place"), &PLACES);
        let reading = fonte.mobile_reading(i);
        row["session"] = session_of(fonte.summary(i).as_ref(), reading.as_ref());
        row["stock"] = stock_of(fonte.estoque(i).as_ref());
        row["detail"] = detail_of(&place, &sample, reading.as_ref(), as_of, frame);
        row["place"] = place;
    }
    row
}

/// `allowed(cfg, i, tipo, at)`: conta ativa, tipo do contrato, aviso remoto ligado e fora do silêncio.
fn allowed(cfg: Option<&Value>, i: f64, tipo: Option<&Value>, at: f64, sil: &dyn Silencio) -> bool {
    let Some(Value::String(tipo)) = tipo else { return false };
    if !active(cfg, i) || !TYPES.contains(&tipo.as_str()) || !is_true(prop_i(prop(prop(cfg, "accountAlerts"), "remote"), i as usize)) {
        return false;
    }
    let remote = prop(cfg, "remote");
    if remote.is_some() && !is_true(prop(prop(remote, "types"), tipo)) {
        return false;
    }
    !sil.silencia(prop(cfg, "quietHours"), tipo, at)
}

fn private_alerts(cfg: Option<&Value>) -> bool {
    !matches!(prop(cfg, "privateAlerts"), Some(Value::Bool(false)))
}

/// O que `createMobileEvents` precisa de fora.
pub trait AmbienteEventos {
    /// `config()`.
    fn config(&self) -> Option<Value>;
    /// `now()`.
    fn agora(&self) -> Option<f64>;
}

#[derive(Clone, Debug, PartialEq)]
struct Linha {
    at: f64,
    id: f64,
    tipo: &'static str,
    private: bool,
}

/// `createMobileEvents({ config, now })`: só ordinal, tipo, horário e a marca de privacidade.
#[derive(Clone, Debug, Default)]
pub struct MobileEvents {
    since: Option<f64>,
    selected: Vec<&'static str>,
    rows: VecDeque<Linha>,
}

impl MobileEvents {
    pub fn new() -> MobileEvents {
        MobileEvents::default()
    }

    /// `stop()`.
    pub fn stop(&mut self) {
        self.since = None;
        self.selected.clear();
        self.rows.clear();
    }

    /// `start(types)`.
    pub fn start(&mut self, amb: &dyn AmbienteEventos, types: Option<&Value>) {
        self.stop();
        let at = amb.agora().filter(|a| js::safe_f(*a) && *a >= 0.0);
        let (Some(at), Some(Value::Array(types))) = (at, types) else { return };
        self.since = Some(at);
        self.selected = TYPES.iter().copied().filter(|t| types.iter().any(|x| x.as_str() == Some(t))).collect();
    }

    /// `push(event)`.
    pub fn push(&mut self, amb: &dyn AmbienteEventos, sil: &dyn Silencio, event: Option<&Value>) {
        let Some(since) = self.since else { return };
        if !truthy(event) || truthy(prop(event, "localOnly")) || truthy(prop(event, "silenced")) {
            return;
        }
        let account = prop(event, "account");
        let tipo = prop(event, "type");
        let Some(time) = amb.agora().filter(|t| js::safe_f(*t) && *t >= 0.0 && *t >= since) else { return self.stop() };
        let Some(at) = valid(prop(event, "at")).filter(|at| *at >= since && *at <= time) else { return };
        let Some(t) = self.selected.iter().copied().find(|t| tipo.and_then(Value::as_str) == Some(t)) else { return };
        let cfg = amb.config();
        let i = js::num(account).unwrap_or(f64::NAN);
        if !allowed(cfg.as_ref(), i, tipo, at, sil) || !allowed(cfg.as_ref(), i, tipo, time, sil) {
            return;
        }
        self.rows.push_front(Linha { at, id: i + 1.0, tipo: t, private: private_alerts(cfg.as_ref()) });
        if self.rows.len() > MAX_EVENTS {
            self.rows.pop_back();
        }
    }

    /// `read(asOf)`.
    pub fn read(&self, amb: &dyn AmbienteEventos, sil: &dyn Silencio, as_of: f64) -> Value {
        let Some(since) = self.since else { return json!([]) };
        if !(js::safe_f(as_of) && as_of >= 0.0) || as_of < since {
            return json!([]);
        }
        let cfg = amb.config();
        let priv_now = private_alerts(cfg.as_ref());
        Value::Array(
            self.rows
                .iter()
                .filter(|e| e.at <= as_of && allowed(cfg.as_ref(), e.id - 1.0, Some(&Value::from(e.tipo)), as_of, sil))
                .map(|e| if e.private || priv_now { generic(e.at) } else { json!({ "at": out(e.at), "id": out(e.id), "type": e.tipo }) })
                .collect(),
        )
    }
}

fn generic(at: f64) -> Value {
    json!({ "at": out(at), "id": null, "type": null })
}

/// `MobileEvents` já ligado ao seu ambiente, para servir de `input.events`.
pub struct Eventos<'a> {
    pub eventos: &'a MobileEvents,
    pub amb: &'a dyn AmbienteEventos,
    pub silencio: &'a dyn Silencio,
}

impl LeitorEventos for Eventos<'_> {
    fn ler(&self, as_of: f64) -> Option<Value> {
        Some(self.eventos.read(self.amb, self.silencio, as_of))
    }
}

fn events_of(buffer: Option<&dyn LeitorEventos>, cfg: Option<&Value>, as_of: f64, sil: &dyn Silencio) -> Vec<Value> {
    let mut events = Vec::new();
    let Some(Value::Array(rows)) = buffer.and_then(|b| b.ler(as_of)) else { return events };
    for e in &rows {
        let at = prop(Some(e), "at");
        let id = prop(Some(e), "id");
        let tipo = prop(Some(e), "type");
        let Some(at) = valid(at).filter(|a| *a <= as_of) else { continue };
        let generic_row = matches!(id, Some(Value::Null)) && matches!(tipo, Some(Value::Null));
        if !generic_row {
            let Some(id) = valid(id) else { continue };
            if !allowed(cfg, id - 1.0, tipo, as_of, sil) {
                continue;
            }
            if !private_alerts(cfg) {
                events.push(json!({ "at": out(at), "id": out(id), "type": tipo.cloned().expect("conferido") }));
                if events.len() == MAX_EVENTS {
                    break;
                }
                continue;
            }
        }
        events.push(generic(at));
        if events.len() == MAX_EVENTS {
            break;
        }
    }
    events
}

/// A entrada de `buildMobileSnapshot(input)`. `None` é campo ausente.
pub struct Entrada<'a> {
    pub enabled: Option<&'a Value>,
    pub locked: Option<&'a Value>,
    pub config: Option<&'a Value>,
    pub fonte: &'a dyn Fonte,
    pub events: Option<&'a dyn LeitorEventos>,
    pub silencio: &'a dyn Silencio,
}

/// `buildMobileSnapshot(input)`. `None` é o `null` do JS.
pub fn build_mobile_snapshot(input: &Entrada) -> Option<Value> {
    if !is_true(input.enabled) {
        return None;
    }
    if !matches!(input.locked, Some(Value::Bool(false))) {
        return Some(json!({ "locked": true }));
    }
    let as_of = input.fonte.agora().filter(|a| js::safe_f(*a) && *a >= 0.0)?;
    let accounts: Vec<Value> = (0..4).filter(|i| active(input.config, *i as f64)).map(|i| account_of(i, as_of, input.fonte)).collect();
    let events = if accounts.is_empty() { Vec::new() } else { events_of(input.events, input.config, as_of, input.silencio) };
    Some(json!({ "locked": false, "asOf": out(as_of), "accounts": accounts, "events": events }))
}
