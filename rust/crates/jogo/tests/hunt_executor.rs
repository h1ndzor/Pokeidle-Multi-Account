//! Paridade com `src/hunt-executor.js`: roteiros congelados em `fixtures/hunt_executor.json`.
mod comum;
use comum::*;
use jogo::hunt_executor::*;
use jogo::mundo::*;
use serde_json::{json, Value};

struct PedidoFalso<'a> {
    p: &'a Value,
    vez: usize,
    aceitos: Vec<Value>,
}
impl Pedido for PedidoFalso<'_> {
    fn destino(&self) -> &str {
        s(self.p, "slug")
    }
    fn valido(&mut self, _: &Value, _: i64) -> bool {
        self.vez += 1;
        self.p["valido"].get(self.vez - 1).map_or(true, |v| v == true)
    }
    fn aceito(&mut self, m: &mut dyn Mundo, t: i64) -> Result<(), Falha> {
        // O teste identifica o aceite no registro pela própria nota do mundo.
        m.anotar(usize::MAX, &t.to_string());
        self.aceitos.push(json!(["aceito", t]));
        if self.p["falha"] == true { Err(Falha) } else { Ok(()) }
    }
}

struct A {
    m: MundoCaca,
    e: Executor,
    lidas: i64,
}

fn criar(def: &Value) -> A {
    A { m: MundoCaca::novo(def), e: Executor::novo(), lidas: 0 }
}

fn passo(a: &mut A, p: &Value) -> Value {
    let (m, e, id) = (&mut a.m, &mut a.e, n(p, "id") as usize);
    let proprio = m.passo(p);
    match s(p, "op") {
        "tempo" => {
            for al in m.vencidos() {
                if let Alarme::Vigia { ficha, prazo } = al {
                    e.vigia_venceu(m, ficha, prazo);
                }
            }
        }
        "observar" => {
            let mut falso = PedidoFalso { p: &p["pedido"], vez: 0, aceitos: vec![] };
            let pedido = p["pedido"].is_object().then_some(&mut falso as &mut dyn Pedido);
            let r = e.observar(m, id, p["manual"] == true, pedido);
            for x in &mut m.log {
                if x[1] == usize::MAX {
                    *x = falso.aceitos.remove(0);
                }
            }
            return match r {
                Ok(r) => {
                    let mut o = json!({ "paused": r.pausado, "reason": r.motivo });
                    if !r.ligado.is_null() {
                        o["enabled"] = r.ligado;
                    }
                    o
                }
                Err(Falha) => "ERRO".into(),
            };
        }
        "documento" => {
            m.contas[id]["document"] = p["documento"].clone();
            let wc = s(&m.contas[id], "wc").to_string();
            e.documento_trocado(m, &wc, s(p, "documento"));
        }
        "navegou" => {
            if !m.navs.is_empty() {
                let nav = m.navs.remove(0);
                e.navegacao_terminou(m, nav, p["ok"] == true);
            }
        }
        "parou" => e.parou_de_carregar(m, s(p, "wc")),
        "recarregar" => return e.recarregar(m, id, s(p, "wc")).map_or(Value::Null, Value::from),
        "responder" => {
            if !m.scripts.is_empty() {
                let (_, pedido) = m.scripts.remove(0);
                e.script_respondeu(m, pedido, if p["falha"] == true { Err(Falha) } else { Ok(p["valor"].clone()) });
            }
        }
        op => assert!(proprio, "passo desconhecido: {op}"),
    }
    Value::Null
}

fn colher(a: &mut A) -> (Vec<Value>, i64, Value) {
    let ids: Vec<usize> = (0..a.m.contas.len()).collect();
    let e = &a.e;
    let estado = json!({
        "ocupado": e.ocupado(),
        "ocupadas": ids.iter().map(|i| e.ocupada(*i)).collect::<Vec<_>>(),
        "livres": ids.iter().map(|i| e.disponivel(*i)).collect::<Vec<_>>(),
        "pausas": ids.iter().map(|i| e.motivo_pausa(*i)).collect::<Vec<_>>(),
    });
    let lidas = a.m.leituras - a.lidas;
    a.lidas = a.m.leituras;
    (std::mem::take(&mut a.m.log), lidas, estado)
}

#[test]
fn roteiros_e_sorteios_iguais_ao_js() {
    let f = fixture(include_str!("fixtures/hunt_executor.json"));
    let total = repetir(&f["roteiros"], criar, passo, colher) + repetir(&f["sorteados"], criar, passo, colher);
    assert!(total > 8000, "{total}");
}
