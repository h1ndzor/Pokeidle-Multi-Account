//! Paridade com `src/hunt-v2.js` (com executor e leitor juntos) e a recusa sem consentimento.
mod comum;
use comum::*;
use jogo::hunt_v2::*;
use serde_json::{json, Value};

fn f() -> Value {
    fixture(include_str!("fixtures/hunt_v2.json"))
}

#[test]
fn roteiros_e_sorteios_iguais_ao_js() {
    let f = f();
    let total = repetir(&f["roteiros"], criar, passo, colher) + repetir(&f["sorteados"], criar, passo, colher);
    assert!(total > 5000, "{total}");
}

#[test]
fn comando_carregar_e_padroes_iguais_ao_js() {
    let f = f();
    assert!(igual(&padroes(), &f["padroes"]));
    for c in f["comandos"].as_array().unwrap() {
        assert_eq!(c["ok"], comando(&c["v"]), "{}", c["v"]);
    }
    for c in f["cargas"].as_array().unwrap() {
        let r = Value::Array(carregar(&c["v"]));
        assert!(igual(&r, &c["linhas"]), "{}\nrust {r}\njs   {}", c["v"], c["linhas"]);
    }
}

/// Diferença proposital: no JS o motor aceita "trocar" de quem chamar; só o main.js pergunta.
#[test]
fn trocar_sem_consentimento_da_propria_conta_e_recusado() {
    let mut a = criar(&json!({ "contas": [{}, {}], "motor": true }));
    let mut trocar = padroes();
    trocar["sugerirHunt"] = true.into();
    let sugerir = trocar.clone();
    trocar["modo"] = "trocar".into();
    let da_outra = Some(Consentimento::confirmado_na_caixa(1));
    for prova in [None, da_outra] {
        assert!(a.motor.configurar(&mut a.m, 0, &trocar, prova).is_err());
        assert_eq!(a.motor.preferencia(0).unwrap()["modo"], "sugerir");
        assert_eq!(a.motor.preferencia(0).unwrap()["sugerirHunt"], false);
        assert!(a.m.log.is_empty(), "nada pode ser gravado");
    }
    assert!(a.motor.configurar(&mut a.m, 0, &sugerir, None).is_ok(), "sugerir não troca de hunt");
    assert!(a.motor.configurar(&mut a.m, 0, &trocar, Some(Consentimento::confirmado_na_caixa(0))).is_ok());
    // O que foi gravado volta sem consentimento depois de reabrir.
    assert_eq!(a.m.log.last().unwrap()[1][0]["pref"]["modo"], "trocar");
    assert_eq!(carregar(&a.m.log.last().unwrap()[1])[0]["pref"]["modo"], "sugerir");
    assert!(a.motor.configurar(&mut a.m, 9, &sugerir, None).is_err());
}
