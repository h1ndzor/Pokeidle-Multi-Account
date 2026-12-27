//! Diferencial aleatório (semente 20261225) dos módulos de decisão/gasto do util contra o
//! JS original, via fixture congelada.
use serde_json::Value;
use util::game_clock;
use util::hidden_economy::{apply, normalize, should_hide};
use util::performance_profiles::{active, apply as perfil_aplicar, describe, restore, snapshot, valid as perfil_valido};
use util::quiet_hours::{is_quiet, outing, silences, valid_options};
use util::schedule::{decision, inside, valid as agenda_valida};

/// Igualdade de JSON com números comparados como double.
fn same(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(x), Value::Number(y)) => x.as_f64() == y.as_f64(),
        (Value::Array(x), Value::Array(y)) => x.len() == y.len() && x.iter().zip(y).all(|(a, b)| same(a, b)),
        (Value::Object(x), Value::Object(y)) => x.len() == y.len() && x.iter().all(|(k, v)| y.get(k).is_some_and(|w| same(v, w))),
        _ => a == b,
    }
}

fn f() -> Value {
    serde_json::from_str(include_str!("fixtures/diferencial2_util.json")).unwrap()
}

#[test]
fn agenda_igual_ao_original() {
    let f = f();
    assert_eq!(f["seed"], 20261225);
    assert_eq!(f["jsFalhas"], 0, "o original lançou em algum caso");
    for (i, c) in f["agendaValid"].as_array().unwrap().iter().enumerate() {
        assert_eq!(agenda_valida(&c[0]), c[1].as_bool().unwrap(), "agenda_valid {i}: {c}");
    }
    for (i, c) in f["agendaInside"].as_array().unwrap().iter().enumerate() {
        let tido = inside(&c[0], c[1].as_u64().unwrap() as u32, c[2].as_u64().unwrap() as u32, c[3].as_u64().unwrap() as u32);
        assert_eq!(tido, c[4].as_bool().unwrap(), "inside {i}: {c}");
    }
    let mut acordar = 0;
    let mut acoes = std::collections::BTreeSet::new();
    for (i, c) in f["decisao"].as_array().unwrap().iter().enumerate() {
        let tido = decision(
            &c["pref"], &c["date"], &c["mono"], &c["until"],
            c["locked"].as_bool().unwrap(), c["manual"].as_bool().unwrap(),
            c["awake"].as_bool().unwrap(), c["busy"].as_bool().unwrap(),
        );
        if c["erro"] == "TypeError" {
            assert_eq!(tido.unwrap_err(), "TypeError", "decisao {i}: {c}");
        } else {
            let esperado = if c["saida"].is_null() { None } else { Some(c["saida"].clone()) };
            let tido = tido.expect(&format!("decisao {i} sem erro: {c}"));
            match (&tido, &esperado) {
                (None, None) => {}
                (Some(a), Some(b)) => assert!(same(a, b), "decisao {i}: {a} vs {b}"),
                _ => panic!("decisao {i}: {tido:?} vs {esperado:?}"),
            }
            if let Some(s) = &tido {
                acordar += 1;
                if let Some(a) = s.get("action").and_then(Value::as_str) {
                    acoes.insert(a.to_string());
                }
            }
        }
    }
    // wake (pref desligada), sleep (ligada fora da faixa) e defer (busy) têm de aparecer.
    assert!(acordar >= 10, "decisoes com efeito: {acordar}");
    for acao in ["wake", "sleep", "defer"] {
        assert!(acoes.contains(acao), "falta a ação {acao}: {acoes:?}");
    }
}

#[test]
fn silencio_igual_ao_original() {
    let f = f();
    for (i, c) in f["silencioValid"].as_array().unwrap().iter().enumerate() {
        assert_eq!(valid_options(&c[0]), c[1].as_bool().unwrap(), "silencio_valid {i}: {c}");
    }
    for (i, c) in f["silencioQuiet"].as_array().unwrap().iter().enumerate() {
        assert_eq!(is_quiet(&c["settings"], &c["date"]), c["saida"].as_bool().unwrap(), "is_quiet {i}: {c}");
    }
    for (i, c) in f["silencioSilences"].as_array().unwrap().iter().enumerate() {
        assert_eq!(silences(&c["settings"], &c["types"], &c["date"]), c["saida"].as_bool().unwrap(), "silences {i}: {c}");
    }
    for (i, c) in f["silencioOuting"].as_array().unwrap().iter().enumerate() {
        assert!(same(&outing(&c[0], &c[1], &c[2]), &c[3]), "outing {i}: {c}");
    }
}

#[test]
fn perfis_iguais_ao_original() {
    let f = f();
    for (i, c) in f["perfisValid"].as_array().unwrap().iter().enumerate() {
        assert_eq!(perfil_valido(&c[0]), c[1].as_bool().unwrap(), "perfil_valid {i}: {c}");
    }
    let mut ativos = 0;
    for (i, c) in f["perfisActive"].as_array().unwrap().iter().enumerate() {
        let tido = active(&c["config"]);
        if c["erro"] == "TypeError" {
            assert_eq!(tido.unwrap_err(), "TypeError", "perfil {i}: {c}");
        } else {
            let tido = tido.expect(&format!("perfil {i} sem erro: {c}"));
            let esperado = if c["saida"].is_null() { None } else { Some(c["saida"].as_str().unwrap().to_string()) };
            assert_eq!(tido, esperado, "perfil {i}: {c}");
            if tido.is_some() { ativos += 1; }
        }
    }
    assert!(ativos >= 20, "perfis ativos: {ativos}");
}

/// Erro esperado na fixture: TypeError por nome; Error de mensagem ("Perfil inválido").
fn erro_esperado(c: &Value) -> Option<String> {
    if c["erro"].is_null() {
        return None;
    }
    Some(if c["erro"] == "TypeError" {
        "TypeError".to_string()
    } else {
        c["erroMsg"].as_str().unwrap_or_default().to_string()
    })
}

#[test]
fn perfis_mutacao_igual_ao_original() {
    let f = f();
    for (i, c) in f["perfisApply"].as_array().unwrap().iter().enumerate() {
        let mut config = c["config"].clone();
        let tido = perfil_aplicar(&mut config, &c["id"]);
        match (&tido, erro_esperado(c)) {
            (Err(t), Some(e)) => assert_eq!(t, &e, "apply {i}: {c}"),
            (Ok(retorno), None) => {
                assert!(same(retorno, &c["retorno"]), "apply {i} retorno: {c}");
                assert!(same(&config, &c["configDepois"]), "apply {i} configDepois: {config}");
            }
            _ => panic!("apply {i}: {tido:?} vs {c}"),
        }
    }
    for (i, c) in f["perfisDescribe"].as_array().unwrap().iter().enumerate() {
        let tido = describe(&c["config"]);
        match (&tido, erro_esperado(c)) {
            (Err(t), Some(e)) => assert_eq!(t, &e, "describe {i}: {c}"),
            (Ok(saida), None) => assert!(same(saida, &c["saida"]), "describe {i}: {c}"),
            _ => panic!("describe {i}: {tido:?} vs {c}"),
        }
    }
    for (i, c) in f["perfisSnapshot"].as_array().unwrap().iter().enumerate() {
        let tido = snapshot(&c["config"]);
        match (&tido, erro_esperado(c)) {
            (Err(t), Some(e)) => assert_eq!(t, &e, "snapshot {i}: {c}"),
            (Ok(saida), None) => assert!(same(saida, &c["saida"]), "snapshot {i}: {c}"),
            _ => panic!("snapshot {i}: {tido:?} vs {c}"),
        }
    }
    for (i, c) in f["perfisRestore"].as_array().unwrap().iter().enumerate() {
        let mut config = c["config"].clone();
        let tido = restore(&mut config, &c["snapshot"]);
        match (&tido, erro_esperado(c)) {
            (Err(t), Some(e)) => assert_eq!(t, &e, "restore {i}: {c}"),
            (Ok(()), None) => assert!(same(&config, &c["configDepois"]), "restore {i} configDepois: {config}"),
            _ => panic!("restore {i}: {tido:?} vs {c}"),
        }
    }
    let aplicacoes = f["perfisApply"].as_array().unwrap();
    assert!(aplicacoes.len() >= 200, "apply: {}", aplicacoes.len());
    let com_memory_ruim = aplicacoes.iter()
        .filter(|c| matches!(c["config"].get("memory"), Some(v) if !v.is_object() && !v.is_null()))
        .count();
    assert!(com_memory_ruim >= 20, "apply com memory não objeto: {com_memory_ruim}");
}

#[test]
fn economia_igual_ao_original() {
    let f = f();
    for (i, c) in f["economiaNorm"].as_array().unwrap().iter().enumerate() {
        assert_eq!(normalize(&c[0]), c[1].as_bool().unwrap(), "norm {i}: {c}");
    }
    for (i, c) in f["economiaHide"].as_array().unwrap().iter().enumerate() {
        let tido = should_hide(&c[0], c[1].as_bool().unwrap(), c[2].as_bool().unwrap());
        assert_eq!(tido, c[3].as_bool().unwrap(), "hide {i}: {c}");
    }
    for (i, c) in f["economiaApply"].as_array().unwrap().iter().enumerate() {
        let tido = apply(c[0].as_bool().unwrap(), c[1].as_bool().unwrap());
        assert_eq!(tido, c[2].as_bool().unwrap(), "apply {i}: {c}");
    }
}

#[test]
fn relogio_igual_ao_original() {
    let f = f();
    let mut erros = 0;
    for (i, c) in f["relogio"].as_array().unwrap().iter().enumerate() {
        let ms = c["ms"].as_i64().unwrap();
        for (nome, tido, esp) in [
            ("day", game_clock::day_key(ms).map_err(|_| ()), &c["day"]),
            ("torre", game_clock::torre_day_key(ms).map_err(|_| ()), &c["torre"]),
        ] {
            match (tido, esp.get("ok"), esp.get("erro")) {
                (Ok(d), Some(ok), _) => assert_eq!(Some(d.as_str()), ok.as_str(), "{nome} {i}: ms {ms}"),
                (Err(_), _, Some(_)) => erros += 1,
                _ => panic!("{nome} {i}: ms {ms} desalinhado com {esp}"),
            }
        }
        let hora = game_clock::hour_of(ms);
        match (&hora, &c["hour"]) {
            (None, Value::Null) => {}
            (Some(h), n) => assert_eq!(Some(*h), n.as_f64(), "hour {i}: ms {ms}"),
            _ => panic!("hour {i}: ms {ms} => {hora:?} vs {}", c["hour"]),
        }
        let reset = game_clock::next_torre_reset(ms);
        match (&reset, &c["reset"]) {
            (None, Value::Null) => {}
            (Some(r), n) => assert_eq!(Some(*r), n.as_i64(), "reset {i}: ms {ms}"),
            _ => panic!("reset {i}: ms {ms} => {reset:?} vs {}", c["reset"]),
        }
    }
    assert!(erros >= 5, "estouros de toISOString no caso: {erros}");
}