//! O pedaço do `new URL()` (WHATWG) que estas portas usam, em versão conservadora.
//!
//! Só endereços `https` com host de letras ASCII, dígitos, ponto e hífen. Tudo o que pediria as
//! tabelas IDNA ou a leitura de IPv4 em formas estranhas é RECUSADO, mesmo quando o Node aceitaria:
//! rótulo vazio (`a..b`, ponto no fim), rótulo `xn--`, e último rótulo numérico que não seja um IPv4
//! de quatro partes decimais sem zero à esquerda. Assim o Rust nunca aceita um host que o Node
//! recusa nem chega a um host diferente do que o Node montaria.

/// Host já em minúsculas, se for de um formato que o Rust sabe normalizar igual ao Node.
pub fn host(raw: &str) -> Option<String> {
    if raw.is_empty() || !raw.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-') {
        return None;
    }
    let host = raw.to_ascii_lowercase();
    let labels: Vec<&str> = host.split('.').collect();
    if labels.iter().any(|l| l.is_empty() || l.starts_with("xn--")) {
        return None;
    }
    let last = labels[labels.len() - 1];
    let numeric = last.bytes().all(|b| b.is_ascii_digit())
        || (last.starts_with("0x") && last[2..].bytes().all(|b| b.is_ascii_hexdigit()));
    if numeric {
        // Só o IPv4 já canônico, que o Node serializa sem mudar.
        let ok = labels.len() == 4
            && labels.iter().all(|l| {
                l.bytes().all(|b| b.is_ascii_digit()) && (l.len() == 1 || !l.starts_with('0')) && l.len() <= 3 && l.parse::<u16>().is_ok_and(|n| n <= 255)
            });
        if !ok {
            return None;
        }
    }
    Some(host)
}

/// Porta lida como o Node: dígitos com zeros à esquerda; acima de 65535 o `new URL` lança.
/// `Some(None)` é a porta padrão do https (443), que some do endereço.
pub fn port(raw: &str) -> Option<Option<u16>> {
    if raw.is_empty() || !raw.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let digits = raw.trim_start_matches('0');
    if digits.len() > 5 {
        return None;
    }
    let n: u32 = if digits.is_empty() { 0 } else { digits.parse().ok()? };
    if n > 65535 {
        return None;
    }
    Some(if n == 443 { None } else { Some(n as u16) })
}

/// `new URL(texto).origin === texto` para `https://host[:porta]` (sem caminho, usuário, IPv6
/// nem maiúsculas). Recusa o que o Node aceitaria só nos casos conservadores de [`host`].
pub fn exact_https_origin(origin: &str) -> bool {
    let Some(rest) = origin.strip_prefix("https://") else { return false };
    let (h, p) = match rest.split_once(':') {
        Some((h, p)) => (h, Some(p)),
        None => (rest, None),
    };
    if host(h).as_deref() != Some(h) {
        return false;
    }
    match p {
        None => true,
        // Porta já canônica: sem zero à esquerda e diferente da padrão.
        Some(p) => matches!(port(p), Some(Some(n)) if n.to_string() == p),
    }
}
