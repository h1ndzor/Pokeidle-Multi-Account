#![allow(dead_code)]
use dados::js::Js;

pub fn fixture(texto: &str) -> Js {
    Js::parse(texto).expect("fixture válida")
}

pub fn lista<'a>(v: &'a Js, chave: &str) -> &'a [Js] {
    itens(v.get(chave).unwrap_or_else(|| panic!("sem {chave}")))
}

pub fn itens(v: &Js) -> &[Js] {
    match v {
        Js::Arr(a) => a,
        _ => panic!("esperava lista: {v:?}"),
    }
}

pub fn campo<'a>(v: &'a Js, chave: &str) -> &'a Js {
    v.get(chave).unwrap_or_else(|| panic!("sem {chave} em {}", v.stringify()))
}

pub fn num(v: &Js) -> f64 {
    v.as_num().unwrap_or_else(|| panic!("esperava número: {v:?}"))
}

/// `null` na fixture representa o relógio inválido (`NaN`) passado ao original.
pub fn relogio(v: &Js) -> f64 {
    v.as_num().unwrap_or(f64::NAN)
}

pub fn texto(v: &Js) -> &str {
    v.as_str().unwrap_or_else(|| panic!("esperava texto: {v:?}"))
}

/// Compara byte a byte o `JSON.stringify` do resultado com o do original.
pub fn igual(obtido: &Js, esperado: &Js, contexto: &str) {
    assert_eq!(obtido.stringify(), esperado.stringify(), "{contexto}");
}
