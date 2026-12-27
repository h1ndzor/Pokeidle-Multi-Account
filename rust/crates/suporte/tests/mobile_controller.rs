//! Os roteiros de `gerar-mobile-controller.cjs`, passo a passo, contra o controlador em Rust.
use remoto::cripto::CriptoReal;
use remoto::mobile_auth::{Corpo, Cripto, Relogio};
use remoto::mobile_snapshot::{Fonte, Silencio};
use serde_json::{json, Value};
use std::cell::RefCell;
use std::rc::Rc;
use suporte::mobile_audit::MobileAudit;
use suporte::mobile_controller::*;
use suporte::mobile_serve::Diagnostico;
use suporte::Log;

#[derive(Default)]
struct Mundo {
    t: f64,
    n: u8,
    logs: Vec<Value>,
    /// Um por servidor criado: já foi fechado?
    fechados: Vec<bool>,
}
type M = Rc<RefCell<Mundo>>;

struct Registro(M);
impl Log for Registro {
    fn info(&mut self, o: &str, t: &str) {
        self.0.borrow_mut().logs.push(json!(["info", o, t]));
    }
    fn warn(&mut self, o: &str, t: &str) {
        self.0.borrow_mut().logs.push(json!(["warn", o, t]));
    }
}

struct Relogios(M);
impl Relogio for Relogios {
    fn agora(&mut self) -> Result<f64, ()> {
        Ok(self.0.borrow().t)
    }
    fn monotonico(&mut self) -> Result<f64, ()> {
        Ok(self.0.borrow().t - 1.8e12)
    }
}

/// Chave e resumo de verdade; só o sorteio é controlado.
struct Sorteio(M);
impl Cripto for Sorteio {
    type Chave = <CriptoReal as Cripto>::Chave;
    fn chave_p256(&mut self, der: &[u8]) -> Option<Self::Chave> {
        CriptoReal.chave_p256(der)
    }
    fn sha256(&mut self, dados: &[u8]) -> [u8; 32] {
        CriptoReal.sha256(dados)
    }
    fn verificar(&mut self, k: &Self::Chave, m: &[u8], a: &[u8]) -> Result<bool, ()> {
        CriptoReal.verificar(k, m, a)
    }
    fn inteiro_aleatorio(&mut self, _: u32) -> u64 {
        self.0.borrow_mut().n += 1;
        u64::from(self.0.borrow().n) * 7919
    }
    fn bytes_aleatorios(&mut self, n: usize) -> Vec<u8> {
        self.0.borrow_mut().n += 1;
        vec![self.0.borrow().n; n]
    }
}

/// O bastante de `mobile-actions.js` para comparar os registros. O diálogo nunca é respondido.
struct Fila {
    m: M,
    pendente: Option<(String, String, f64)>,
}
impl Fila {
    fn encerrar(&mut self, evento: &str, a: &mut MobileAudit<Registro>) {
        if let Some((id, texto, _)) = self.pendente.take() {
            a.record(evento, Some(&id), Some(&texto));
        }
    }
    fn pedir(&mut self, id: &str, conta: u64, pode: bool, ocupado: bool, a: &mut MobileAudit<Registro>) -> u16 {
        let t = self.m.borrow().t;
        if self.pendente.as_ref().is_some_and(|p| t - p.2 >= 30_000.0) {
            self.encerrar("action-expired", a);
        }
        let texto = format!("Silenciar avisos da conta {}", conta + 1);
        let (evento, status) = if !pode {
            ("action-off", 403)
        } else if self.pendente.is_some() || ocupado {
            ("action-denied", 409)
        } else {
            self.m.borrow_mut().n += 1;
            self.pendente = Some((id.into(), texto.clone(), t));
            ("action-asked", 202)
        };
        a.record(evento, Some(id), Some(&texto));
        status
    }
}
impl Acoes<Registro> for Fila {
    fn cancelar(&mut self, motivo: Cancelamento, a: &mut MobileAudit<Registro>) {
        self.encerrar(if motivo == Cancelamento::OpcaoDesligada { "action-off" } else { "action-cancelled" }, a);
    }
    fn cancelar_do_aparelho(&mut self, id: &str, a: &mut MobileAudit<Registro>) {
        if self.pendente.as_ref().is_some_and(|p| p.0 == id) {
            self.encerrar("action-cancelled", a);
        }
    }
}

struct Http(M, usize);
impl Servidor for Http {
    fn fechar(&mut self) {
        assert!(!std::mem::replace(&mut self.0.borrow_mut().fechados[self.1], true), "fechado duas vezes");
    }
}

struct Falso {
    m: M,
    config: Value,
    env: Value,
}
impl Silencio for Falso {
    fn silencia(&self, _: Option<&Value>, _: &str, _: f64) -> bool {
        false
    }
}
impl App for Falso {
    type Log = Registro;
    type Relogio = Relogios;
    type Cripto = Sorteio;
    type Acoes = Fila;
    type Servidor = Http;
    fn config(&self) -> &Value {
        &self.config
    }
    fn config_mut(&mut self) -> &mut Value {
        &mut self.config
    }
    fn salvar(&mut self) -> Result<(), Falha> {
        if self.env["disco"] == true { Ok(()) } else { Err(Falha) }
    }
    fn bloqueado(&self) -> bool {
        self.env["locked"] == true
    }
    fn senha_ligada(&self) -> bool {
        self.env["senha"] == true
    }
    fn epoca(&self) -> u64 {
        self.env["epoch"].as_u64().unwrap()
    }
    fn fechando(&self) -> bool {
        self.env["closing"] == true
    }
    fn agora(&self) -> f64 {
        self.m.borrow().t
    }
    fn log(&mut self) -> Registro {
        Registro(self.m.clone())
    }
    fn relogio(&mut self) -> Relogios {
        Relogios(self.m.clone())
    }
    fn cripto(&mut self) -> Sorteio {
        Sorteio(self.m.clone())
    }
    fn acoes(&mut self) -> Fila {
        Fila { m: self.m.clone(), pendente: None }
    }
    fn servidor(&mut self, _: &str) -> Result<Http, Falha> {
        if self.env["criaServidor"] != true {
            return Err(Falha);
        }
        let mut m = self.m.borrow_mut();
        m.fechados.push(false);
        Ok(Http(self.m.clone(), m.fechados.len() - 1))
    }
}

/// `sources: {}`: nenhuma leitura do jogo.
struct SemFonte(f64);
impl Fonte for SemFonte {
    fn agora(&self) -> Option<f64> {
        Some(self.0)
    }
    fn view_state(&self, _: usize) -> Option<Value> {
        None
    }
    fn auto_hunt_snapshot(&self, _: usize) -> Option<Value> {
        None
    }
    fn probe_age(&self, _: usize) -> Option<Value> {
        None
    }
    fn mobile_reading(&self, _: usize) -> Option<Value> {
        None
    }
    fn summary(&self, _: usize) -> Option<Value> {
        None
    }
    fn problem_of(&self, _: usize) -> Option<Value> {
        None
    }
    fn daily_of(&self, _: usize) -> Option<Value> {
        None
    }
    fn estoque(&self, _: usize) -> Option<Value> {
        None
    }
}

fn novo(opcoes: &Value) -> (MobileController<Falso>, Falso) {
    let texto = |k: &str, d: &str| opcoes[k].as_str().unwrap_or(d).to_string();
    let m = Rc::new(RefCell::new(Mundo { t: 1.8e12, ..Default::default() }));
    let mut app = Falso {
        m,
        config: json!({ "mobileAccess": { "enabled": true, "origin": texto("origem", O) }, "accountCount": 2, "enabled": [true, true, false, false],
            "accountAlerts": { "remote": [true, true, true, true] }, "remote": { "types": { "shiny": true, "drop": true, "quedas": false } }, "privateAlerts": false }),
        env: json!({ "locked": false, "closing": false, "epoch": 0, "disco": true, "criaServidor": true, "trusted": true, "senha": opcoes["senha"] != false }),
    };
    let c = MobileController::new(&mut app, &texto("versao", "1.4.0-beta.1"), opcoes["pacote"] != false);
    (c, app)
}

const O: &str = "https://pc.rede.ts.net";

struct Rodada {
    c: MobileController<Falso>,
    app: Falso,
    comandos: usize,
    perguntas: Vec<Option<(usize, Pergunta)>>,
    inicios: Vec<Option<(usize, Inicio)>>,
    consultas: Vec<Option<(usize, Conferencia)>>,
    fim: Vec<Value>,
    dialogos: Vec<Value>,
    serves: Vec<Value>,
}

impl Rodada {
    fn guardar(&mut self, k: usize, r: Resultado<Passo>) {
        match r {
            Ok(Passo::Pronto(v)) => self.fim.push(json!([k, "ok", v])),
            Err(e) => self.fim.push(json!([k, "erro", e])),
            Ok(Passo::Perguntar(p)) => {
                self.dialogos.push(json!([p.mensagem, p.detalhe]));
                self.perguntas.push(Some((k, p)));
            }
            Ok(Passo::Ligando(i)) => self.inicios.push(Some((k, i))),
            Ok(Passo::ConferirServe(c)) => {
                self.serves.push(json!([c.origem, c.porta]));
                self.consultas.push(Some((k, c)));
            }
        }
    }

    fn passo(&mut self, p: &Value) -> Value {
        let i = p["i"].as_u64().unwrap_or(0) as usize;
        let confiavel = self.app.env["trusted"] == true;
        let (c, app) = (&mut self.c, &mut self.app);
        let mut valor = Value::Null;
        match p["op"].as_str().unwrap() {
            "cmd" => {
                let r = c.command(app, p["nome"].as_str().unwrap(), p.get("v"), confiavel);
                self.comandos += 1;
                self.guardar(self.comandos - 1, r);
            }
            "responder" => {
                let (k, pergunta) = self.perguntas[i].take().unwrap();
                let r = c.responder(app, pergunta, p["r"] == true, confiavel);
                self.guardar(k, r);
            }
            "porta" => {
                // Um servidor já fechado nunca chega a escutar.
                if let Some((k, inicio)) = self.inicios[i].take() {
                    let r = c.ligado(app, inicio, p["porta"].as_u64().map(|x| x as u16), confiavel);
                    self.guardar(k, r.map(Passo::Pronto));
                }
            }
            "consulta" => {
                let (k, pedido) = self.consultas[i].take().unwrap();
                let d = p["r"].as_f64().map(|n| Diagnostico { checked_at: n, ..Default::default() });
                self.fim.push(match c.conferido(app, pedido, d, confiavel) {
                    Ok(d) => json!([k, "ok", { "checkedAt": d.checked_at as u64 }]),
                    Err(e) => json!([k, "erro", e]),
                });
            }
            "cair" => c.servidor_caiu(),
            "minuto" => c.minuto(app),
            "env" => app.env[p["campo"].as_str().unwrap()] = p["v"].clone(),
            "bloquear" => {
                app.env["locked"] = true.into();
                app.env["epoch"] = (app.epoca() + 1).into();
                c.stop(app);
            }
            "origem" => app.config["mobileAccess"]["origin"] = p["v"].clone(),
            "tempo" => app.m.borrow_mut().t += p["ms"].as_f64().unwrap(),
            "stop" => c.stop(app),
            "summary" => {
                let r = c.summary(app);
                valor = json!({ "available": r.available, "enabled": r.enabled });
            }
            "forward" => {
                let at = app.agora() + p["dif"].as_f64().unwrap();
                c.forward(app, p["conta"].as_u64().unwrap() as u8, p["tipo"].as_str().unwrap(), at);
            }
            "par" => {
                let chaves: Value = serde_json::from_str(include_str!("fixtures/mobile_chaves.json")).unwrap();
                let chave = chaves["chaves"][p["chave"].as_u64().unwrap() as usize].as_str().unwrap().to_string();
                let corpo = Corpo::de(&[("code", p["codigo"].as_str().unwrap()), ("publicKey", &chave)]);
                let origem = app.config["mobileAccess"]["origin"].as_str().unwrap().to_string();
                valor = c.auth(app).map_or(Value::Null, |a| a.pair(&origem, &corpo).status().into());
            }
            "acesso" => {
                valor = c.auth(app).map_or(Value::Null, |a| {
                    let id = a.list().get(i).map(|d| d.device_id.clone());
                    if let Some(id) = &id {
                        a.auditoria().auditoria.record("access", Some(id), None);
                    }
                    id.is_some().into()
                });
            }
            "recusa" => {
                valor = c.auth(app).map_or(Value::Null, |a| {
                    a.auditoria().auditoria.record("refused", None, None);
                    true.into()
                });
            }
            "acao" => {
                let (pode, ocupado) = (c.pode_agir(app), c.dialogo_de_acao);
                valor = c.auth(app).map_or(Value::Null, |a| match a.list().get(i) {
                    Some(d) => {
                        let g = a.auditoria();
                        g.acoes.pedir(&d.device_id, p["conta"].as_u64().unwrap(), pode, ocupado, &mut g.auditoria).into()
                    }
                    None => false.into(),
                });
                c.dialogo_de_acao |= valor == 202;
            }
            "snapshot" => {
                let viva = c.auth(app).is_some();
                valor = c.snapshot(app, &SemFonte(app.agora())).filter(|_| viva).unwrap_or(Value::Null);
            }
            op => panic!("{op}"),
        }
        // Servidor fechado antes de escutar: o `start()` dele falha.
        for i in 0..self.inicios.len() {
            if self.inicios[i].is_some() && self.app.m.borrow().fechados[i] {
                let (k, inicio) = self.inicios[i].take().unwrap();
                let r = self.c.ligado(&mut self.app, inicio, None, confiavel);
                self.guardar(k, r.map(Passo::Pronto));
            }
        }
        valor
    }
}

fn ordenado(v: &Value) -> Vec<Value> {
    let mut v = v.as_array().cloned().unwrap_or_default();
    v.sort_by_key(|x| x[0].as_u64());
    v
}

#[test]
fn mesmos_roteiros_do_js() {
    let f: Value = serde_json::from_str(include_str!("fixtures/mobile_controller.json")).unwrap();
    let mut aprovados = 0;
    for (n, roteiro) in f["roteiros"].as_array().unwrap().iter().enumerate() {
        let (c, app) = novo(&roteiro["opcoes"]);
        let mut r = Rodada { c, app, comandos: 0, perguntas: vec![], inicios: vec![], consultas: vec![], fim: vec![], dialogos: vec![], serves: vec![] };
        for (i, p) in roteiro["passos"].as_array().unwrap().iter().enumerate() {
            let onde = || format!("roteiro {n}, passo {i}: {p}");
            let valor = r.passo(p);
            assert_eq!(valor, *p.get("valor").unwrap_or(&Value::Null), "{}", onde());
            assert_eq!(ordenado(&json!(std::mem::take(&mut r.fim))), ordenado(&p["fim"]), "{}", onde());
            let lista = |k: &str| p.get(k).cloned().unwrap_or(json!([]));
            assert_eq!(json!(std::mem::take(&mut r.dialogos)), lista("dialogos"), "{}", onde());
            assert_eq!(json!(std::mem::take(&mut r.serves)), lista("serves"), "{}", onde());
            let logs = json!(std::mem::take(&mut r.app.m.borrow_mut().logs));
            assert_eq!(logs, lista("logs"), "{}", onde());
            aprovados += logs.to_string().matches("aprovado").count();
            let k = &r.app.config;
            let acoes = k.get("mobileActionsEnabled");
            assert_eq!(json!([k["mobileAccess"]["enabled"], k["mobileAccess"]["origin"], acoes, acoes.is_some()]), p["cfg"], "{}", onde());
            assert!(!format!("{logs}{valor}").contains("SECRETO"));
        }
        // No fim nenhuma porta fica aberta.
        r.c.stop(&mut r.app);
        assert!(r.app.m.borrow().fechados.iter().all(|x| *x), "roteiro {n}");
    }
    assert!(aprovados > 40, "{aprovados}");
}

#[test]
fn porta_que_chega_depois_de_fechar_nao_liga() {
    let (mut c, mut app) = novo(&json!({}));
    let Ok(Passo::Perguntar(p)) = c.command(&mut app, "mobile-start", None, true) else { panic!() };
    let Ok(Passo::Ligando(i)) = c.responder(&mut app, p, true, true) else { panic!() };
    c.servidor_caiu();
    assert!(c.ligado(&mut app, i, Some(50000), true).is_err());
    assert!(!c.summary(&mut app).enabled && app.config["mobileAccess"]["enabled"] == false);
    assert_eq!(app.m.borrow().logs, Vec::<Value>::new(), "nunca anunciado como ligado");
}

/// A conferência que falhou solta a vez; a que venceu não entrega dado antigo.
#[test]
fn conferencia_perdida_nao_prende_as_proximas() {
    let (mut c, mut app) = novo(&json!({}));
    for resultado in [None, Some(Diagnostico::default())] {
        let Ok(Passo::ConferirServe(p)) = c.command(&mut app, "mobile-serve-check", None, true) else { panic!() };
        let deu = resultado.is_some();
        assert_eq!(c.conferido(&mut app, p, resultado, true).is_ok(), deu);
    }
}
