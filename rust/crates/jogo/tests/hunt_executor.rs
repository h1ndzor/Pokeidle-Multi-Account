//! Paridade com `src/hunt-executor.js`: roteiros congelados em `fixtures/hunt_executor.json`.
mod comum;
use comum::*;
use serde_json::{json, Value};

#[test]
fn roteiros_e_sorteios_iguais_ao_js() {
    let f = fixture(include_str!("fixtures/hunt_executor.json"));
    let total = repetir(&f["roteiros"], criar, passo, colher) + repetir(&f["sorteados"], criar, passo, colher);
    assert!(total > 8000, "{total}");
}

/// Diferença declarada no README: o JS aceitaria qualquer valor verdadeiro. Aqui só `true` confirma.
#[test]
fn limpeza_so_confirma_com_true() {
    let casos = [json!(true), json!(1), json!("x"), json!("true"), json!({}), json!([true]), json!(false), Value::Null];
    for valor in casos {
        let mut a = criar(&json!({ "contas": [{}] }));
        for p in [
            json!({ "op": "observar", "id": 0 }),
            json!({ "op": "tempo", "ms": 1000 }),
            json!({ "op": "observar", "id": 0 }),
            json!({ "op": "pagina", "wc": "w0", "campos": { "url": "https://pokeidle.io/?hunt=rota-0" } }),
            json!({ "op": "documento", "id": 0, "documento": "n0" }),
            json!({ "op": "navegou", "ok": true }),
            json!({ "op": "responder", "valor": "marcado" }),
            // O endereço já está limpo: só a resposta do script decide.
            json!({ "op": "pagina", "wc": "w0", "campos": { "url": "https://pokeidle.io/" } }),
        ] {
            passo(&mut a, &p);
        }
        assert_eq!(a.m.log.last().unwrap()[2], "limpar");
        assert!(a.e.ocupado());
        passo(&mut a, &json!({ "op": "responder", "valor": valor }));
        if valor == true {
            assert!(a.e.ocupado() && a.e.motivo_pausa(0).is_none());
        } else {
            assert!(!a.e.ocupado(), "{valor}");
            assert!(a.e.motivo_pausa(0).is_some_and(|x| x.starts_with("Limpeza não confirmada.")), "{valor}");
        }
    }
}
