//! Porta de `src/mobile-policy.js`. As regras já existem em `regras::mobile_rules` (usadas pelo
//! `command-guard`); aqui só se conferem as duas contra o original e se dá a forma que o
//! controlador usa. Uma regra só: nada é repetido.
use serde_json::Value;

/// `validOrigin(value)`: só origem canônica `https://<pc>.<rede>.ts.net[:porta]`, sem normalizar nada.
pub fn valid_origin(origem: &str) -> bool {
    regras::mobile_rules::valid_origin(&Value::from(origem))
}

/// `validCommand(name, value)`. `None` é `undefined`.
pub fn valid_command(nome: &str, valor: Option<&Value>) -> bool {
    regras::mobile_rules::valid_command(nome, valor)
}

/// `preferences(saved)`: a origem salva, se ainda vale; o acesso sempre começa desligado.
pub fn preferences(salvo: Option<&Value>) -> String {
    salvo.and_then(|s| s.get("origin")).and_then(Value::as_str).filter(|o| valid_origin(o)).unwrap_or("").to_string()
}
