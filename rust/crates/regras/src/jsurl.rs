//! Leitor de endereço via crate url (WHATWG), o mesmo algoritmo do new URL() do Node/Chromium,
//! para o subconjunto que as regras usam (https/http, hostname, porta, credenciais, origin).
//!
//! O crate url executa a mesma leitura do WHATWG que o Node: poda de controles C0 e espaço
//! nas pontas, remoção de tab/LF/CR, percent-decodificação do host com UTF-8 estrito,
//! IDNA/UTS-46 (punycode), IPv4/IPv6 e porta padrão. Onde o JS lança, aqui falha: percentual
//! malformado ou residual no host (% solto, %z, %25 que vira %), controles decodificados
//! (C0/DEL), byte que não é UTF-8 (%FF, %80) e IPv4 inválido (999.1, pokeidle.io.1).
//! RESTRIÇÃO DOCUMENTADA (lado seguro): rótulo punycode inválido ("xn--0.pokeidle.io") o Node
//! deixa passar e a biblioteca de IDNA daqui recusa; o cargo de proibido nunca vira concedido.
//! A guarda no fim da leitura é cinto de segurança: o JS nunca devolve hostname com
//! percentual residual, controles C0/DEL ou não-ASCII, então se um regresso da biblioteca
//! trouxer um, recusa — na dúvida, rejeitar.
use serde_json::Value;
use url::Url;

#[derive(Debug, Clone, PartialEq)]
pub struct JsUrl {
    /// Protocolo com dois-pontos, minúsculo ("https:").
    pub protocol: String,
    pub username: String,
    pub password: String,
    /// Hostname já normalizado (minúsculo, IDNA/punycode e IPv4/IPv6 como o JS).
    pub hostname: String,
    /// Texto da porta; "" quando ausente ou igual à padrão do esquema (443 no https).
    pub port: String,
}

fn falha<T>() -> Result<T, ()> {
    Err(())
}

/// Lê o endereço como o new URL() do Node: falha onde o JS lança, campos iguais aos dele.
pub fn parse(input: &str) -> Result<JsUrl, ()> {
    let url = Url::parse(input).map_err(|_| ())?;
    let js = JsUrl {
        protocol: url.scheme().to_ascii_lowercase() + ":",
        username: url.username().to_string(),
        password: url.password().unwrap_or("").to_string(),
        hostname: url.host_str().unwrap_or("").to_string(),
        port: url.port().map(|p| p.to_string()).unwrap_or_default(),
    };
    // O JS nunca devolve hostname com percentual residual, controles C0/DEL ou não-ASCII
    // (pontos proibidos de domínio + IDNA); se a biblioteca trouxer um, recusar.
    if js
        .hostname
        .chars()
        .any(|c| (c as u32) <= 0x1F || c == '\u{7F}' || c == '%' || !c.is_ascii())
    {
        return falha();
    }
    Ok(js)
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

#[cfg(test)]
mod testes {
    use super::*;

    // Regressão do bloqueador da revisão de 24/12: a leitura própria antiga aceitava hosts que
    // o new URL() do Node lança (percentual malformado/residual e controles decodificados).
    #[test]
    fn percentual_malformado_e_residual_sao_recusados() {
        for host in [
            "https://%.pokeidle.io/",
            "https://%01.pokeidle.io/",
            "https://%z.pokeidle.io/",
            "https://%0.pokeidle.io/",
            "https://a%.pokeidle.io/",
            "https://pokeidle.io%%2F",
            "https://pokeidle.io%25",
            "https://%2525pokeidle.io/",
        ] {
            assert!(parse(host).is_err(), "{host}");
        }
    }

    #[test]
    fn controles_decodificados_sao_recusados() {
        for host in [
            "https://\u{1}.pokeidle.io/",
            "https://%1F.pokeidle.io/",
            "https://%7F.pokeidle.io/",
            "https://%0A.pokeidle.io/",
            "https://%00pokeidle.io/",
            "https://pokeid\u{0}le.io/",
            "https://%FFpokeidle.io/", // byte que não é UTF-8
            "https://%80.pokeidle.io/",
        ] {
            assert!(parse(host).is_err(), "{host}");
        }
    }

    // O que o Node lê, a leitura aqui lê igual (IDNA, IPv4, IPv6, credenciais, porta).
    #[test]
    fn hosts_lidos_como_o_js() {
        assert_eq!(parse("https://bücher.pokeidle.io/").unwrap().hostname, "xn--bcher-kva.pokeidle.io");
        assert_eq!(parse("https://BÜCHER.pokeidle.io/").unwrap().hostname, "xn--bcher-kva.pokeidle.io");
        assert_eq!(parse("https://pokeidle。io/").unwrap().hostname, "pokeidle.io");
        assert_eq!(parse("https://%2E.pokeidle.io/").unwrap().hostname, "..pokeidle.io");
        assert_eq!(parse("https://%C3%BC.pokeidle.io/").unwrap().hostname, "xn--tda.pokeidle.io");
        assert_eq!(parse("https://pokeidleİio/").unwrap().hostname, "xn--pokeidleiio-dmg");
        assert_eq!(parse("https://0x7f.1/").unwrap().hostname, "127.0.0.1");
        assert_eq!(parse("https://2130706433/").unwrap().hostname, "127.0.0.1");
        assert_eq!(parse("https://[::1]/").unwrap().hostname, "[::1]");
        assert!(parse("https://999.1/").is_err());
        assert!(parse("https://pokeidle.io.1/").is_err());
        let url = parse("https://:pw@pokeidle.io:8443/").unwrap();
        assert_eq!(url.hostname, "pokeidle.io");
        assert_eq!(url.password, "pw");
        assert_eq!(url.port, "8443");
        // Punycode inválido: o Node deixa passar; aqui recusa (lado seguro, documentado acima).
        assert!(parse("https://xn--0.pokeidle.io/").is_err());
    }

    #[test]
    fn jogo_lido_igual_ao_js() {
        let url = parse(" https://pokeidle.io ").unwrap();
        assert_eq!(url.hostname, "pokeidle.io");
        assert_eq!(url.port, "");
        assert_eq!(url.username, "");
        assert_eq!(url.protocol, "https:");
        let com_porta = parse("https://pokeidle.io:443/").unwrap();
        assert_eq!(com_porta.port, ""); // 443 é a padrão do https
    }
}
