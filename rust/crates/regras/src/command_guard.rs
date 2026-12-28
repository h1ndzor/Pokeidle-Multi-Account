//! Porta de src/command-guard.js. Cada visão auxiliar só pode executar as ações da lista,
//! com estes valores. Origem é "ui", "rail", "status", "recovery", "focus-column" ou "lock".
//! O parâmetro valor usa Option para separar "undefined" (ausente) de "null" do JS.
use crate::jsval;
use serde_json::Value;

const SECTIONS: &[&str] = &[
    "summary", "activity", "objectives", "twitch", "kick", "lives", "dailies", "settings",
];
const LOG_COMMANDS: &[&str] = &["log-read", "log-clear", "log-open-folder"];
const BACKUP_COMMANDS: &[&str] = &["backup-export", "backup-preview", "backup-apply", "backup-restart"];
const PROBLEM_COMMANDS: &[&str] = &["problem-report-copy"];
const QUIET_COMMANDS: &[&str] = &["quiet-options"];

pub fn log_commands() -> &'static [&'static str] {
    LOG_COMMANDS
}
pub fn backup_commands() -> &'static [&'static str] {
    BACKUP_COMMANDS
}
pub fn problem_commands() -> &'static [&'static str] {
    PROBLEM_COMMANDS
}
pub fn quiet_commands() -> &'static [&'static str] {
    QUIET_COMMANDS
}

/// Sempre Some no JS de comando é "undefined"; aqui None.
pub fn allowed(origin: &str, command: &Value, value: Option<&Value>, locked: bool) -> bool {
    let texto = command.as_str();
    let indefinido = value.is_none();
    let v = value;

    if locked {
        return origin == "lock"
            && ((texto == Some("state") && indefinido)
                || (texto == Some("password-unlock")
                    && v.is_some_and(|x| {
                        x.is_string() && jsval::js_len(x.as_str().unwrap()) <= 256
                    })));
    }
    let Some(comando) = texto else {
        // Comando que não é texto: nenhuma das comparações bate; cai até o fim.
        return falso_no_fim(origin, command, indefinido, v);
    };
    let eh_ui = origin == "ui";

    if comando == "daily-reminder" {
        if !eh_ui { return false; }
        let Some(x) = v else { return false };
        let Some(map) = x.as_object() else { return false };
        let id_ok = map.get("id").and_then(|i| i.as_i64()).is_some_and(|i| (0..=3).contains(&i));
        let item = map.get("item").and_then(|i| i.as_str());
        if !id_ok || !matches!(item, Some("passe" | "torre")) { return false; }
        let campos: Vec<&String> = map.keys().filter(|k| k.as_str() != "id" && k.as_str() != "item").collect();
        return !campos.is_empty() && campos.iter().all(|k| match k.as_str() {
            "remind" => map.get(*k).is_some_and(|x| x.is_boolean()),
            "hour" => item == Some("torre") && map.get(*k).and_then(|x| x.as_i64()).is_some_and(|h| (0..=23).contains(&h)),
            _ => false,
        });
    } else if let Some(resto) = comando.strip_prefix("mobile-") {
        return eh_ui && crate::mobile_rules::valid_command(&("mobile-".to_string() + resto), v);
    }
    if let Some(resto) = comando.strip_prefix("lives-app-") {
        return eh_ui && crate::lives_policy::valid_command(&("lives-app-".to_string() + resto), v);
    }
    if comando == "setup-open" || comando == "setup-finish" {
        return eh_ui && indefinido;
    }
    if comando == "estrito-sites" || comando == "hidden-economy" {
        return eh_ui && v.is_some_and(|x| x.is_boolean());
    }
    if comando == "shortcut-capture" {
        return eh_ui && v.is_some_and(|x| x.is_boolean());
    }
    if comando == "shortcuts-save" {
        return eh_ui && v.is_some_and(crate::varias_rules::atalhos_validos);
    }
    if comando == "update-channel" {
        return eh_ui && v.is_some_and(crate::varias_rules::canal_atualizacao_valido);
    }
    if comando == "alert-rules" {
        return eh_ui && v.is_some_and(crate::alert_rules::valid);
    }
    if comando == "period-options" {
        return eh_ui && v.is_some_and(crate::varias_rules::preferencia_periodo_valida);
    }
    if comando == "period-test" {
        return eh_ui && indefinido;
    }
    if comando == "history-read" || comando == "history-export" {
        return eh_ui && indefinido;
    }
    if comando == "rare-reset" || comando == "password-now" {
        return eh_ui && indefinido;
    }
    if comando == "password-save" || comando == "password-remove" {
        if !eh_ui {
            return false;
        }
        let Some(x) = v else { return false };
        let Some(map) = x.as_object() else { return false };
        let chaves: &[&str] = if comando == "password-save" {
            &["current", "password", "confirmation", "minutes"]
        } else {
            &["current"]
        };
        if map.len() != chaves.len() || !chaves.iter().all(|k| map.contains_key(*k)) {
            return false;
        }
        return chaves.iter().all(|k| {
            let item = &map[*k];
            if *k == "minutes" {
                jsval::is_integer(item)
                    && jsval::as_f64(item).is_some_and(|f| [0.0, 5.0, 15.0, 30.0, 60.0].contains(&f))
            } else {
                item.is_string() && jsval::js_len(item.as_str().unwrap()) <= 256
            }
        });
    }
    if comando == "schedule-save" {
        if !eh_ui {
            return false;
        }
        let Some(x) = v else { return false };
        let Some(map) = x.as_object() else { return false };
        if map.len() != 2 {
            return false;
        }
        let Some(id) = map.get("id") else { return false };
        if !jsval::is_integer(id) {
            return false;
        }
        let Some(idf) = jsval::as_f64(id) else { return false };
        if !(0.0..4.0).contains(&idf) {
            return false;
        }
        let Some(pref) = map.get("pref") else { return false };
        return crate::varias_rules::agenda_valida(pref);
    }
    if comando == "release-notes-dismiss" {
        return eh_ui && indefinido;
    }
    if comando == "profile-apply" {
        return eh_ui && v.is_some_and(crate::varias_rules::perfil_valido);
    }
    if comando == "profile-undo" {
        return eh_ui && indefinido;
    }
    if comando == "auto-hunt-v2-config" {
        return eh_ui && v.is_some_and(crate::varias_rules::hunt_comando_valido);
    }
    if comando == "auto-hunt" {
        if !eh_ui {
            return false;
        }
        let Some(x) = v else { return false };
        let Some(map) = x.as_object() else { return false };
        if map.len() != 2 || !map.contains_key("id") || !map.contains_key("enabled") {
            return false;
        }
        return jsval::is_integer(&map["id"])
            && jsval::as_f64(&map["id"]).is_some_and(|f| (0.0..4.0).contains(&f))
            && map["enabled"].is_boolean();
    }
    if comando == "torre-escolha" {
        if !eh_ui {
            return false;
        }
        let Some(x) = v else { return false };
        let Some(id) = jsval::field(x, "id") else { return false };
        if !jsval::is_integer(id) {
            return false;
        }
        let Some(idf) = jsval::as_f64(id) else { return false };
        return (0.0..4.0).contains(&idf)
            && jsval::field(x, "enabled").is_some_and(|e| e.is_boolean());
    }
    falso_no_fim(origin, command, indefinido, v)
}

/// Cauda do allowed: origens recovery, focus-column, ui (sem nome reservado), status e rail.
fn falso_no_fim(origin: &str, command: &Value, indefinido: bool, v: Option<&Value>) -> bool {
    let comando = command.as_str().unwrap_or("");
    if origin == "recovery" {
        return indefinido && matches!(comando, "recovery-refresh" | "recovery-browser");
    }
    if origin == "focus-column" {
        if comando == "focus-collapse" {
            return v.is_some_and(|x| x.is_boolean());
        }
        return comando == "focus-switch"
            && v.is_some_and(|x| jsval::is_integer(x) && jsval::as_f64(x).is_some_and(|f| (0.0..4.0).contains(&f)));
    }
    if origin == "ui" {
        if matches!(comando, "command-overlay" | "focus-collapse" | "rail-collapse") && command.is_string() {
            return v.is_some_and(|x| x.is_boolean());
        }
        if comando == "report-focus" && command.is_string() {
            return v.is_some_and(|x| jsval::is_integer(x) && jsval::as_f64(x).is_some_and(|f| (0.0..4.0).contains(&f)));
        }
        if comando == "report-mini" && command.is_string() {
            return v.is_some_and(|x| x.is_boolean());
        }
        if command.is_string() && comando.starts_with("set-") {
            return crate::varias_rules::aparencia_valida(
                &Value::String(comando[4..].to_string()),
                v.unwrap_or(&Value::Null),
            );
        }
        if LOG_COMMANDS.contains(&comando) && command.is_string() {
            return indefinido;
        }
        if BACKUP_COMMANDS.contains(&comando) && command.is_string() {
            return indefinido;
        }
        if PROBLEM_COMMANDS.contains(&comando) && command.is_string() {
            return indefinido;
        }
        if QUIET_COMMANDS.contains(&comando) && command.is_string() {
            return v.is_some_and(crate::quiet_hours_rules::valid_options);
        }
        if comando == "account-menu" && command.is_string() {
            return match v {
                None => false,
                Some(x) if x.is_null() => true,
                Some(x) => {
                    jsval::is_integer(x) && jsval::as_f64(x).is_some_and(|f| (0.0..4.0).contains(&f))
                }
            };
        }
        return comando == "refresh-active" && command.is_string() && v.is_some_and(|x| x.is_boolean());
    }
    if origin == "status" {
        return comando == "report-toggle" && command.is_string() && indefinido;
    }
    if origin != "rail" {
        return false;
    }
    if comando == "report-toggle" {
        return indefinido;
    }
    if comando == "report-focus" {
        return v.is_some_and(|x| jsval::is_integer(x) && jsval::as_f64(x).is_some_and(|f| (0.0..4.0).contains(&f)));
    }
    if comando == "open-section" {
        return v.is_some_and(|x| matches!(x.as_str(), Some(s) if SECTIONS.contains(&s)));
    }
    if comando == "rail-collapse" {
        return v.is_some_and(|x| x.is_boolean());
    }
    comando == "close-panels" && indefinido
}
