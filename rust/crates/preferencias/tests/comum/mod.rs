#![allow(dead_code)]
use registro::js::Js;

pub fn fixture(texto: &str) -> Js {
    Js::parse(texto).expect("fixture válida")
}
pub fn campo<'a>(v: &'a Js, k: &str) -> &'a Js {
    v.get(k).unwrap_or_else(|| panic!("sem {k} em {}", v.stringify()))
}
pub fn lista<'a>(v: &'a Js, k: &str) -> &'a [Js] {
    campo(v, k).as_arr().unwrap_or_else(|| panic!("{k} não é lista"))
}
pub fn texto<'a>(v: &'a Js, k: &str) -> &'a str {
    campo(v, k).as_str().unwrap_or_else(|| panic!("{k} não é texto"))
}
pub fn num(v: &Js, k: &str) -> f64 {
    campo(v, k).as_num().unwrap_or_else(|| panic!("{k} não é número"))
}
pub fn booleano(v: &Js, k: &str) -> bool {
    campo(v, k).as_bool().unwrap_or_else(|| panic!("{k} não é booleano"))
}
/// `null` na fixture representa o relógio inválido (`NaN`).
pub fn relogio(v: &Js, k: &str) -> f64 {
    campo(v, k).as_num().unwrap_or(f64::NAN)
}
