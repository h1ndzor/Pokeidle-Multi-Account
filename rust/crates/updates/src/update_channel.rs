//! Porta de `src/update-channel.js`: canal de atualização (stable/beta).
//! Copiada do lote A (crate util, mesma base) para o app-updates depender do mesmo
//! comportamento dentro deste crate.
use crate::js::Js;

pub fn valid(value: &Js) -> bool {
    matches!(value, Js::Str(s) if s == "stable" || s == "beta")
}

/// `^\d+\.\d+\.\d+-beta(?:\.[0-9A-Za-z-]+)*(?:\+[0-9A-Za-z.-]+)?$`
fn versao_beta(version: &Js) -> bool {
    let Js::Str(s) = version else { return false };
    let b = s.as_bytes();
    let mut i = 0;
    let numero = |i: &mut usize| -> bool {
        let inicio = *i;
        while *i < b.len() && b[*i].is_ascii_digit() {
            *i += 1;
        }
        *i > inicio
    };
    if !numero(&mut i) {
        return false;
    }
    for _ in 0..2 {
        if i >= b.len() || b[i] != b'.' {
            return false;
        }
        i += 1;
        if !numero(&mut i) {
            return false;
        }
    }
    let Some(resto) = s.get(i..).and_then(|r| r.strip_prefix("-beta")) else { return false };
    let rb = resto.as_bytes();
    let mut j = 0;
    while j < rb.len() && rb[j] == b'.' {
        j += 1;
        let inicio = j;
        while j < rb.len() && (rb[j].is_ascii_alphanumeric() || rb[j] == b'-') {
            j += 1;
        }
        if j == inicio {
            return false;
        }
    }
    if j < rb.len() {
        if rb[j] != b'+' {
            return false;
        }
        j += 1;
        let inicio = j;
        while j < rb.len() && (rb[j].is_ascii_alphanumeric() || rb[j] == b'.' || rb[j] == b'-') {
            j += 1;
        }
        if j == inicio || j != rb.len() {
            return false;
        }
    }
    true
}

/// Canal efetivo: o escolhido se for válido; senão, beta em versão beta instalada.
pub fn resolve(value: &Js, version: &Js) -> &'static str {
    if valid(value) {
        return if matches!(value, Js::Str(s) if s == "beta") { "beta" } else { "stable" };
    }
    if versao_beta(version) { "beta" } else { "stable" }
}

/// Bandeiras do auto-updater para o canal.
pub fn flags(channel: &Js) -> Js {
    Js::obj([
        ("allowPrerelease", Js::Bool(matches!(channel, Js::Str(s) if s == "beta"))),
        ("allowDowngrade", Js::Bool(false)),
    ])
}
