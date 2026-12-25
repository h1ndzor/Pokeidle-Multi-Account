//! Paridade com `src/lives-runner.js`: repete os roteiros e compara efeitos e estado por passo.
mod comum;
use comum::*;
use lives::lives_memory::{memory_mb, AmbienteMemoria, Lancou, Metrica};
use lives::lives_recompensas::Acao;
use lives::lives_runner::*;
use serde_json::{json, Value};
use std::collections::HashMap;

/// Ambiente simulado: obedece ao campo `amb` do passo e anota os efeitos como o gerador.
#[derive(Default)]
struct Falso {
    amb: Value,
    passo: Value,
    efeitos: Vec<Value>,
    fichas: Vec<Ficha>,
    aberturas: usize,
    /// Pedido → é leitura do player.
    pedidos: HashMap<u64, bool>,
}

fn fechamento(f: &Value) -> Fechamento {
    Fechamento { failed: f["failed"] == true, ready: f["ready"] == true, stalled: f["stalled"] == true }
}

impl Falso {
    fn lanca(&self, chave: &str) -> Result<(), Lancou> {
        if self.amb[chave] == true { Err(Lancou) } else { Ok(()) }
    }
}

impl AmbienteMemoria for Falso {
    fn memoria_do_sistema(&mut self) -> Result<(f64, f64), Lancou> {
        let so = self.amb["so"].as_object().ok_or(Lancou)?;
        Ok((num(&so["total"]), num(&so["livre"])))
    }
    fn metricas(&mut self) -> Result<Vec<Metrica>, Lancou> {
        let m = self.amb["metricas"].as_array().ok_or(Lancou)?;
        Ok(m.iter().map(|m| Metrica { pid: num(&m[0]), mb: memory_mb(false, None, Some(num(&m[1]) * 1024.0)) }).collect())
    }
    fn pid(&mut self, j: u64) -> Result<Option<f64>, Lancou> {
        match self.amb["pids"].get(j.to_string()) {
            Some(p) if p == "lanca" => Err(Lancou),
            Some(p) if !p.is_null() => Ok(p.as_f64()),
            _ => Ok(Some(100.0 + j as f64)),
        }
    }
    fn recarregar(&mut self, j: u64) -> Result<bool, Lancou> {
        self.efeitos.push(json!(["recarregar", j]));
        Ok(self.amb["semRecarga"] != true)
    }
    fn avisar(&mut self, m: &str) -> Result<(), Lancou> {
        self.efeitos.push(json!(["aviso", m]));
        Ok(())
    }
}

impl Ambiente for Falso {
    fn agora(&mut self) -> f64 {
        num(&self.amb["agora"])
    }
    fn oficiais(&mut self) -> Vec<Value> {
        lista(&self.amb, "oficiais").to_vec()
    }
    fn abrir(&mut self, ficha: Ficha, alvo: &Value, quality160: bool, opcoes: Option<&Value>) -> Abertura {
        let i = self.fichas.len();
        self.fichas.push(ficha);
        self.efeitos.push(json!(["abrir", i, alvo, quality160, opcoes]));
        let modo = self.amb["abrir"].get(self.aberturas).cloned().unwrap_or(json!({}));
        self.aberturas += 1;
        Abertura {
            fechamentos: modo["fecha"].as_array().map(|f| f.iter().map(fechamento).collect()).unwrap_or_default(),
            janela: if modo["lanca"] == true { Err(Lancou) } else { Ok(i as u64) },
        }
    }
    fn destruir(&mut self, j: Janela) {
        self.efeitos.push(json!(["destruir", j]));
    }
    fn opcoes(&mut self, j: Janela, config: &Value) {
        self.efeitos.push(json!(["opcoes", j, config]));
    }
    fn pronta(&mut self, j: Janela) -> bool {
        !self.amb["carregando"].as_array().is_some_and(|c| c.contains(&json!(j)))
    }
    fn ler(&mut self, j: Janela, pedido: u64) -> Result<(), Lancou> {
        self.efeitos.push(json!(["ler", j, pedido]));
        self.pedidos.insert(pedido, true);
        self.lanca("lerLanca")
    }
    fn recompensa(&mut self, j: Janela, acao: Acao, follow: bool, pedido: u64) -> Result<(), Lancou> {
        self.efeitos.push(json!(["recompensa", j, acao.nome(), follow, pedido]));
        self.pedidos.insert(pedido, false);
        self.lanca("premioLanca")
    }
    fn ligar_relogio(&mut self) {
        self.efeitos.push(json!(["relogio"]));
    }
    fn desligar_relogio(&mut self) {
        self.efeitos.push(json!(["desligar"]));
    }
    fn registrar(&mut self, m: &str) {
        self.efeitos.push(json!(["erro", m]));
    }
    fn mudou(&mut self, r: &LivesRunner) {
        self.efeitos.push(json!(["mudou", r.state()]));
    }
    fn confirmar_saida(&mut self) -> bool {
        self.efeitos.push(json!(["confirmar"]));
        self.passo["sim"] == true
    }
    fn limpar(&mut self) -> Result<(), Lancou> {
        self.efeitos.push(json!(["limpar"]));
        if self.passo["lanca"] == true { Err(Lancou) } else { Ok(()) }
    }
}

fn rodar(roteiro: &Value, nome: &str, contagem: &mut HashMap<String, usize>) {
    let (mut runner, mut amb) = (LivesRunner::novo(), Falso::default());
    let mut estado = Value::Null;
    for (k, p) in roteiro.as_array().unwrap().iter().enumerate() {
        amb.amb = p["amb"].clone();
        amb.passo = p.clone();
        amb.efeitos.clear();
        amb.aberturas = 0;
        let onde = format!("{nome} passo {k}: {} {} {}", p["op"], p["nome"], p["amb"]);
        match texto(&p["op"]) {
            "comando" => {
                let r = runner.command(&format!("lives-app-{}", texto(&p["nome"])), p.get("valor"), &mut amb);
                assert_eq!(r.is_err(), p["lancou"] == true, "{onde}");
            }
            "stop" => runner.stop(&mut amb),
            "tick" => runner.tick(&mut amb),
            "fechou" => {
                let ficha = amb.fichas[p["i"].as_u64().unwrap() as usize];
                runner.janela_fechou(ficha, fechamento(&p["f"]), &mut amb);
            }
            "responder" => {
                let n = p["n"].as_u64().unwrap();
                let v = p.get("v").filter(|_| p["falha"] != true);
                if amb.pedidos[&n] { runner.leitura_chegou(n, v, &mut amb) } else { runner.recompensa_chegou(n, v, &mut amb) }
            }
            "sair" => runner.logout(&mut amb),
            "limpou" => runner.saida_concluida(p["ok"] == true, &mut amb),
            op => panic!("{op}"),
        }
        if let Some(e) = p.get("estado") {
            estado = e.clone();
        }
        igual(&runner.state(), &estado, &onde);
        let mut esperados = p["efeitos"].clone();
        for e in esperados.as_array_mut().unwrap().iter_mut() {
            *contagem.entry(texto(&e[0]).into()).or_default() += 1;
            if e[0] == "mudou" && e[1] == "=" {
                e[1] = estado.clone();
            }
        }
        igual(&json!(amb.efeitos), &esperados, &onde);
    }
}

#[test]
fn roteiros() {
    let f = fixture(include_str!("fixtures/lives_runner.json"));
    let mut contagem = HashMap::new();
    for grupo in ["dirigidos", "sorteados"] {
        for (n, roteiro) in lista(&f, grupo).iter().enumerate() {
            rodar(roteiro, &format!("{grupo} {n}"), &mut contagem);
        }
    }
    println!("{contagem:?}");
    for (efeito, minimo) in [("abrir", 500), ("recompensa", 1000), ("mudou", 1000), ("recarregar", 10), ("aviso", 10), ("erro", 100), ("limpar", 10)] {
        assert!(contagem[efeito] >= minimo, "poucos {efeito}: {contagem:?}");
    }
}
