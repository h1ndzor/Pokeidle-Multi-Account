//! Só as regras de validação que o backup consulta em outros módulos de `src/`.
//!
//! Várias têm porta completa em `crates/util` (branch `exp/rust-nucleo-util`), que ainda não
//! existe na base deste lote; na junção, trocar estas cópias pelas funções de lá.
use registro::js::{comprimento, Js};

pub const VIEW_MODES: [&str; 2] = ["grid", "colunas"];
pub const BROWSER_IDS: [&str; 5] = ["default", "internal", "chrome", "edge", "firefox"];
pub const TORRE_TARGETS: [f64; 7] = [10.0, 20.0, 30.0, 40.0, 50.0, 60.0, 100.0];
pub const PERIODS: [&str; 2] = ["diaria", "semanal"];
pub const MAX_TASKS: usize = 40;
pub const MAX_TEXT: usize = 80;
const PERFIS: [&str; 5] = ["Equilibrado", "Economia", "Máximo", "Noite", "Jogando"];
const HOST_DO_JOGO: &str = "pokeidle.io";

fn inteiro_entre(v: Option<&Js>, min: f64, max: f64) -> bool {
    matches!(v, Some(Js::Num(n)) if n.fract() == 0.0 && *n >= min && *n <= max)
}

/// Objeto com exatamente estas chaves.
fn chaves_exatas(v: &Js, chaves: &[&str]) -> bool {
    v.is_obj() && v.entradas().len() == chaves.len() && chaves.iter().all(|k| v.get(k).is_some())
}

pub fn valid_appearance(campo: &str, valor: &str) -> bool {
    let escolhas: &[&str] = match campo {
        "palette" => &["gelo", "brasa", "nevoa"],
        "density" => &["comfortable", "compact"],
        "text" => &["standard", "large"],
        "motion" => &["system", "on", "off"],
        _ => return false,
    };
    escolhas.contains(&valor)
}

pub fn valid_profile(v: Option<&Js>) -> bool {
    matches!(v, Some(Js::Str(s)) if PERFIS.contains(&s.as_str()))
}

pub fn valid_channel(v: Option<&Js>) -> bool {
    matches!(v, Some(Js::Str(s)) if s == "stable" || s == "beta")
}

pub fn valid_auto_hunt(v: Option<&Js>) -> bool {
    matches!(v, Some(Js::Arr(a)) if a.len() == 4 && a.iter().all(|x| x.as_bool().is_some()))
}

fn relogio(v: Option<&Js>) -> bool {
    matches!(v, Some(Js::Str(s)) if s.len() == 5 && minutes_of(s).is_some())
}

/// Minutos depois da meia-noite de um "HH:MM" válido.
pub fn minutes_of(s: &str) -> Option<u32> {
    let b = s.as_bytes();
    if b.len() != 5 || b[2] != b':' || ![0, 1, 3, 4].iter().all(|&i| b[i].is_ascii_digit()) {
        return None;
    }
    let d = |i: usize| u32::from(b[i] - b'0');
    let (h, m) = (d(0) * 10 + d(1), d(3) * 10 + d(4));
    (h <= 23 && m <= 59).then_some(h * 60 + m)
}

/// `schedule.valid`.
pub fn valid_schedule(v: &Js) -> bool {
    if !chaves_exatas(v, &["enabled", "ranges"]) {
        return false;
    }
    let (Some(ligada), Some(faixas)) = (v.get("enabled").and_then(Js::as_bool), v.get("ranges").and_then(Js::as_arr)) else { return false };
    faixas.len() <= 8
        && (!ligada || !faixas.is_empty())
        && faixas.iter().all(|r| {
            if !chaves_exatas(r, &["days", "start", "end"]) {
                return false;
            }
            let Some(dias) = r.get("days").and_then(Js::as_arr) else { return false };
            (1..=7).contains(&dias.len())
                && dias.iter().enumerate().all(|(i, d)| inteiro_entre(Some(d), 0.0, 6.0) && !dias[..i].contains(d))
                && relogio(r.get("start"))
                && relogio(r.get("end"))
                && r.get("start") != r.get("end")
        })
}

/// `periodSummary` (`period-summary.validPref`).
pub fn valid_period_pref(v: Option<&Js>) -> bool {
    let Some(p) = v else { return false };
    chaves_exatas(p, &["daily", "weekly", "hour"])
        && p.get("daily").and_then(Js::as_bool).is_some()
        && p.get("weekly").and_then(Js::as_bool).is_some()
        && inteiro_entre(p.get("hour"), 0.0, 23.0)
}

/// `alert-rules.valid`.
pub fn valid_alert_rules(v: Option<&Js>) -> bool {
    let Some(Js::Arr(regras)) = v else { return false };
    regras.len() <= 5
        && regras.iter().all(|r| {
            chaves_exatas(r, &["enabled", "type", "account", "limit", "minutes"])
                && r.get("enabled").and_then(Js::as_bool).is_some()
                && matches!(r.get("type"), Some(Js::Str(t)) if ["xpH", "goldH", "missing", "drop"].contains(&t.as_str()))
                && inteiro_entre(r.get("account"), -1.0, 3.0)
                && inteiro_entre(r.get("limit"), 1.0, 1_000_000_000.0)
                && matches!(r.get("minutes"), Some(Js::Num(n)) if [5.0, 10.0, 15.0, 30.0, 60.0].contains(n))
        })
}

const ATALHOS: [(&str, &str); 11] = [
    ("palette", "Ctrl+K"),
    ("grid", "Ctrl+Alt+G"),
    ("columns", "Ctrl+Alt+C"),
    ("focus", "Ctrl+Alt+F"),
    ("collapse", "Ctrl+Alt+J"),
    ("painel", "Ctrl+Alt+H"),
    ("contas", "Ctrl+Alt+N"),
    ("atividade", "Ctrl+Alt+A"),
    ("ajustes", "Ctrl+Alt+T"),
    ("ultra", "Ctrl+Alt+U"),
    ("global", "Ctrl+Alt+M"),
];

/// As chaves aceitas em `shortcuts`: as onze combinações antigas, a marca de ligado e (sem `ultra`) a lista nova.
pub const ATALHOS_CHAVES: [&str; 12] = [
    "palette", "grid", "columns", "focus", "collapse", "painel", "contas", "atividade", "ajustes", "ultra", "global", "enabled",
];

fn normalizar_atalho(s: &str) -> Option<String> {
    if comprimento(s) > 22 {
        return None;
    }
    let maiusculo = s.to_uppercase();
    let mut partes: Vec<&str> = maiusculo.split('+').collect();
    let tecla = partes.pop()?;
    let tecla_ok = tecla.len() == 1 && "ACFGHJKMNTUVY".contains(tecla);
    let repetida = partes.iter().enumerate().any(|(i, p)| partes[..i].contains(p));
    if !tecla_ok || !partes.contains(&"CTRL") || partes.iter().any(|p| !["CTRL", "ALT", "SHIFT"].contains(p)) || repetida {
        return None;
    }
    let mut acorde = vec!["Ctrl"];
    if partes.contains(&"ALT") {
        acorde.push("Alt");
    }
    if partes.contains(&"SHIFT") {
        acorde.push("Shift");
    }
    acorde.push(tecla);
    let acorde = acorde.join("+");
    let reservado = ["Ctrl+Shift+N", "Ctrl+Shift+T", "Ctrl+Shift+J", "Ctrl+Shift+C", "Ctrl+Shift+V"].contains(&acorde.as_str());
    (acorde == "Ctrl+K" || partes.len() > 1 && !reservado).then_some(acorde)
}

/// `shortcuts.valid`.
pub fn valid_shortcuts(v: Option<&Js>) -> bool {
    let Some(p) = v else { return false };
    if !p.is_obj() {
        return false;
    }
    // O atalho do ULTRA saiu na versão limpa: a lista nova tem 10 teclas e a antiga 11. As duas são aceitas.
    let antiga = p.get("ultra").is_some();
    let chaves: Vec<(&str, &str)> = ATALHOS.iter().copied().filter(|(id, _)| antiga || *id != "ultra").collect();
    if p.entradas().len() != chaves.len() + 1 || p.get("enabled").and_then(Js::as_bool).is_none() {
        return false;
    }
    let mut usados: Vec<&str> = Vec::new();
    chaves.iter().all(|(id, padrao)| {
        let Some(Js::Str(c)) = p.get(id) else { return false };
        if c.is_empty() || normalizar_atalho(c).as_deref() != Some(c) || usados.contains(&c.as_str()) {
            return false;
        }
        if c != padrao && chaves.iter().any(|(_, d)| d == c) {
            return false;
        }
        usados.push(c);
        true
    })
}

/// Endereço do jogo que pode sair e voltar.
///
/// O original usa `new URL` (WHATWG). Aqui só passa a forma direta
/// `https://servidor[:443][/…|?…|#…]`, com servidor ASCII sob `pokeidle.io`. Formas exóticas
/// que o JS aceitaria (espaços nas pontas, `\`, `%2E`, `@` vazio, punycode) são recusadas.
pub fn game_url(valor: &str) -> bool {
    let Some(prefixo) = valor.get(..8) else { return false };
    if !prefixo.eq_ignore_ascii_case("https://") {
        return false;
    }
    let resto = &valor[8..];
    let autoridade = &resto[..resto.find(['/', '?', '#']).unwrap_or(resto.len())];
    let host = autoridade.strip_suffix(":443").unwrap_or(autoridade).to_ascii_lowercase();
    !host.is_empty()
        && host.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'.')
        && host.split('.').all(|r| !r.is_empty() && !r.starts_with("xn--"))
        && (host == HOST_DO_JOGO || host.ends_with(".pokeidle.io"))
}
