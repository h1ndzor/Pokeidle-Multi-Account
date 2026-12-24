//! Apoio aos testes de fixtures: leitura do JSON congelado e comparação com contexto.
#![allow(dead_code)]
use updates::js::{self, Js};

pub fn fixture(texto: &str) -> Js {
    Js::parse(texto).expect("fixture inválida")
}

pub fn lista<'a>(valor: &'a Js, chave: &str) -> &'a [Js] {
    match valor.get(chave) {
        Some(Js::Arr(a)) => a,
        _ => panic!("lista {chave} ausente"),
    }
}

pub fn itens(caso: &Js) -> &[Js] {
    match caso {
        Js::Arr(a) => a,
        _ => panic!("caso não é lista: {}", caso.stringify()),
    }
}

pub fn num(v: &Js) -> f64 {
    v.as_num().expect("não é número")
}

pub fn texto(v: &Js) -> String {
    js::texto(v)
}

pub fn campo<'a>(caso: &'a Js, chave: &str) -> Js {
    caso.get(chave).cloned().unwrap_or(Js::Null)
}

pub fn igual(tido: &Js, esperado: &Js, contexto: &str) {
    assert!(
        tido == esperado,
        "{contexto}: saiu {} e devia ser {}",
        tido.stringify(),
        esperado.stringify()
    );
}
