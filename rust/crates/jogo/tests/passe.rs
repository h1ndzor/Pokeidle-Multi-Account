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
        "esquecer" => passe.esquecer(m, id),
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

/// No original, sem resposta da página fechada o Passe fica ocupado e recusa as outras contas.
#[test]
fn conta_fechada_sem_resposta_nao_prende_as_outras() {
    let abrir_outra = json!({ "op": "abrir", "id": 0, "wc": "w9" });
    for saida in [json!({ "op": "fechar", "id": 0 }), abrir_outra] {
        for op in ["uma", "tudo", "atualizar"] {
            let mut a = criar(&json!({ "contas": 2, "auto": [0, 1] }));
            passo(&mut a, &json!({ "op": op, "id": 0, "nome": "x" }));
            if op == "atualizar" {
                // As duas prontas: a conta 0 está sendo pega sozinha e a 1 espera na fila.
                for _ in 0..2 {
                    passo(&mut a, &json!({ "op": "responder", "valor": "pronto" }));
                }
                assert_eq!(a.0.p.scripts.len(), 1);
            }
            let antigo = a.0.p.scripts.remove(0);
            passo(&mut a, &saida);
            a.0.p.log.clear();
            passo(&mut a, &json!({ "op": "esquecer", "id": 0 }));
            let log = Value::Array(a.0.p.log.clone()).to_string();
            assert!(!log.contains("relato") && !log.contains("historico"), "{op}: {log}");
            match op {
                "atualizar" => assert!(log.contains(r#"["script","w1","pegar"]"#), "a fila segue: {log}"),
                "uma" => assert!(!a.1.ocupado()),
                _ => assert!(a.1.ocupado(), "a outra conta ainda está sendo atendida"),
            }
            while !a.0.p.scripts.is_empty() {
                passo(&mut a, &json!({ "op": "responder", "falha": true }));
            }
            assert!(!a.1.ocupado(), "{op}");
            // A resposta atrasada não faz mais nada.
            a.0.p.log.clear();
            a.1.respondeu(&mut a.0, antigo, Ok(json!({ "status": "ok", "title": "Dia 9" })));
            assert!(a.0.p.log.is_empty());
            passo(&mut a, &json!({ "op": "uma", "id": 1, "nome": "y" }));
            assert!(a.0.p.log.iter().any(|x| *x == json!(["script", "w1", "pegar"])), "{op}: recusou a conta 1");
        }
    }
}

/// O contrato de `pular` inclui o fechamento do app: a fila para na conta seguinte.
#[test]
fn veto_de_fechamento_para_a_fila() {
    let mut a = criar(&json!({ "contas": 3, "auto": [0, 1, 2] }));
    passo(&mut a, &json!({ "op": "atualizar", "nome": "x" }));
    for _ in 0..3 {
        passo(&mut a, &json!({ "op": "responder", "valor": "pronto" }));
    }
    for id in 0..3 {
        passo(&mut a, &json!({ "op": "pular", "id": id, "on": true }));
    }
    a.0.p.log.clear();
    while !a.0.p.scripts.is_empty() {
        passo(&mut a, &json!({ "op": "responder", "falha": true }));
    }
    assert!(!a.0.p.log.iter().any(|x| x[2] == "pegar"));
    assert!(!a.1.ocupado());
}

/// Esquecer uma conta que continua aberta não encerra o que ela está fazendo (igual ao original).
#[test]
fn esquecer_conta_aberta_nao_encerra_o_pedido() {
    let mut a = criar(&json!({ "contas": 1 }));
    passo(&mut a, &json!({ "op": "uma", "id": 0, "nome": "x" }));
    passo(&mut a, &json!({ "op": "esquecer", "id": 0 }));
    assert!(a.1.ocupado());
    passo(&mut a, &json!({ "op": "responder", "valor": { "status": "ok", "title": "Dia 2" } }));
    assert!(a.0.p.log.iter().any(|x| x[0] == "historico"));
}
