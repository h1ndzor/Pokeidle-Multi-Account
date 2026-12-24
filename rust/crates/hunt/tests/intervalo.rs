use hunt::intervalo::{
    criar_estado, desserializar, pode, registrar_aceite, sanear, serializar, DIA_MS, HORA_MS,
    INTERVALO_MAX_S, INTERVALO_MIN_S, PADRAO,
};
use serde_json::{json, Value};

fn fixture() -> Value {
    serde_json::from_str(include_str!("fixtures/hunt_intervalo.json")).unwrap()
}

#[test]
fn constantes_iguais_as_do_original() {
    let dados = fixture();
    let c = &dados["constantes"];
    assert_eq!(c["PADRAO"]["intervaloMinimo"].as_f64(), Some(PADRAO.intervalo_minimo));
    assert_eq!(c["PADRAO"]["tetoHora"].as_i64(), Some(PADRAO.teto_hora));
    assert_eq!(c["PADRAO"]["tetoDia"].as_i64(), Some(PADRAO.teto_dia));
    assert_eq!(c["HORA_MS"].as_i64(), Some(HORA_MS));
    assert_eq!(c["DIA_MS"].as_i64(), Some(DIA_MS));
    assert_eq!(c["INTERVALO_MIN_S"].as_f64(), Some(INTERVALO_MIN_S));
    assert_eq!(c["INTERVALO_MAX_S"].as_f64(), Some(INTERVALO_MAX_S));
    assert_eq!(criar_estado(), json!({ "versao": 1, "aceitas": [] }));
}

#[test]
fn roteiros_em_sequencia() {
    let dados = fixture();
    let roteiros = dados["roteiros"].as_array().unwrap();
    assert!(roteiros.len() >= 5);
    let mut passos = 0usize;
    for roteiro in roteiros {
        let mut estado = Value::Null;
        for passo in roteiro["passos"].as_array().unwrap() {
            let acao = passo["acao"].as_str().unwrap();
            match acao {
                "criar" => {
                    estado = criar_estado();
                    assert_eq!(estado, passo["estado"], "{} / criar", roteiro["nome"]);
                }
                "aceitar" => {
                    estado = registrar_aceite(&estado, &passo["agora"], &passo["config"]);
                    assert_eq!(estado, passo["estado"], "{} / aceitar", roteiro["nome"]);
                }
                "pode" => {
                    assert_eq!(
                        pode(&estado, &passo["agora"], &passo["config"]),
                        passo["saida"],
                        "{} / pode",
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
                "sanear" => {
                    estado = sanear(&passo["dados"]);
                    assert_eq!(estado, passo["estado"], "{} / sanear", roteiro["nome"]);
                }
                outra => panic!("ação desconhecida: {outra}"),
            }
            passos += 1;
        }
    }
    assert!(passos >= 40);
}

#[test]
fn igual_ao_original_nos_casos_diretos() {
    let dados = fixture();

    let saneares = dados["sanear"].as_array().unwrap();
    assert!(saneares.len() >= 15);
    for c in saneares {
        assert_eq!(sanear(&c["entrada"]), c["saida"], "sanear({})", c["entrada"]);
    }

    let potes = dados["pode"].as_array().unwrap();
    assert!(potes.len() >= 300);
    for c in potes {
        assert_eq!(
            pode(&c["estado"], &c["agora"], &c["config"]),
            c["saida"],
            "pode({}, {}, {})",
            c["estado"],
            c["agora"],
            c["config"]
        );
    }

    let aceites = dados["registrarAceite"].as_array().unwrap();
    assert!(aceites.len() >= 100);
    for c in aceites {
        assert_eq!(
            registrar_aceite(&c["estado"], &c["agora"], &c["config"]),
            c["saida"],
            "registrarAceite({}, {}, {})",
            c["estado"],
            c["agora"],
            c["config"]
        );
    }

    let serializares = dados["serializar"].as_array().unwrap();
    assert!(serializares.len() >= 8);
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
