//! Leitor de endereço via crate url (WHATWG), o mesmo algoritmo do new URL() do Node/Chromium,
//! para o subconjunto que as regras usam (https/http, hostname, porta, credenciais, origin).
//!
//! O crate url executa a mesma leitura do WHATWG que o Node: poda de controles C0 e espaço
//! nas pontas, remoção de tab/LF/CR, percent-decodificação do host com UTF-8 estrito,
//! IDNA/UTS-46 (punycode), IPv4/IPv6 e porta padrão. Onde o JS lança, aqui falha: percentual
//! malformado ou residual no host (% solto, %z, %25 que vira %), controles decodificados
//! (C0/DEL), byte que não é UTF-8 (%FF, %80) e IPv4 inválido (999.1, pokeidle.io.1).
//! RECUSA CONSERVADORA DE IDNA (revisões de 24/12): as tabelas IDNA do crate idna (Unicode 17)
//! não são as do Ada usado pelo new URL() do Node v24.22.1. Medido em todos os pontos de código
//! U+0000–U+10FFFF (literais e percent-codificados; rótulo sozinho, após "a" e antes de "a"):
//! 13.007 pontos em 51 faixas que o Node lança e a biblioteca daqui aceita; em pares há ainda
//! divergência de contexto (regra bidi com U+08C9/U+FBC2, ZWNJ antes de Adlam). Por isso, duas
//! travas, ambas do lado da recusa:
//!  1. antes da normalização: o endereço inteiro, sem tab/LF/CR e percent-decodificado, não pode
//!     conter ponto de DIVERGENTES (vale para o texto todo, não só o host; recusar a mais é aceito);
//!  2. depois da leitura: nenhum rótulo do hostname pode começar com "xn--". Todo host que sai
//!     com Unicode passa por punycode, então isto recusa qualquer host internacionalizado (literal,
//!     codificado ou já em punycode) e com ele bidi, junções e punycode inválido ("xn--0").
//! Custo aceito: hosts que o Node permite, como "bücher.pokeidle.io", aqui são recusados. Nenhuma
//! regra consumidora precisa de host não-ASCII; o cargo de proibido nunca vira concedido.
//! Para refazer a tabela ao trocar o crate idna ou o Node: comparar allowsGameCopy do JS com
//! permissions::allows_game_copy nos três contextos acima (relatório r3 de 24/12).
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

/// Faixas (inclusivas) de pontos de código que o new URL() do Node v24.22.1 recusa no host e a
/// biblioteca IDNA daqui aceita (medição exaustiva de 24/12; ver o topo do arquivo).
const DIVERGENTES: &[(u32, u32)] = &[
    (0x0558, 0x0558),
    (0x058B, 0x058C),
    (0x05C8, 0x05C9),
    (0x0B53, 0x0B54),
    (0x1ADE, 0x1ADF),
    (0x1AEC, 0x1AF0),
    (0x208F, 0x208F),
    (0x209D, 0x209F),
    (0x20C2, 0x20C4),
    (0x2E60, 0x2E63),
    (0xA7DD, 0xA7DD),
    (0xA7E2, 0xA7E2),
    (0xAB6C, 0xAB6D),
    (0x107BB, 0x107BF),
    (0x10EC9, 0x10ECF),
    (0x10ED9, 0x10EEE),
    (0x10EF0, 0x10EF9),
    (0x11B0A, 0x11B0A),
    (0x11DF0, 0x11DF1),
    (0x1246F, 0x1246F),
    (0x12475, 0x1247F),
    (0x12550, 0x12686),
    (0x18CD6, 0x18CDA),
    (0x18D1F, 0x18D20),
    (0x18E00, 0x19191),
    (0x191A0, 0x191D2),
    (0x1B123, 0x1B128),
    (0x1B168, 0x1B168),
    (0x1CED2, 0x1CED4),
    (0x1CEDD, 0x1CEDF),
    (0x1CEF1, 0x1CEFD),
    (0x1D127, 0x1D128),
    (0x1D1EB, 0x1D1FF),
    (0x1D250, 0x1D281),
    (0x1D6A6, 0x1D6A6),
    (0x1DB00, 0x1DB1C),
    (0x1DF1F, 0x1DF24),
    (0x1DF2B, 0x1DF81),
    (0x1DF90, 0x1DF96),
    (0x1DFCD, 0x1DFFF),
    (0x1F1AE, 0x1F1AE),
    (0x1F6D9, 0x1F6D9),
    (0x1F7DA, 0x1F7DB),
    (0x1F7F1, 0x1F7FF),
    (0x1FA8B, 0x1FA8D),
    (0x1FACC, 0x1FACC),
    (0x1FADD, 0x1FADD),
    (0x1FAEB, 0x1FAEB),
    (0x1FAF9, 0x1FAFA),
    (0x2B81E, 0x2B81E),
    (0x3D000, 0x3FC3F),
];

fn divergente(c: char) -> bool {
    let cp = c as u32;
    DIVERGENTES
        .binary_search_by(|&(ini, fim)| {
            if fim < cp {
                std::cmp::Ordering::Less
            } else if ini > cp {
                std::cmp::Ordering::Greater
            } else {
                std::cmp::Ordering::Equal
            }
        })
        .is_ok()
}

fn hex(b: u8) -> Option<u8> {
    (b as char).to_digit(16).map(|d| d as u8)
}

/// Trava 1, antes da normalização: tira tab/LF/CR (o WHATWG tira antes de tudo), percent-decodifica
/// o texto inteiro uma vez (como o host) e procura ponto divergente, literal ou codificado.
fn tem_divergente(input: &str) -> bool {
    let limpo: Vec<u8> = input.bytes().filter(|b| !matches!(b, b'\t' | b'\n' | b'\r')).collect();
    let mut bytes = Vec::with_capacity(limpo.len());
    let mut i = 0;
    while i < limpo.len() {
        if limpo[i] == b'%' {
            let alto = limpo.get(i + 1).and_then(|&x| hex(x));
            let baixo = limpo.get(i + 2).and_then(|&x| hex(x));
            if let (Some(a), Some(b)) = (alto, baixo) {
                bytes.push(a * 16 + b);
                i += 3;
                continue;
            }
        }
        bytes.push(limpo[i]);
        i += 1;
    }
    String::from_utf8_lossy(&bytes).chars().any(divergente)
}


/// Lê o endereço como o new URL() do Node: falha onde o JS lança, campos iguais aos dele.
pub fn parse(input: &str) -> Result<JsUrl, ()> {
    if tem_divergente(input) {
        return falha();
    }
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
    // Trava 2: nenhum host internacionalizado (todo host com Unicode sai em punycode "xn--").
    if js.hostname.split('.').any(|rotulo| rotulo.starts_with("xn--")) {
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
pub(crate) mod testes {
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

    /// Os 18 pontos da revisão r2 (todos no BMP) mais exemplos das outras faixas medidas.
    pub(crate) const CASOS_R2: [u32; 18] = [
        0x0558, 0x058B, 0x058C, 0x208F, 0x209D, 0x209E, 0x209F, 0x20C2, 0x20C3, 0x20C4, 0x2E60, 0x2E61,
        0x2E62, 0x2E63, 0xA7DD, 0xA7E2, 0xAB6C, 0xAB6D,
    ];
    pub(crate) const OUTRAS_FAIXAS: [u32; 10] =
        [0x05C8, 0x0B53, 0x1ADE, 0x1AEC, 0x107BB, 0x12550, 0x18E00, 0x1DF2B, 0x2B81E, 0x3D000];

    /// Endereço do jogo com o ponto literal e percent-codificado (maiúsculas e minúsculas),
    /// como rótulo sozinho, após "a" e antes de "a".
    pub(crate) fn variantes(cp: u32, sufixo: &str) -> Vec<String> {
        let c = char::from_u32(cp).unwrap();
        let lit = c.to_string();
        let mut buf = [0u8; 4];
        let bytes = c.encode_utf8(&mut buf).as_bytes().to_vec();
        let maius: String = bytes.iter().map(|b| format!("%{b:02X}")).collect();
        let minus: String = bytes.iter().map(|b| format!("%{b:02x}")).collect();
        let mut v = Vec::new();
        for s in [lit, maius, minus] {
            for (a, z) in [("", ""), ("a", ""), ("", "a")] {
                v.push(format!("https://{a}{s}{z}.{sufixo}/"));
            }
        }
        v
    }

    // Regressão do bloqueador da r2: o Node lança e a biblioteca IDNA daqui aceitava.
    #[test]
    fn pontos_divergentes_de_idna_sao_recusados() {
        for cp in CASOS_R2.iter().chain(OUTRAS_FAIXAS.iter()) {
            assert!(divergente(char::from_u32(*cp).unwrap()), "{cp:X}");
            for u in variantes(*cp, "pokeidle.io") {
                assert!(parse(&u).is_err(), "{u}");
            }
        }
        // Codificado com tab/LF/CR no meio (o WHATWG tira antes de decodificar) e na trilha.
        for u in [
            "https://%D5\t%98.pokeidle.io/",
            "https://%D\n5%98.pokeidle.io/",
            "https://\u{558}\r.pokeidle.io/",
            "https://pokeidle.io/%D5%98",
        ] {
            assert!(parse(u).is_err(), "{u:?}");
        }
    }

    #[test]
    fn tabela_de_divergentes_esta_ordenada_e_sem_sobreposicao() {
        assert_eq!(DIVERGENTES.len(), 51);
        assert_eq!(DIVERGENTES.iter().map(|(a, b)| b - a + 1).sum::<u32>(), 13_007);
        for par in DIVERGENTES.windows(2) {
            assert!(par[0].0 <= par[0].1 && par[0].1 + 1 < par[1].0, "{par:X?}");
        }
        // Vizinhos fora da tabela continuam lidos (ASCII) ou recusados pela trava 2.
        assert!(!divergente('a') && !divergente('\u{557}') && !divergente('\u{FC}'));
    }

    // Trava 2: host internacionalizado é recusado, mesmo quando o Node permite (lado seguro),
    // e com ele as divergências de contexto (bidi, ZWNJ) e o punycode já escrito.
    #[test]
    fn host_internacionalizado_e_recusado() {
        for u in [
            "https://bücher.pokeidle.io/",
            "https://BÜCHER.pokeidle.io/",
            "https://%C3%BC.pokeidle.io/",
            "https://xn--tda.pokeidle.io/",
            "https://XN--TDA.pokeidle.io/",
            "https://pokeidleİio/",
            "https://\u{5d0}\u{8c9}.pokeidle.io/",
            "https://\u{5d0}\u{fbc2}.pokeidle.io/",
            "https://\u{628}\u{200c}\u{1e935}.pokeidle.io/",
            "https://%D7%90%E0%A3%89.pokeidle.io/",
            "https://xn--0.pokeidle.io/",
        ] {
            assert!(parse(u).is_err(), "{u}");
        }
    }

    // O que o Node lê e não é internacionalizado, a leitura aqui lê igual (mapeamento para
    // ASCII, IPv4, IPv6, credenciais, porta).
    #[test]
    fn hosts_lidos_como_o_js() {
        assert_eq!(parse("https://pokeidle。io/").unwrap().hostname, "pokeidle.io");
        assert_eq!(parse("https://ＰＯＫＥＩＤＬＥ.io/").unwrap().hostname, "pokeidle.io");
        assert_eq!(parse("https://%2E.pokeidle.io/").unwrap().hostname, "..pokeidle.io");
        assert_eq!(parse("https://0x7f.1/").unwrap().hostname, "127.0.0.1");
        assert_eq!(parse("https://2130706433/").unwrap().hostname, "127.0.0.1");
        assert_eq!(parse("https://[::1]/").unwrap().hostname, "[::1]");
        assert!(parse("https://999.1/").is_err());
        assert!(parse("https://pokeidle.io.1/").is_err());
        let url = parse("https://:pw@pokeidle.io:8443/").unwrap();
        assert_eq!(url.hostname, "pokeidle.io");
        assert_eq!(url.password, "pw");
        assert_eq!(url.port, "8443");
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
