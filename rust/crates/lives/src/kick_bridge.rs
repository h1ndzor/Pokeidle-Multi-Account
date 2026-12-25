//! A validação dos pedidos de `src/kick-bridge.js`: host, chave, método, tipo e tamanho.
//! O servidor em si (só em `127.0.0.1`, prazos e soquetes) fica na casca.
use crate::endereco;
use serde_json::{json, Value};

pub const MAX_BODY: usize = 8 * 1024;
pub const SCRIPT_NAME: &str = "pokeidle-kick.user.js";
pub const REQUEST_TIMEOUT_MS: u32 = 15_000;
pub const HEADERS_TIMEOUT_MS: u32 = 10_000;

/// `crypto.timingSafeEqual`: comparação em tempo constante de textos do mesmo tamanho. Quem chama
/// fornece a da biblioteca (`subtle`, já usada no crate `remoto`); aqui não se escreve cripto.
pub type Comparar<'a> = &'a dyn Fn(&[u8], &[u8]) -> bool;

/// `sameToken`: chave vazia ou ausente nunca serve.
pub fn same_token(recebida: Option<&str>, atual: Option<&str>, iguais: Comparar) -> bool {
    let (a, b) = (recebida.unwrap_or("").as_bytes(), atual.unwrap_or("").as_bytes());
    a.len() == b.len() && !a.is_empty() && iguais(a, b)
}

/// O que interessa do pedido. Cabeçalho ausente é `None`.
#[derive(Clone, Copy, Debug, Default)]
pub struct Pedido<'a> {
    pub metodo: &'a str,
    /// `req.url`: a linha do pedido, sem interpretar.
    pub url: &'a str,
    pub host: Option<&'a str>,
    /// `X-PokeIdle-Token`.
    pub chave: Option<&'a str>,
    pub content_type: Option<&'a str>,
}

/// Resposta em JSON.
#[derive(Clone, Debug, PartialEq)]
pub struct Resposta {
    pub status: u16,
    pub corpo: Value,
}

fn erro(status: u16, mensagem: &str) -> Resposta {
    Resposta { status, corpo: json!({ "error": mensagem }) }
}

/// Cabeçalhos de toda resposta; muda só o tipo.
pub fn cabecalhos(script: bool) -> [(&'static str, &'static str); 3] {
    let tipo = if script { "text/javascript; charset=utf-8" } else { "application/json; charset=utf-8" };
    [("Content-Type", tipo), ("Cache-Control", "no-store"), ("X-Content-Type-Options", "nosniff")]
}

#[derive(Clone, Debug, PartialEq)]
pub enum Decisao {
    Responder(Resposta),
    /// 200 com o texto do userscript para esta porta.
    Script,
    /// Relatório autorizado: ler o corpo com [`Corpo`].
    LerCorpo,
}

/// `/^application\/json\b/i`.
fn tipo_json(tipo: &str) -> bool {
    let n = "application/json".len();
    tipo.get(..n).is_some_and(|t| t.eq_ignore_ascii_case("application/json"))
        && !tipo[n..].starts_with(|c: char| c.is_ascii_alphanumeric() || c == '_')
}

/// Tudo que `handle` decide antes do corpo. `porta` é a que está aberta de verdade.
pub fn avaliar(p: &Pedido, porta: u16, chave: Option<&str>, iguais: Comparar) -> Decisao {
    // Nome do host conferido contra DNS rebinding.
    let host = p.host.unwrap_or("").to_lowercase();
    if host != format!("127.0.0.1:{porta}") && host != format!("localhost:{porta}") {
        return Decisao::Responder(erro(421, "host"));
    }
    let Some(url) = endereco::ler_relativo(p.url, porta) else { return Decisao::Responder(erro(400, "url")) };
    let partes: Vec<&str> = url.pathname.split('/').collect();
    if let ("GET", [_, "s", recebida, SCRIPT_NAME]) = (p.metodo, partes.as_slice()) {
        return if same_token(Some(recebida), chave, iguais) { Decisao::Script } else { Decisao::Responder(erro(403, "token")) };
    }
    Decisao::Responder(if url.pathname != "/kick/status" {
        erro(404, "not found")
    } else if p.metodo != "POST" {
        erro(405, "method")
    } else if !same_token(p.chave, chave, iguais) {
        erro(403, "token")
    } else if !tipo_json(p.content_type.unwrap_or("")) {
        erro(415, "json")
    } else {
        return Decisao::LerCorpo;
    })
}

/// O corpo do relatório, em pedaços, até [`MAX_BODY`] bytes.
#[derive(Clone, Debug, Default)]
pub struct Corpo {
    bytes: Vec<u8>,
    recusado: bool,
}

impl Corpo {
    /// `Err(413)` uma única vez: responder e derrubar a conexão.
    pub fn receber(&mut self, pedaco: &[u8]) -> Result<(), Resposta> {
        if self.recusado {
            return Ok(());
        }
        if self.bytes.len() + pedaco.len() > MAX_BODY {
            self.recusado = true;
            self.bytes = Vec::new();
            return Err(erro(413, "grande demais"));
        }
        self.bytes.extend_from_slice(pedaco);
        Ok(())
    }

    /// Fim do corpo: chama `on_report` com o JSON lido. `None` se já foi recusado pelo tamanho.
    pub fn concluir(self, on_report: impl FnOnce(&Value) -> Result<Value, String>) -> Option<Resposta> {
        if self.recusado {
            return None;
        }
        let texto = String::from_utf8_lossy(&self.bytes);
        let Ok(corpo) = serde_json::from_str::<Value>(&texto) else { return Some(erro(400, "json")) };
        Some(match on_report(&corpo) {
            Ok(corpo) => Resposta { status: 200, corpo },
            Err(e) => erro(400, &monitor::js::cortar_utf16(&e, 120)),
        })
    }
}

/// Texto de `status().error` quando o servidor não abre. `codigo` é o do sistema (`EACCES`…).
pub fn erro_da_porta(porta: u16, codigo: &str) -> String {
    if codigo == "EADDRINUSE" {
        format!("A porta {porta} já está em uso por outro programa.")
    } else {
        format!("Não deu para abrir a porta {porta} ({codigo}).")
    }
}

/// `scriptUrl()`: o endereço que o Violentmonkey oferece para instalar.
pub fn script_url(porta: u16, chave: &str) -> String {
    format!("http://127.0.0.1:{porta}/s/{chave}/{SCRIPT_NAME}")
}
