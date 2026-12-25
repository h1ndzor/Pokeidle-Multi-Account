//! Paridade com `src/lives-memory.js`.
mod comum;
use comum::*;
use lives::lives_memory::*;
use serde_json::{json, Value};

struct Falso<'a> {
    amb: &'a Value,
    windows: bool,
    efeitos: Vec<Value>,
}

impl Falso<'_> {
    fn janela(&self, j: u64) -> &Value {
        &self.amb["ativas"][j as usize]
    }
}

impl AmbienteMemoria for Falso<'_> {
    fn memoria_do_sistema(&mut self) -> Result<(f64, f64), Lancou> {
        let so = self.amb["so"].as_object().ok_or(Lancou)?;
        Ok((num(&so["total"]), num(&so["livre"])))
    }
    fn metricas(&mut self) -> Result<Vec<Metrica>, Lancou> {
        let m = self.amb["metricas"].as_array().ok_or(Lancou)?;
        Ok(m.iter().map(|m| Metrica { pid: num(&m["pid"]), mb: memory_mb(self.windows, m["privado"].as_f64(), m["kb"].as_f64()) }).collect())
    }
    fn pid(&mut self, j: u64) -> Result<Option<f64>, Lancou> {
        let pid = &self.janela(j)["pid"];
        if pid == "lanca" { Err(Lancou) } else { Ok(pid.as_f64()) }
    }
    fn recarregar(&mut self, j: u64) -> Result<bool, Lancou> {
        let id = self.janela(j)["id"].clone();
        self.efeitos.push(json!(["recarregar", id]));
        self.janela(j)["recarga"].as_bool().ok_or(Lancou)
    }
    fn avisar(&mut self, m: &str) -> Result<(), Lancou> {
        self.efeitos.push(json!(["aviso", m]));
        if self.amb["avisoLanca"] == true { Err(Lancou) } else { Ok(()) }
    }
}

#[test]
fn roteiros() {
    let f = fixture(include_str!("fixtures/lives_memory.json"));
    let mut recargas = 0;
    for (n, r) in lista(&f, "roteiros").iter().enumerate() {
        let mut guarda = LivesMemory::default();
        for (k, p) in lista(r, "passos").iter().enumerate() {
            let mut amb = Falso { amb: &p["amb"], windows: r["windows"] == true, efeitos: vec![] };
            let agora = num(&p["amb"]["agora"]);
            let onde = format!("roteiro {n} passo {k}: {p}");
            match texto(&p["op"]) {
                "start" => guarda.start(agora),
                "reset" => guarda.reset(),
                _ => {
                    let ativas: Vec<_> = lista(&p["amb"], "ativas").iter().enumerate()
                        .map(|(i, j)| (texto(&j["id"]).to_string(), (j["semJanela"] != true).then_some(i as u64))).collect();
                    assert_eq!(p["saida"], guarda.tick(agora, &ativas, &mut amb), "{onde}");
                }
            }
            recargas += amb.efeitos.iter().filter(|e| e[0] == "recarregar").count();
            igual(&json!(amb.efeitos), &p["efeitos"], &onde);
            assert_eq!(p["aviso"], guarda.warning(), "{onde}");
        }
    }
    assert!(recargas > 50, "{recargas}");
}

#[test]
fn memoria_por_processo() {
    let f = fixture(include_str!("fixtures/lives_memory.json"));
    for c in lista(&f, "mb") {
        let (w, n) = (c["windows"] == true, c["n"].as_f64());
        assert_eq!(memory_mb(w, None, n), c["saida"].as_f64(), "{c}");
        assert_eq!(memory_mb(w, n, None), c["privado"].as_f64(), "{c}");
    }
}
