//! Paridade com a validação de pedidos de `src/kick-bridge.js`.
mod comum;
use comum::*;
use lives::kick_bridge::*;
use serde_json::{json, Value};

/// No teste, igualdade comum; em produção é a comparação em tempo constante da biblioteca.
fn iguais(a: &[u8], b: &[u8]) -> bool {
    assert!(a.len() == b.len() && !a.is_empty(), "só pode ser chamada com tamanhos iguais");
    a == b
}

fn pedaco(v: &Value) -> Vec<u8> {
    match v {
        Value::String(s) => s.clone().into_bytes(),
        Value::Number(n) => vec![b' '; n.as_u64().unwrap() as usize],
        _ => v.as_array().unwrap().iter().map(|b| b.as_u64().unwrap() as u8).collect(),
    }
}

fn saida(r: &Resposta) -> Value {
    json!({ "status": r.status, "corpo": r.corpo })
}

fn atender(c: &Value, porta: u16) -> Value {
    let campo = |k: &str| c[k].as_str();
    let p = Pedido { metodo: texto(&c["metodo"]), url: texto(&c["url"]), host: campo("host"), chave: campo("chave"), content_type: campo("tipo") };
    let mut obtido = match avaliar(&p, porta, campo("chaveAtual"), &iguais) {
        Decisao::Responder(r) => saida(&r),
        Decisao::Script => {
            return json!({ "status": 200, "corpo": format!("script {porta}"), "cabecalhos": cabecalhos(true).into_iter().collect::<std::collections::BTreeMap<_, _>>() })
        }
        Decisao::LerCorpo => {
            let mut corpo = Corpo::default();
            let padrao = vec![json!("{}")];
            let mut resposta = None;
            for parte in c["corpo"].as_array().unwrap_or(&padrao) {
                if let Err(r) = corpo.receber(&pedaco(parte)) {
                    assert!(resposta.is_none(), "413 só uma vez");
                    resposta = Some(r);
                }
            }
            let derrubou = resposta.is_some();
            let fim = corpo.concluir(|v| Ok(json!({ "ok": true, "corpo": v })));
            assert_ne!(fim.is_some(), derrubou);
            let mut v = saida(&fim.or(resposta).unwrap());
            v["leu"] = json!(true);
            if derrubou {
                v["derrubou"] = json!(true);
            }
            v
        }
    };
    obtido["cabecalhos"] = json!(cabecalhos(false).into_iter().collect::<std::collections::BTreeMap<_, _>>());
    obtido
}

#[test]
fn pedidos() {
    let f = fixture(include_str!("fixtures/kick_bridge.json"));
    let porta = f["constantes"]["porta"].as_u64().unwrap() as u16;
    for c in lista(&f, "casos") {
        igual(&atender(c, porta), &c["saida"], &c.to_string());
    }
}

#[test]
fn erros_e_constantes() {
    let f = fixture(include_str!("fixtures/kick_bridge.json"));
    for c in lista(&f, "erros") {
        let mut corpo = Corpo::default();
        corpo.receber(b"{}").unwrap();
        let r = corpo.concluir(|_| Err(texto(&c["m"]).into())).unwrap();
        igual(&json!([r.status, r.corpo]), &json!([c["saida"]["status"], c["saida"]["corpo"]]), &c.to_string());
    }
    for c in lista(&f, "portas") {
        assert_eq!(c["saida"]["error"], erro_da_porta(38617, texto(&c["code"])));
    }
    let k = &f["constantes"];
    igual(&json!([SCRIPT_NAME, MAX_BODY, REQUEST_TIMEOUT_MS, HEADERS_TIMEOUT_MS, script_url(38617, &"ab".repeat(16))]),
        &json!([k["SCRIPT_NAME"], k["MAX_BODY"], k["requestTimeout"], k["headersTimeout"], k["scriptUrl"]]), "constantes");
}

/// Diferença documentada: JSON que o `JSON.parse` lê e o `serde_json` não. Aqui o pedido é recusado
/// (400) e o relatório não chega ao app.
#[test]
fn json_que_so_o_js_le_e_recusado() {
    let fundo = format!("{}{}", "[".repeat(130), "]".repeat(130));
    for texto in ["1e400", "\"\\ud800\"", fundo.as_str()] {
        let mut corpo = Corpo::default();
        corpo.receber(texto.as_bytes()).unwrap();
        let r = corpo.concluir(|_| panic!("não pode chegar ao app")).unwrap();
        assert_eq!((r.status, r.corpo), (400, json!({ "error": "json" })));
    }
}

/// B1: em esquema que não é da web, autoridade com `@` e host vazio (``foo://:@/...``) é
/// `Invalid URL` no Node. A ponte precisa responder 400, sem ler o corpo nem entregar o script.
#[test]
fn autoridade_com_arroba_e_host_vazio_e_recusada() {
    fn pedido<'a>(metodo: &'a str, url: &'a str, chave: &'a str) -> Pedido<'a> {
        Pedido { metodo, url, host: Some("127.0.0.1:38617"), chave: Some(chave), content_type: Some("application/json") }
    }
    let chave = "ab".repeat(16);
    let url_recusada = Decisao::Responder(Resposta { status: 400, corpo: json!({ "error": "url" }) });
    for url in ["foo://:@/kick/status", "foo://@/kick/status", "foo://user@/kick/status", "foo://:senha@/kick/status"] {
        assert_eq!(avaliar(&pedido("POST", url, &chave), 38617, Some(&chave), &iguais), url_recusada, "{url}");
    }
    for url in [format!("foo://:@/s/{chave}/{SCRIPT_NAME}"), format!("foo://@/s/{chave}/{SCRIPT_NAME}")] {
        assert_eq!(avaliar(&pedido("GET", &url, &chave), 38617, Some(&chave), &iguais), url_recusada, "{url}");
    }
    // Sem host vazio, o esquema fora da web continua aceito como no Node.
    let valido = format!("foo:///s/{chave}/{SCRIPT_NAME}");
    assert_eq!(avaliar(&pedido("GET", &valido, &chave), 38617, Some(&chave), &iguais), Decisao::Script, "{valido}");
    let com_host = format!("foo://x/s/{chave}/{SCRIPT_NAME}");
    assert_eq!(avaliar(&pedido("GET", &com_host, &chave), 38617, Some(&chave), &iguais), Decisao::Script, "{com_host}");
}
