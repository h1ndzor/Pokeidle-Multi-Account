//! Paridade com `src/ultra.js` e as recusas documentadas no README.
mod comum;
use comum::*;
use jogo::mundo::*;
use jogo::ultra::*;
use serde_json::{json, Value};

struct M {
    p: Paginas,
    alarmes: Vec<(i64, usize)>,
}
impl MundoUltra for M {
    fn abertas(&self) -> Vec<ContaAberta> {
        self.p.abertas.clone()
    }
    fn viva(&self, wc: &str) -> bool {
        self.p.viva(wc)
    }
    fn executar(&mut self, wc: &str, roteiro: RoteiroUltra, pedido: u64) -> Result<(), Falha> {
        let tipo = match roteiro {
            RoteiroUltra::Consultar => "consultar",
            RoteiroUltra::Aplicar(true) => "ligar",
            RoteiroUltra::Aplicar(false) => "desligar",
        };
        self.p.executar(wc, tipo, pedido)
    }
    fn agendar(&mut self, ms: i64, id: usize) {
        self.p.log.push(json!(["alarme", ms]));
        self.alarmes.push((self.p.at + ms, id));
    }
    fn mudou(&mut self) {
        self.p.log.push(json!(["mudou"]));
    }
    fn concluiu(&mut self, tarefa: u64, resultado: Value) {
        self.p.concluiu(tarefa, resultado);
    }
}

type A = (M, Ultra);

fn criar(def: &Value) -> A {
    (M { p: Paginas::novo(def), alarmes: vec![] }, Ultra::novo())
}

fn passo((m, ultra): &mut A, p: &Value) -> Value {
    let id = n(p, "id") as usize;
    if m.p.passo(p) {
        let at = m.p.at;
        let vencidos: Vec<usize> = m.alarmes.iter().filter(|a| a.0 <= at).map(|a| a.1).collect();
        m.alarmes.retain(|a| a.0 > at);
        for id in vencidos {
            ultra.carregou_ha_pouco(m, id);
        }
        return Value::Null;
    }
    match s(p, "op") {
        "atualizar" => {
            let t = ultra.atualizar_tudo(m);
            m.p.comecou(&p["nome"], Ok(t));
        }
        "aplicar" => {
            let r = ultra.aplicar(m, p["quer"] == true);
            m.p.comecou(&p["nome"], r);
        }
        "alternar" => {
            let r = ultra.alternar(m);
            m.p.comecou(&p["nome"], r);
        }
        "carregou" => ultra.pagina_carregou(m, id),
        "esquecer" => ultra.esquecer(m, id),
        "responder" => {
            if let Some((pedido, r)) = m.p.resposta(p) {
                ultra.respondeu(m, pedido, r.clone());
                let antes = m.p.log.len();
                ultra.respondeu(m, pedido, r);
                assert_eq!(antes, m.p.log.len(), "resposta repetida não pode ter efeito");
            }
        }
        op => panic!("passo desconhecido: {op}"),
    }
    Value::Null
}

fn colher((m, ultra): &mut A) -> (Vec<Value>, i64, Value) {
    let contas: Vec<&str> = (0..4).map(|i| ultra.estado_de(i)).collect();
    (m.p.colher(), 0, json!({ "resumo": ultra.resumo(m), "contas": contas }))
}

fn f() -> Value {
    fixture(include_str!("fixtures/ultra.json"))
}

#[test]
fn roteiros_e_sorteios_iguais_ao_js() {
    let f = f();
    let total = repetir(&f["roteiros"], criar, passo, colher) + repetir(&f["sorteados"], criar, passo, colher);
    assert!(total > 5000, "{total}");
}

#[test]
fn nao_clica_em_pagina_que_saiu_da_conta() {
    assert_eq!(recusar(&f()["divergencias"], criar, passo, |a| colher(a).0), 2);
}

#[test]
fn resposta_de_pagina_antiga_nao_vale_para_a_conta_nova() {
    for r in f()["trocadas"].as_array().unwrap() {
        let mut a = criar(&r["def"]);
        for l in r["passos"].as_array().unwrap() {
            passo(&mut a, &l["p"]);
        }
        assert_eq!(a.1.estado_de(0), "unknown", "{}", r["nome"]);
        assert!(!a.1.ocupado(), "{}", r["nome"]);
    }
}

/// No original, sem resposta da página fechada o ULTRA fica ocupado e recusa até desligar.
#[test]
fn conta_fechada_sem_resposta_nao_prende_as_outras() {
    for saida in [json!({ "op": "fechar", "id": 0 }), json!({ "op": "abrir", "id": 0, "wc": "w9" })] {
        let mut a = criar(&json!({ "contas": 2 }));
        passo(&mut a, &json!({ "op": "aplicar", "quer": true, "nome": "x" }));
        let antigo = a.0.p.scripts.remove(0);
        passo(&mut a, &saida);
        passo(&mut a, &json!({ "op": "esquecer", "id": 0 }));
        assert_eq!(a.0.p.log.last().unwrap(), &json!(["script", "w1", "ligar"]), "a fila segue");
        passo(&mut a, &json!({ "op": "responder", "valor": "on" }));
        assert!(!a.1.ocupado());
        a.1.respondeu(&mut a.0, antigo, Ok("on".into()));
        assert_eq!(a.1.estado_de(0), "unknown", "resposta atrasada não vale");
        assert!(a.1.aplicar(&mut a.0, false).is_ok());
    }
}

/// O contrato de `abertas` ao fechar o app: vazia, e a aplicação começada não clica em mais ninguém.
#[test]
fn fechamento_para_a_aplicacao() {
    let mut a = criar(&json!({ "contas": 3 }));
    passo(&mut a, &json!({ "op": "aplicar", "quer": true, "nome": "x" }));
    for id in 0..3 {
        passo(&mut a, &json!({ "op": "fechar", "id": id }));
    }
    a.0.p.log.clear();
    passo(&mut a, &json!({ "op": "responder", "valor": "on" }));
    assert!(!a.0.p.log.iter().any(|x| x[0] == "script"));
    assert!(!a.1.ocupado());
}
