#![allow(dead_code)]
use registro::js::Js;
use suporte::process_usage::Metrica;
use suporte::Log;

/// Chamadas ao registro, no formato `[nível, origem, texto]` das fixtures.
#[derive(Default)]
pub struct Anotado(pub Vec<Js>);

impl Anotado {
    fn anotar(&mut self, nivel: &str, origem: &str, texto: &str) {
        self.0.push(Js::Arr(vec![nivel.into(), origem.into(), texto.into()]));
    }
    pub fn tirar(&mut self) -> Js {
        Js::Arr(std::mem::take(&mut self.0))
    }
}

impl Log for Anotado {
    fn info(&mut self, origem: &str, texto: &str) {
        self.anotar("info", origem, texto);
    }
    fn warn(&mut self, origem: &str, texto: &str) {
        self.anotar("warn", origem, texto);
    }
}

pub fn casos<'a>(f: &'a Js, nome: &str) -> &'a [Js] {
    let c = f.get(nome).and_then(Js::as_arr).unwrap_or_else(|| panic!("fixture sem {nome}"));
    assert!(!c.is_empty(), "{nome} vazio");
    c
}

pub fn num(v: &Js, chave: &str) -> f64 {
    v.get(chave).and_then(Js::as_num).unwrap_or_else(|| panic!("falta o número {chave}"))
}

pub fn txt<'a>(v: &'a Js, chave: &str) -> &'a str {
    v.get(chave).and_then(Js::as_str).unwrap_or_else(|| panic!("falta o texto {chave}"))
}

pub fn metrica(m: &Js) -> Metrica {
    let dentro = |a: &str, b: &str| m.get(a).and_then(|v| v.get(b)).and_then(Js::as_num);
    Metrica { pid: num(m, "pid") as i64, criacao: num(m, "creationTime"), cpu: dentro("cpu", "percentCPUUsage").unwrap_or(0.0), memoria_kb: dentro("memory", "workingSetSize") }
}

pub fn opcional(v: Option<f64>) -> Js {
    v.map_or(Js::Null, Js::from)
}
