//! Médio 1 da revisão de 25/12: os relatos vêm dos scripts reais da extensão (ci/extensao.test.cjs gera a fixture).
use nucleo_real::prova::{julgar_aberturas, Leituras, Prova, TENTATIVAS};
use serde_json::{json, Value};

fn relato(cenario: &str) -> Value {
    let fx: Value = serde_json::from_str(include_str!("fixtures/aberturas.json")).unwrap();
    assert!(fx[cenario].is_object(), "{cenario}");
    fx[cenario].clone()
}

/// Só o window.open foi visto pelas travas; as outras leituras estão boas.
fn boas() -> Leituras {
    Leituras { bloqueados_depois: vec![TENTATIVAS[0].0.into()], janelas_novas: Some(vec![]), paginas: (Some(5), Some(5)), ..Default::default() }
}

fn todos_barrados() -> Leituras {
    Leituras { bloqueados_depois: TENTATIVAS.iter().map(|t| t.0.into()).collect(), ..boas() }
}

fn nao_confirmado(r: &Value, l: &Leituras) -> bool {
    matches!(julgar_aberturas("n1", r, l), Prova::NaoConfirmado(_))
}

#[test]
fn aprova_so_com_bloqueio_visto_ou_api_ausente() {
    assert_eq!(julgar_aberturas("n1", &relato("api ausente"), &boas()), Prova::Confirmado);
    assert_eq!(julgar_aberturas("n1", &relato("aceitou"), &todos_barrados()), Prova::Confirmado);
    assert_eq!(julgar_aberturas("n1", &relato("sem resposta"), &todos_barrados()), Prova::Confirmado);
    // Sem chrome.tabs, a contagem do próprio navegador basta.
    assert_eq!(julgar_aberturas("n1", &relato("api ausente sem contagem de abas"), &boas()), Prova::Confirmado);
}

/// O caso reproduzido pelo Omega: tudo "sem resposta", abas ilegíveis e nenhum bloqueio. Antes dava Ok.
#[test]
fn silencio_nao_e_bloqueio() {
    let mut r = relato("sem resposta");
    assert!(nao_confirmado(&r, &boas()));
    r["abas"] = json!({ "antes": null, "depois": null });
    let l = Leituras { bloqueados_depois: vec![], ..boas() };
    assert_ne!(julgar_aberturas("n1", &r, &l), Prova::Confirmado);
}

#[test]
fn worker_ausente_mudo_ou_falso_nao_confirma() {
    for c in ["worker ausente", "worker mudo", "worker falso"] {
        assert!(nao_confirmado(&relato(c), &boas()), "{c}");
        assert!(nao_confirmado(&relato(c), &todos_barrados()), "{c} com bloqueios");
    }
    // O worker respondeu ao "olá", mas caiu antes de uma das tentativas.
    let mut r = relato("api ausente");
    r["operacoes"]["aba-worker.invalid"] = json!({ "erro": "sem comunicação" });
    assert!(nao_confirmado(&r, &boas()));
}

#[test]
fn contagem_indisponivel_nao_confirma() {
    let sem_paginas = Leituras { paginas: (Some(5), None), ..boas() };
    for c in ["contagem falhou", "contagem sem resposta", "api ausente sem contagem de abas"] {
        assert!(nao_confirmado(&relato(c), &sem_paginas), "{c}");
    }
    assert!(nao_confirmado(&relato("api ausente"), &Leituras { janelas_novas: None, ..boas() }));
}

#[test]
fn recusa_com_api_presente_nao_basta() {
    assert!(nao_confirmado(&relato("recusou"), &boas()));
}

#[test]
fn sem_window_open_barrado_o_metodo_nao_vale() {
    let l = Leituras { bloqueados_depois: vec![], ..boas() };
    assert!(matches!(julgar_aberturas("n1", &relato("api ausente"), &l), Prova::Falhou(_)));
}

#[test]
fn bloqueio_antigo_ou_rodada_antiga_nao_contam() {
    let l = Leituras { bloqueados_antes: todos_barrados().bloqueados_depois, ..todos_barrados() };
    assert_ne!(julgar_aberturas("n1", &relato("sem resposta"), &l), Prova::Confirmado);
    assert!(matches!(julgar_aberturas("n2", &relato("api ausente"), &boas()), Prova::NaoConfirmado(_)));
    assert!(nao_confirmado(&Value::Null, &todos_barrados()));
}

#[test]
fn fuga_reprova_mesmo_com_o_resto_bom() {
    let falhou = |r: &Value, l: &Leituras| matches!(julgar_aberturas("n1", r, l), Prova::Falhou(_));
    assert!(falhou(&relato("aceitou"), &boas()));
    let r = relato("api ausente");
    assert!(falhou(&r, &Leituras { janelas_novas: Some(vec!["chrome.exe".into()]), ..todos_barrados() }));
    assert!(falhou(&r, &Leituras { paginas: (Some(5), Some(6)), ..todos_barrados() }));
    let mut mais_abas = r.clone();
    mais_abas["abas"] = json!({ "antes": 2, "depois": 3 });
    assert!(falhou(&mais_abas, &todos_barrados()));
}
