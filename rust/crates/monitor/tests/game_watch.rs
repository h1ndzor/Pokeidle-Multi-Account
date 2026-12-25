use monitor::game_watch::{purchase_text, EstadoJogo, OpcoesProblema};
use monitor::js::numero_json;
use serde_json::{json, Value};

fn fixture() -> Value {
    serde_json::from_str(include_str!("fixtures/game_watch.json")).unwrap()
}

fn agora_e_mono(passo: &Value) -> (f64, f64) {
    (
        passo["agora"].as_f64().expect("agora"),
        passo["mono"].as_f64().expect("mono"),
    )
}

fn opcoes_do_arg(arg: &Value) -> OpcoesProblema {
    let padrao = OpcoesProblema::padrao();
    let numero = |chave: &str, padrao: f64| -> f64 {
        arg.get(chave)
            .and_then(|v| v.as_f64())
            .unwrap_or(padrao)
    };
    OpcoesProblema {
        stuck_ms: numero("stuckMs", padrao.stuck_ms),
        silent_ms: numero("silentMs", padrao.silent_ms),
        idle_ms: numero("idleMs", padrao.idle_ms),
    }
}

#[test]
fn roteiros_iguais_ao_original() {
    let dados = fixture();
    let roteiros = dados["roteiros"].as_array().expect("roteiros");
    assert!(roteiros.len() >= 60, "roteiros: {}", roteiros.len());
    let mut passos_totais = 0usize;
    for roteiro in roteiros {
        let nome = roteiro["nome"].as_str().unwrap();
        let passos = roteiro["passos"].as_array().unwrap();
        let mut estado = EstadoJogo::novo();
        let mut gravacoes_vistas = 0usize;
        let mut descartes_vistos = 0usize;
        for (indice, passo) in passos.iter().enumerate() {
            passos_totais += 1;
            let (agora, mono) = agora_e_mono(passo);
            let op = passo["op"].as_str().expect("op");
            let arg = passo.get("arg");
            let valor: Value = match op {
                "choiceHandshake" => {
                    estado.choice_handshake(arg);
                    Value::Null
                }
                "socketOpened" => {
                    estado.socket_opened();
                    Value::Null
                }
                "socketClosed" => {
                    estado.socket_closed(agora);
                    Value::Null
                }
                "reset" => {
                    estado.reset(agora);
                    Value::Null
                }
                "onFrame" => {
                    let payload = arg.unwrap_or(&Value::Null);
                    Value::Array(estado.on_frame(payload, agora, mono))
                }
                "setProbe" => {
                    estado.set_probe(arg.unwrap_or(&Value::Null), agora);
                    Value::Null
                }
                "choiceClock" => estado.choice_clock(agora, mono).unwrap_or(Value::Null),
                "choiceClockIssue" => match estado.choice_clock_issue(agora, mono) {
                    Some(s) => Value::String(s),
                    None => Value::Null,
                },
                "choicePolicyIssue" => match estado.choice_policy_issue(arg.unwrap_or(&Value::Null)) {
                    Some(s) => Value::String(s.to_string()),
                    None => Value::Null,
                },
                "choiceBlocksSwap" => json!(estado.choice_blocks_swap()),
                "choiceWindow" => estado.choice_window(),
                "safeToHibernate" => json!(estado.safe_to_hibernate(agora)),
                "pace" => estado.pace(agora).unwrap_or(Value::Null),
                "idleFor" => numero_json(estado.idle_for(agora)),
                "place" => match estado.place() {
                    Some(p) => Value::String(p.to_string()),
                    None => Value::Null,
                },
                "placeFor" => numero_json(estado.place_for(agora)),
                "hunt" => Value::String(estado.hunt()),
                "connectionId" => estado.connection_id(),
                "autoHuntSnapshot" => estado.auto_hunt_snapshot(agora),
                "nick" => Value::String(estado.nick()),
                "entradaEstoque" => estado.entrada_estoque(agora).unwrap_or(Value::Null),
                "appLives" => estado.app_lives(agora),
                "liveSignals" => estado.live_signals(agora).unwrap_or(Value::Null),
                "lives" => estado.lives(),
                "kick" => estado.kick(),
                "safeToReload" => json!(estado.safe_to_reload()),
                "problem" => match arg {
                    Some(a) => estado
                        .problem_com(agora, &opcoes_do_arg(a))
                        .unwrap_or(Value::Null),
                    None => estado.problem(agora).unwrap_or(Value::Null),
                },
                "mobileReading" => estado.mobile_reading().unwrap_or(Value::Null),
                "summary" => estado.summary(),
                "vote" => json!(estado.vote()),
                "stats" => estado.stats(),
                "choicePolicyInput" => estado.choice_policy_input(arg.unwrap_or(&Value::Null)),
                "choiceFields" => estado.choice_fields(agora, mono),
                "tower" => estado.tower(),
                "inCenter" => json!(estado.in_center()),
                "activeId" => estado.active_id(),
                "trainerLevel" => estado.trainer_level(),
                "team" => estado.team(),
                "typeChart" => estado.type_chart(),
                "amplification" => estado.amplification(),
                "probeAge" => estado.probe_age(agora),
                outra => panic!("op desconhecida: {outra}"),
            };
            let gravacoes = estado.gravacoes();
            let novas_gravacoes: Vec<Value> = gravacoes[gravacoes_vistas..].to_vec();
            gravacoes_vistas = gravacoes.len();
            let descartes = estado.descartes();
            let novos_descartes: Vec<Value> = descartes[descartes_vistos..].to_vec();
            descartes_vistos = descartes.len();
            let atual = json!({
                "valor": valor,
                "stats": estado.stats(),
                "gravacoes": novas_gravacoes,
                "descartes": novos_descartes,
            });
            assert_eq!(
                &atual, &passo["saida"],
                "roteiro {nome} passo {indice} op {op}\nentrada: {}\natual: {}",
                passo.get("arg").map(|v| v.to_string()).unwrap_or_default(),
                atual
            );
        }
    }
    assert!(passos_totais >= 1000, "passos: {passos_totais}");
}

fn executar_diferencial(passos: &[Value]) -> Vec<Value> {
    let mut estado = EstadoJogo::novo();
    let mut provas = Vec::new();
    for passo in passos {
        let (agora, mono) = agora_e_mono(passo);
        let op = passo["op"].as_str().expect("op");
        match op {
            "socketOpened" => estado.socket_opened(),
            "onFrame" => {
                estado.on_frame(passo.get("arg").unwrap_or(&Value::Null), agora, mono);
            }
            "choiceBlocksSwap" => {
                provas.push(json!({"op": op, "valor": estado.choice_blocks_swap()}))
            }
            "safeToHibernate" => {
                provas.push(json!({"op": op, "valor": estado.safe_to_hibernate(agora)}))
            }
            "safeToReload" => provas.push(json!({"op": op, "valor": estado.safe_to_reload()})),
            "place" => provas.push(json!({
                "op": op,
                "valor": match estado.place() {
                    Some(p) => Value::String(p.to_string()),
                    None => Value::Null,
                },
            })),
            outra => panic!("op diferencial desconhecida: {outra}"),
        }
    }
    provas
}

#[test]
fn diferenciais_de_parser_com_strings_brutas() {
    let dados = fixture();
    let diferenciais = dados["diferenciais"].as_array().expect("diferenciais");
    assert!(diferenciais.len() >= 5, "diferenciais: {}", diferenciais.len());
    for caso in diferenciais {
        let nome = caso["nome"].as_str().expect("nome");
        let passos = caso["passos"].as_array().expect("passos");
        let provas = executar_diferencial(passos);
        assert_eq!(
            &Value::Array(provas),
            &caso["provas"],
            "diferencial {nome} divergiu do JS original"
        );
    }
}

#[test]
fn quadro_nao_lido_invalida_permissoes_ate_ressincronizar() {
    for (nome, x) in [
        ("1e400", "1e400".to_string()),
        ("surrogate", "\"\\ud800\"".to_string()),
        ("nested", format!("{}0{}", "[".repeat(130), "]".repeat(130))),
    ] {
        let mut estado = EstadoJogo::novo();
        let t = 1000.0;
        estado.socket_opened();
        estado.choice_handshake(Some(&json!(500)));
        estado.on_frame(&json!("{\"t\":\"welcome\",\"estado\":{\"noCentro\":true}}"), t, 0.0);
        assert!(estado.safe_to_hibernate(t), "{nome}: centro antes");
        assert!(estado.safe_to_reload(), "{nome}: recarregar antes");
        assert!(!estado.choice_blocks_swap(), "{nome}: troca antes");

        let bruto = format!(
            "{{\"t\":\"estado\",\"estado\":{{\"noCentro\":false,\"torre\":{{\"andar\":1}}}},\"x\":{x}}}"
        );
        assert!(estado.on_frame(&json!(bruto), t, 0.0).is_empty(), "{nome}");
        assert!(!estado.safe_to_hibernate(t), "{nome}: dormir após quadro não lido");
        assert!(!estado.safe_to_reload(), "{nome}: recarregar após quadro não lido");
        assert!(estado.choice_blocks_swap(), "{nome}: troca deve ficar bloqueada");
        assert!(estado.choice_policy_issue(&json!(1)).is_some(), "{nome}");
        assert_eq!(estado.choice_policy_input(&json!(1)), Value::Null, "{nome}");

        // Delta parcial legível não prova que o estado perdido foi recuperado.
        estado.on_frame(&json!("{\"t\":\"estado\",\"estado\":{\"balls\":5}}"), t, 0.0);
        assert!(!estado.safe_to_hibernate(t), "{nome}: delta não ressincroniza");
        assert!(!estado.safe_to_reload(), "{nome}: delta não ressincroniza reload");
        assert!(estado.choice_blocks_swap(), "{nome}: delta não libera troca");

        // Welcome completo (estado objeto) ressincroniza.
        estado.on_frame(
            &json!("{\"t\":\"welcome\",\"estado\":{\"noCentro\":false,\"huntSlug\":\"cave\"}}"),
            t,
            0.0,
        );
        assert!(estado.safe_to_hibernate(t), "{nome}: resync dormir");
        assert!(estado.safe_to_reload(), "{nome}: resync recarregar");
        assert!(!estado.choice_blocks_swap(), "{nome}: resync troca");

        // Estado cheio também ressincroniza.
        estado.on_frame(&json!(bruto), t, 0.0);
        assert!(!estado.safe_to_hibernate(t), "{nome}: segunda leitura falha");
        estado.on_frame(
            &json!("{\"t\":\"estado\",\"estado\":{\"cheio\":true,\"noCentro\":false,\"huntSlug\":\"cave\"}}"),
            t,
            0.0,
        );
        assert!(estado.safe_to_hibernate(t), "{nome}: cheio ressincroniza");
        assert!(!estado.choice_blocks_swap(), "{nome}: cheio libera troca");
    }

    // reset limpa a pendência de ressincronização.
    let mut estado = EstadoJogo::novo();
    estado.socket_opened();
    estado.choice_handshake(Some(&json!(500)));
    estado.on_frame(&json!("{\"t\":\"welcome\",\"estado\":{\"noCentro\":true}}"), 1000.0, 0.0);
    estado.on_frame(
        &json!("{\"t\":\"estado\",\"estado\":{},\"x\":1e400}"),
        1000.0,
        0.0,
    );
    assert!(!estado.safe_to_hibernate(1000.0));
    estado.reset(1000.0);
    estado.socket_opened();
    estado.choice_handshake(Some(&json!(500)));
    estado.on_frame(&json!("{\"t\":\"welcome\",\"estado\":{\"noCentro\":true}}"), 1000.0, 0.0);
    assert!(estado.safe_to_hibernate(1000.0));
}

#[test]
fn compras_iguais_ao_original() {
    let dados = fixture();
    let compras = dados["compras"].as_array().expect("compras");
    assert!(compras.len() >= 18);
    for compra in compras {
        let entrada = &compra["entrada"];
        let saida = purchase_text(entrada);
        if compra["erro"].as_bool().unwrap_or(false) {
            assert!(saida.is_none(), "esperava TypeError para {entrada}");
        } else {
            assert_eq!(
                saida.as_deref(),
                compra["saida"].as_str(),
                "entrada: {entrada}"
            );
        }
    }
}

#[test]
fn entrada_invalida_nunca_autoriza() {
    let mut estado = EstadoJogo::novo();
    let t = 1000.0;
    estado.socket_opened();
    estado.choice_handshake(Some(&json!(500)));
    // welcome com estado inválido (null) não pode criar campos nem autorizar escolha
    assert!(estado
        .on_frame(&json!("{\"t\":\"welcome\",\"estado\":null}"), t, 0.0)
        .is_empty());
    assert_eq!(estado.place(), None);
    assert_eq!(estado.choice_blocks_swap(), false);
    assert_eq!(estado.entrada_estoque(t), None);
    assert_eq!(estado.mobile_reading(), None);
    assert!(estado.choice_policy_issue(&json!(1)).is_some());
    assert_eq!(estado.choice_policy_input(&json!(1)), Value::Null);

    // campos malformados de torre/equipe nunca liberam a política
    for estado_torre in [
        json!(null),
        json!(7),
        json!({"andar": "3", "alvo": 10, "escolha": {"ate": 9}}),
        json!({"andar": 3, "alvo": 2, "escolha": {"ate": 9}}),
        json!({"andar": 3, "alvo": 10, "escolha": {"ate": 0}}),
    ] {
        let payload = serde_json::to_string(&json!({
            "t": "estado",
            "estado": {"torre": estado_torre, "noCentro": false}
        }))
        .unwrap();
        assert!(estado.on_frame(&json!(payload), t + 1000.0, 1000.0).is_empty());
        assert!(
            estado.choice_policy_issue(&json!(1)).is_some(),
            "torre {estado_torre} autorizou"
        );
        assert_eq!(estado.choice_policy_input(&json!(1)), Value::Null);
    }

    // quadros quebrados não geram evento nem pioram a autorização
    for payload in [
        json!(null),
        json!(1),
        json!("não é json"),
        json!("{\"t\":\"desconhecido\"}"),
        json!("{\"t\":[]}"),
        json!("{\"t\":\"estado\",\"estado\":[]}"),
        json!("{\"t\":\"batalha\",\"ev\":[null,7,{\"k\":\"capturado\",\"pokemon\":\"x\"}]}"),
    ] {
        let eventos = estado.on_frame(&payload, t + 2000.0, 2000.0);
        assert!(eventos.is_empty(), "entrada {payload} gerou {eventos:?}");
    }
    assert!(estado.choice_policy_issue(&json!(1)).is_some());
}

#[test]
fn limite_de_quadro_usa_unidades_utf16() {
    let mut estado = EstadoJogo::novo();
    let base = "{\"t\":\"pong\"";
    let montar = |total: usize| -> String {
        let resto = total - base.len() - 1;
        format!("{}{}}}", base, " ".repeat(resto))
    };
    let limite = montar(4_000_000);
    assert_eq!(limite.len(), 4_000_000);
    estado.on_frame(&json!(limite), 1.0, 0.0);
    assert_eq!(estado.stats()["frames"], 1);
    // 4.000.000 não é descartado pelo tamanho: cai no skip de "pong" (expected = true)
    assert_eq!(estado.stats()["ignored"], 1);
    assert_eq!(estado.descartes()[0]["expected"], true);

    let acima = montar(4_000_001);
    estado.on_frame(&json!(acima), 2.0, 0.0);
    assert_eq!(estado.stats()["ignored"], 2);
    assert_eq!(estado.descartes()[1]["expected"], false, "acima do limite não é skip");

    // UTF-16: 2.000.001 caracteres de 4 bytes (2 unidades cada) passam de 4 milhões
    let grande: String = "😀".repeat(2_000_001);
    estado.on_frame(&json!(grande), 3.0, 0.0);
    assert_eq!(estado.stats()["ignored"], 3);
    assert_eq!(estado.descartes()[2]["expected"], false);
}

#[test]
fn nao_altera_a_entrada() {
    let dados = fixture();
    for roteiro in dados["roteiros"].as_array().unwrap() {
        for passo in roteiro["passos"].as_array().unwrap() {
            if passo["op"] != "onFrame" && passo["op"] != "setProbe" {
                continue;
            }
            let Some(arg) = passo.get("arg") else {
                continue;
            };
            let antes = arg.clone();
            let mut estado = EstadoJogo::novo();
            let (agora, mono) = agora_e_mono(passo);
            if passo["op"] == "onFrame" {
                estado.on_frame(arg, agora, mono);
            } else {
                estado.set_probe(arg, agora);
            }
            assert_eq!(arg, &antes, "entrada alterada: {antes}");
        }
    }
}
