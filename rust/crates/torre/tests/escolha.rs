use serde_json::{json, Value};
use torre::escolha::{decidir, POLITICA_PADRAO};

fn fixture() -> Value {
    serde_json::from_str(include_str!("fixtures/torre_escolha.json")).unwrap()
}

fn opcoes_validas(opcao: &str) -> bool {
    matches!(opcao, "padrao" | "aoe" | "cura" | "reviver" | "dano" | "defesa")
}

#[test]
fn constantes_iguais_as_do_original() {
    let dados = fixture();
    let p = &dados["constantes"]["politicaPadrao"];
    assert_eq!(
        p["limiarDefesaPct"].as_f64(),
        Some(POLITICA_PADRAO.limiar_defesa_pct)
    );
    assert_eq!(
        p["vivosMinimosParaAoE"].as_f64(),
        Some(POLITICA_PADRAO.vivos_minimos_para_aoe)
    );
    assert_eq!(POLITICA_PADRAO.limiar_defesa_pct, 35.0);
    assert_eq!(POLITICA_PADRAO.vivos_minimos_para_aoe, 3.0);
}

#[test]
fn igual_ao_original() {
    let dados = fixture();
    let casos = dados["casos"].as_array().unwrap();
    assert!(casos.len() >= 2000, "casos: {}", casos.len());
    for caso in casos {
        let entrada = caso.get("entrada").unwrap_or(&Value::Null);
        let esperado = &caso["saida"];
        let saida = decidir(entrada);
        assert_eq!(&saida, esperado, "entrada: {entrada}");

        let obj = saida.as_object().expect("saída é objeto");
        let opcao = obj["opcao"].as_str().expect("opcao é texto");
        assert!(opcoes_validas(opcao), "opção desconhecida: {saida}");
        assert!(obj["motivo"]
            .as_str()
            .map(|s| !s.is_empty())
            .unwrap_or(false));
        let tem_alvo = matches!(opcao, "aoe" | "reviver");
        assert_eq!(obj.contains_key("alvoId"), tem_alvo, "forma: {saida}");
        assert_eq!(
            obj.len(),
            if tem_alvo { 3 } else { 2 },
            "chaves a mais: {saida}"
        );
    }
}

#[test]
fn mensagens_de_recusa_iguais_ao_original() {
    let vivo = json!({"id": 1, "hp": 100, "hpMax": 100, "caido": false, "temAoE": false});

    assert_eq!(
        decidir(&Value::Null),
        json!({"opcao": "padrao", "motivo": "Entrada ilegível."})
    );
    assert_eq!(
        decidir(&json!({})),
        json!({"opcao": "padrao", "motivo": "Andar ou equipe desconhecidos."})
    );
    assert_eq!(
        decidir(&json!({"tipoAndar": "chefe", "equipe": [{"id": 1}]})),
        json!({"opcao": "padrao", "motivo": "Equipe incompleta ou inconsistente."})
    );
    assert_eq!(
        decidir(&json!({"tipoAndar": "chefe", "equipe": [vivo], "politica": null})),
        json!({"opcao": "padrao", "motivo": "Política inválida."})
    );
    assert_eq!(
        decidir(&json!({
            "tipoAndar": "chefe",
            "equipe": [{"id": 1, "hp": 100, "hpMax": 100, "caido": false}],
            "politica": {"limiarDefesaPct": 35, "vivosMinimosParaAoE": 3}
        })),
        json!({"opcao": "padrao", "motivo": "Política ou estado do AoE desconhecido."})
    );
}

#[test]
fn entradas_ilegiveis_nunca_autorizam() {
    let malformados: Vec<Value> = vec![
        Value::Null,
        json!(42),
        json!("chefe"),
        json!(true),
        json!([1, 2]),
        json!({}),
        json!({"tipoAndar": "chefe"}),
        json!({"tipoAndar": "chefe", "equipe": []}),
        json!({"tipoAndar": "chefe", "equipe": null}),
        json!({"tipoAndar": "chefe", "equipe": [null]}),
        json!({"tipoAndar": "chefe", "equipe": [7]}),
        json!({"tipoAndar": "chefe", "equipe": [{"id": 1}, {"id": 2}]}),
        json!({"tipoAndar": "chefe", "equipe": [
            {"id": 1, "hp": 100, "hpMax": 100, "caido": false, "temAoE": false},
            {"id": 1, "hp": 100, "hpMax": 100, "caido": false, "temAoE": false}
        ]}),
        json!({"tipoAndar": "chefe", "equipe": [
            {"id": 1, "hp": 100, "hpMax": 100, "caido": false, "temAoE": false},
            {"id": 2, "hp": 100, "hpMax": 100, "caido": 0, "temAoE": false}
        ]}),
        json!({"tipoAndar": "chefe", "equipe": [
            {"id": 1, "hp": 100, "hpMax": 100, "caido": false, "temAoE": false},
            {"id": 2, "hp": 101, "hpMax": 100, "caido": false, "temAoE": false}
        ]}),
        json!({"tipoAndar": "chefe", "equipe": [
            {"id": 0, "hp": 100, "hpMax": 100, "caido": false, "temAoE": false}
        ]}),
        json!({"tipoAndar": "chefe", "equipe": [
            {"id": "1", "hp": 100, "hpMax": 100, "caido": false, "temAoE": false}
        ]}),
        json!({"tipoAndar": "chefe", "equipe": [
            {"id": 1, "hp": 0, "hpMax": 100, "caido": false, "temAoE": false}
        ]}),
        json!({"tipoAndar": "chefe", "equipe": [{"id": 1, "hp": 100, "hpMax": 100, "caido": false, "temAoE": false}],
               "politica": null}),
        json!({"tipoAndar": "chefe", "equipe": [{"id": 1, "hp": 100, "hpMax": 100, "caido": false}],
               "politica": {"limiarDefesaPct": 35, "vivosMinimosParaAoE": 3}}),
        json!({"tipoAndar": "chefe", "equipe": [{"id": 1, "hp": 100, "hpMax": 100, "caido": false, "temAoE": false}],
               "politica": {"limiarDefesaPct": 35, "vivosMinimosParaAoE": 0}}),
        json!({"tipoAndar": "comum", "equipe": [{"id": 1, "hp": 100, "hpMax": 100, "caido": false, "temAoE": false}],
               "politica": {"limiarDefesaPct": 101}}),
        json!({"tipoAndar": "chefe", "equipe": [{"id": 1, "hp": "100", "hpMax": 100, "caido": false, "temAoE": false}]}),
    ];

    for m in malformados {
        let saida = decidir(&m);
        assert_eq!(saida["opcao"].as_str(), Some("padrao"), "entrada: {m}");
        assert!(saida.get("alvoId").is_none(), "alvo em recusa: {saida}");
    }
}

#[test]
fn getters_que_o_js_captura_ficam_no_padrao() {
    // O JS original captura as exceções de getter e devolve "padrao"; JSON não
    // tem getters, então no Rust o mesmo campo vira ausente/inválido. Os dois
    // lados nunca autorizam ação. O registro confirma a promessa do JS.
    let dados = fixture();
    let lancam = dados["lancam"].as_array().unwrap();
    assert!(lancam.len() >= 6);
    let mut getters = 0;
    for caso in lancam {
        let nome = caso["nome"].as_str().unwrap();
        assert_eq!(caso["lancou"], false, "{nome}");
        if nome.starts_with("getter") {
            getters += 1;
            assert_eq!(
                caso["saida"]["opcao"].as_str(),
                Some("padrao"),
                "getter autorizou ação: {caso}"
            );
        }
    }
    assert!(getters >= 5);

    // Lado Rust: sem getters, o objeto fica com o campo ausente; ainda assim
    // só pode sair "padrao".
    let sem_campo = json!({"tipoAndar": "chefe", "principalId": 1,
        "equipe": [{"id": 1, "hp": 100, "hpMax": 100, "caido": false, "temAoE": false}]});
    let mut sem_tipo = sem_campo.clone();
    sem_tipo.as_object_mut().unwrap().remove("tipoAndar");
    assert_eq!(decidir(&sem_tipo)["opcao"].as_str(), Some("padrao"));
}

#[test]
fn json_bruto_arredonda_decimais_como_o_js() {
    // A fixture é gerada pelo JS (JSON.parse) e guarda o texto original; o
    // `json!`/`JSON.stringify` normalizaria 3.00000000000000023 antes da leitura.
    let dados: Value =
        serde_json::from_str(include_str!("fixtures/torre_escolha_bruto.json")).unwrap();
    let casos = dados["casos"].as_array().unwrap();
    assert!(casos.len() >= 13, "casos brutos: {}", casos.len());
    let revisao = r#"{"tipoAndar":"comum","equipe":[{"id":3.00000000000000023,"hp":1,"hpMax":1,"caido":false}]}"#;
    assert!(
        casos.iter().any(|c| c["entrada"].as_str() == Some(revisao)),
        "caso da revisão ausente"
    );

    for caso in casos {
        let bruto = caso["entrada"].as_str().expect("entrada bruta é texto");
        let entrada: Value = serde_json::from_str(bruto)
            .unwrap_or_else(|e| panic!("JSON bruto inválido ({e}): {bruto}"));
        let saida = decidir(&entrada);
        assert_eq!(saida, caso["saida"], "JSON bruto: {bruto}");
    }

    // O caso da revisão precisa ler o double do Node, não 3.0.
    let entrada: Value = serde_json::from_str(revisao).unwrap();
    assert_eq!(
        entrada["equipe"][0]["id"].as_f64(),
        Some(3.0000000000000004),
        "id lido: {}",
        entrada["equipe"][0]["id"]
    );
    assert_eq!(
        decidir(&entrada),
        json!({"opcao": "padrao", "motivo": "Equipe incompleta ou inconsistente."})
    );
}

#[test]
fn nao_altera_a_entrada() {
    let dados = fixture();
    let casos = dados["casos"].as_array().unwrap();
    let mut verificados = 0;
    for caso in casos {
        let entrada = caso.get("entrada").unwrap_or(&Value::Null);
        let antes = entrada.clone();
        let _ = decidir(entrada);
        assert_eq!(entrada, &antes, "entrada alterada: {antes}");
        verificados += 1;
    }
    assert!(verificados >= 2000);
}
