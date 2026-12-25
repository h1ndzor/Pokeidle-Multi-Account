//! Paridade com `src/twitch-runner.js`: repete os roteiros e compara efeitos e estado por passo.
mod comum;
use comum::*;
use lives::twitch_farm::{Script, TwitchFarm};
use lives::twitch_runner::*;
use serde_json::{json, Value};

/// Ambiente simulado: obedece ao campo `amb` do passo e anota os efeitos como o gerador.
#[derive(Default)]
struct Falso {
    amb: Value,
    efeitos: Vec<Value>,
    ciclos: Vec<u64>,
}

impl Falso {
    fn indice(&self, ciclo: u64) -> usize {
        self.ciclos.iter().rposition(|c| *c == ciclo).expect("ciclo aberto")
    }
    fn lanca(&self, chave: &str) -> Result<(), Lancou> {
        if self.amb[chave] == true { Err(Lancou) } else { Ok(()) }
    }
}

impl Ambiente for Falso {
    fn agora_mono(&mut self) -> f64 {
        num(&self.amb["mono"])
    }
    fn agora(&mut self) -> f64 {
        num(&self.amb["agora"])
    }
    fn pedir_cookie(&mut self, pedido: u64) -> Result<(), Lancou> {
        self.efeitos.push(json!(["cookie", pedido]));
        self.lanca("cookieLanca")
    }
    fn abrir(&mut self, url: &str, ciclo: u64) -> Abertura {
        let i = self.ciclos.len();
        self.efeitos.push(json!(["abrir", url, i]));
        self.ciclos.push(ciclo);
        let modo = self.amb["abrir"].as_str().unwrap_or("ok");
        Abertura { fechou: modo.contains("fecha"), janela: if modo.contains("lanca") { Err(Lancou) } else { Ok(i as u64) } }
    }
    fn url(&mut self, _janela: Janela) -> Result<Value, Lancou> {
        self.amb.get("url").cloned().ok_or(Lancou)
    }
    fn ler(&mut self, janela: Janela, script: Script, pedido: u64) -> Result<(), Lancou> {
        self.efeitos.push(json!(["ler", janela, format!("{script:?}"), pedido]));
        self.lanca("lerLanca")
    }
    fn destruir(&mut self, janela: Janela) {
        self.efeitos.push(json!(["destruir", janela]));
    }
    fn ligar_relogio(&mut self, ciclo: u64) {
        let i = self.indice(ciclo);
        self.efeitos.push(json!(["relogio", i]));
    }
    fn desligar_relogio(&mut self, ciclo: u64) {
        let i = self.indice(ciclo);
        self.efeitos.push(json!(["desligar", i]));
    }
    fn registrar(&mut self, codigo: &'static str) {
        self.efeitos.push(json!(["log", codigo]));
    }
    fn mudou(&mut self, farm: &TwitchFarm) {
        self.efeitos.push(json!(["mudou", farm.state().valor()]));
    }
}

fn rodar(roteiro: &Value, nome: &str) {
    let (mut farm, mut runner, mut amb) = (TwitchFarm::novo(), TwitchRunner::novo(), Falso::default());
    let (mut leituras, mut externos): (Vec<u64>, Vec<u64>) = (vec![], vec![]);
    for (k, p) in roteiro.as_array().unwrap().iter().enumerate() {
        amb.amb = p["amb"].clone();
        amb.efeitos.clear();
        let valor = p.get("v");
        let indice = p["i"].as_u64().unwrap_or(0) as usize;
        match texto(&p["op"]) {
            "configure" => {
                farm.configure(valor.unwrap());
                amb.mudou(&farm);
            }
            "conectar" => {
                farm.set_connected(valor == Some(&json!(true)));
                amb.mudou(&farm);
            }
            "start" => runner.start(&mut farm, &mut amb),
            "stop" => runner.stop(&mut farm, &mut amb),
            "refresh" => {
                runner.refresh_auth(&mut farm, &mut amb);
                let pedido = amb.efeitos.iter().find(|e| e[0] == "cookie").unwrap()[1].as_u64().unwrap();
                if amb.amb["cookieLanca"] == true {
                    amb.efeitos.push(json!(["conferido", farm.state().connected]));
                } else {
                    externos.push(pedido);
                }
            }
            "tique" => runner.tique(amb.ciclos[indice], &mut farm, &mut amb),
            "fechou" => runner.janela_fechou(amb.ciclos[indice], &mut farm, &mut amb),
            "responder" => {
                let n = p["n"].as_u64().unwrap();
                let falha = p["falha"] == true;
                if leituras.contains(&n) {
                    runner.lido(n, if falha { Err(Lancou) } else { Ok(valor) }, &mut farm, &mut amb);
                } else {
                    let resposta = if falha { None } else { Some(valor.unwrap_or(&Value::Null)) };
                    let conferido = runner.cookie(n, resposta, &mut farm, &mut amb);
                    if externos.contains(&n) {
                        amb.efeitos.push(json!(["conferido", conferido]));
                    }
                }
            }
            op => panic!("{op}"),
        }
        leituras.extend(amb.efeitos.iter().filter(|e| e[0] == "ler").filter_map(|e| e[3].as_u64()));
        let onde = format!("{nome} passo {k}: {} {}", p["op"], p["amb"]);
        igual(&json!(amb.efeitos), &p["efeitos"], &onde);
        igual(&farm.state().valor(), &p["estado"], &onde);
    }
}

#[test]
fn roteiros() {
    let f = fixture(include_str!("fixtures/twitch_runner.json"));
    let mut resgates = 0;
    for grupo in ["dirigidos", "sorteados"] {
        for (n, roteiro) in lista(&f, grupo).iter().enumerate() {
            rodar(roteiro, &format!("{grupo} {n}"));
            resgates += roteiro.as_array().unwrap().iter().map(|p| p["estado"]["claims"].as_u64().unwrap()).max().unwrap();
        }
    }
    assert!(resgates > 40, "os roteiros precisam chegar ao resgate: {resgates}");
}
