mod comum;

use comum::{hex, same};
use remoto::cripto::CriptoReal;
use remoto::mobile_auth::*;
use serde_json::{json, Value};
use std::cell::RefCell;
use std::collections::VecDeque;
use std::rc::Rc;

fn fixture() -> Value {
    serde_json::from_str(include_str!("fixtures/mobile_auth.json")).unwrap()
}

fn hexs(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

#[derive(Default)]
struct Clock {
    wall: f64,
    mono: f64,
    now_throw: bool,
    mono_throw: bool,
}

struct Relogio_(Rc<RefCell<Clock>>);

impl Relogio for Relogio_ {
    fn agora(&mut self) -> Result<f64, ()> {
        let c = self.0.borrow();
        if c.now_throw { Err(()) } else { Ok(c.wall) }
    }
    fn monotonico(&mut self) -> Result<f64, ()> {
        let c = self.0.borrow();
        if c.mono_throw { Err(()) } else { Ok(c.mono) }
    }
}

/// Repete as chamadas reais de `node:crypto` gravadas pelo gerador. Chamada que o JS não fez: pânico.
/// Com `real`, quem decide chave, hash e assinatura é a `CriptoReal` (RustCrypto), e cada resultado
/// tem de ser igual ao gravado do Node; só os sorteios continuam vindo da gravação.
struct Gravada {
    real: bool,
    pubs: Value,
    hashes: Value,
    verifies: Value,
    rints: VecDeque<Value>,
    bytes: VecDeque<Value>,
}

impl Cripto for Gravada {
    type Chave = (String, Option<p256::ecdsa::VerifyingKey>);
    fn chave_p256(&mut self, der: &[u8]) -> Option<Self::Chave> {
        let id = hexs(der);
        let info = self.pubs.get(&id).unwrap_or_else(|| panic!("createPublicKey que o JS não fez: {id}"));
        let node = info["ok"] == true && info["type"] == "ec" && info["curve"] == "prime256v1";
        if !self.real {
            return node.then_some((id, None));
        }
        let real = CriptoReal.chave_p256(der);
        assert_eq!(real.is_some(), node, "chave {id}");
        real.map(|k| (id, Some(k)))
    }
    fn sha256(&mut self, dados: &[u8]) -> [u8; 32] {
        let h: [u8; 32] = hex(self.hashes[hexs(dados)].as_str().expect("sha256 gravado")).try_into().unwrap();
        if !self.real {
            return h;
        }
        let real = CriptoReal.sha256(dados);
        assert_eq!(real, h);
        real
    }
    fn verificar(&mut self, chave: &Self::Chave, mensagem: &[u8], assinatura: &[u8]) -> Result<bool, ()> {
        let id = format!("{}|{}|{}", chave.0, hexs(mensagem), hexs(assinatura));
        let node = match self.verifies.get(&id).unwrap_or_else(|| panic!("crypto.verify que o JS não fez: {id}")) {
            Value::Bool(b) => Ok(*b),
            _ => Err(()),
        };
        let Some(k) = &chave.1 else { return node };
        let real = CriptoReal.verificar(k, mensagem, assinatura);
        assert_eq!(real, node, "verify {id}");
        real
    }
    fn inteiro_aleatorio(&mut self, limite: u32) -> u64 {
        let r = self.rints.pop_front().expect("randomInt a mais");
        assert_eq!(r[0].as_u64(), Some(limite as u64));
        r[1].as_u64().unwrap()
    }
    fn bytes_aleatorios(&mut self, n: usize) -> Vec<u8> {
        let r = self.bytes.pop_front().expect("randomBytes a mais");
        assert_eq!(r[0].as_u64(), Some(n as u64));
        hex(r[1].as_str().unwrap())
    }
}

struct Audit(Rc<RefCell<Vec<Value>>>);

impl Auditoria for Audit {
    fn registrar(&mut self, evento: &str, id: Option<&str>) {
        self.0.borrow_mut().push(match id {
            Some(id) => json!(["audit", evento, id]),
            None => json!(["audit", evento]),
        });
    }
    fn aparelho_perdido(&mut self, id: &str) {
        self.0.borrow_mut().push(json!(["lost", id]));
    }
}

fn corpo(v: &Value) -> Corpo {
    let pairs: Vec<(String, String)> = v.as_object().unwrap().iter().map(|(k, v)| (k.clone(), v.as_str().unwrap().to_owned())).collect();
    let refs: Vec<(&str, &str)> = pairs.iter().map(|(k, v)| (k.as_str(), v.as_str())).collect();
    Corpo::de(&refs)
}

fn resposta(r: Resposta) -> Value {
    match r {
        Resposta::Negado(s) => json!({ "status": s, "body": { "error": "denied" } }),
        Resposta::Pareando { device_id } => json!({ "status": 202, "body": { "deviceId": device_id } }),
        Resposta::Desafio { nonce, expires_in } => json!({ "status": 200, "body": { "nonce": nonce, "expiresIn": expires_in } }),
    }
}

/// O JS lança onde o servidor responde 400.
fn thrown_as_400(v: &Value) -> Value {
    if v == "throw" {
        json!({ "status": 400, "body": { "error": "denied" } })
    } else {
        v.clone()
    }
}

#[test]
fn roteiros_iguais_ao_original() {
    let f = fixture();
    let scenarios = f["scenarios"].as_array().unwrap();
    assert!(scenarios.len() >= 20);
    for sc in scenarios {
        let (got, want) = rodar(&f, sc, false);
        assert!(same(&got, &want), "roteiro {}\nRust {got}\nJS   {want}", sc["script"]);
    }
}

/// Os mesmos roteiros com a cripto de produção (`CriptoReal`) decidindo chaves, hashes e assinaturas.
#[test]
fn roteiros_iguais_com_cripto_real() {
    let f = fixture();
    let scenarios = f["scenarios"].as_array().unwrap();
    assert_eq!(scenarios.len(), 23);
    for sc in scenarios {
        let (got, want) = rodar(&f, sc, true);
        assert!(same(&got, &want), "roteiro {}\nRust {got}\nJS   {want}", sc["script"]);
    }
    // A gravação do Node tem verificações aceitas e recusadas; todas passaram pela `CriptoReal`.
    let v = f["verifyTable"].as_object().unwrap();
    assert!(v.values().any(|x| x == true) && v.values().any(|x| x == false));
}

/// O sorteio pode repetir o nonce de um desafio ainda ativo (o contrato de `Cripto` não garante
/// unicidade). No JS o `Map.set` troca a entrada pela mesma chave: sobra uma só, cabe mais um
/// desafio, e a mesma verificação só passa uma vez.
#[test]
fn nonce_repetido_consumido_uma_vez() {
    let f = fixture();
    let sc = f["scenarios"].as_array().unwrap().iter().find(|s| s["nome"] == "nonce-repetido").expect("roteiro do nonce repetido");
    let sorteios: Vec<&Value> = sc["bytes"].as_array().unwrap().iter().filter(|b| b[0] == 32).collect();
    assert_eq!(sorteios[0], sorteios[1], "o gerador tem de repetir o nonce");
    let (got, want) = rodar(&f, sc, false);
    assert!(same(&got, &want), "Rust {got}\nJS   {want}");
    let (real, _) = rodar(&f, sc, true);
    assert!(same(&real, &want), "cripto real: Rust {real}\nJS   {want}");
    let passos: Vec<(String, Value)> = got
        .as_array()
        .unwrap()
        .iter()
        .filter(|e| e[0] == "step" && (e[1] == "challenge" || e[1] == "verify"))
        .map(|e| (e[1].as_str().unwrap().to_owned(), e[3]["status"].clone()))
        .collect();
    let st = |i: usize| passos[i].1.as_u64().unwrap();
    let verificacoes: Vec<&Value> = got.as_array().unwrap().iter().filter(|e| e[0] == "step" && e[1] == "verify").collect();
    // As duas primeiras verificações são idênticas (mesmo aparelho, nonce e assinatura).
    assert_eq!(verificacoes[0][2], verificacoes[1][2]);
    assert_eq!(passos.iter().map(|p| p.0.as_str()).collect::<Vec<_>>(), ["challenge", "challenge", "challenge", "verify", "verify", "challenge", "verify", "verify"]);
    assert_eq!((st(3), st(4)), (200, 401), "só a 1ª verificação do nonce repetido passa");
    // O terceiro desafio coube (havia uma entrada só) e vale; o quarto também.
    assert_eq!((st(6), st(7)), (200, 200));
}

/// Roda um roteiro gravado e devolve (registro do Rust, registro esperado do JS).
fn rodar(f: &Value, sc: &Value, real: bool) -> (Value, Value) {
    let origin = f["origin"].as_str().unwrap();
    {
        let clock = Rc::new(RefCell::new(Clock { wall: 1_000_000.0, mono: 500.0, ..Default::default() }));
        let log = Rc::new(RefCell::new(Vec::new()));
        let cripto = Gravada {
            real,
            pubs: f["pubTable"].clone(),
            hashes: f["hashTable"].clone(),
            verifies: f["verifyTable"].clone(),
            rints: sc["rints"].as_array().unwrap().iter().cloned().collect(),
            bytes: sc["bytes"].as_array().unwrap().iter().cloned().collect(),
        };
        let mut auth = MobileAuth::new(origin, Relogio_(clock.clone()), cripto, Audit(log.clone())).expect("origem do roteiro");
        let mut grants: Vec<Concessao> = Vec::new();
        let steps: Vec<&Value> = sc["log"].as_array().unwrap().iter().filter(|e| e[0] == "step").collect();
        let script = sc["script"].as_array().unwrap();
        assert_eq!(steps.len(), script.len());
        let mut expected_log = Vec::new();
        for e in sc["log"].as_array().unwrap() {
            expected_log.push(if e[0] == "step" { json!(["step", e[1], e[2], thrown_as_400(&e[3])]) } else { e.clone() });
        }
        for (step, rec) in script.iter().zip(steps) {
            let body = &rec[2];
            let from = step.get("from").and_then(Value::as_str).unwrap_or(origin);
            let result = match step["op"].as_str().unwrap() {
                "clock" => {
                    let mut c = clock.borrow_mut();
                    c.wall = step.get("wall").and_then(Value::as_f64).unwrap_or(c.wall);
                    c.mono = step.get("mono").and_then(Value::as_f64).unwrap_or(c.mono);
                    Value::Null
                }
                "advance" => {
                    let mut c = clock.borrow_mut();
                    c.wall += step.get("wall").and_then(Value::as_f64).unwrap_or(0.0);
                    c.mono += step.get("mono").and_then(Value::as_f64).unwrap_or(0.0);
                    Value::Null
                }
                "nowThrow" => {
                    clock.borrow_mut().now_throw = true;
                    Value::Null
                }
                "monoThrow" => {
                    clock.borrow_mut().mono_throw = true;
                    Value::Null
                }
                "rint" | "bytes" => Value::Null,
                "open" => auth.open_pair().map(|c| json!({ "code": c.code, "expiresIn": c.expires_in })).unwrap_or(Value::Null),
                "pair" => resposta(auth.pair(from, &corpo(body))),
                "local" => match auth.local_pair() {
                    None => Value::Null,
                    Some(ParLocal::Codigo { code, expires_in }) => json!({ "code": code, "expiresIn": expires_in }),
                    Some(ParLocal::Aparelho { id, fingerprint, expires_in }) => json!({ "id": id, "fingerprint": fingerprint, "expiresIn": expires_in }),
                },
                "approval" => auth.approval().map(|(id, fp)| json!({ "deviceId": id, "fingerprint": fp })).unwrap_or(Value::Null),
                "decide" => {
                    if step.get("id").is_none() {
                        auth.approval();
                    }
                    Value::Bool(auth.decide(body["id"].as_str().unwrap(), body["approve"] == true))
                }
                "challenge" => resposta(auth.challenge(from, &corpo(body))),
                "verify" => match auth.verify(from, &corpo(body)) {
                    Ok(c) => {
                        let v = json!({ "status": 200, "locked": c.locked, "op": c.op });
                        grants.push(c);
                        v
                    }
                    Err(s) => json!({ "status": s, "body": { "error": "denied" } }),
                },
                "current" => {
                    let i = step.get("grant").and_then(Value::as_u64).map(|i| i as usize).unwrap_or(grants.len() - 1);
                    let g = grants[i].clone();
                    Value::Bool(auth.atual(&g))
                }
                "list" => Value::Array(
                    auth.list()
                        .into_iter()
                        .map(|d| {
                            json!({ "deviceId": d.device_id, "fingerprint": d.fingerprint, "scopes": d.scopes,
                                "issuedAt": d.issued_at, "lastUsedAt": d.last_used_at, "expiresAt": d.expires_at })
                        })
                        .collect(),
                ),
                "lock" => {
                    auth.set_locked(step["value"] == true);
                    Value::Null
                }
                "disable" => {
                    auth.disable();
                    Value::Null
                }
                "password" => {
                    auth.password_changed();
                    Value::Null
                }
                "revoke" => Value::Bool(auth.revoke(body["id"].as_str().unwrap())),
                "revokeAll" => {
                    auth.revoke_all();
                    Value::Null
                }
                "invalidate" => {
                    auth.invalidate_pending();
                    Value::Null
                }
                op => panic!("passo {op}"),
            };
            log.borrow_mut().push(json!(["step", step["op"], body, result]));
        }
        let got = Value::Array(log.borrow().clone());
        let want = Value::Array(expected_log);
        assert!(auth.cripto().rints.is_empty() && auth.cripto().bytes.is_empty(), "sorteios a menos no Rust");
        (got, want)
    }
}

#[test]
fn origem_nunca_aceita_o_que_o_js_recusa() {
    let f = fixture();
    let mut aceitas = Vec::new();
    for c in f["originCases"].as_array().unwrap() {
        let o = c["origin"].as_str().unwrap();
        let rust = MobileAuth::new(o, Relogio_(Rc::default()), SemCripto, ()).is_ok();
        assert!(!rust || c["ok"] == true, "o Rust aceitou a origem que o JS recusa: {o}");
        if rust {
            aceitas.push(o);
        }
    }
    for o in ["https://pc.tail1234.ts.net", "https://pc.tail1234.ts.net:8443", "https://192.168.0.5:8443", "https://pc.tail1234.ts.net:65535"] {
        assert!(aceitas.contains(&o), "{o}");
    }
}

/// Cripto que nunca é usada: só para o teste da origem.
struct SemCripto;

impl Cripto for SemCripto {
    type Chave = ();
    fn chave_p256(&mut self, _: &[u8]) -> Option<()> {
        unreachable!()
    }
    fn sha256(&mut self, _: &[u8]) -> [u8; 32] {
        unreachable!()
    }
    fn verificar(&mut self, _: &(), _: &[u8], _: &[u8]) -> Result<bool, ()> {
        unreachable!()
    }
    fn inteiro_aleatorio(&mut self, _: u32) -> u64 {
        unreachable!()
    }
    fn bytes_aleatorios(&mut self, _: usize) -> Vec<u8> {
        unreachable!()
    }
}

#[test]
fn corpo_lido_como_o_servidor() {
    let f = fixture();
    let cases = f["parsed"].as_array().unwrap();
    assert!(cases.len() >= 40);
    for c in cases {
        let got = ler_corpo(&hex(c["hex"].as_str().unwrap()));
        match (&got, &c["body"]) {
            (None, Value::Null) => {}
            (Some(corpo), Value::Array(pairs)) => {
                let want: Vec<(Vec<u16>, Vec<u16>)> = pairs
                    .iter()
                    .map(|p| {
                        let u = |v: &Value| v.as_array().unwrap().iter().map(|x| x.as_u64().unwrap() as u16).collect::<Vec<u16>>();
                        (u(&p[0]), u(&p[1]))
                    })
                    .collect();
                let mut want_sorted = want.clone();
                want_sorted.sort();
                let mut have = corpo_pairs(corpo);
                have.sort();
                assert_eq!(have, want_sorted, "{c}");
            }
            _ => panic!("divergiu em {c}: Rust {got:?}"),
        }
    }
}

fn corpo_pairs(c: &Corpo) -> Vec<(Vec<u16>, Vec<u16>)> {
    c.campos().to_vec()
}
