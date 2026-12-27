//! `js::para_texto` e `endereco` contra o Node.
mod comum;
use comum::*;
use lives::{endereco, js};
use serde_json::{json, Value};

#[test]
fn texto_como_o_string_do_js_inclusive_onde_lanca() {
    let f = fixture(include_str!("fixtures/apoio.json"));
    for caso in lista(&f, "textos") {
        match js::para_texto(&caso["v"]) {
            Ok(t) => igual(&json!(t), &caso["saida"], &caso.to_string()),
            Err(e) => igual(&json!(e), &caso["erro"], &caso.to_string()),
        }
    }
}

fn conferir(casos: &[Value], ler: impl Fn(&str) -> Option<endereco::Endereco>) {
    assert!(casos.len() > 1000);
    for caso in casos {
        let obtido = ler(texto(&caso["s"]));
        // Diferença documentada: host internacionalizado, ou com "%" num esquema desconhecido, é recusado.
        if caso["saida"]["hostname"].as_str().is_some_and(|h| h.contains("xn--") || h.contains('%')) {
            assert_eq!(obtido, None, "{caso}");
            continue;
        }
        assert_eq!(obtido.is_none(), caso.get("erro").is_some(), "{caso} {obtido:?}");
        let Some(e) = obtido else { continue };
        let certo = &caso["saida"];
        let campos = json!([e.protocol, e.hostname, e.pathname]);
        igual(&campos, &json!([certo["protocol"], certo["hostname"], certo["pathname"]]), &caso.to_string());
        if e.protocol.starts_with("http") {
            igual(&json!(e.href), &certo["href"], &caso.to_string());
        }
    }
}

#[test]
fn endereco_como_o_new_url() {
    let f = fixture(include_str!("fixtures/apoio.json"));
    conferir(lista(&f, "enderecos"), endereco::ler);
    conferir(lista(&f, "relativos"), |s| endereco::ler_relativo(s, 38617));
}

/// Diferença documentada: host internacionalizado e `file:` são recusados (o JS aceita).
#[test]
fn recusas_de_proposito() {
    for s in ["https://bücher.kick.com/", "https://xn--bcher-kva.kick.com/", "file:///a"] {
        assert_eq!(endereco::ler(s), None, "{s}");
    }
}

/// B1: `new URL("foo://:@/...", base)` lança `Invalid URL` (host vazio com `@` na autoridade).
#[test]
fn autoridade_com_arroba_e_host_vazio_recusada() {
    for s in ["foo://:@/kick/status", "foo://@/x", "foo://user@/x", "foo://:pass@/x", "foo://:@", "foo://@?x", "foo://@#x", "FOO://:@/x"] {
        assert_eq!(endereco::ler(s), None, "{s}");
    }
    for s in ["foo:///x", "foo://x", "foo:opa", "foo:/@/x", "foo://x/@y", "foo://u:p@h/x"] {
        assert!(endereco::ler(s).is_some(), "{s}");
    }
}
