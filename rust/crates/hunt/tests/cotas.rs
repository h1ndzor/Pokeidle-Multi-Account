use hunt::cotas::{
    desserializar, escolher_objetivo, estado_inicial, registrar, restante, sanear, serializar,
    DIA_MS, LACUNA_MAX_MS, OBJETIVOS, PADRAO,
};
use serde_json::{json, Value};

fn fixture() -> Value {
    serde_json::from_str(include_str!("fixtures/hunt_cotas.json")).unwrap()
}

#[test]
fn constantes_iguais_as_do_original() {
    let dados = fixture();
    assert_eq!(json!(OBJETIVOS), dados["constantes"]["OBJETIVOS"]);
    assert_eq!(dados["constantes"]["DIA_MS"].as_i64(), Some(DIA_MS));
    assert_eq!(
        dados["constantes"]["LACUNA_MAX_MS"].as_i64(),
        Some(LACUNA_MAX_MS)
    );
    assert_eq!((PADRAO.virada_hora, PADRAO.virada_minuto, PADRAO.fuso_minutos), (18, 0, -180));
}

#[test]
fn roteiros_em_sequencia() {
    let dados = fixture();
    let roteiros = dados["roteiros"].as_array().unwrap();
    assert!(roteiros.len() >= 4);
    let mut passos = 0usize;
    for roteiro in roteiros {
        let mut estado = Value::Null;
        for passo in roteiro["passos"].as_array().unwrap() {
            let acao = passo["acao"].as_str().unwrap();
            match acao {
                "inicial" => {
                    estado = estado_inicial(&passo["agora"], &passo["config"]);
                    assert_eq!(estado, passo["estado"], "{} / inicial", roteiro["nome"]);
                }
                "registrar" => {
                    estado = registrar(&estado, &passo["amostra"], &passo["config"]);
                    assert_eq!(estado, passo["estado"], "{} / registrar", roteiro["nome"]);
                }
                "restante" => {
                    assert_eq!(
                        restante(&estado),
                        passo["saida"],
                        "{} / restante",
                        roteiro["nome"]
                    );
                }
                "escolher" => {
                    assert_eq!(
                        escolher_objetivo(&estado),
                        passo["saida"].as_str().unwrap(),
                        "{} / escolher",
                        roteiro["nome"]
                    );
                }
                "serializar" => {
                    assert_eq!(
                        serializar(&estado),
                        passo["saida"].as_str().unwrap(),
                        "{} / serializar",
                        roteiro["nome"]
                    );
                }
                "desserializar" => {
                    estado = desserializar(&passo["dados"]);
                    assert_eq!(estado, passo["estado"], "{} / desserializar", roteiro["nome"]);
                }
                outra => panic!("ação desconhecida: {outra}"),
            }
            passos += 1;
        }
    }
    assert!(passos >= 30);
}

#[test]
fn igual_ao_original_nos_casos_diretos() {
    let dados = fixture();

    let iniciais = dados["estadoInicial"].as_array().unwrap();
    assert!(iniciais.len() >= 100);
    for c in iniciais {
        assert_eq!(
            estado_inicial(&c["agora"], &c["config"]),
            c["saida"],
            "estadoInicial({}, {})",
            c["agora"],
            c["config"]
        );
    }

    let saneares = dados["sanear"].as_array().unwrap();
    assert!(saneares.len() >= 20);
    for c in saneares {
        assert_eq!(sanear(&c["entrada"]), c["saida"], "sanear({})", c["entrada"]);
    }

    let registrares = dados["registrar"].as_array().unwrap();
    assert!(registrares.len() >= 100);
    for c in registrares {
        assert_eq!(
            registrar(&c["estado"], &c["amostra"], &c["config"]),
            c["saida"],
            "registrar({}, {}, {})",
            c["estado"],
            c["amostra"],
            c["config"]
        );
    }

    let restantes = dados["restante"].as_array().unwrap();
    assert!(restantes.len() >= 10);
    for c in restantes {
        assert_eq!(restante(&c["estado"]), c["saida"], "restante({})", c["estado"]);
    }

    let escolhas = dados["escolherObjetivo"].as_array().unwrap();
    assert!(escolhas.len() >= 10);
    for c in escolhas {
        assert_eq!(
            escolher_objetivo(&c["estado"]),
            c["saida"].as_str().unwrap(),
            "escolherObjetivo({})",
            c["estado"]
        );
    }

    let serializares = dados["serializar"].as_array().unwrap();
    assert!(serializares.len() >= 10);
    for c in serializares {
        assert_eq!(
            serializar(&c["estado"]),
            c["saida"].as_str().unwrap(),
            "serializar({})",
            c["estado"]
        );
    }

    let desserializares = dados["desserializar"].as_array().unwrap();
    assert!(desserializares.len() >= 20);
    for c in desserializares {
        assert_eq!(
            desserializar(&c["dados"]),
            c["saida"],
            "desserializar({})",
            c["dados"]
        );
    }
}
