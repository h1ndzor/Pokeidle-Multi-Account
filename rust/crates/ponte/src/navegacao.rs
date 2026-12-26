//! O que cada webview pode abrir. Mesmas travas do app de teste já revisado (experimentos/rust-real, 9b39f8c), com
//! as regras do crate `regras`: modo ESTRITO (só jogo e login), sem votação. Na dúvida, bloqueia.
use crate::telas::Tela;
use regras::{jsurl, site_policy, url_policy};
use serde_json::{json, Value};
use std::sync::Mutex;

/// Regra de uma webview.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub enum Politica {
    /// Conta desligada, ou antes de as travas estarem prontas: só a página vazia.
    #[default]
    Vazia,
    /// Conta do jogo.
    Conta,
    /// Tela do app: só o arquivo dela.
    Tela(Tela),
}

/// Pode abrir este endereço na página principal? Vale também para redirecionamento.
pub fn permite(politica: Politica, endereco: &str) -> bool {
    match politica {
        Politica::Vazia => endereco == "about:blank",
        Politica::Conta => [false, true].iter().all(|&redireciona| {
            site_policy::check(Some(endereco), endereco, redireciona, Some(true), false, true, false, &|_| false) == site_policy::Navegacao::Segue
        }),
        Politica::Tela(t) => t.endereco_confere(endereco),
    }
}

/// A navegação da página principal que começou e ainda não terminou, pelo número que o navegador dá a ela. Enquanto existe,
/// o endereço da página ainda pode ser o antigo, com o documento novo já no lugar: nada deve rodar na página.
/// Anotada e lida na thread da janela, na ordem em que o navegador avisa.
#[derive(Default)]
pub struct EmCurso(Mutex<Option<u64>>);

impl EmCurso {
    /// Um redirecionamento repete o número; outra navegação toma o lugar da anterior.
    pub fn comecou(&self, numero: u64) {
        *self.0.lock().unwrap_or_else(|e| e.into_inner()) = Some(numero);
    }

    /// Terminou: abriu, falhou ou foi cancelada. O fim de uma navegação já substituída, ou barrada, não libera a atual.
    pub fn terminou(&self, numero: u64) {
        let mut atual = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if *atual == Some(numero) {
            *atual = None;
        }
    }

    pub fn pendente(&self) -> bool {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).is_some()
    }
}

/// Um quadro dentro da página do jogo pode abrir este endereço? Só ficam de fora os endereços internos do app.
pub fn quadro_permitido(endereco: &str) -> bool {
    match jsurl::parse(endereco) {
        // "tauri.localhost." (com ponto no fim) é o mesmo servidor.
        Ok(u) => {
            let servidor = u.hostname.trim_end_matches('.');
            servidor != "localhost" && !servidor.ends_with(".localhost")
        }
        // Sem servidor (about:blank, data:, blob:) não alcança os arquivos do app. O que tem servidor e não se lê, não abre.
        Err(()) => !endereco.contains("://"),
    }
}

/// Janela nova pedida pela página nunca abre. Devolve true se o endereço pode abrir na própria conta.
pub fn janela_vira_navegacao(politica: Politica, endereco: &str) -> bool {
    politica == Politica::Conta
        && matches!(site_policy::janela_nova(endereco, false, &|_| false), site_policy::JanelaNova::AbreLink(_))
        && url_policy::account_url(&Value::String(endereco.into()))
}

/// Só o nome do site, para avisos e registro. Nunca devolve caminho, parâmetros, usuário ou senha.
pub fn nome_do_site(endereco: &str) -> String {
    match jsurl::parse(endereco) {
        Ok(u) if (u.protocol == "https:" || u.protocol == "http:") && !u.hostname.is_empty() => u.hostname.chars().take(80).collect(),
        _ => "endereço de outro tipo".into(),
    }
}

/// Endereço em que uma conta começa. Com o modo estrito, o que não for do jogo vira o endereço oficial.
pub fn inicio(config: &Value) -> String {
    let inicio = url_policy::game_start(&json!({ "estritoSites": true, "url": config["url"] }));
    inicio.as_str().unwrap_or(OFICIAL).to_string()
}

const OFICIAL: &str = "https://pokeidle.io";
/// Limite do Windows para abrir um endereço (o mesmo de `src/browser-links.js`).
const MAX_EXTERNO: usize = 2081;

/// O endereço do jogo que vai para o navegador do computador. Ele vira argumento de outro programa: aspas, espaços e
/// letras acentuadas, que o jogo não usa, fazem valer o endereço oficial.
pub fn para_o_navegador(config: &Value) -> Result<String, String> {
    let u = inicio(config);
    let comum = |b: u8| b.is_ascii_alphanumeric() || b"-._~:/?#[]@!$&'()*+,;=%".contains(&b);
    if !u.starts_with("https://") || !u.bytes().all(comum) {
        return Ok(OFICIAL.into());
    }
    if u.len() > MAX_EXTERNO { Err("Link longo demais para abrir pelo Windows.".into()) } else { Ok(u) }
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn conta_so_abre_jogo_e_login() {
        for u in ["https://pokeidle.io/", "https://beta.pokeidle.io/x?a=1", "https://accounts.google.com/o/oauth2/auth?x=1",
            "https://discord.com/oauth2/authorize", "https://kick.com/", "https://id.twitch.tv/oauth2"] {
            assert!(permite(Politica::Conta, u), "{u}");
        }
        for u in ["", "about:blank", "http://pokeidle.io/", "https://pokeidle.io:8443/", "https://a@pokeidle.io/", "https://pokeidle.io.evil.com/",
            "https://evilpokeidle.io/", "https://google.com/", "https://idlehub.io/votar/x", "javascript:alert(1)", "data:text/html,x",
            "file:///C:/x", "edge://settings", "http://tauri.localhost/index.html", "https://tauri.localhost/", "http://ipc.localhost/comando"] {
            assert!(!permite(Politica::Conta, u), "{u}");
        }
    }

    #[test]
    fn conta_desligada_e_tela_sao_fechadas() {
        assert!(permite(Politica::Vazia, "about:blank") && !permite(Politica::Vazia, "https://pokeidle.io/"));
        let t = Politica::Tela(Tela::Principal);
        assert!(permite(t, "http://tauri.localhost/") && !permite(t, "https://pokeidle.io/") && !permite(t, "about:blank"));
        assert!(!permite(t, "http://tauri.localhost/rail.html"));
    }

    #[test]
    fn quadro_do_jogo_nao_abre_as_telas_do_app() {
        for u in ["http://tauri.localhost/index.html", "https://tauri.localhost/", "http://ipc.localhost/comando", "http://localhost:1/", "http://TAURI.LOCALHOST/", "http://[ruim/",
            "http://tauri.localhost./index.html", "http://TAURI.LOCALHOST.:80/", "http://localhost./", "http://ipc.localhost./comando"] {
            assert!(!quadro_permitido(u), "{u}");
        }
        for u in ["https://pokeidle.io/x", "https://challenges.cloudflare.com/x", "about:blank", "about:srcdoc", "data:text/html,x"] {
            assert!(quadro_permitido(u), "{u}");
        }
    }

    #[test]
    fn janela_nova_nunca_escapa() {
        assert!(janela_vira_navegacao(Politica::Conta, "https://accounts.google.com/x"));
        for u in ["https://idlehub.io/votar/pokeidle-io", "about:blank", "http://tauri.localhost/"] {
            assert!(!janela_vira_navegacao(Politica::Conta, u), "{u}");
        }
        assert!(!janela_vira_navegacao(Politica::Vazia, "https://pokeidle.io/"));
        assert!(!janela_vira_navegacao(Politica::Tela(Tela::Principal), "https://pokeidle.io/"));
    }

    #[test]
    fn aviso_so_recebe_o_nome_do_site() {
        assert_eq!(nome_do_site("https://login.exemplo.com/cb?code=SEGREDO#token=SEGREDO"), "login.exemplo.com");
        for u in ["https://eu:SEGREDO@exemplo.com/", "data:text/html,SEGREDO", "discord://SEGREDO", "SEGREDO"] {
            assert!(!nome_do_site(u).contains("SEGREDO"), "{u}");
        }
    }

    #[test]
    fn so_o_jogo_vai_para_o_navegador_do_computador_e_sem_virar_argumento() {
        let abre = |u: &str| para_o_navegador(&json!({ "url": u }));
        for u in ["https://pokeidle.io", "https://beta.pokeidle.io/x?a=1&b=%20#c"] {
            assert_eq!(abre(u), Ok(u.into()));
        }
        for u in ["https://outro.com/", "http://pokeidle.io/", "file:///C:/Windows/notepad.exe", "calc.exe", "https://pokeidle.io/\" --load-extension=C:/x", "https://pokeidle.io/a b",
            "https://pokeidle.io/\n--x", " https://pokeidle.io/", "https:pokeidle.io", "https:\\\\pokeidle.io\\x", "https://pokeidle.io/ã", "https://eu:senha@pokeidle.io/", ""] {
            assert_eq!(abre(u), Ok(OFICIAL.into()), "{u:?}");
        }
        assert_eq!(para_o_navegador(&json!({})), Ok(OFICIAL.into()));
        let com = |n: usize| format!("https://pokeidle.io/{}", "a".repeat(n - 20));
        assert!(abre(&com(2081)).is_ok() && abre(&com(2082)).is_err());
    }

    #[test]
    fn inicio_e_sempre_do_jogo() {
        for (url, esperado) in [("https://beta.pokeidle.io/x", "https://beta.pokeidle.io/x"), ("https://outro.com/", "https://pokeidle.io"), ("http://pokeidle.io/", "https://pokeidle.io")] {
            assert_eq!(inicio(&json!({ "url": url })), esperado);
        }
        assert_eq!(inicio(&json!({ "url": null })), "https://pokeidle.io");
    }
}
