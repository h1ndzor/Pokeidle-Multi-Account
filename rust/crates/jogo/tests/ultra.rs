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
