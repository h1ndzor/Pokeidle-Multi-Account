use serde_json::{json, Value};
use suporte::mobile_serve::*;

struct Falso<'a> {
    caso: &'a Value,
    chamadas: Vec<Vec<String>>,
}

impl Consulta for Falso<'_> {
    fn rodar(&mut self, executavel: &str, argumentos: &[&str]) -> Result<Vec<u8>, FalhaConsulta> {
        self.chamadas.push(std::iter::once(executavel).chain(argumentos.iter().copied()).map(String::from).collect());
        let v = &self.caso[if argumentos[0] == "status" { "status" } else { "rotas" }];
        match v.as_str() {
            Some(t) => Ok(t.as_bytes().to_vec()),
            None if v["erro"] == "ENOENT" => Err(FalhaConsulta::NaoEncontrado),
            None => Err(FalhaConsulta::Outra),
        }
    }
}

#[test]
fn diagnostico_igual_ao_do_js_e_sem_dado_da_rede() {
    let f: Value = serde_json::from_str(include_str!("fixtures/mobile_serve.json")).unwrap();
    let mut com_comando = 0;
    for (n, c) in f["casos"].as_array().unwrap().iter().enumerate() {
        let mut falso = Falso { caso: c, chamadas: Vec::new() };
        let porta = c["porta"].as_u64().map(|p| p as u16);
        let d = check_serve(c["origem"].as_str().unwrap(), porta, &mut falso, c["win"] == true, 123.0);
        assert_eq!(d.json(), c["sai"], "caso {n}: {c}");
        assert_eq!(json!(falso.chamadas), c["chamadas"], "caso {n}");
        assert!(!d.json().to_string().to_lowercase().contains("secreto"), "caso {n}");
        com_comando += usize::from(d.command.is_some());
    }
    assert!(com_comando > 20, "{com_comando}");
}

/// Saída fixa para as duas consultas.
struct Bytes(Vec<u8>, Vec<u8>);
impl Consulta for Bytes {
    fn rodar(&mut self, _: &str, a: &[&str]) -> Result<Vec<u8>, FalhaConsulta> {
        Ok(if a[0] == "status" { self.0.clone() } else { self.1.clone() })
    }
}

#[test]
fn saida_grande_ou_que_nao_e_utf8_nao_libera_comando() {
    let bom = br#"{"BackendState":"Running","Self":{"DNSName":"pc.rede.ts.net","Online":true},"CurrentTailnet":{"MagicDNSEnabled":true},"CertDomains":["pc.rede.ts.net"]}"#.to_vec();
    let conferir = |rotas: Vec<u8>| check_serve("https://pc.rede.ts.net", Some(1), &mut Bytes(bom.clone(), rotas), true, 0.0);
    let mut limite = b"{}".to_vec();
    limite.resize(SAIDA_MAXIMA, b' ');
    assert!(conferir(limite.clone()).command.is_some());
    limite.push(b' ');
    let d = conferir(limite);
    assert!(d.command.is_none() && d.funnel.is_none() && d.conflict443.is_none());
    assert!(conferir(b"{\"TCP\":{\"\xff443\":{}}}".to_vec()).command.is_none());
    assert!(conferir(b"\xff".to_vec()).command.is_none());
}
