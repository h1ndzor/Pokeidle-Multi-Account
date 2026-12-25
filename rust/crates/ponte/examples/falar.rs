//! Conversa por linhas de JSON, para conferir as telas reais num navegador comum sem o Tauri
//! (ver rust/app/ci/telas.test.cjs): lê `{tela, nome, valor?}` e responde `{ok|erro, efeitos, telas}`.
use ponte::catalogo::NAO_DISPONIVEL;
use ponte::nucleo::{Mundo, Nucleo};
use ponte::telas::Tela;
use serde_json::{json, Value};
use std::io::{stdin, stdout, BufRead, Write};

struct Agora(u64);
impl Mundo for Agora {
    fn agora(&self) -> f64 {
        std::time::UNIX_EPOCH.elapsed().map_or(0.0, |d| d.as_millis() as f64)
    }
    fn mono(&self) -> f64 {
        self.agora()
    }
    fn fuso(&self) -> i32 {
        -180
    }
    fn sorteio(&mut self, n: usize) -> String {
        self.0 += 1;
        format!("{:0>1$}", self.0, n * 2)
    }
}

fn main() {
    let pasta = std::env::args().nth(1).expect("uso: falar <pasta de dados>");
    let mut n = Nucleo::abrir(pasta.as_ref(), "0.1.0", Box::new(Agora(0)));
    n.janela_medida(1360.0, 900.0);
    for i in 0..4 {
        n.conta_pronta(i);
        n.pagina_abriu(i, 200);
    }
    let responder = |v: Value| {
        println!("{v}");
        let _ = stdout().flush();
    };
    responder(json!({ "naoDisponivel": NAO_DISPONIVEL }));
    for linha in stdin().lock().lines() {
        let p: Value = serde_json::from_str(&linha.expect("linha")).expect("JSON");
        let r = match Tela::de_rotulo(p["tela"].as_str().unwrap_or_default()) {
            Some(t) => n.comando(t, p["nome"].as_str().unwrap_or_default(), p.get("valor")),
            None => Err("tela desconhecida".into()),
        };
        let efeitos: Vec<String> = n.tomar_efeitos().iter().map(|e| format!("{e:?}")).collect();
        let telas: serde_json::Map<String, Value> = Tela::TODAS.into_iter().map(|t| (t.rotulo().to_string(), n.publicacao(t))).collect();
        responder(match r {
            Ok(v) => json!({ "ok": v, "efeitos": efeitos, "telas": telas }),
            Err(e) => json!({ "erro": e, "efeitos": efeitos, "telas": telas }),
        });
    }
}
