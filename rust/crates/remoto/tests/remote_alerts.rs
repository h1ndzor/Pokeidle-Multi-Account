mod comum;

use comum::{base64, same, units};
use remoto::js::num_to_string;
use remoto::remote_alerts::*;
use serde_json::{json, Value};
use std::collections::HashSet;

fn fixture() -> Value {
    serde_json::from_str(include_str!("fixtures/remote_alerts.json")).unwrap()
}

/// Recusa conservadora documentada em `jsurl`: rótulo vazio, `xn--` ou último rótulo numérico.
fn conservative_host(secret: &str) -> bool {
    let rest = &secret[8..];
    let host = rest.split(['/', ':']).next().unwrap().to_ascii_lowercase();
    let labels: Vec<&str> = host.split('.').collect();
    let last = labels.last().unwrap();
    labels.iter().any(|l| l.is_empty() || l.starts_with("xn--"))
        || last.bytes().all(|b| b.is_ascii_digit())
        || (last.starts_with("0x") && last[2..].bytes().all(|b| b.is_ascii_hexdigit()))
}

#[test]
fn segredo_chat_e_pronto() {
    let f = fixture();
    let mut cautela = 0;
    for c in f["validSecret"].as_array().unwrap() {
        let got = valid_secret(c.get("channel"), c.get("secret"));
        let want = c["valid"].as_bool().unwrap();
        assert!(!got || want, "o Rust aceitou o que o JS recusa: {c}");
        if got != want {
            assert_eq!(c["channel"], "ntfy", "{c}");
            assert!(conservative_host(c["secret"].as_str().unwrap()), "recusa fora das regras documentadas: {c}");
            cautela += 1;
        }
    }
    assert!(f["validSecret"].as_array().unwrap().len() > 4000);
    println!("recusas conservadoras do ntfy: {cautela}");
    for c in f["validChat"].as_array().unwrap() {
        assert_eq!(valid_chat(c.get("chat")), c["valid"].as_bool().unwrap(), "{c}");
    }
    for c in f["ready"].as_array().unwrap() {
        assert_eq!(ready(Some(&c["settings"])), c["ready"].as_bool().unwrap(), "{c}");
    }
}

/// O pedido passa por filas e efeitos que os testes e o registro podem imprimir.
#[test]
fn imprimir_um_pedido_nao_mostra_o_token() {
    let s = json!({ "channel": "telegram", "secret": "12345:SEGREDO_aaaaaaaaaaaaaaaaaa", "chat": "777888", "types": {} });
    let pedido = build_request(&s, "Título", "Corpo").unwrap();
    assert!(pedido.url.contains("SEGREDO"));
    assert_eq!(format!("{:?}", Passo::Enviar(Despacho { ficha: 1, pedido })), "Enviar(Despacho { ficha: 1, pedido: Pedido(POST, oculto) })");
}

#[test]
fn pedidos_iguais() {
    let f = fixture();
    let builds = f["builds"].as_array().unwrap();
    assert!(builds.len() > 300);
    for c in builds {
        let p = build_request(&c["settings"], c["title"].as_str().unwrap(), c["body"].as_str().unwrap()).expect("pronto");
        assert_eq!(p.url, c["url"].as_str().unwrap(), "{c}");
        assert_eq!(p.method, c["method"].as_str().unwrap());
        assert!(p.json && same(&c["headers"], &json!({ "Content-Type": "application/json" })));
        assert_eq!(p.body.as_deref(), c["request"].as_str(), "{c}");
    }
    // Fora de `ready` o Rust não monta (o JS montaria qualquer coisa).
    assert_eq!(build_request(&json!({ "channel": "off", "secret": "x" }), "a", "b"), None);
}

struct Amb {
    settings: Option<Value>,
    permit: Value,
    now: Option<f64>,
    log: Vec<Value>,
}

impl Ambiente for Amb {
    fn ajustes(&mut self) -> Option<Value> {
        self.settings.clone()
    }
    fn permitido(&mut self, _tipo: Option<&str>, conta: Option<&Value>) -> Result<bool, ()> {
        let key = match conta {
            None => "undefined".to_owned(),
            Some(Value::Number(n)) => num_to_string(n.as_f64().unwrap()),
            Some(Value::String(s)) => s.clone(),
            Some(other) => other.to_string(),
        };
        match self.permit.get(&key) {
            Some(Value::String(s)) if s == "throw" => Err(()),
            Some(Value::Bool(false)) => Ok(false),
            _ => Ok(true),
        }
    }
    fn agora(&mut self) -> Option<f64> {
        self.now
    }
    fn mudou(&mut self) {
        self.log.push(json!(["changed"]));
    }
    fn confirmar(&mut self, ficha: u64, ok: bool) {
        self.log.push(json!(["confirm", ficha, ok]));
    }
}

struct Driver {
    remote: RemoteAlerts,
    amb: Amb,
    in_flight: Vec<u64>,
    direct: HashSet<u64>,
    done: Vec<Value>,
}

impl Driver {
    fn handle(&mut self, passo: Passo) {
        match passo {
            Passo::Enviar(d) => self.fetch(d),
            Passo::Esperar(ms) => self.amb.log.push(json!(["wait", ms])),
            Passo::Parado | Passo::Ocupado => {}
        }
    }
    fn fetch(&mut self, d: Despacho) {
        self.amb.log.push(json!(["fetch", d.pedido.url, d.pedido.method, d.pedido.body]));
        self.in_flight.push(d.ficha);
    }
    fn conclude(&mut self, ficha: u64, r: Resposta) {
        let (res, passo) = self.remote.concluir(&mut self.amb, ficha, r).expect("ficha em envio");
        if self.direct.remove(&ficha) {
            self.done.push(json!(["done", res.ok, res.text]));
        }
        self.handle(passo);
    }
    fn direct(&mut self, d: Result<Despacho, Resultado>) {
        match d {
            Ok(d) => {
                self.direct.insert(d.ficha);
                self.fetch(d);
            }
            Err(r) => self.done.push(json!(["done", r.ok, r.text])),
        }
    }
    fn pause(&mut self) {
        let fichas = self.remote.pausar(&mut self.amb);
        for f in fichas {
            self.in_flight.retain(|x| *x != f);
            self.conclude(f, Resposta::Abortado);
        }
    }
}

fn aviso(a: &Value) -> Aviso {
    Aviso {
        tipo: a.get("type").and_then(Value::as_str).map(str::to_owned),
        titulo: a.get("title").and_then(Value::as_str).map(str::to_owned),
        texto: a.get("text").and_then(Value::as_str).map(str::to_owned),
        conta: a.get("account").cloned(),
        confirmar: a.get("confirmar").and_then(Value::as_u64),
    }
}

#[test]
fn fila_igual_ao_original() {
    let f = fixture();
    let scripts = f["queue"].as_array().unwrap();
    assert!(scripts.len() >= 25);
    for case in scripts {
        let mut d = Driver {
            remote: RemoteAlerts::new(),
            amb: Amb { settings: Some(Value::Null), permit: json!({}), now: Some(1000.0), log: Vec::new() },
            in_flight: Vec::new(),
            direct: HashSet::new(),
            done: Vec::new(),
        };
        for step in case["script"].as_array().unwrap() {
            match step["op"].as_str().unwrap() {
                "settings" => d.amb.settings = Some(step["value"].clone()),
                "settingsThrow" => d.amb.settings = None,
                "permit" => d.amb.permit = step["value"].clone(),
                "now" => d.amb.now = step["value"].as_f64(),
                "nowThrow" => d.amb.now = None,
                "forward" => {
                    let entrou = d.remote.encaminhar(&mut d.amb, aviso(&step["aviso"]));
                    if entrou {
                        let passo = d.remote.despachar(&mut d.amb);
                        d.handle(passo);
                    }
                    d.amb.log.push(json!(["ret", entrou]));
                }
                "settle" => {
                    let ficha = d.in_flight.remove(0);
                    let r = match &step["result"] {
                        Value::String(s) if s == "abort" => Resposta::Abortado,
                        Value::String(s) if s == "neterr" => Resposta::SemConexao,
                        n => Resposta::Http(n.as_u64().unwrap() as u16),
                    };
                    d.conclude(ficha, r);
                }
                "gap" => {
                    let passo = d.remote.fim_do_intervalo(&mut d.amb);
                    d.handle(passo);
                }
                "pause" => d.pause(),
                "discard" => d.remote.descartar_revogados(&mut d.amb),
                "summary" => {
                    let r = d.remote.resumo(&mut d.amb, step["body"].as_str().unwrap());
                    d.direct(r);
                }
                "test" => {
                    let r = d.remote.teste(&mut d.amb);
                    d.direct(r);
                }
                "configured" => {
                    let v = d.remote.configured(&mut d.amb);
                    d.amb.log.push(json!(["ret", v]));
                }
                op => panic!("passo {op}"),
            }
            let st = d.remote.status();
            d.amb.log.push(json!(["status", st.at, st.ok, st.text]));
        }
        d.pause();
        let want: Vec<Value> = case["log"].as_array().unwrap().iter().filter(|e| e[0] != "done").cloned().collect();
        let want_done: Vec<Value> = case["log"].as_array().unwrap().iter().filter(|e| e[0] == "done").cloned().collect();
        let got = Value::Array(d.amb.log.clone());
        // `configured()` com preferências que lançam: o JS lança, o Rust diz que não está pronto.
        let want = Value::Array(want.into_iter().map(|e| if e == json!(["ret", "throw"]) { json!(["ret", false]) } else { e }).collect());
        assert!(same(&got, &want), "roteiro {}\nRust {got}\nJS   {want}", case["script"]);
        assert!(same(&Value::Array(d.done), &Value::Array(want_done)), "conclusões de {}", case["script"]);
    }
}

#[test]
fn chat_do_telegram() {
    let f = fixture();
    let cases = f["discovery"].as_array().unwrap();
    assert!(cases.len() > 40);
    for c in cases {
        let mut amb = Amb { settings: Some(c["settings"].clone()), permit: json!({}), now: Some(0.0), log: Vec::new() };
        let mut remote = RemoteAlerts::new();
        let r = &c["response"];
        let got = remote.descobrir_chat(&mut amb).and_then(|d| {
            assert_eq!(d.pedido.method, "GET");
            assert!(d.pedido.url.starts_with("https://api.telegram.org/bot") && d.pedido.url.ends_with("/getUpdates?limit=100&timeout=0"));
            let resposta = match r.get("kind").and_then(Value::as_str) {
                Some("abort") => RespostaLeitura::Abortado,
                Some("neterr") => RespostaLeitura::SemConexao,
                _ => RespostaLeitura::Http { status: r["status"].as_u64().unwrap() as u16, corpo: base64(r["body"].as_str().unwrap()) },
            };
            remote.chat_descoberto(d.ficha, resposta)
        });
        let want = &c["result"];
        match (&got, want.get("ok")) {
            (Ok(chat), Some(ok)) => {
                assert_eq!(chat.id, units(&ok["id"]), "{c}");
                assert_eq!(chat.name, units(&ok["name"]), "{c}");
            }
            (Err(e), None) if want["syntax"] == true => assert_eq!(e, ERRO_ILEGIVEL, "{c}"),
            (Err(e), None) => assert_eq!(e, want["error"].as_str().unwrap(), "{c}"),
            _ => panic!("divergiu: Rust {got:?}, JS {want} em {c}"),
        }
    }
}
