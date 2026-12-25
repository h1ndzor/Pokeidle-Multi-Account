//! `pathname` e `href` do `new URL()`. A leitura e a validação do host são de `regras::jsurl`, que
//! não guarda o caminho; aqui só se normaliza o resto (WHATWG, igual ao Node 24).
use regras::jsurl;

#[derive(Clone, Debug, PartialEq)]
pub struct Endereco {
    /// Com dois-pontos, minúsculo ("https:").
    pub protocol: String,
    pub hostname: String,
    pub pathname: String,
    /// Vazio para esquemas que não são da web (`foo:`), que ninguém aqui aceita.
    pub href: String,
}

fn codificar(texto: &str, conjunto: &str) -> String {
    let mut saida = String::with_capacity(texto.len());
    for b in texto.bytes() {
        if b <= 0x20 || b >= 0x7f || conjunto.as_bytes().contains(&b) {
            saida.push_str(&format!("%{b:02X}"));
        } else {
            saida.push(char::from(b));
        }
    }
    saida
}

/// Segmentos com `.` e `..` (inclusive `%2e`) resolvidos.
fn caminho(cru: &str, especial: bool) -> String {
    let separador = |c: char| c == '/' || (especial && c == '\\');
    let Some(cru) = cru.strip_prefix(separador) else {
        return if especial { "/".into() } else { String::new() };
    };
    let segmentos: Vec<&str> = cru.split(separador).collect();
    let mut saida: Vec<String> = Vec::new();
    for (i, segmento) in segmentos.iter().enumerate() {
        let ultimo = i + 1 == segmentos.len();
        match segmento.to_ascii_lowercase().replace("%2e", ".").as_str() {
            ponto @ ("." | "..") => {
                if ponto == ".." {
                    saida.pop();
                }
                if ultimo {
                    saida.push(String::new());
                }
            }
            _ => saida.push(codificar(segmento, "\"#<>?^`{}")),
        }
    }
    format!("/{}", saida.join("/"))
}

/// `new URL(texto)`; `None` onde o JS lança (e nos hosts internacionalizados que `jsurl` recusa).
pub fn ler(texto: &str) -> Option<Endereco> {
    let limpo: String = texto
        .trim_matches(|c: char| c <= ' ')
        .chars()
        .filter(|c| !matches!(c, '\t' | '\n' | '\r'))
        .collect();
    let url = jsurl::parse(&limpo).ok()?;
    let especial = matches!(url.protocol.as_str(), "http:" | "https:" | "ws:" | "wss:" | "ftp:");
    if url.protocol == "file:" {
        return None; // Letra de unidade do Windows tem regra própria; ninguém aqui aceita `file:`.
    }
    let resto = limpo.get(url.protocol.len()..)?;
    let (antes, fragmento) = resto.split_once('#').map_or((resto, None), |(a, f)| (a, Some(f)));
    let (antes, consulta) = antes.split_once('?').map_or((antes, None), |(a, c)| (a, Some(c)));
    if !especial {
        let pathname = match antes.strip_prefix("//") {
            Some(a) => {
                let corte = a.find('/').unwrap_or(a.len());
                // WHATWG: em esquema que não é da web, host vazio com "@" na autoridade é
                // `Invalid URL` no Node (`foo://:@/...`); a biblioteca `url` aceita, aqui não.
                if url.hostname.is_empty() && a[..corte].contains('@') {
                    return None;
                }
                caminho(&a[corte..], false)
            }
            None if antes.starts_with('/') => caminho(antes, false),
            None => antes.to_string(), // Caminho opaco: nunca começa com "/".
        };
        return Some(Endereco { protocol: url.protocol, hostname: url.hostname, pathname, href: String::new() });
    }
    let barra = |c: char| c == '/' || c == '\\';
    let autoridade = antes.trim_start_matches(barra);
    let pathname = caminho(&autoridade[autoridade.find(barra).unwrap_or(autoridade.len())..], true);
    let mut href = format!("{}//", url.protocol);
    if !url.username.is_empty() || !url.password.is_empty() {
        href.push_str(&url.username);
        if !url.password.is_empty() {
            href.push(':');
            href.push_str(&url.password);
        }
        href.push('@');
    }
    href.push_str(&url.hostname);
    if !url.port.is_empty() {
        href.push(':');
        href.push_str(&url.port);
    }
    href.push_str(&pathname);
    if let Some(c) = consulta {
        href.push('?');
        href.push_str(&codificar(c, "\"#<>'"));
    }
    if let Some(f) = fragmento {
        href.push('#');
        href.push_str(&codificar(f, "\"<>`"));
    }
    Some(Endereco { protocol: url.protocol, hostname: url.hostname, pathname, href })
}

/// `new URL(texto, 'http://127.0.0.1:<porta>')`.
pub fn ler_relativo(texto: &str, porta: u16) -> Option<Endereco> {
    let limpo: String = texto
        .trim_matches(|c: char| c <= ' ')
        .chars()
        .filter(|c| !matches!(c, '\t' | '\n' | '\r'))
        .collect();
    let esquema = limpo.find(':').map(|i| &limpo[..i]).filter(|e| {
        e.starts_with(|c: char| c.is_ascii_alphabetic())
            && e.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '-' | '.'))
    });
    let resto = match esquema {
        // Mesmo esquema da base: "http:x" é relativo; "http://x" cai na regra das duas barras.
        Some(e) if e.eq_ignore_ascii_case("http") => &limpo[5..],
        Some(_) => return ler(&limpo),
        None => &limpo[..],
    };
    let mut inicio = resto.chars().map(|c| c == '/' || c == '\\');
    match (inicio.next(), inicio.next()) {
        (Some(true), Some(true)) => ler(&format!("http:{resto}")),
        (Some(true), _) => ler(&format!("http://127.0.0.1:{porta}{resto}")),
        _ => ler(&format!("http://127.0.0.1:{porta}/{resto}")),
    }
}
