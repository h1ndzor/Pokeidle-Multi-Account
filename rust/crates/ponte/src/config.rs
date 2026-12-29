//! Preferências do app: os padrões e a carga campo a campo que hoje ficam em `src/main.js` (de `let config = {` até
//! `config = loaded`). Cada campo com regra própria é validado pelo crate que já a portou.
use crate::js::{inteiro, para_js, sim};
use hunt::auto_hunt;
use jogo::hunt_v2;
use kick::priority::valid_priority;
use lives::twitch_farm;
use preferencias::validadores::{BROWSER_IDS, TORRE_TARGETS};
use registro::js::{cortar, trim};
use regras::{alert_rules, jsurl, mobile_rules, objectives, varias_rules};
use remoto::remote_alerts::{CHANNELS, DEFAULT_TYPES};
use serde_json::{json, Map, Value};
use util::{appearance, hidden_economy, light_mode, performance_profiles, quiet_hours, schedule, setup, shortcuts, ui_layout, update_channel};

const MEMORY_LIMITS: [f64; 5] = [400.0, 500.0, 600.0, 800.0, 1000.0];
const MEMORY_HOURS: [f64; 9] = [0.0, 0.5, 1.0, 2.0, 4.0, 6.0, 8.0, 12.0, 24.0];
/// `ENTRY_HOUR` e `REMIND_HOUR` de `src/torre-auto.js`.
const HORA_ENTRADA: i64 = 18;
const HORA_LEMBRETE: i64 = 16;
/// `key in loaded` do JavaScript também enxerga o que todo objeto herda.
const HERDADOS: [&str; 12] = [
    "constructor", "__defineGetter__", "__defineSetter__", "hasOwnProperty", "__lookupGetter__", "__lookupSetter__", "isPrototypeOf",
    "propertyIsEnumerable", "toString", "valueOf", "__proto__", "toLocaleString",
];

fn objeto<const N: usize>(pares: [(&str, bool); N]) -> Value {
    Value::Object(pares.into_iter().map(|(k, v)| (k.to_string(), Value::Bool(v))).collect())
}

fn twitch(salvo: &Value) -> Value {
    let c = twitch_farm::normalize_config(salvo);
    json!({ "enabled": c.enabled, "acceptedRisk": c.accepted_risk, "autoClaim": c.auto_claim, "channel": c.channel })
}

/// Os valores de fábrica. `existe` diz se já havia arquivo (decide se o assistente inicial aparece).
pub fn padrao(existe: bool) -> Value {
    json!({
        "estritoSites": false, "setupDone": setup::completed(existe, &Value::Null), "shortcuts": shortcuts::defaults(),
        "appearance": appearance::appearance_of(&Value::Null), "performanceProfile": "Equilibrado", "schedules": schedule::normalize(&Value::Null),
        "rail": ui_layout::normalize_rail(&Value::Null), "focusColumn": ui_layout::normalize_rail(&Value::Null), "twitch": twitch(&Value::Null),
        "objectives": { "tasks": [] }, "accountCount": 4, "viewMode": "grid", "alerts": true, "autoRecover": false,
        "names": ["Conta 1", "Conta 2", "Conta 3", "Conta 4"], "colors": ["#6ee7b7", "#60a5fa", "#fbbf24", "#c084fc"], "economy": false,
        "trayMode": false, "startWithWindows": false, "lightMode": false, "lightPinned": [false, false, false, false],
        "enabled": [true, true, true, true], "url": "https://pokeidle.io", "zoom": [1, 1, 1, 1], "zoomFull": [1, 1, 1, 1],
        "muted": [false, false, false, false], "browsers": ["default", "default", "default", "default"], "keepAwake": false,
        "sniper": { "enabled": [true, true, true, true], "autoUpdate": true }, "hiddenEconomy": false, "huntV2": hunt_v2::carregar(&Value::Null),
        "autoHunt": [false, false, false, false], "huntAttempts": [[], [], [], []], "hunt": { "enabled": [true, true, true, true], "autoUpdate": true },
        "notify": { "quedas": true, "lenta": true, "shiny": true, "p5": true, "drop": true, "sniper": true, "reminders": true, "lives": false,
            "liveEnded": false, "estoque": false, "kick": true, "objetivos": true },
        "memory": { "enabled": true, "limitMb": 500, "hours": 0 }, "votedAt": [0, 0, 0, 0], "window": null, "reportBounds": null, "miniReport": false,
        "estoqueResumoAt": [0, 0, 0, 0], "estoqueResumoTentativaEm": [0, 0, 0, 0], "torreEscolha": [false, false, false, false],
        "torreSwap": { "enabled": [false, false, false, false] }, "passeAuto": [false, false, false, false],
        "torreAuto": { "enabled": [false, false, false, false], "alvo": [10, 10, 10, 10], "done": ["", "", "", ""], "hour": [HORA_ENTRADA, HORA_ENTRADA, HORA_ENTRADA, HORA_ENTRADA],
            "remind": [true, true, true, true], "remindHour": [HORA_LEMBRETE, HORA_LEMBRETE, HORA_LEMBRETE, HORA_LEMBRETE] },
        "passeRemind": [true, true, true, true], "accountAlerts": { "windows": [true, true, true, true], "remote": [true, true, true, true] },
        "alertRules": [], "periodSummary": { "daily": false, "weekly": false, "hour": 22 }, "quietHours": quiet_hours::defaults(), "privateAlerts": false,
        "order": [0, 1, 2, 3], "seenVersion": "", "mobileAccess": mobile_rules::preferences(&Value::Null), "mobileActionsEnabled": false,
        "kick": { "priorityEnabled": false, "priority": [], "enabled": false, "account": 3, "autoSwitch": true, "autoReload": true, "dailyReward": true, "token": "" },
        "remote": { "channel": "off", "secret": "", "chat": "", "types": objeto(DEFAULT_TYPES) },
    })
}

/// A recarga automática por memória ainda não existe no app em Rust, então a opção abre sempre desligada. `padrao` e
/// `montar` mantêm a paridade com o app atual (conferida por fixture), em que ela vem ligada: as versões anteriores deste
/// app gravavam esse `true` sem ninguém ter escolhido, e ele não pode ligar a recarga sozinho quando ela existir. Os
/// limites do arquivo ficam.
pub fn desligar_recarga_por_memoria(c: &mut Value) {
    c["memory"]["enabled"] = false.into();
    // O nome do perfil acompanha a mudança pelo critério da tela (só os valores que agem): neste app a recarga por
    // memória não existe, e um "Equilibrado" ou "Noite" salvo não pode sumir só porque ela está desligada. O que vai
    // para o arquivo continua como no app atual (`texto`/`perfil_ativo`), conferido por fixture.
    c["performanceProfile"] = performance_profiles::active_sem_memoria(c).ok().flatten().map_or(Value::Null, Value::String);
}

/// A recuperação automática de página saiu das telas (e do app atual): sem controle visível para desligar, um `true`
/// antigo no arquivo não pode recarregar sozinho. Fica sempre desligada; a próxima gravação já escreve `false`.
pub fn desligar_recuperacao_automatica(c: &mut Value) {
    c["autoRecover"] = false.into();
}

/// Lista com exatamente quatro itens; qualquer outra coisa não entra.
fn quatro(v: &Value) -> Option<&Vec<Value>> {
    v.as_array().filter(|a| a.len() == 4)
}

/// Troca os quatro itens de `destino` pelo que `f(valor salvo, valor atual)` devolver.
fn por_conta(destino: &mut Value, salvo: &Value, f: impl Fn(&Value, &Value) -> Value) {
    if let Some(lista) = quatro(salvo) {
        let novo: Vec<Value> = lista.iter().enumerate().map(|(i, v)| f(v, &destino[i])).collect();
        *destino = Value::Array(novo);
    }
}

fn nao_falso(v: &Value, _: &Value) -> Value {
    Value::Bool(*v != Value::Bool(false))
}

fn so_verdadeiro(v: &Value, _: &Value) -> Value {
    Value::Bool(sim(v))
}

fn booleano_ou_ligado(v: &Value, _: &Value) -> Value {
    Value::Bool(v.as_bool().unwrap_or(true))
}

fn um_de(v: &Value, lista: &[f64]) -> bool {
    v.as_f64().is_some_and(|n| lista.contains(&n))
}

/// `Math.min(2, Math.max(0.5, z))`, ou 1 para o que não é número.
fn limitar_zoom(v: &Value, _: &Value) -> Value {
    v.as_f64().map_or(json!(1), |z| if (0.5..=2.0).contains(&z) { v.clone() } else { crate::js::numero(z.clamp(0.5, 2.0)) })
}

/// Instante guardado: inteiro seguro e positivo; o resto recomeça do zero.
fn instante(v: &Value, _: &Value) -> Value {
    if v.as_f64().is_some_and(|n| n.fract() == 0.0 && n > 0.0 && n <= registro::js::MAX_SEGURO) { v.clone() } else { json!(0) }
}

fn dia_iso(v: &Value) -> bool {
    v.as_str().is_some_and(|s| {
        let b = s.as_bytes();
        b.len() == 10 && b.iter().enumerate().all(|(i, c)| if i == 4 || i == 7 { *c == b'-' } else { c.is_ascii_digit() })
    })
}

pub fn cor_valida(v: &Value) -> bool {
    v.as_str().is_some_and(|s| s.len() == 7 && s.starts_with('#') && s.bytes().skip(1).all(|b| b.is_ascii_hexdigit()))
}

/// Copia as chaves booleanas conhecidas de `salvo`.
fn booleanos(destino: &mut Value, salvo: &Value, chaves: &[&str]) {
    for k in chaves {
        if salvo[k].is_boolean() {
            destino[k] = salvo[k].clone();
        }
    }
}

fn chaves(v: &Value) -> Vec<String> {
    v.as_object().map(|o| o.keys().cloned().collect()).unwrap_or_default()
}

/// O ÚNICO lugar em que a escolha da /hunt por conta é lida do disco: a impressão da cópia em que a pessoa a ligou, só se
/// `hunt.enabled` salvo for exatamente quatro booleanos. Qualquer outra forma (ausente, null, curta, longa, com um item que
/// não seja `true`/`false`) invalida a escolha inteira, inclusive as contas com `true`: sem a impressão, `hunt.enabled` não
/// liga nada (o `true` de fábrica e o das versões antigas ficam como no app atual, pela paridade do arquivo). Ver
/// `extensoes::ligada`, que só a compara.
fn escolha_da_hunt(salvo: &Value) -> Option<&str> {
    let quatro_booleanos = quatro(&salvo["enabled"]).is_some_and(|l| l.iter().all(Value::is_boolean));
    let impressao = salvo["impressao"].as_str().filter(|x| x.len() == 64 && x.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)));
    impressao.filter(|_| quatro_booleanos)
}

/// Monta as preferências a partir do objeto salvo. O que não serve fica no padrão; chaves de versões mais novas do app
/// passam como estão, para não se perderem ao salvar.
pub fn montar(salvo: &Value, agora: f64) -> Value {
    let mut c = padrao(true);
    let s = |k: &str| salvo.get(k).unwrap_or(&Value::Null);
    let presente = |k: &str| salvo.get(k).filter(|v| v.is_object());

    c["estritoSites"] = sim(s("estritoSites")).into();
    c["setupDone"] = setup::completed(true, salvo).into();
    if shortcuts::valid(s("shortcuts")) {
        c["shortcuts"] = s("shortcuts").clone();
    }
    if update_channel::valid(s("updateChannel")) {
        c["updateChannel"] = s("updateChannel").clone();
    }
    c["mobileAccess"] = mobile_rules::preferences(s("mobileAccess"));
    c["appearance"] = appearance::appearance_of(s("appearance"));
    c["rail"] = ui_layout::normalize_rail(s("rail"));
    c["focusColumn"] = ui_layout::normalize_rail(s("focusColumn"));
    c["twitch"] = twitch(s("twitch"));
    c["objectives"] = json!({ "tasks": objectives::sanitize_tasks(&s("objectives")["tasks"]) });
    // A autorização de troca nunca vem do disco (hunt_v2::carregar volta sempre a "sugerir").
    c["huntV2"] = hunt_v2::carregar(s("huntV2")).into();
    c["huntAttempts"] = auto_hunt::history(salvo.get("huntAttempts"), agora);
    c["schedules"] = schedule::normalize(s("schedules")).into();
    c["accountCount"] = json!(if s("accountCount").as_f64() == Some(3.0) { 3 } else { 4 });
    c["viewMode"] = ui_layout::normalize_view_mode(s("viewMode")).into();
    c["alerts"] = (*s("alerts") != Value::Bool(false)).into();
    por_conta(&mut c["names"], s("names"), |v, atual| match v.as_str().map(trim) {
        Some(n) if !n.is_empty() => cortar(n, 24).into(),
        _ => atual.clone(),
    });
    por_conta(&mut c["colors"], s("colors"), |v, atual| if cor_valida(v) { v.clone() } else { atual.clone() });
    c["lightMode"] = light_mode::normalize_light(s("lightMode")).into();
    c["lightPinned"] = light_mode::normalize_pinned(s("lightPinned")).into();
    for k in ["mobileActionsEnabled", "autoRecover", "startWithWindows", "trayMode", "economy", "keepAwake", "miniReport"] {
        c[k] = sim(s(k)).into();
    }
    c["hiddenEconomy"] = hidden_economy::normalize(s("hiddenEconomy")).into();
    for k in ["sniper", "hunt"] {
        if s(k).is_object() || s(k).is_array() {
            por_conta(&mut c[k]["enabled"], &s(k)["enabled"], nao_falso);
            c[k]["autoUpdate"] = (s(k)["autoUpdate"] != Value::Bool(false)).into();
        }
    }
    if let Some(x) = escolha_da_hunt(s("hunt")) {
        c["hunt"]["impressao"] = x.into();
    }
    if let Some(n) = presente("notify") {
        // Tipos de aviso de versões mais novas também ficam guardados, se forem liga/desliga.
        for (k, v) in n.as_object().into_iter().flatten().filter(|(k, v)| v.is_boolean() && !HERDADOS.contains(&k.as_str())) {
            c["notify"][k] = v.clone();
        }
    }
    if s("memory").is_object() || s("memory").is_array() {
        let m = s("memory");
        c["memory"]["enabled"] = (m["enabled"] != Value::Bool(false)).into();
        if um_de(&m["limitMb"], &MEMORY_LIMITS) {
            c["memory"]["limitMb"] = m["limitMb"].clone();
        }
        if um_de(&m["hours"], &MEMORY_HOURS) {
            c["memory"]["hours"] = m["hours"].clone();
        }
    }
    c["performanceProfile"] = match salvo.get("performanceProfile") {
        Some(p) => p.clone(),
        None => performance_profiles::describe(&c)
            .ok()
            .and_then(|l| l.as_array()?.iter().find(|p| p["changes"].as_array().is_some_and(Vec::is_empty)).map(|p| p["id"].clone()))
            .unwrap_or(Value::Null),
    };
    c["performanceProfile"] = perfil_ativo(&c);
    c["reportBounds"] = s("reportBounds").clone();
    c["window"] = janela(&s("window")["bounds"], &s("window")["maximized"]);
    c["torreEscolha"] = (0..4).map(|i| quatro(s("torreEscolha")).is_some_and(|l| sim(&l[i]))).collect::<Vec<_>>().into();
    por_conta(&mut c["torreSwap"]["enabled"], &s("torreSwap")["enabled"], so_verdadeiro);
    por_conta(&mut c["passeAuto"], s("passeAuto"), so_verdadeiro);
    if s("remote").is_object() || s("remote").is_array() {
        let (r, destino) = (s("remote"), &mut c["remote"]);
        if r["channel"].as_str().is_some_and(|x| CHANNELS.contains(&x)) {
            destino["channel"] = r["channel"].clone();
        }
        for (k, max) in [("secret", 4000), ("chat", 64)] {
            if r[k].as_str().is_some_and(|x| registro::js::comprimento(x) <= max) {
                destino[k] = r[k].clone();
            }
        }
        booleanos(&mut destino["types"], &r["types"], &DEFAULT_TYPES.map(|(k, _)| k));
    }
    // Preferência antiga: torreAuto. A versão limpa grava torreDia com os mesmos três campos do lembrete.
    let torre_lida = if s("torreAuto").is_object() { s("torreAuto") } else { s("torreDia") };
    let (t, destino) = (torre_lida, &mut c["torreAuto"]);
    por_conta(&mut destino["enabled"], &t["enabled"], so_verdadeiro);
    por_conta(&mut destino["alvo"], &t["alvo"], |v, _| if um_de(v, &TORRE_TARGETS) { v.clone() } else { json!(10) });
    por_conta(&mut destino["done"], &t["done"], |v, _| if dia_iso(v) { v.clone() } else { json!("") });
    for (k, padrao) in [("hour", HORA_ENTRADA), ("remindHour", HORA_LEMBRETE)] {
        por_conta(&mut destino[k], &t[k], |v, _| if inteiro(v, 0, 23).is_some() { v.clone() } else { json!(padrao) });
    }
    por_conta(&mut destino["remind"], &t["remind"], booleano_ou_ligado);
    por_conta(&mut c["passeRemind"], s("passeRemind"), booleano_ou_ligado);
    for k in ["windows", "remote"] {
        por_conta(&mut c["accountAlerts"][k], &s("accountAlerts")[k], booleano_ou_ligado);
    }
    if alert_rules::valid(s("alertRules")) {
        c["alertRules"] = s("alertRules").clone();
    }
    if varias_rules::preferencia_periodo_valida(s("periodSummary")) {
        c["periodSummary"] = s("periodSummary").clone();
    }
    c["quietHours"] = quiet_hours::quiet_of(s("quietHours"));
    c["privateAlerts"] = quiet_hours::privacy_of(s("privateAlerts")).into();
    if quatro(s("order")).is_some_and(|l| (0..4).all(|id| l.iter().any(|v| v.as_f64() == Some(f64::from(id))))) {
        c["order"] = s("order").clone();
    }
    if s("kick").is_object() || s("kick").is_array() {
        let (k, destino) = (s("kick"), &mut c["kick"]);
        booleanos(destino, k, &["enabled", "autoSwitch", "autoReload", "dailyReward", "priorityEnabled"]);
        if valid_priority(&k["priority"]) {
            destino["priority"] = k["priority"].clone();
        }
        if inteiro(&k["account"], 0, 3).is_some() {
            destino["account"] = k["account"].clone();
        }
        if k["token"].as_str().is_some_and(|x| x.len() == 32 && x.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))) {
            destino["token"] = k["token"].clone();
        }
    }
    por_conta(&mut c["votedAt"], s("votedAt"), |v, _| if v.as_f64().is_some_and(|n| n > 0.0) { v.clone() } else { json!(0) });
    por_conta(&mut c["estoqueResumoAt"], s("estoqueResumoAt"), instante);
    por_conta(&mut c["estoqueResumoTentativaEm"], s("estoqueResumoTentativaEm"), instante);
    por_conta(&mut c["enabled"], s("enabled"), nao_falso);
    por_conta(&mut c["muted"], s("muted"), so_verdadeiro);
    por_conta(&mut c["browsers"], s("browsers"), |v, _| if v.as_str().is_some_and(|b| BROWSER_IDS.contains(&b)) { v.clone() } else { json!("default") });
    por_conta(&mut c["zoomFull"], s("zoomFull"), limitar_zoom);
    por_conta(&mut c["zoom"], s("zoom"), limitar_zoom);
    if s("url").as_str().and_then(|u| jsurl::parse(u).ok()).is_some_and(|u| u.protocol == "https:") {
        c["url"] = s("url").clone();
    }
    c["seenVersion"] = updates::release_notes::versao_vista_de(&updates_js(s("seenVersion"))).into();
    let conhecidas = chaves(&c);
    for (k, v) in salvo.as_object().into_iter().flatten() {
        if !conhecidas.contains(k) && !HERDADOS.contains(&k.as_str()) {
            c[k] = v.clone();
        }
    }
    acertar_modo(&mut c);
    c
}

/// No modo de 3 contas, a quarta fica sempre desligada.
pub fn acertar_modo(c: &mut Value) {
    if c["accountCount"] == 3 {
        c["enabled"][3] = false.into();
    }
}

fn updates_js(v: &Value) -> updates::js::Js {
    v.as_str().map_or(updates::js::Js::Null, |s| updates::js::Js::Str(s.to_string()))
}

fn janela(limites: &Value, maximizada: &Value) -> Value {
    let n = |k: &str| inteiro(&limites[k], i64::from(i32::MIN), i64::from(i32::MAX));
    match (n("x"), n("y"), n("width"), n("height")) {
        (Some(x), Some(y), Some(l), Some(a)) if l >= 620 && a >= 480 => {
            json!({ "bounds": { "x": x, "y": y, "width": l, "height": a }, "maximized": sim(maximizada) })
        }
        _ => Value::Null,
    }
}

fn perfil_ativo(c: &Value) -> Value {
    performance_profiles::active(c).ok().flatten().map_or(Value::Null, Value::String)
}

/// O que vai para o arquivo, antes de serializar: perfil ativo, sem `autoHunt` e com a origem do celular resolvida.
/// Serve também para o `pin` do backup ser aplicado sobre o mesmo objeto que o app atual monta.
pub fn preparar_para_gravacao(config: &Value) -> Value {
    let mut c = config.clone();
    c["performanceProfile"] = perfil_ativo(config);
    if let Some(o) = c.as_object_mut() {
        o.remove("autoHunt"); // Automação ligada nunca sobrevive ao fechamento.
        let acesso = o.get("mobileAccess").cloned().unwrap_or(Value::Null);
        if acesso["origin"].as_str().is_some_and(|x| !x.is_empty()) {
            o.insert("mobileAccess".into(), mobile_rules::preferences(&acesso));
        } else {
            o.remove("mobileAccess");
        }
    }
    c
}

/// `preferenceText`: o conteúdo do arquivo. As chaves saem em ordem alfabética.
pub fn texto(config: &Value) -> String {
    para_js(&preparar_para_gravacao(config)).stringify_indentado()
}

/// Mapa vazio, para quem precisa de um objeto novo.
pub fn vazio() -> Value {
    Value::Object(Map::new())
}
