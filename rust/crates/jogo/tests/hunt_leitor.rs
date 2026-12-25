//! Paridade com `src/hunt-leitor.js`: respostas cruas e roteiros de `fixtures/hunt_leitor.json`.
mod comum;
use comum::*;
use jogo::hunt_leitor::*;
use jogo::mundo::*;
use serde_json::{json, Value};
use std::collections::HashMap;

#[test]
fn interpreta_como_o_js() {
    let f = fixture(include_str!("fixtures/hunt_leitor.json"));
    let casos = f["interpretacoes"].as_array().unwrap();
    assert!(casos.len() > 1500, "{}", casos.len());
    for c in casos {
        let r = interpretar(&c["bruto"]);
        assert!(igual(&r, &c["sinal"]), "{}\nrust {r}\njs   {}", c["bruto"], c["sinal"]);
    }
}

struct A {
    m: MundoCaca,
    l: Leitor,
    nomes: HashMap<u64, Value>,
}

fn passo(a: &mut A, p: &Value) -> Value {
    let proprio = a.m.passo(p);
    let lido = |a: &mut A, pedido: u64, v: Value| {
        let nome = a.nomes[&pedido].clone();
        a.m.log.push(json!(["lido", nome, v]));
    };
    match s(p, "op") {
        "tempo" => {
            for al in a.m.vencidos() {
                if let Alarme::Leitura { pedido } = al {
                    if a.l.expirou(pedido) {
                        lido(a, pedido, Value::Null);
                    }
                }
            }
        }
        "ler" => {
            let base = p["base"].as_str().unwrap_or("https://pokeidle.io/");
            match a.l.ler(&mut a.m, p["wc"].as_str(), Some(base), p["documento"].as_str()) {
                Some(pedido) => {
                    a.nomes.insert(pedido, p["nome"].clone());
                }
                None => a.m.log.push(json!(["lido", p["nome"], null])),
            }
        }
        "responder" => {
            let i = n(p, "indice") as usize;
            if i < a.m.scripts.len() {
                let (_, pedido) = a.m.scripts.remove(i);
                let r = if p["falha"] == true { Err(Falha) } else { Ok(p["valor"].clone()) };
                if let Some(v) = a.l.respondeu(&a.m, pedido, r.clone()) {
                    lido(a, pedido, v);
                }
                assert_eq!(a.l.respondeu(&a.m, pedido, r), None, "resposta repetida");
            }
        }
        op => assert!(proprio, "passo desconhecido: {op}"),
    }
    Value::Null
}

#[test]
fn roteiros_iguais_ao_js() {
    let f = fixture(include_str!("fixtures/hunt_leitor.json"));
    let ocioso = json!({ "ocupado": false, "ocupadas": [false], "livres": [true], "pausas": [null] });
    let total = repetir(
        &f["roteiros"],
        |def| A { m: MundoCaca::novo(def), l: Leitor::novo(), nomes: HashMap::new() },
        passo,
        |a| (std::mem::take(&mut a.m.log), 0, ocioso.clone()),
    );
    assert!(total > 80, "{total}");
}
