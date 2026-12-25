use serde_json::{json, Value};
use suporte::mobile_action_host::*;

struct Falso {
    e: Value,
    pausada: bool,
    silenciada: bool,
    chamadas: Vec<String>,
}

impl Falso {
    fn f(&self, ponto: &str) -> Resultado<()> {
        if self.e["falha"] == ponto { Err(Falha) } else { Ok(()) }
    }
    fn b(&self, campo: &str) -> bool {
        self.e[campo] == true
    }
    fn trava(&mut self, ponto: &str, pausa: bool, valor: bool) -> Resultado<bool> {
        self.f(ponto)?;
        let recusa = self.b("travaRecusa");
        let campo = if pausa { &mut self.pausada } else { &mut self.silenciada };
        if recusa || *campo == valor {
            return Ok(false);
        }
        *campo = valor;
        Ok(true)
    }
}

impl App for Falso {
    fn disponivel(&mut self) -> Resultado<bool> {
        self.f("config")?;
        self.f("gate")?;
        self.f("closing")?;
        Ok(!self.b("semConfig") && !self.b("locked") && !self.b("closing"))
    }
    fn ligada(&mut self, conta: u8) -> Resultado<bool> {
        Ok(u64::from(conta) < self.e["contas"].as_u64().unwrap() && self.b("ligada"))
    }
    fn mudando(&mut self, _: u8) -> Resultado<bool> {
        self.f("changing").map(|_| self.b("mudando"))
    }
    fn pagina_viva(&mut self, _: u8) -> Resultado<bool> {
        self.f("accounts").map(|_| self.e["pagina"] == "viva")
    }
    fn auto_hunt(&mut self, _: u8) -> Resultado<bool> {
        Ok(self.b("autoHunt"))
    }
    fn executor_ocupado(&mut self, _: u8) -> Resultado<bool> {
        self.f("busy").map(|_| self.b("ocupado"))
    }
    fn pausada(&mut self, _: u8) -> Resultado<bool> {
        self.f("paused").map(|_| self.pausada)
    }
    fn silenciada(&mut self, _: u8) -> Resultado<bool> {
        self.f("muted").map(|_| self.silenciada)
    }
    fn pausar(&mut self, _: u8) -> Resultado<bool> {
        self.trava("pause", true, true)
    }
    fn retomar(&mut self, _: u8) -> Resultado<bool> {
        self.trava("resume", true, false)
    }
    fn silenciar(&mut self, _: u8) -> Resultado<bool> {
        self.trava("mute", false, true)
    }
    fn reativar(&mut self, _: u8) -> Resultado<bool> {
        self.trava("unmute", false, false)
    }
    fn interromper_motor(&mut self, conta: u8) -> Resultado<()> {
        self.chamadas.push(format!("motor {conta}"));
        self.f("motor")
    }
    fn observar(&mut self, conta: u8) -> Resultado<()> {
        self.chamadas.push(format!("observe {conta}"));
        self.f("observe")
    }
    fn publicar(&mut self) -> Resultado<()> {
        self.chamadas.push("publish".into());
        self.f("publish")
    }
    fn relatar(&mut self) {
        self.chamadas.push("report".into());
    }
}

#[test]
fn mesma_decisao_e_mesmo_efeito_do_js() {
    let f: Value = serde_json::from_str(include_str!("fixtures/mobile_action_host.json")).unwrap();
    let (mut aplicadas, mut falhas_depois) = (0, 0);
    for (n, c) in f["casos"].as_array().unwrap().iter().enumerate() {
        let e = c["e"].clone();
        let mut app = Falso { pausada: e["pausada"] == true, silenciada: e["silenciada"] == true, e, chamadas: Vec::new() };
        let (acao, conta) = (c["acao"].as_str().unwrap(), c["conta"].as_u64().unwrap() as u8);
        assert_eq!(check(&mut app, acao, conta), c["check"] == true, "caso {n}: {c}");
        let ok = apply(&mut app, acao, conta);
        assert_eq!(ok, c["apply"] == true, "caso {n}: {c}");
        assert_eq!(json!(app.chamadas), c["chamadas"], "caso {n}: {c}");
        assert_eq!(json!({ "paused": app.pausada, "muted": app.silenciada }), c["estado"], "caso {n}");
        aplicadas += usize::from(ok);
        falhas_depois += usize::from(ok && app.chamadas.contains(&"report".to_string()));
    }
    assert!(aplicadas > 100 && falhas_depois > 10, "{aplicadas} {falhas_depois}");
}
