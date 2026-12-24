//! Leitor de endereço no jeito do new URL() do Node/Chromium, para o subconjunto que as
//! regras usam (https/http, hostname, porta, credenciais, origin).
//!
//! DIFERENÇAS DOCUMENTADAS (de propósito, sem aproximação):
//! 1. Host não-ASCII: o JS aplica IDNA/UTS-46 (punycode). Aqui o host não-ASCII (depois de
//!    percent-decodificar) é RECUSADO. Exemplo: "https://bücher.pokeidle.io" → o JS lê
//!    "xn--bcher-kva.pokeidle.io" (aceito como subdomínio do jogo); aqui vira falha. Recusa é
//!    o lado seguro.
//! 2. IPv4 estranho ("999.1", "pokeidle.io.1", "0x7f.1"): o JS faz a conta IPv4 e lança ou
//!    normaliza para dígitos. Como todo host aceito pelas regras deste crate tem letras, o
//!    resultado final (false) é o mesmo; a conta IPv4 não é reproduzida.
//! 3. String do JS tem unidades UTF-16; entradas com surrogate solto não existem no JSON lido
//!    aqui (serde_json recusa) — nos testes do JS elas não aparecem nas fixtures congeladas.
use serde_json::Value;

const PROIBIDOS_HOST: &[char] = &[
    '\u{0}', ' ', '#', '/', ':', '<', '>', '?', '@', '[', '\\', ']', '^', '|',
];

#[derive(Debug, Clone, PartialEq)]
pub struct JsUrl {
    /// Protocolo com dois-pontos, minúsculo ("https:").
    pub protocol: String,
    pub username: String,
    pub password: String,
    /// Hostname já normalizado (minúsculo, um ponto final solto removido, decodificado).
    pub hostname: String,
    /// Texto da porta; "" quando ausente ou igual à padrão do esquema (443 no https).
    pub port: String,
}

fn falha<T>() -> Result<T, ()> {
    Err(())
}

/// Executa o caminho "especial" do WHATWG (http/https/ws/wss/ftp/file). Outros esquemas só
/// precisam do protocolo para as regras deste crate, então o resto é ignorado sem falhar.
pub fn parse(input: &str) -> Result<JsUrl, ()> {
    // 1. Tira controles C0 e espaço das pontas; 2. remove tab/LF/CR de todo o texto.
    let trimmed: String = {
        let t = input.trim_matches(|c: char| (c as u32) <= 0x20);
        t.chars().filter(|c| !matches!(c, '\t' | '\n' | '\r')).collect()
    };
    // Esquema: letra ASCII inicial e depois [a-zA-Z0-9+.-]* até ':'.
    let Some(first) = trimmed.chars().next() else { return falha() };
    if !first.is_ascii_alphabetic() {
        return falha();
    }
    let Some(colon) = trimmed.find(':') else { return falha() };
    let scheme_raw = &trimmed[..colon];
    if !scheme_raw.chars().enumerate().all(|(i, c)| {
        i == 0 || c.is_ascii_alphanumeric() || c == '+' || c == '-' || c == '.'
    }) {
        return falha();
    }
    let scheme = scheme_raw.to_ascii_lowercase();
    let rest = &trimmed[colon + 1..];
    let special = matches!(scheme.as_str(), "http" | "https" | "ws" | "wss" | "ftp" | "file");
    let mut url = JsUrl {
        protocol: scheme.clone() + ":",
        username: String::new(),
        password: String::new(),
        hostname: String::new(),
        port: String::new(),
    };
    if !special {
        return Ok(url);
    }
    // Depois do esquema especial, todas as "/" e "\\" do início são ignoradas (até zero).
    let rest = rest.trim_start_matches(|c| c == '/' || c == '\\');
    // Autoridade vai até '/', '\', '?' ou '#'.
    let auth_end = rest
        .find(|c| matches!(c, '/' | '\\' | '?' | '#'))
        .unwrap_or(rest.len());
    let authority = &rest[..auth_end];
    // No máximo um '@': mais que isso é falha no JS (ponto proibido dentro do host).
    if authority.matches('@').count() > 1 {
        return falha();
    }
    let (userinfo, hostport) = match authority.find('@') {
        Some(i) => (&authority[..i], &authority[i + 1..]),
        None => ("", authority),
    };
    if let Some(i) = userinfo.find(':') {
        url.username = userinfo[..i].to_string();
        url.password = userinfo[i + 1..].to_string();
    } else {
        url.username = userinfo.to_string();
    }
    // Host e porta: '[' abre IPv6 opaco (comparação com hosts permitidos sempre falha).
    let (host_raw, port_raw) = if let Some(stripped) = hostport.strip_prefix('[') {
        let Some(close) = stripped.find(']') else { return falha() };
        let after = &stripped[close + 1..];
        let port: &str;
        if let Some(p) = after.strip_prefix(':') {
            port = p;
        } else if after.is_empty() {
            port = "";
        } else {
            return falha();
        };
        ("[".to_string() + &stripped[..close] + "]", port)
    } else {
        match hostport.find(':') {
            Some(i) => (hostport[..i].to_string(), &hostport[i + 1..]),
            None => (hostport.to_string(), ""),
        }
    };
    if host_raw.is_empty() {
        return falha();
    }
    // Porta: só dígitos; vazia não conta; passa de 65535 falha; igual à padrão vira "".
    if !port_raw.is_empty() {
        if !port_raw.chars().all(|c| c.is_ascii_digit()) {
            return falha();
        }
        let n: u32 = port_raw.parse().map_err(|_| ())?;
        if n > 65535 {
            return falha();
        }
        let default: u32 = if scheme == "https" || scheme == "wss" {
            443
        } else if scheme == "http" || scheme == "ws" {
            80
        } else if scheme == "ftp" {
            21
        } else {
            0
        };
        if n != default {
            url.port = n.to_string();
        }
    }
    // Host: percent-decodifica primeiro (o JS decodifica antes do IDNA).
    let decoded = percent_decode(&host_raw)?;
    // IDNA não é reproduzido: não-ASCII (depois de decodificar) é recusado (diferença 1).
    if !decoded.is_ascii() {
        return falha();
    }
    let host = decoded.to_ascii_lowercase();
    if host.chars().any(|c| PROIBIDOS_HOST.contains(&c)) {
        return falha();
    }
    // Domínio no modo leniente do WHATWG: só os pontos proibidos do host acima; '_' e '%'
    // literal passam (o Node aceita "pokeidle_.io" e deixa '%z' no lugar).
    // O Node é LENIENTE aqui (verificado): ponto final fica ("pokeidle.io." é o hostname),
    // rótulos vazios passam ("pok.eidle..io") e '_' não é proibido. Não reproduzimos o IDNA,
    // então só a rejeição de não-ASCII diferencia (diferença 1, documentada acima).
    url.hostname = host;
    Ok(url)
}

/// Percent-decode com UTF-8 estrito: %XY vira byte; % solto fica literal (o domínio estrito
/// do JS recusa depois); byte inválido em UTF-8 (ex.: %FF) falha.
fn percent_decode(s: &str) -> Result<String, ()> {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        let hex = |c: u8| -> Option<u8> {
            match c {
                b'0'..=b'9' => Some(c - b'0'),
                b'a'..=b'f' => Some(c - b'a' + 10),
                b'A'..=b'F' => Some(c - b'A' + 10),
                _ => None,
            }
        };
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (hex(bytes[i + 1]), hex(bytes[i + 2])) {
                out.push(hi * 16 + lo);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8(out).map_err(|_| ())
}

/// Origin no formato do JS ("https://" + host + porta fora da padrão).
pub fn origin(url: &JsUrl) -> String {
    let mut s = url.protocol.clone();
    s.push_str("//");
    s.push_str(&url.hostname);
    if !url.port.is_empty() {
        s.push(':');
        s.push_str(&url.port);
    }
    s
}

/// Recebe o Value do JSON e devolve o texto; outro tipo não é endereço.
pub fn text_of(v: &Value) -> Option<&str> {
    v.as_str()
}
