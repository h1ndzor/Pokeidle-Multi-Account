//! `CriptoReal` (RustCrypto) contra o `node:crypto` chamado como em `src/mobile-auth.js`
//! (vetores de `gerar-cripto.cjs`) e contra o `createMobileAuth` original de ponta a ponta.
mod comum;

use comum::hex;
use p256::ecdsa::signature::Signer;
use p256::ecdsa::{Signature, SigningKey, VerifyingKey};
use remoto::cripto::CriptoReal;
use remoto::mobile_auth::*;
use serde_json::{json, Value};
use std::collections::VecDeque;

fn fixture() -> Value {
    serde_json::from_str(include_str!("fixtures/cripto.json")).unwrap()
}

fn hexs(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

/// Chaves que o Node aceita e o Rust recusa. Nenhuma tem a forma que chega à cripto no
/// `parseKey` (91 bytes com o prefixo fixo e ponto `04 x y`), conferido abaixo.
const RECUSAS_A_MAIS: [&str; 5] = ["infinito", "hibrida", "bits-nao-usados", "byte-a-mais", "comprimento-nao-minimo"];
const PREFIXO_PARSE_KEY: &str = "3059301306072a8648ce3d020106082a8648ce3d03010703420004";

#[test]
fn chaves_lidas_como_o_node() {
    let f = fixture();
    let casos = f["chaves"].as_array().unwrap();
    assert!(casos.len() >= 30);
    let mut recusas = Vec::new();
    for c in casos {
        let nome = c["nome"].as_str().unwrap();
        let der = hex(c["der"].as_str().unwrap());
        let node = c["aceita"] == true;
        let rust = CriptoReal.chave_p256(&der);
        assert!(rust.is_none() || node, "o Rust aceitou a chave que o Node recusa: {nome}");
        match &rust {
            // Mesmo ponto que o Node leu (inclusive na forma comprimida, com a paridade certa).
            Some(k) => assert_eq!(hexs(k.to_sec1_point(false).as_bytes()), c["node"]["ponto"].as_str().unwrap(), "{nome}"),
            None if node => {
                recusas.push(nome);
                let forma_do_parse_key = der.len() == 91 && c["der"].as_str().unwrap().starts_with(PREFIXO_PARSE_KEY);
                assert!(!forma_do_parse_key, "recusa a mais numa chave que chega à cripto: {nome}");
            }
            None => {}
        }
    }
    assert_eq!(recusas, RECUSAS_A_MAIS, "lista de recusas a mais mudou (atualizar o README)");
    // Os casos que importam estão na fixture e deram o que se espera.
    let aceita = |n: &str| casos.iter().find(|c| c["nome"] == n).map(|c| CriptoReal.chave_p256(&hex(c["der"].as_str().unwrap())).is_some()).unwrap();
    for n in ["p256-0", "p256-5", "p256-y-negado", "p256-comprimida", "p256-comprimida-outra-paridade"] {
        assert!(aceita(n), "{n}");
    }
    for n in ["fora-da-curva-01", "x-igual-p", "y-igual-p", "zero-zero", "secp256k1", "p384", "ed25519", "x25519", "rsa", "oid-secp256k1-ponto-p256", "cortada"] {
        assert!(!aceita(n), "{n}");
    }
}

#[test]
fn sha256_igual_ao_node() {
    let f = fixture();
    let casos = f["hashes"].as_array().unwrap();
    assert!(casos.len() >= 15);
    for c in casos {
        let got = CriptoReal.sha256(&hex(c["entrada"].as_str().unwrap()));
        assert_eq!(hexs(&got), c["sha256"].as_str().unwrap(), "{c}");
    }
}

fn chave(f: &Value, i: u64) -> VerifyingKey {
    let c = f["chaves"].as_array().unwrap().iter().find(|c| c["nome"] == format!("p256-{i}")).unwrap();
    CriptoReal.chave_p256(&hex(c["der"].as_str().unwrap())).unwrap()
}

#[test]
fn assinaturas_verificadas_como_o_node() {
    let f = fixture();
    let casos = f["assinaturas"].as_array().unwrap();
    assert!(casos.len() >= 100);
    let (mut validas, mut s_alto) = (0, 0);
    for c in casos {
        let k = chave(&f, c["chave"].as_u64().unwrap());
        let got = CriptoReal.verificar(&k, &hex(c["mensagem"].as_str().unwrap()), &hex(c["assinatura"].as_str().unwrap()));
        // O Node nunca lançou nestes casos: o Rust também não pode dar `Err`.
        assert_eq!(got, Ok(c["node"] == true), "{}", c["nome"]);
        validas += (c["node"] == true) as u32;
        s_alto += (c["nome"].as_str().unwrap().starts_with("s-alto") && c["node"] == true) as u32;
    }
    assert!(validas >= 50, "{validas}");
    // O OpenSSL aceita `s` alto; o Rust não pode recusar (o celular legítimo não normaliza).
    assert_eq!(s_alto, 28);
    for n in ["r-zero", "s-zero", "r-igual-n", "s-igual-n", "tudo-ff", "curta-63", "longa-65", "vazia", "der", "assinatura-sha384"] {
        assert!(casos.iter().any(|c| c["nome"] == n && c["node"] == false), "{n}");
    }
}

/// Cripto real com os sorteios gravados do JS (o sorteio é a única parte que precisa repetir).
struct SorteioGravado {
    real: CriptoReal,
    rints: VecDeque<Value>,
    bytes: VecDeque<Value>,
}

impl Cripto for SorteioGravado {
    type Chave = VerifyingKey;
    fn chave_p256(&mut self, der: &[u8]) -> Option<VerifyingKey> {
        self.real.chave_p256(der)
    }
    fn sha256(&mut self, dados: &[u8]) -> [u8; 32] {
        self.real.sha256(dados)
    }
    fn verificar(&mut self, chave: &VerifyingKey, mensagem: &[u8], assinatura: &[u8]) -> Result<bool, ()> {
        self.real.verificar(chave, mensagem, assinatura)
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

struct Parado;

impl Relogio for Parado {
    fn agora(&mut self) -> Result<f64, ()> {
        Ok(1_000_000.0)
    }
    fn monotonico(&mut self) -> Result<f64, ()> {
        Ok(500.0)
    }
}

fn resposta(r: &Resposta) -> Value {
    match r {
        Resposta::Negado(s) => json!({ "status": s, "body": { "error": "denied" } }),
        Resposta::Pareando { device_id } => json!({ "status": 202, "body": { "deviceId": device_id } }),
        Resposta::Desafio { nonce, expires_in } => json!({ "status": 200, "body": { "nonce": nonce, "expiresIn": expires_in } }),
    }
}

#[test]
fn ponta_a_ponta_igual_ao_original() {
    let f = fixture();
    let origin = f["origin"].as_str().unwrap();
    let casos = f["pontaAPonta"].as_array().unwrap();
    assert!(casos.len() >= 30);
    let (mut aprovados, mut recusados) = (0, 0);
    for c in casos {
        let nome = c["nome"].as_str().unwrap();
        let cripto = SorteioGravado {
            real: CriptoReal,
            rints: c["rints"].as_array().unwrap().iter().cloned().collect(),
            bytes: c["bytes"].as_array().unwrap().iter().cloned().collect(),
        };
        let mut auth = MobileAuth::new(origin, Parado, cripto, ()).unwrap();
        let code = auth.open_pair().unwrap().code;
        let pk = c["publicKey"].as_str().unwrap();
        let par = auth.pair(origin, &Corpo::de(&[("code", &code), ("publicKey", pk)]));
        assert_eq!(resposta(&par), c["pair"], "{nome}: par");
        if let Resposta::Pareando { device_id } = par {
            let (id, fp) = auth.approval().unwrap();
            assert_eq!(json!({ "deviceId": id, "fingerprint": fp }), c["approval"], "{nome}: impressão digital");
            assert_eq!(Value::Bool(auth.decide(&device_id, true)), c["decide"], "{nome}");
            let p = &c["prova"];
            let op = p["op"].as_str().unwrap();
            let ch = auth.challenge(origin, &Corpo::de(&[("deviceId", &device_id), ("op", op)]));
            assert_eq!(resposta(&ch), json!({ "status": 200, "body": { "nonce": p["nonce"], "expiresIn": 30 } }), "{nome}: desafio");
            let corpo = Corpo::de(&[("deviceId", &device_id), ("nonce", p["nonce"].as_str().unwrap()), ("signature", p["signature"].as_str().unwrap())]);
            let got = match auth.verify(origin, &corpo) {
                Ok(g) => json!({ "status": 200, "locked": g.locked, "op": g.op }),
                Err(s) => json!({ "status": s, "body": { "error": "denied" } }),
            };
            assert_eq!(got, c["verify"], "{nome}: prova");
            if got["status"] == 200 { aprovados += 1 } else { recusados += 1 }
        } else {
            assert!(c.get("approval").is_none(), "{nome}");
        }
        assert!(auth.cripto().rints.is_empty() && auth.cripto().bytes.is_empty(), "{nome}: sorteios a menos no Rust");
    }
    assert!(aprovados >= 10 && recusados >= 10, "{aprovados} {recusados}");
}

#[test]
fn producao_com_sorteio_do_sistema() {
    // Fluxo completo com `CriptoReal` sem nada gravado: código e nonce saem do sistema; o celular
    // de teste assina com uma chave inventada.
    let origin = "https://pc.tail1234.ts.net:8443";
    let celular = SigningKey::from_slice(&[0x01; 32]).unwrap();
    let spki = [hex(PREFIXO_PARSE_KEY), celular.verifying_key().to_sec1_point(false).as_bytes()[1..].to_vec()].concat();
    let mut auth = MobileAuth::new(origin, Parado, CriptoReal, ()).unwrap();
    let code = auth.open_pair().unwrap().code;
    assert!(code.len() == 8 && code.bytes().all(|b| b.is_ascii_digit()), "{code}");
    let Resposta::Pareando { device_id } = auth.pair(origin, &Corpo::de(&[("code", &code), ("publicKey", &base64url(&spki))])) else { panic!("par") };
    assert!(auth.decide(&device_id, true));
    let Resposta::Desafio { nonce, .. } = auth.challenge(origin, &Corpo::de(&[("deviceId", &device_id), ("op", "snapshot")])) else { panic!("desafio") };
    let msg = ["pokeidle-mobile-v1", origin, &device_id, "snapshot", &nonce].join("\n");
    let sig: Signature = celular.sign(msg.as_bytes());
    let corpo = Corpo::de(&[("deviceId", &device_id), ("nonce", &nonce), ("signature", &base64url(&sig.to_bytes()))]);
    assert_eq!(auth.verify(origin, &corpo).map(|g| g.op), Ok("snapshot".to_owned()));
    assert_eq!(auth.verify(origin, &corpo).map(|g| g.op), Err(401), "o nonce é consumido");
    // Assinatura de outra mensagem com o mesmo nonce novo não passa.
    let Resposta::Desafio { nonce, .. } = auth.challenge(origin, &Corpo::de(&[("deviceId", &device_id), ("op", "snapshot")])) else { panic!("desafio") };
    let sig: Signature = celular.sign(b"outra coisa");
    let corpo = Corpo::de(&[("deviceId", &device_id), ("nonce", &nonce), ("signature", &base64url(&sig.to_bytes()))]);
    assert_eq!(auth.verify(origin, &corpo).map(|g| g.op), Err(401));
}

#[test]
fn sorteios_dentro_da_faixa() {
    let mut c = CriptoReal;
    assert!((0..200).all(|_| c.inteiro_aleatorio(1) == 0));
    let dois: Vec<u64> = (0..200).map(|_| c.inteiro_aleatorio(2)).collect();
    assert!(dois.contains(&0) && dois.contains(&1) && dois.iter().all(|v| *v < 2));
    let mut sete = [false; 7];
    for _ in 0..2000 {
        sete[c.inteiro_aleatorio(7) as usize] = true;
    }
    assert!(sete.iter().all(|v| *v), "todos os valores de 0 a 6 aparecem");
    let grandes: Vec<u64> = (0..2000).map(|_| c.inteiro_aleatorio(100_000_000)).collect();
    assert!(grandes.iter().all(|v| *v < 100_000_000));
    assert!(grandes.iter().any(|v| *v >= 50_000_000) && grandes.iter().any(|v| *v < 50_000_000));
    for n in [0, 1, 16, 32] {
        assert_eq!(c.bytes_aleatorios(n).len(), n);
    }
    assert_ne!(c.bytes_aleatorios(32), c.bytes_aleatorios(32));
}

#[test]
#[should_panic(expected = "crypto.randomInt")]
fn sorteio_com_limite_zero_nao_devolve_nada() {
    CriptoReal.inteiro_aleatorio(0);
}
