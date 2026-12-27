//! Paridade com `src/lives-recompensas.js`.
mod comum;
use comum::*;
use lives::lives_recompensas::*;
use monitor::js::numero_json_opt;
use serde_json::{json, Map, Value};

fn acao(v: &Value) -> Acao {
    Acao::de_nome(texto(v)).unwrap()
}

fn trava(v: &Value) -> Trava {
    let n = |k: &str| v[k].as_u64().unwrap() as u32;
    Trava { next: num(&v["next"]), failures: n("failures"), misses: n("misses"), follow: v["follow"] == true }
}

#[test]
fn acoes_textos_e_iniciais() {
    let f = fixture(include_str!("fixtures/lives_recompensas.json"));
    let nomes: Vec<&str> = lista(&f, "acoes").iter().map(|a| texto(&a["nome"])).collect();
    assert_eq!(ACOES.map(Acao::nome).to_vec(), nomes);
    for a in lista(&f, "acoes") {
        let qual = acao(&a["nome"]);
        assert_eq!(num(&a["intervalo"]), qual.intervalo());
        for n in 0..5 {
            assert_eq!(a["falhas"][n], failure(qual, n as u32));
            assert_eq!(a["faltas"][n], missing_warning(qual, n as u32));
        }
    }
    assert_eq!(trava(&f["iniciais"]["trava"]), Trava::default());
    igual(&f["iniciais"]["vazias"], &json!({ "pontos": null, "bauPronto": false, "ultimoResgate": null, "erro": "" }), "empty");
}

#[test]
fn quando_e_com_que_resultado() {
    let f = fixture(include_str!("fixtures/lives_recompensas.json"));
    for c in lista(&f, "devidas") {
        assert_eq!(c["saida"], due(acao(&c["acao"]), &c["config"], &trava(&c["trava"]), num(&c["agora"])), "{c}");
    }
    for c in lista(&f, "fim") {
        let (t, r) = finish(acao(&c["acao"]), &trava(&c["trava"]), c.get("resultado"), num(&c["agora"]));
        let mut patch = Map::new();
        if let Some(p) = r.pontos {
            patch.insert("pontos".into(), numero_json_opt(p));
        }
        if let Some(b) = r.bau_pronto {
            patch.insert("bauPronto".into(), json!(b));
        }
        if let Some(u) = r.ultimo_resgate {
            patch.insert("ultimoResgate".into(), json!(u));
        }
        let (mut antes, mut saida) = (trava(&c["trava"]), c["saida"].clone());
        if acao(&c["acao"]) == Acao::DailyKick && t.failures != trava(&saida).failures {
            // A diferença de propósito: o app atual esquece as falhas anteriores, ou não conta a do painel sem botão.
            let texto = c.get("resultado").and_then(Value::as_str);
            assert!(matches!(texto, Some("tracker" | "idle")) || (texto == Some("missing") && antes.follow), "{c}");
            antes.failures += u32::from(texto == Some("missing"));
            assert_eq!(t.failures, antes.failures, "{c}");
            saida["failures"] = json!(t.failures);
            saida["next"] = json!(t.next); // Conferido à parte: com falha a espera do Daily é a mesma.
            assert!(t.next >= num(&c["saida"]["next"]), "{c}");
        }
        let obtido = json!({ "next": t.next, "failures": t.failures, "misses": t.misses, "follow": t.follow, "patch": patch });
        igual(&obtido, &saida, &c.to_string());
    }
}

/// Revisão de 27/12: abrir o painel e falhar, sem parar, pausa o Daily na terceira falha. Só pegar o prêmio zera a conta.
#[test]
fn o_daily_que_so_falha_para() {
    let ligado = json!({ "acceptedRisk": true, "enabled": true, "dailyKick": true });
    for ciclo in [&["tracker", ""][..], &["tracker", "missing"], &["idle", "tracker", ""], &["tracker", "missing", "tracker", "idle"], &["missing", ""]] {
        let (mut t, mut agora, mut tentativas) = (Trava::default(), 0.0, 0);
        for r in ciclo.iter().cycle() {
            if !due(Acao::DailyKick, &ligado, &t, agora) {
                break;
            }
            tentativas += 1;
            assert!(tentativas <= 12, "{ciclo:?} não para");
            t = finish(Acao::DailyKick, &t, Some(&json!(r)), agora).0;
            agora = t.next;
        }
        assert_eq!(t.failures, 3, "{ciclo:?}");
    }
    let quase = Trava { failures: 2, follow: true, ..Default::default() };
    assert_eq!(finish(Acao::DailyKick, &quase, Some(&json!("clicked")), 0.0).0.failures, 0);
}

#[test]
fn qual_script() {
    let f = fixture(include_str!("fixtures/lives_recompensas.json"));
    for c in lista(&f, "scripts") {
        match reward_script(texto(&c["plataforma"]), texto(&c["acao"]), c["follow"] == true) {
            Ok(s) => {
                let obtido = match s {
                    ScriptRecompensa::Saldo { kick } => json!(["saldo", kick]),
                    ScriptRecompensa::Bau { kick } => json!(["bau", kick]),
                    ScriptRecompensa::Daily { follow } => json!(["daily", follow]),
                };
                igual(&obtido, &c["saida"], &c.to_string());
            }
            Err(e) => assert_eq!(c["erro"], e, "{c}"),
        }
    }
}
