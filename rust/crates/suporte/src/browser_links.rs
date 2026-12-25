//! Porta de `src/browser-links.js`: abre links em navegadores conhecidos. Só endereços web sem
//! credenciais e executáveis das pastas padrão; nunca monta comando de terminal.
use crate::caminho::Estilo;
use regras::url_policy;

const NAVEGADORES: [(&str, &str, &str); 3] = [
    ("chrome", "Google Chrome", "Google/Chrome/Application/chrome.exe"),
    ("edge", "Microsoft Edge", "Microsoft/Edge/Application/msedge.exe"),
    ("firefox", "Mozilla Firefox", "Mozilla Firefox/firefox.exe"),
];
/// `browserIds`.
pub const BROWSER_IDS: [&str; 5] = ["default", "internal", "chrome", "edge", "firefox"];
/// Teto do `ShellExecute` do Windows para o navegador padrão.
const MAX_PADRAO: usize = 2081;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Navegador {
    pub id: &'static str,
    pub nome: &'static str,
    pub executavel: Option<String>,
}

/// Mensagens fixas: nunca trazem o endereço nem o caminho.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Erro {
    EnderecoInvalido,
    LongoDemais,
    NavegadorAusente,
    NaoIniciou,
    PadraoFalhou,
}

impl std::fmt::Display for Erro {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        f.write_str(match self {
            Erro::EnderecoInvalido => "Este tipo de link não pode ser aberto.",
            Erro::LongoDemais => "Link longo demais para abrir pelo Windows.",
            Erro::NavegadorAusente => "Navegador não encontrado. Escolha outro em Configurações.",
            Erro::NaoIniciou => "Não foi possível iniciar o navegador. Confira as Configurações.",
            Erro::PadraoFalhou => "Não foi possível abrir o link no navegador padrão.",
        })
    }
}

/// `detectBrowsers(env, exists)`. Pasta de variável que não é absoluta é ignorada: o JS procuraria o
/// executável a partir da pasta atual.
pub fn detect_browsers(env: &dyn Fn(&str) -> Option<String>, existe: &dyn Fn(&str) -> bool, estilo: Estilo) -> Vec<Navegador> {
    let raizes: Vec<String> = ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"].iter().filter_map(|v| env(v)).collect();
    NAVEGADORES
        .iter()
        .map(|(id, nome, relativo)| Navegador {
            id,
            nome,
            executavel: raizes.iter().filter_map(|r| estilo.juntar(r, &[relativo])).find(|p| existe(p)),
        })
        .collect()
}

fn codificar(saida: &mut String, texto: &str, tambem: &[u8]) {
    for b in texto.bytes() {
        if b <= 0x20 || b > 0x7e || tambem.contains(&b) {
            saida.push_str(&format!("%{b:02X}"));
        } else {
            saida.push(b as char);
        }
    }
}

/// `webURL(value).href`: http ou https, sem usuário nem senha. A validação é a de `regras`; aqui só
/// se monta o texto normalizado (WHATWG) que vai para o navegador.
pub fn web_url(valor: &str) -> Result<String, Erro> {
    let url = url_policy::web_url(valor).map_err(|_| Erro::EnderecoInvalido)?;
    let limpo: String = valor.trim_matches(|c| c <= ' ').chars().filter(|c| !matches!(c, '\t' | '\n' | '\r')).collect();
    let (_, resto) = limpo.split_once(':').ok_or(Erro::EnderecoInvalido)?;
    let resto = resto.trim_start_matches(['/', '\\']);
    let resto = &resto[resto.find(['/', '\\', '?', '#']).unwrap_or(resto.len())..];
    let (resto, fragmento) = resto.split_once('#').map_or((resto, None), |(a, b)| (a, Some(b)));
    let (caminho, consulta) = resto.split_once('?').map_or((resto, None), |(a, b)| (a, Some(b)));

    let mut segmentos: Vec<String> = Vec::new();
    let pedacos: Vec<&str> = caminho.split(['/', '\\']).skip(1).collect();
    for (i, p) in pedacos.iter().enumerate() {
        let ultimo = i + 1 == pedacos.len();
        match p.to_ascii_lowercase().replace("%2e", ".").as_str() {
            ponto @ ("." | "..") => {
                if ponto == ".." {
                    segmentos.pop();
                }
                if ultimo {
                    segmentos.push(String::new());
                }
            }
            _ => {
                let mut s = String::new();
                codificar(&mut s, p, b"\"<>^`{}");
                segmentos.push(s);
            }
        }
    }
    let mut href = format!("{}//{}", url.protocol, url.hostname);
    if !url.port.is_empty() {
        href.push(':');
        href.push_str(&url.port);
    }
    href.push('/');
    href.push_str(&segmentos.join("/"));
    if let Some(c) = consulta {
        href.push('?');
        codificar(&mut href, c, b"\"<>'");
    }
    if let Some(f) = fragmento {
        href.push('#');
        codificar(&mut href, f, b"\"<>`");
    }
    Ok(href)
}

/// `isTwitchURL(value)`.
pub fn is_twitch_url(valor: &str) -> bool {
    url_policy::web_url(valor).is_ok_and(|u| u.hostname == "twitch.tv" || u.hostname.ends_with(".twitch.tv"))
}

/// Quem abre de verdade. `iniciar` recebe os argumentos separados, sem terminal (`shell: false`),
/// solto do app e sem entrada nem saída.
pub trait Sistema {
    fn abrir_no_padrao(&mut self, url: &str) -> Result<(), ()>;
    fn iniciar(&mut self, executavel: &str, argumentos: &[&str]) -> Result<(), ()>;
}

/// `openBrowserLink(value, browser, { openExternal, browsers, launch })`.
pub fn open_browser_link(valor: &str, navegador: &str, navegadores: &[Navegador], sistema: &mut dyn Sistema) -> Result<(), Erro> {
    let url = web_url(valor)?;
    if navegador == "default" {
        if url.len() > MAX_PADRAO {
            return Err(Erro::LongoDemais);
        }
        return sistema.abrir_no_padrao(&url).map_err(|_| Erro::PadraoFalhou);
    }
    let executavel = navegadores.iter().filter(|b| b.id == navegador).find_map(|b| b.executavel.as_deref()).ok_or(Erro::NavegadorAusente)?;
    sistema.iniciar(executavel, &[&url]).map_err(|_| Erro::NaoIniciou)
}
