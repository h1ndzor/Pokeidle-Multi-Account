//! Paridade com `src/passe.js` e as recusas documentadas no README.
mod comum;
use comum::*;
use jogo::mundo::*;
use jogo::passe::*;
use serde_json::{json, Value};
use std::collections::HashSet;

struct M {
    p: Paginas,
    auto: HashSet<usize>,
    pular: HashSet<usize>,
}
impl MundoPasse for M {
    fn agora(&self) -> i64 {
        self.p.at
    }
    fn abertas(&self) -> Vec<ContaAberta> {
        self.p.abertas.clone()
    }
    fn viva(&self, wc: &str) -> bool {
        self.p.viva(wc)
    }
    fn executar(&mut self, wc: &str, roteiro: RoteiroPasse, pedido: u64) -> Result<(), Falha> {
        self.p.executar(wc, if roteiro == RoteiroPasse::Pegar { "pegar" } else { "consultar" }, pedido)
    }
    fn sozinho(&self, id: usize) -> bool {
        self.auto.contains(&id)
    }
    fn pular(&self, id: usize) -> bool {
        self.pular.contains(&id)
    }
    fn mudou(&mut self) {
        self.p.log.push(json!(["mudou"]));
    }
    fn relatar(&mut self, id: usize, texto: &str) {
        self.p.log.push(json!(["relato", id, texto]));
    }
    fn historico(&mut self, id: usize, texto: &str) {
        self.p.log.push(json!(["historico", id, texto]));
    }
    fn lembrar(&mut self, ids: &[usize]) {
        self.p.log.push(json!(["lembrar", ids]));
    }
    fn concluiu(&mut self, tarefa: u64, resultado: Value) {
        self.p.concluiu(tarefa, resultado);
    }
}

type A = (M, Passe);

fn criar(def: &Value) -> A {
    let auto = def["auto"].as_array().into_iter().flatten().map(|i| i.as_u64().unwrap() as usize).collect();
    (M { p: Paginas::novo(def), auto, pular: HashSet::new() }, Passe::novo())
}

fn passo((m, passe): &mut A, p: &Value) -> Value {
    let id = n(p, "id") as usize;
    if m.p.passo(p) {
        return Value::Null;
    }
    match s(p, "op") {
        "atualizar" => {
            let t = passe.atualizar_tudo(m);
            m.p.comecou(&p["nome"], Ok(t));
        }
        "tudo" => {
            let r = passe.pegar_tudo(m);
            m.p.comecou(&p["nome"], r);
        }
        "uma" => {
            let r = passe.pegar_uma(m, id);
            m.p.comecou(&p["nome"], r);
        }
        "esquecer" => passe.esquecer(id),
        "auto" | "pular" => {
            let lista = if s(p, "op") == "auto" { &mut m.auto } else { &mut m.pular };
            if p["on"] == true { lista.insert(id) } else { lista.remove(&id) };
        }
        "responder" => {
            if let Some((pedido, r)) = m.p.resposta(p) {
                passe.respondeu(m, pedido, r.clone());
                let antes = m.p.log.len();
                passe.respondeu(m, pedido, r);
                assert_eq!(antes, m.p.log.len(), "resposta repetida não pode ter efeito");
            }
        }
        op => panic!("passo desconhecido: {op}"),
    }
    Value::Null
}

fn colher((m, passe): &mut A) -> (Vec<Value>, i64, Value) {
    let contas: Vec<&str> = (0..4).map(|i| passe.estado_de(i)).collect();
    (m.p.colher(), 0, json!({ "resumo": passe.resumo(m), "contas": contas }))
}

fn f() -> Value {
    fixture(include_str!("fixtures/passe.json"))
}

#[test]
fn roteiros_e_sorteios_iguais_ao_js() {
    let f = f();
    let total = repetir(&f["roteiros"], criar, passo, colher) + repetir(&f["sorteados"], criar, passo, colher);
    assert!(total > 7000, "{total}");
}

#[test]
fn recusa_o_que_o_original_fazia_sem_conferir() {
    assert_eq!(recusar(&f()["divergencias"], criar, passo, |a| colher(a).0), 7);
}

#[test]
fn conta_trocada_termina_livre_e_sem_estado_herdado() {
    for r in f()["divergencias"].as_array().unwrap() {
        let mut a = criar(&r["def"]);
        for l in r["passos"].as_array().unwrap() {
            passo(&mut a, &l["p"]);
        }
        while !a.0.p.scripts.is_empty() {
            passo(&mut a, &json!({ "op": "responder", "falha": true }));
        }
        assert!(!a.1.ocupado(), "{}", r["nome"]);
        let trocada = r["passos"].as_array().unwrap().iter().find(|l| l["p"]["op"] == "abrir").map(|l| n(&l["p"], "id") as usize);
        // Só vale o que a página nova respondeu; aqui ela nunca respondeu.
        if let Some(id) = trocada.filter(|_| !s(r, "nome").starts_with("sozinho")) {
            assert_eq!(a.1.estado_de(id), "unknown", "{}", r["nome"]);
        }
    }
}

#[test]
fn textos_iguais_ao_js() {
    for c in f()["textos"].as_array().unwrap() {
        assert_eq!(descrever(&c["v"]), c["texto"], "{}", c["v"]);
    }
}
