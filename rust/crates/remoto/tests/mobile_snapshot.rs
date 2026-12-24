mod comum;

use comum::same;
use remoto::js::num_to_string;
use remoto::mobile_snapshot::*;
use serde_json::Value;
use std::cell::Cell;

fn fixture() -> Value {
    serde_json::from_str(include_str!("fixtures/mobile_snapshot.json")).unwrap()
}

/// Repete o `silences` gravado. Chamada que o JS não fez: pânico.
struct Gravado<'a> {
    calls: &'a Value,
    version: &'a Cell<u32>,
}

impl Silencio for Gravado<'_> {
    fn silencia(&self, _quiet: Option<&Value>, tipo: &str, at: f64) -> bool {
        // `new Date(at).getTime()`: fora de ±8,64e15 vira NaN.
        let t = if at.abs() > 8.64e15 { "NaN".to_owned() } else { num_to_string(at) };
        let key = format!("{}|{tipo}|{t}", self.version.get());
        self.calls.get(&key).and_then(Value::as_bool).unwrap_or_else(|| panic!("silences que o JS não chamou: {key}"))
    }
}

struct Desc<'a>(&'a Value);

impl Desc<'_> {
    fn acc(&self, i: usize, key: &str) -> Option<Value> {
        self.0.get("accounts")?.get(i)?.get(key).cloned()
    }
    fn game(&self, i: usize, key: &str) -> Option<Value> {
        self.0.get("accounts")?.get(i)?.get("game")?.get(key).cloned()
    }
}

impl Fonte for Desc<'_> {
    fn agora(&self) -> Option<f64> {
        self.0.get("now").and_then(Value::as_f64)
    }
    fn view_state(&self, i: usize) -> Option<Value> {
        self.acc(i, "view")
    }
    fn auto_hunt_snapshot(&self, i: usize) -> Option<Value> {
        self.game(i, "autoHuntSnapshot")
    }
    fn probe_age(&self, i: usize) -> Option<Value> {
        self.game(i, "probeAge")
    }
    fn mobile_reading(&self, i: usize) -> Option<Value> {
        self.game(i, "mobileReading")
    }
    fn summary(&self, i: usize) -> Option<Value> {
        self.game(i, "summary")
    }
    fn problem_of(&self, i: usize) -> Option<Value> {
        self.acc(i, "problem")
    }
    fn daily_of(&self, i: usize) -> Option<Value> {
        self.acc(i, "daily")
    }
    fn estoque(&self, i: usize) -> Option<Value> {
        self.acc(i, "estoque")
    }
}

struct Rows<'a>(&'a Value);

impl LeitorEventos for Rows<'_> {
    fn ler(&self, _as_of: f64) -> Option<Value> {
        Some(self.0.clone())
    }
}

#[test]
fn snapshot_igual_ao_original() {
    let f = fixture();
    let cases = f["cases"].as_array().unwrap();
    assert!(cases.len() > 600);
    let version = Cell::new(0);
    for c in cases {
        let d = &c["input"];
        let sil = Gravado { calls: &c["silences"], version: &version };
        let rows = d.get("events").map(Rows);
        let input = Entrada {
            enabled: d.get("enabled"),
            locked: d.get("locked"),
            config: d.get("config"),
            fonte: &Desc(d),
            events: rows.as_ref().map(|r| r as &dyn LeitorEventos),
            silencio: &sil,
        };
        let got = build_mobile_snapshot(&input).unwrap_or(Value::Null);
        assert!(same(&got, &c["output"]), "entrada {d}\nRust {got}\nJS   {}", c["output"]);
    }
}

struct Amb {
    config: Option<Value>,
    now: Option<f64>,
}

impl AmbienteEventos for Amb {
    fn config(&self) -> Option<Value> {
        self.config.clone()
    }
    fn agora(&self) -> Option<f64> {
        self.now
    }
}

struct Ausentes(Option<f64>);

impl Fonte for Ausentes {
    fn agora(&self) -> Option<f64> {
        self.0
    }
    fn view_state(&self, _: usize) -> Option<Value> {
        Some("absent".into())
    }
    fn auto_hunt_snapshot(&self, _: usize) -> Option<Value> {
        None
    }
    fn probe_age(&self, _: usize) -> Option<Value> {
        None
    }
    fn mobile_reading(&self, _: usize) -> Option<Value> {
        None
    }
    fn summary(&self, _: usize) -> Option<Value> {
        None
    }
    fn problem_of(&self, _: usize) -> Option<Value> {
        None
    }
    fn daily_of(&self, _: usize) -> Option<Value> {
        None
    }
    fn estoque(&self, _: usize) -> Option<Value> {
        None
    }
}

#[test]
fn avisos_iguais_ao_original() {
    let f = fixture();
    let as_of = f["asOf"].as_f64().unwrap();
    for sc in f["events"].as_array().unwrap() {
        let version = Cell::new(0);
        let sil = Gravado { calls: &sc["silences"], version: &version };
        let mut amb = Amb { config: None, now: Some(as_of) };
        // O gerador começa com a preferência padrão (versão 0).
        amb.config = Some(serde_json::json!({ "accountCount": 4, "enabled": [true, true, true, true], "accountAlerts": { "remote": [true, true, true, true] },
            "remote": { "types": { "shiny": true, "drop": true, "quedas": true, "estoque": true } }, "quietHours": { "enabled": false }, "privateAlerts": false }));
        let mut buf = MobileEvents::new();
        let mut log = Vec::new();
        for step in sc["script"].as_array().unwrap() {
            match step["op"].as_str().unwrap() {
                "config" => {
                    amb.config = Some(step["value"].clone());
                    version.set(version.get() + 1);
                }
                "now" => amb.now = step["value"].as_f64(),
                "start" => buf.start(&amb, step.get("types")),
                "stop" => buf.stop(),
                "push" => buf.push(&amb, &sil, step.get("event")),
                "read" => log.push(buf.read(&amb, &sil, step["asOf"].as_f64().unwrap())),
                "snapshot" => {
                    let eventos = Eventos { eventos: &buf, amb: &amb, silencio: &sil };
                    let fonte = Ausentes(amb.now);
                    let t = Value::Bool(true);
                    let fa = Value::Bool(false);
                    let input = Entrada { enabled: Some(&t), locked: Some(&fa), config: amb.config.as_ref(), fonte: &fonte, events: Some(&eventos), silencio: &sil };
                    log.push(build_mobile_snapshot(&input).unwrap_or(Value::Null));
                }
                op => panic!("passo {op}"),
            }
        }
        let got = Value::Array(log);
        assert!(same(&got, &sc["log"]), "roteiro {}\nRust {got}\nJS   {}", sc["script"], sc["log"]);
    }
}

#[test]
fn especies_do_app() {
    let s = species();
    assert_eq!(s[0], "Bulbasaur");
    assert!(s.len() >= 1025);
}
