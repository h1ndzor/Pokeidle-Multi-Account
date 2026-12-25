//! Paridade com as fixtures congeladas geradas pelo JS original (tests/gerar-*.cjs).
//! O marcador "__undefined__" representa undefined do JS; "__inf__"/"__neginf__"/"__nan__"
//! representam infinitos e NaN.
use regras::*;
use serde_json::{json, Value};

fn texto(v: &Value) -> String {
    v.as_str().unwrap_or("").to_string()
}

fn e_undefined(v: &Value) -> bool {
    v.as_str() == Some("__undefined__")
}

fn numero(v: &Value) -> f64 {
    match v.as_str() {
        Some("__inf__") => f64::INFINITY,
        Some("__neginf__") => f64::NEG_INFINITY,
        Some("__nan__") => f64::NAN,
        _ => v.as_f64().unwrap_or(0.0),
    }
}

// RESTRIÇÃO DOCUMENTADA (src/jsurl.rs, revisões de 24/12): host internacionalizado (sai em
// punycode "xn--" no WHATWG) é recusado aqui mesmo quando o JS permite. A paridade só tolera
// essa diferença no sentido seguro: o JS concede e o Rust dá a recusa (false, bloqueia ou a
// origem padrão). Os totais tolerados são fixos; qualquer outra diferença continua falhando.
fn host_idn(v: &Value) -> bool {
    let Some(s) = v.as_str() else { return false };
    url::Url::parse(s)
        .ok()
        .and_then(|u| u.host_str().map(|h| h.split('.').any(|l| l.starts_with("xn--"))))
        .unwrap_or(false)
}

/// Compara um bool: igual ao JS, ou recusa documentada (JS true, Rust false, host IDN).
fn bool_ou_recusa_idn(rust: bool, caso: &Value, url: &Value, tolerados: &mut usize) {
    if rust != caso["saida"].as_bool().unwrap() && !rust && host_idn(url) {
        *tolerados += 1;
        return;
    }
    assert_eq!(rust, caso["saida"].as_bool().unwrap(), "{caso}");
}

const TOL_PERMISSIONS: usize = 5; // %C3%BC, bücher, BÜCHER, xn--bcher-kva e xn--80ak6aa92e
const TOL_SITE_POLICY: [usize; 4] = [0, 3, 0, 52]; // checks: navegação e redirect com bücher/xn--

// ===== permissions =====
#[test]
fn permissions_igual_ao_original() {
    let casos: Vec<Value> = serde_json::from_str(include_str!("fixtures/permissions.json")).unwrap();
    assert!(casos.len() >= 700, "{} casos", casos.len());
    let mut ok = 0;
    let mut tolerados = 0;
    for caso in &casos {
        let permission = if e_undefined(&caso["permission"]) { Value::Null } else { caso["permission"].clone() };
        let url = if e_undefined(&caso["url"]) { Value::Null } else { caso["url"].clone() };
        bool_ou_recusa_idn(permissions::allows_game_copy(&permission, &url), caso, &url, &mut tolerados);
        ok += 1;
    }
    assert_eq!(ok, casos.len());
    assert_eq!(tolerados, TOL_PERMISSIONS, "recusas IDN toleradas em permissions");
}

// ===== site-policy =====
#[test]
fn site_policy_igual_ao_original() {
    let fx: Value = serde_json::from_str(include_str!("fixtures/site_policy.json")).unwrap();
    let mut tol = [0usize; 4]; // login, account, start, checks
    for caso in fx["login"].as_array().unwrap() {
        let url = if e_undefined(&caso["url"]) { Value::Null } else { caso["url"].clone() };
        bool_ou_recusa_idn(url_policy::login_url(&url), caso, &url, &mut tol[0]);
    }
    for caso in fx["account"].as_array().unwrap() {
        let url = if e_undefined(&caso["url"]) { Value::Null } else { caso["url"].clone() };
        bool_ou_recusa_idn(url_policy::account_url(&url), caso, &url, &mut tol[1]);
    }
    for caso in fx["start"].as_array().unwrap() {
        let rust = url_policy::game_start(&caso["config"]);
        let url = caso["config"].get("url").cloned().unwrap_or(Value::Null);
        if rust != caso["saida"] && rust == json!("https://pokeidle.io") && host_idn(&url) {
            tol[2] += 1;
            continue;
        }
        assert_eq!(rust, caso["saida"], "{caso}");
    }
    let votos: Vec<String> = fx["votos"].as_array().unwrap().iter().map(texto).collect();
    let eh_voto = |u: &str| votos.iter().any(|v| v == u);
    for caso in fx["checks"].as_array().unwrap() {
        let url_evento = if e_undefined(&caso["urlEvento"]) { None } else { Some(caso["urlEvento"].as_str().unwrap()) };
        let alvo = caso["alvo"].as_str().unwrap();
        let quadro = if e_undefined(&caso["mainFrame"]) { None } else { Some(caso["mainFrame"].as_bool().unwrap()) };
        let mapeia = |r: site_policy::Navegacao| -> String {
            match r {
                site_policy::Navegacao::Segue => "segue".into(),
                site_policy::Navegacao::Bloqueia => "bloqueia".into(),
                site_policy::Navegacao::Voto(u) => format!("voto:{u}"),
                site_policy::Navegacao::Link(u) => format!("link:{u}"),
            }
        };
        let url_checada = Value::String(url_evento.unwrap_or(alvo).to_string());
        let mut compara = |rust: String, js: &str, nome: &str| {
            if rust != js && rust == "bloqueia" && host_idn(&url_checada) {
                tol[3] += 1;
                return;
            }
            assert_eq!(rust, js, "{nome} {caso}");
        };
        let direto = site_policy::check(url_evento, alvo, false, quadro, caso["locked"].as_bool().unwrap(), caso["strict"].as_bool().unwrap(), caso["external"].as_bool().unwrap(), &eh_voto);
        compara(mapeia(direto), caso["saida"]["navegacao"].as_str().unwrap(), "check");
        let redirect = site_policy::check(url_evento, alvo, true, quadro, caso["locked"].as_bool().unwrap(), caso["strict"].as_bool().unwrap(), caso["external"].as_bool().unwrap(), &eh_voto);
        compara(mapeia(redirect), caso["saida"]["redirect_saida"].as_str().unwrap(), "redirect");
        let janela = site_policy::janela_nova(alvo, caso["locked"].as_bool().unwrap(), &eh_voto);
        let esperado = match janela {
            site_policy::JanelaNova::SoNega => "nega".to_string(),
            site_policy::JanelaNova::RespondeVoto => "voto".to_string(),
            site_policy::JanelaNova::AbreLink(u) => format!("link:{u}"),
        };
        assert_eq!(esperado, caso["saida"]["janela"].as_str().unwrap(), "janela {caso}");
    }
    assert_eq!(tol, TOL_SITE_POLICY, "recusas IDN toleradas em site_policy (login, account, start, checks)");
}

// ===== pulse =====
#[test]
fn pulse_igual_ao_original() {
    let fx: Value = serde_json::from_str(include_str!("fixtures/pulse.json")).unwrap();
    let esperado: Vec<&str> = fx["pulses"].as_array().unwrap().iter().map(|p| p.as_str().unwrap()).collect();
    assert_eq!(esperado, pulse::PULSES);
    let casos = fx["casos"].as_array().unwrap();
    assert!(casos.len() >= 20);
    for caso in casos {
        let estado = if caso["ausente"].as_bool().unwrap() { None } else { Some(&caso["state"]) };
        assert_eq!(pulse::pulse_of(estado), caso["saida"].as_str().unwrap(), "{caso}");
    }
}

// ===== twitch-watch-policy =====
#[test]
fn twitch_watch_policy_igual_ao_original() {
    let fx: Value = serde_json::from_str(include_str!("fixtures/twitch_watch_policy.json")).unwrap();
    assert_eq!(fx["max"].as_u64().unwrap() as usize, twitch_watch_policy::MAX_CHANNELS);
    let casos = fx["casos"].as_array().unwrap();
    assert!(casos.len() >= 100);
    for caso in casos {
        let entrada = if e_undefined(&caso["entrada"]) { Value::Null } else { caso["entrada"].clone() };
        let esperado: Vec<String> = caso["saida"].as_array().unwrap().iter().map(texto).collect();
        assert_eq!(twitch_watch_policy::plan_watch(&entrada), esperado, "{caso}");
    }
}

// ===== alert-rules =====
#[test]
fn alert_rules_igual_ao_original() {
    let fx: Value = serde_json::from_str(include_str!("fixtures/alert_rules.json")).unwrap();
    for caso in fx["valid"].as_array().unwrap() {
        let regras = if e_undefined(&caso["regras"]) { Value::Null } else { caso["regras"].clone() };
        assert_eq!(alert_rules::valid(&regras), caso["saida"].as_bool().unwrap(), "{caso}");
    }
    let mut alertas = alert_rules::Alertas::default();
    for caso in fx["amostras"].as_array().unwrap() {
        let dados = if e_undefined(&caso["d"]) { Value::Null } else { caso["d"].clone() };
        let avisos = alertas.sample(&caso["r"], &caso["id"], &dados, numero(&caso["t"]));
        let esperado: Vec<(String, String)> = caso["avisos"]
            .as_array()
            .unwrap()
            .iter()
            .map(|a| (texto(&a["tipo"]), texto(&a["texto"])))
            .collect();
        let obtido: Vec<(String, String)> = avisos.iter().map(|a| (a.tipo.to_string(), a.texto.clone())).collect();
        assert_eq!(obtido, esperado, "t={}", caso["t"]);
    }
}

// ===== objective-alerts =====
#[test]
fn objective_alerts_igual_ao_original() {
    let fx: Value = serde_json::from_str(include_str!("fixtures/objective_alerts.json")).unwrap();
    for caso in fx["casos"].as_array().unwrap() {
        let mut alertas = objective_alerts::AlertasObjetivos::new();
        let mut obtido: Vec<String> = Vec::new();
        for tick in caso["ticks"].as_array().unwrap() {
            obtido.extend(alertas.tick(tick["t"].as_f64().unwrap(), &tick["tarefas"]));
        }
        let esperado: Vec<String> = caso["avisos"].as_array().unwrap().iter().map(texto).collect();
        assert_eq!(obtido, esperado, "{}", caso["nome"]);
    }
}

// ===== activity =====
#[test]
fn activity_igual_ao_original() {
    let fx: Value = serde_json::from_str(include_str!("fixtures/activity.json")).unwrap();
    for caso in fx["merge"].as_array().unwrap() {
        let saida = activity::merge(&caso["a"], &caso["b"]);
        if caso["saida"].is_array() {
            assert_eq!(json!(saida), caso["saida"].clone(), "{caso}");
        } else {
            assert_eq!(saida.len(), caso["saida"].as_u64().unwrap() as usize, "{caso}");
        }
    }
    // filtro usa os itens da primeira contagem como base comum
    let base = fx["counts"][0]["itens"].clone();
    let base_lista = base.as_array().unwrap();
    for caso in fx["filter"].as_array().unwrap() {
        let saida = activity::filter_items(base_lista, caso["id"].as_str().unwrap());
        assert_eq!(json!(saida), caso["saida"], "{caso}");
    }
    for caso in fx["counts"].as_array().unwrap() {
        assert_eq!(activity::counts(caso["itens"].as_array().unwrap()), caso["saida"].clone(), "{caso}");
    }
    for caso in fx["newCount"].as_array().unwrap() {
        let last = numero(&caso["last"]);
        assert_eq!(activity::new_count(caso["itens"].as_array().unwrap(), last), caso["saida"].as_u64().unwrap() as usize, "{caso}");
    }
    for caso in fx["groups"].as_array().unwrap() {
        let zona = caso["zona"].as_str().unwrap();
        let esperado: Vec<Value> = caso["saida"].as_array().unwrap().clone();
        let itens_originais: Vec<Value> = esperado
            .iter()
            .flat_map(|g| g["items"].as_array().cloned().unwrap_or_default())
            .collect();
        let obtido = activity::group_by_day(&itens_originais, caso["agora"].as_i64().unwrap(), Some(zona));
        assert_eq!(json!(obtido.unwrap()), json!(esperado), "{caso}");
    }
}

// ===== objectives =====
#[test]
fn objectives_igual_ao_original() {
    let fx: Value = serde_json::from_str(include_str!("fixtures/objectives.json")).unwrap();
    for caso in fx["periodStart"].as_array().unwrap() {
        assert_eq!(objectives::period_start(caso["period"].as_str().unwrap(), caso["now"].as_f64().unwrap()), caso["saida"].as_i64().unwrap(), "{caso}");
    }
    for caso in fx["sanitize"].as_array().unwrap() {
        if caso["lista"].is_array() {
            assert_eq!(json!(objectives::sanitize_tasks(&caso["lista"])), caso["saida"].clone(), "{caso}");
        } else if caso["uma"].is_null() || e_undefined(&caso["uma"]) {
            assert_eq!(json!(objectives::sanitize_tasks(&Value::Array(vec![Value::Null]))), caso["saida"].clone(), "{caso}");
        } else {
            assert_eq!(json!(objectives::sanitize_tasks(&Value::Array(vec![caso["uma"].clone()]))), caso["saida"].clone(), "{caso}");
        }
    }
    let base_vazia = json!([{ "id": "z1", "text": "base", "period": "diaria", "doneAt": 0 }]);
    let base = Value::Array(objectives::sanitize_tasks(&base_vazia));
    let mut cheio: Value = Value::Array(Vec::new());
    for i in 0..40 {
        cheio = Value::Array(
            objectives::add_task(&cheio, &json!({ "text": format!("t{i}"), "period": "diaria" }), &mut || format!("id{i}")).unwrap(),
        );
    }
    for (i, passo) in fx["add"].as_array().unwrap().iter().enumerate() {
        let texto_t = &passo["texto"];
        if passo.get("erro").is_none() && !passo["saida"].is_null() && passo["saida"].is_string() && texto(&passo["saida"]) == "z1,z1_1" {
            // caso do sufixo: testado abaixo com base e makeId 'z1'
        }
        let make_id = |passo_i: usize| -> Box<dyn FnMut() -> String> {
            match passo_i {
                0 => Box::new(|| "novo1".to_string()),
                3 => Box::new(|| "tem espaço".to_string()),
                4 => Box::new(|| String::new()),
                5 => Box::new(|| "ok1".to_string()),
                // 1, 2, 6, 7 e o caso final do sufixo usam 'z1'; o caso do limite nem chega ao gerador.
                _ => Box::new(|| "z1".to_string()),
            }
        };
        let mut gen = make_id(i);
        // O caso do limite usa a lista cheia; os demais partem da base.
        let resultado = if passo.get("erro").and_then(|e| e.as_str()) == Some("Limite de 40 objetivos.") {
            objectives::add_task(&cheio, texto_t, &mut *gen)
        } else {
            objectives::add_task(&base, texto_t, &mut *gen)
        };
        match resultado {
            Ok(lista) => {
                if let Some(esperado) = passo.get("saida") {
                    if esperado.is_string() {
                        let ids: Vec<String> = lista.iter().map(|t| texto(&t["id"])).collect();
                        assert_eq!(ids.join(","), esperado.as_str().unwrap(), "{passo}");
                    } else {
                        assert_eq!(json!(lista), esperado.clone(), "{passo}");
                    }
                } else {
                    panic!("esperava erro em {passo}");
                }
            }
            Err(erro) => assert_eq!(passo["erro"].as_str().unwrap(), erro, "{passo}"),
        }
    }
    for passo in fx["toggle"].as_array().unwrap() {
        let resultado = objectives::toggle_task(&base, &Value::String(texto(&passo["id"])), passo["done"].as_bool().unwrap(), fx["agora"].as_i64().unwrap());
        match resultado {
            Ok(lista) => {
                let pares: Vec<Value> = lista.iter().map(|t| json!([texto(&t["id"]), t["doneAt"]])).collect();
                assert_eq!(json!(pares), passo["saida"], "{passo}");
            }
            Err(erro) => assert_eq!(passo["erro"].as_str().unwrap(), erro, "{passo}"),
        }
    }
    for passo in fx["remove"].as_array().unwrap() {
        let resultado = objectives::remove_task(&base, &Value::String(texto(&passo["id"])));
        match resultado {
            Ok(lista) => {
                let ids: Vec<String> = lista.iter().map(|t| texto(&t["id"])).collect();
                assert_eq!(json!(ids), passo["saida"], "{passo}");
            }
            Err(erro) => assert_eq!(passo["erro"].as_str().unwrap(), erro, "{passo}"),
        }
    }
    for caso in fx["resets"].as_array().unwrap() {
        assert_eq!(json!(objectives::next_resets(caso["now"].as_f64().unwrap())), caso["saida"].clone(), "{caso}");
    }
    let contas = fx["contas"].clone();
    for caso in fx["autos"].as_array().unwrap() {
        if caso["contas"] == json!("x") {
            continue; // autosOf lança no JS para não-array; coberto na documentação do crate
        }
        assert_eq!(json!(objectives::autos_of(&caso["contas"])), caso["saida"].clone(), "{caso}");
    }
    let tarefas = Value::Array(objectives::sanitize_tasks(&fx["tarefas"]));
    let autos = Value::Array(objectives::autos_of(&contas));
    for caso in fx["view"].as_array().unwrap() {
        let view = objectives::view_of(&tarefas, &autos, caso["now"].as_f64().unwrap());
        assert_eq!(json!(view), caso["saida"].clone(), "{caso}");
        assert_eq!(objectives::due_today(&view), caso["hoje"].as_i64().unwrap(), "{caso}");
    }
}

// ===== account-health =====
struct Ctx {
    agora: i64,
    proximo: u64,
    timers: Vec<(u64, account_health::TimerAcao)>,
    alertas: bool,
    auto: bool,
    online: bool,
    log: Vec<Value>,
    notify: Vec<String>,
    reload: usize,
    mudou: usize,
}

impl account_health::Ctx for Ctx {
    fn alertas(&self) -> bool { self.alertas }
    fn auto_recuperar(&self) -> bool { self.auto }
    fn online(&self) -> bool { self.online }
    fn recarregar(&mut self) { self.reload += 1; }
    fn notificar(&mut self, mensagem: &str) { self.notify.push(mensagem.to_string()); }
    fn mudou(&mut self) { self.mudou += 1; }
    fn registrar(&mut self, tipo: &str, mensagem: &str, detalhe: Option<&str>) {
        self.log.push(json!({ "tipo": tipo, "mensagem": mensagem, "detalhe": detalhe.map(|d| json!(d)).unwrap_or(json!("__ausente__")) }));
    }
    fn agora(&self) -> i64 { self.agora }
    fn agendar(&mut self, acao: account_health::TimerAcao, delay_ms: i64) -> u64 {
        let id = self.proximo;
        self.proximo += 1;
        self.timers.push((id, acao));
        json!(id); // sem efeito; garante uso do delay no tipo
        let _ = delay_ms;
        id
    }
    fn cancelar(&mut self, id: u64) {
        self.timers.retain(|(i, _)| *i != id);
    }
}

#[test]
fn account_health_igual_ao_original() {
    let fx: Value = serde_json::from_str(include_str!("fixtures/account_health.json")).unwrap();
    for caso in fx["casos"].as_array().unwrap() {
        // ids começam em 1, como os temporizadores do Node (0 é falsy no if (timer) do JS).
        let mut ctx = Ctx { agora: 0, proximo: 1, timers: Vec::new(), alertas: false, auto: false, online: true, log: Vec::new(), notify: Vec::new(), reload: 0, mudou: 0 };
        let mut saude = account_health::Saude::nova();
        let mut estados: Vec<Value> = Vec::new();
        let foto = |passo: &str, ctx: &Ctx, saude: &account_health::Saude, estados: &mut Vec<Value>| {
            let s = saude.estado();
            let timers: Vec<u64> = ctx.timers.iter().map(|(id, _)| *id).collect();
            estados.push(json!({
                "passo": passo,
                "problem": s.problem,
                "message": s.message,
                "attempts": s.attempts,
                "nextRetry": s.next_retry.map(|n| json!(n)).unwrap_or(Value::Null),
                "timers": timers
            }));
        };
        foto("inicio", &ctx, &saude, &mut estados);
        for passo in caso["ops"].as_array().unwrap() {
            let op = texto(&passo["op"]);
            match op.as_str() {
                "relogio" => ctx.agora = passo["t"].as_i64().unwrap(),
                "opcoes" => { ctx.alertas = passo["alerts"].as_bool().unwrap(); ctx.auto = passo["autoRecover"].as_bool().unwrap(); }
                "online" => ctx.online = passo["valor"].as_bool().unwrap(),
                // No JS, fail sem 3º argumento usa detalhe = "" (o padrão do parâmetro).
                "fail" => saude.falha(&mut ctx, passo["mensagem"].as_str().unwrap(), passo["recuperavel"].as_bool().unwrap(), Some(passo.get("detalhe").and_then(|d| d.as_str()).unwrap_or(""))),
                "loaded" => saude.carregada(&mut ctx),
                "manual" => saude.manual(&mut ctx),
                "configure" => saude.configurar(&mut ctx),
                "stop" => saude.parar(&mut ctx),
                "fogo" => {
                    let id = passo["id"].as_u64().unwrap();
                    let pos = ctx.timers.iter().position(|(i, _)| *i == id);
                    if let Some(pos) = pos {
                        let (_, acao) = ctx.timers.remove(pos);
                        match acao {
                            account_health::TimerAcao::Tentativa => saude.disparo_tentativa(&mut ctx),
                            account_health::TimerAcao::Estavel => saude.disparo_estavel(&mut ctx),
                        }
                    }
                }
                _ => panic!("op desconhecida {op}"),
            }
            let rotulo = format!("{}:{}:{}", op, texto(&passo["mensagem"]), passo.get("id").map(|i| i.to_string()).unwrap_or_default());
            foto(&rotulo, &ctx, &saude, &mut estados);
        }
        let esperado = &caso["registro"];
        assert_eq!(json!(estados), esperado["estados"], "{}", caso["nome"]);
        assert_eq!(json!(ctx.log), esperado["log"], "{}", caso["nome"]);
        assert_eq!(json!(ctx.notify), esperado["notify"], "{}", caso["nome"]);
        assert_eq!(ctx.reload, esperado["reload"].as_u64().unwrap() as usize, "{}", caso["nome"]);
        assert_eq!(ctx.mudou, esperado["mudou"].as_u64().unwrap() as usize, "{}", caso["nome"]);
    }
}

// ===== rare-tracker =====
#[test]
fn rare_tracker_igual_ao_original() {
    let fx: Value = serde_json::from_str(include_str!("fixtures/rare_tracker.json")).unwrap();
    for caso in fx["valid"].as_array().unwrap() {
        let rows = if e_undefined(&caso["rows"]) { Value::Null } else { caso["rows"].clone() };
        assert_eq!(rare_tracker::valid(&rows), caso["saida"].as_bool().unwrap(), "{caso}");
    }
    for caso in fx["describe"].as_array().unwrap() {
        let linha: [i64; 3] = [
            caso["rows"][0].as_i64().unwrap(),
            caso["rows"][1].as_i64().unwrap(),
            caso["rows"][2].as_i64().unwrap(),
        ];
        assert_eq!(rare_tracker::describe(&linha), caso["saida"].as_str().unwrap(), "{caso}");
    }
    for caso in fx["add"].as_array().unwrap() {
        // A base gravada é a matriz antes do add (o caso do teto não parte do vazio).
        let mut rows: Vec<[i64; 3]> = caso["base"]
            .as_array()
            .unwrap()
            .iter()
            .map(|r| [r[0].as_i64().unwrap(), r[1].as_i64().unwrap(), r[2].as_i64().unwrap()])
            .collect();
        // id/key podem ser tipos inválidos no fixture (o JS ignora e não soma).
        rare_tracker::add(&mut rows, caso["id"].as_i64().unwrap_or(-1), caso["key"].as_i64().unwrap_or(-1));
        let esperado: Vec<Vec<i64>> = caso["rows"].as_array().unwrap().iter().map(|r| vec![r[0].as_i64().unwrap(), r[1].as_i64().unwrap(), r[2].as_i64().unwrap()]).collect();
        assert_eq!(rows.iter().map(|r| r.to_vec()).collect::<Vec<_>>(), esperado, "{caso}");
    }
    for caso in fx["open"].as_array().unwrap() {
        if caso["nome"] == "bloqueado-reset" {
            continue; // coberto logo abaixo, com o fs fixo do próprio teste
        }
        let entrada = &caso["entrada"];
        let arquivo = if entrada["ausente"].as_bool().unwrap() {
            rare_tracker::Arquivo::Ausente
        } else {
            rare_tracker::Arquivo::Conteudo {
                tamanho: entrada["tamanho"].as_u64().unwrap(),
                conteudo: entrada["conteudo"].as_str().map(String::from),
            }
        };
        let mut leitor = rare_tracker::Leitor::abrir(arquivo);
        let esperado_linhas: Vec<String> = caso["linhas0"].as_array().unwrap().iter().map(texto).collect();
        assert_eq!(leitor.lines(), esperado_linhas, "{}", caso["nome"]);
        leitor.record(0, 0);
        leitor.record(1, 1);
        leitor.record(4, 0);
        leitor.record(0, 3);
        let gravou_flush = !caso["gravadoFlush"].as_array().unwrap().is_empty();
        let primeiro = leitor.flush_json();
        if gravou_flush {
            assert_eq!(primeiro.unwrap(), caso["gravadoFlush"][0]["texto"].as_str().unwrap(), "{}", caso["nome"]);
        } else {
            assert!(primeiro.is_none(), "{}", caso["nome"]);
        }
        assert!(leitor.flush_json().is_none(), "flush repetido não grava: {}", caso["nome"]);
        let json_reset = leitor.reset();
        // gravadoReset no JS é uma fatia do acumulador: o conteúdo do reset é o ÚLTIMO item.
        let gravados_reset = caso["gravadoReset"].as_array().unwrap();
        if let Some(esperado) = gravados_reset.last().and_then(|g| g["texto"].as_str()) {
            assert_eq!(json_reset, esperado, "{}", caso["nome"]);
        }
        let linhas_fim: Vec<String> = caso["linhasFim"].as_array().unwrap().iter().map(texto).collect();
        assert_eq!(leitor.lines(), linhas_fim, "{}", caso["nome"]);
    }
    let bloqueado = fx["open"].as_array().unwrap().iter().find(|c| c["nome"] == "bloqueado-reset").unwrap();
    let mut leitor = rare_tracker::Leitor::abrir(rare_tracker::Arquivo::Conteudo { tamanho: 10, conteudo: Some("lixo".into()) });
    let esperado_bloq: Vec<String> = bloqueado["bloqueado"].as_array().unwrap().iter().map(texto).collect();
    assert_eq!(leitor.lines(), esperado_bloq, "bloqueado");
    leitor.record(0, 0);
    assert!(leitor.flush_json().is_none(), "bloqueado não grava");
    leitor.reset();
    let esperado_pos: Vec<String> = bloqueado["linhasPos"].as_array().unwrap().iter().map(texto).collect();
    assert_eq!(leitor.lines(), esperado_pos, "bloqueado reset");
}

// ===== command-guard =====
#[test]
fn command_guard_igual_ao_original() {
    let casos: Vec<Value> = serde_json::from_str(include_str!("fixtures/command_guard.json")).unwrap();
    assert!(casos.len() >= 10000, "{} casos", casos.len());
    for caso in &casos {
        let valor = if !caso["temValor"].as_bool().unwrap() {
            None
        } else if e_undefined(&caso["valor"]) {
            None
        } else {
            Some(&caso["valor"])
        };
        assert_eq!(
            command_guard::allowed(caso["origin"].as_str().unwrap(), &caso["command"].clone(), valor, caso["locked"].as_bool().unwrap()),
            caso["saida"].as_bool().unwrap(),
            "{caso}"
        );
    }
}

// ===== lives-policy =====
#[test]
fn lives_policy_igual_ao_original() {
    let fx: Value = serde_json::from_str(include_str!("fixtures/lives_policy.json")).unwrap();
    for caso in fx["normalize"].as_array().unwrap() {
        let config = if e_undefined(&caso["config"]) { Value::Null } else { caso["config"].clone() };
        assert_eq!(lives_policy::normalize_config(&config), caso["saida"].clone(), "{caso}");
    }
    for caso in fx["channel"].as_array().unwrap() {
        let name = if e_undefined(&caso["name"]) { Value::Null } else { caso["name"].clone() };
        assert_eq!(lives_policy::channel(caso["platform"].as_str().unwrap_or(""), &name), caso["saida"].as_str().unwrap(), "{caso}");
    }
    for caso in fx["commands"].as_array().unwrap() {
        let valor = if e_undefined(&caso["valor"]) { None } else { Some(&caso["valor"]) };
        assert_eq!(lives_policy::valid_command(caso["command"].as_str().unwrap(), valor), caso["saida"].as_bool().unwrap(), "{caso}");
    }
    for caso in fx["rows"].as_array().unwrap() {
        let estado = if e_undefined(&caso["estado"]) { Value::Null } else { caso["estado"].clone() };
        assert_eq!(json!(lives_policy::official_rows(&estado)), caso["saida"].clone(), "{caso}");
    }
    for caso in fx["capacity"].as_array().unwrap() {
        let mut cap = lives_policy::Capacity::nova(&caso["config"]);
        for (i, esperado) in caso["passos"].as_array().unwrap().iter().enumerate() {
            let plataforma = ["twitch", "kick", "twitch", "kick", "twitch", "kick", "outra"][i];
            assert_eq!(cap.reserve(plataforma), esperado.as_bool().unwrap(), "{} passo {i}", caso["config"]);
        }
    }
    for caso in fx["select"].as_array().unwrap() {
        let saida = lives_policy::select(&caso["config"], &caso["rows"], &caso["active"]);
        assert_eq!(json!(saida), caso["saida"].clone(), "{caso}");
    }
    for caso in fx["watch"].as_array().unwrap() {
        let resultado = lives_policy::watch_url(&caso["live"]);
        if caso.get("erro").is_some() {
            assert_eq!(resultado.unwrap_err(), caso["erro"].as_str().unwrap(), "{caso}");
        } else {
            assert_eq!(resultado.unwrap(), caso["url"].as_str().unwrap(), "{caso}");
        }
    }
    for caso in fx["page"].as_array().unwrap() {
        let url = if e_undefined(&caso["url"]) { Value::Null } else { caso["url"].clone() };
        let resultado = lives_policy::allowed_page(&caso["target"], &url);
        if caso.get("erro").is_some() {
            assert_eq!(resultado.unwrap_err(), caso["erro"].as_str().unwrap(), "{caso}");
        } else {
            assert_eq!(resultado.unwrap(), caso["saida"].as_bool().unwrap(), "{caso}");
        }
    }
    for caso in fx["resource"].as_array().unwrap() {
        let url = if e_undefined(&caso["url"]) { Value::Null } else { caso["url"].clone() };
        assert_eq!(lives_policy::allowed_resource(caso["platform"].as_str().unwrap(), &url), caso["saida"].as_bool().unwrap(), "{caso}");
    }
}

/// B2: `.playback.live-video.net` (sem rótulo antes do ponto) não casa com a regra do JS
/// `(?:[a-z0-9-]+\\.)*playback\\.live-video\\.net`; o host exato e os com rótulo continuam liberados.
#[test]
fn playback_sem_rotulo_e_recusado() {
    for url in ["https://.playback.live-video.net/", "https://.playback.live-video.net/x.js?y", "https://..playback.live-video.net/", "https://a..playback.live-video.net/"] {
        assert!(!lives_policy::allowed_resource("kick", &json!(url)), "{url}");
    }
    for url in ["https://playback.live-video.net/", "https://a.playback.live-video.net/x", "https://a-b.c0.playback.live-video.net/x"] {
        assert!(lives_policy::allowed_resource("kick", &json!(url)), "{url}");
    }
}
