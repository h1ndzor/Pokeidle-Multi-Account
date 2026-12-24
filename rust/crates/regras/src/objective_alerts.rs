//! Porta de src/objective-alerts.js: avisa uma vez por período se sobrarem objetivos
//! próprios na última hora. O relógio e a lista de tarefas entram por parâmetro.
use crate::objectives;
use crate::jsval;
use serde_json::Value;
use std::collections::HashMap;

pub struct AlertasObjetivos {
    warned: HashMap<String, i64>,
}

impl Default for AlertasObjetivos {
    fn default() -> Self {
        Self::new()
    }
}

impl AlertasObjetivos {
    pub fn new() -> Self {
        AlertasObjetivos { warned: HashMap::new() }
    }

    /// tick(time, tasks): devolve as mensagens de avisos disparadas nesta chamada.
    pub fn tick(&mut self, time: f64, tasks: &Value) -> Vec<String> {
        let mut avisos = Vec::new();
        for period in objectives::PERIODS {
            let start = objectives::period_start(period, time);
            if self.warned.get(*period) == Some(&start)
                || objectives::period_start(period, time + 3_600_000.0) == start
            {
                continue;
            }
            let count = tasks
                .as_array()
                .cloned()
                .unwrap_or_default()
                .iter()
                .filter(|t| {
                    jsval::field(t, "period").and_then(|p| p.as_str()) == Some(*period)
                        && !objectives::is_done(t, time)
                })
                .count();
            if count == 0 {
                continue;
            }
            self.warned.insert((*period).to_string(), start);
            let label = if *period == "diaria" { "do dia" } else { "da semana" };
            let plural = if count == 1 { "" } else { "s" };
            avisos.push(format!(
                "⏳ Falta 1 hora para os objetivos {label} reiniciarem: {count} pendente{plural}."
            ));
        }
        avisos
    }
}
