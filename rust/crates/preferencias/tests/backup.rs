mod comum;
use comum::*;
use preferencias::backup::{export_of, merge_into, parse_backup, validate_preferences};
use preferencias::validadores::game_url;
use registro::js::Js;

fn dados() -> Js {
    fixture(include_str!("fixtures/backup.json"))
}

fn exportar_igual(dados: &Js) {
    for c in lista(dados, "exportar") {
        let saida = export_of(c.get("salvo"), c.get("versao"), relogio(c, "agora"));
        assert_eq!(saida.arquivo.stringify(), texto(c, "saida"), "{}", c.stringify());
        assert_eq!(saida.descartadas as f64, num(c, "descartadas"), "{}", c.stringify());
        if let Some(bonito) = c.get("bonito").and_then(Js::as_str) {
            assert_eq!(saida.arquivo.stringify_indentado(), bonito);
        }
    }
}

fn ler_igual(dados: &Js) {
    for c in lista(dados, "ler") {
        let lido = parse_backup(Some(texto(c, "texto")), booleano(c, "estrito"));
        assert_eq!(lido.como_js().stringify(), texto(c, "saida"), "{}", c.stringify());
    }
}

fn validar_igual(dados: &Js) {
    for c in lista(dados, "validar") {
        assert_eq!(validate_preferences(campo(c, "preferencias")), texto(c, "saida"), "{}", c.stringify());
    }
}

fn misturar_igual(dados: &Js) {
    for c in lista(dados, "misturar") {
        let saida = merge_into(c.get("salvo"), c.get("preferencias"));
        assert_eq!(saida.stringify(), texto(c, "saida"), "{}", c.stringify());
    }
}

/// Endereços canônicos: iguais ao original. Os demais: a porta nunca aceita o que o JS recusa.
fn enderecos_nunca_mais_frouxos(dados: &Js) {
    for c in lista(dados, "enderecos") {
        let rust = campo(c, "u").as_str().is_some_and(game_url);
        let js = booleano(c, "js");
        if booleano(c, "canonico") {
            assert_eq!(rust, js, "{}", c.stringify());
        } else {
            assert!(js || !rust, "Rust aceitou o que o JS recusa: {}", c.stringify());
        }
    }
}

#[test]
fn exportacao_igual_ao_original() {
    let d = dados();
    assert!(lista(&d, "exportar").len() >= 240);
    exportar_igual(&d);
}

#[test]
fn leitura_igual_ao_original() {
    let d = dados();
    assert!(lista(&d, "ler").len() >= 290);
    // A fixture precisa exercitar aceitação e recusa.
    let aceitas = lista(&d, "ler").iter().filter(|c| texto(c, "saida").starts_with("{\"ok\":true")).count();
    assert!(aceitas >= 60, "{aceitas}");
    ler_igual(&d);
    assert!(!parse_backup(None, false).ok);
    for g in lista(&d, "gigantes") {
        let entrada = format!("{}{}{}", texto(g, "antes"), texto(g, "rep").repeat(num(g, "n") as usize), texto(g, "depois"));
        let saida: String = parse_backup(Some(&entrada), false).como_js().stringify().chars().take(200).collect();
        assert_eq!(saida, texto(g, "saida"));
    }
}

#[test]
fn validacao_igual_ao_original() {
    let d = dados();
    let validos = lista(&d, "validar").iter().filter(|c| texto(c, "saida").is_empty()).count();
    assert!(validos >= 100, "{validos}");
    validar_igual(&d);
}

#[test]
fn mistura_igual_ao_original() {
    misturar_igual(&dados());
}

#[test]
fn enderecos() {
    enderecos_nunca_mais_frouxos(&dados());
}

/// Números fora da faixa e estruturas fundas seguem o original: o `JSON.parse`
/// do Node lê `1e400` como `Infinity` (depois o pick descarta o não-finito) e
/// não tem limite fixo de profundidade — quem limita é o pick (`MAX_DEPTH`).
/// Chave desconhecida nem é inspecionada: só entra na conta de descartes.
/// Divergência consciente: surrogate solitário o original ACEITA (a `String` do
/// Rust não representa surrogate), então aqui recusa como ilegível — ver o
/// comentário de `Js::parse`.
#[test]
fn leitura_como_no_original() {
    let com = |chave: &str, v: &str| {
        format!("{{\"app\":\"pokeidle-multi\",\"formato\":1,\"preferencias\":{{\"{chave}\":{v}}}}}")
    };
    let funda = format!("{}1{}", "[".repeat(200), "]".repeat(200));
    // Chave desconhecida: só o descarte é contado; o backup inteiro continua valendo.
    for v in ["1e400", "1e999", &funda] {
        let lido = parse_backup(Some(&com("x", v)), false);
        assert!(lido.ok, "x {v}: {}", lido.erro);
        assert_eq!(lido.descartadas, 1, "x {v}");
    }
    // Chave conhecida: número fora da faixa é descartado sem recusar o backup…
    let lido = parse_backup(Some(&com("url", "1e400")), false);
    assert!(lido.ok, "url 1e400: {}", lido.erro);
    assert_eq!(lido.descartadas, 1);
    let lido = parse_backup(Some(&com("kick", "1e999")), false);
    assert!(lido.ok, "kick 1e999: {}", lido.erro);
    assert_eq!(lido.descartadas, 1);
    // …e estrutura funda demais numa chave conhecida recusa com o motivo do original.
    let lido = parse_backup(Some(&com("url", &funda)), false);
    assert!(!lido.ok && lido.erro.contains("profunda demais"), "{}", lido.erro);
    // Surrogate solitário: recusa consciente da porta (o original aceita; ver acima).
    for chave in ["x", "url"] {
        let lido = parse_backup(Some(&com(chave, "\"\\ud800\"")), false);
        assert!(!lido.ok && lido.erro.contains("corrompido"), "{chave}: {}", lido.erro);
    }
}

/// Decimais são lidos como no Node (`float_roundtrip`).
#[test]
fn numeros_como_no_node() {
    for t in ["0.1000000000000000055511151231257827021181583404541015625", "1.0000000000000002", "2.2250738585072011e-308", "9007199254740993", "0.30000000000000004"] {
        let n = Js::parse(t).unwrap().as_num().unwrap();
        assert_eq!(n, t.parse::<f64>().unwrap(), "{t}");
    }
}

/// O campo fictício `notify.token` e qualquer outro subcampo fora do esquema não saem,
/// mesmo dentro de objetos e listas aninhados; o arquivo exportado volta a passar na leitura estrita.
#[test]
fn exportacao_so_leva_campos_permitidos_em_todos_os_niveis() {
    let salvo = Js::parse(
        r#"{
        "remote":{"secret":"demo0000"},
        "notify":{"quedas":true,"token":"demo1234"},
        "appearance":{"palette":"gelo","density":"compact","text":"large","motion":"off","token":"demoAninhado"},
        "rail":{"collapsed":true,"token":"demoAninhado"},
        "focusColumn":{"collapsed":false,"token":"demoAninhado"},
        "memory":{"enabled":false,"limitMb":500,"hours":0,"token":"demoAninhado"},
        "objectives":{"tasks":[{"id":"tarefa_1","text":"Objetivo de teste","period":"diaria","doneAt":0,"token":"demoAninhado"}],"token":"demoAninhado"},
        "torreAuto":{"enabled":[false,false,false,false],"alvo":[10,10,10,10],"done":["","","",""],"hour":[18,18,18,18],"remind":[false,false,false,false],"remindHour":[16,16,16,16],"token":"demoAninhado"},
        "torreSwap":{"enabled":[false,false,false,false],"token":"demoAninhado"},
        "schedules":[{"enabled":false,"ranges":[],"token":"demoAninhado"},{"enabled":true,"ranges":[{"days":[0,1,2,3,4],"start":"08:00","end":"18:00","token":"demoAninhado"}],"token":"demoAninhado"},{"enabled":false,"ranges":[]},{"enabled":false,"ranges":[]}],
        "alertRules":[{"enabled":true,"type":"xpH","account":0,"limit":100,"minutes":5,"token":"demoAninhado"}],
        "kick":{"priorityEnabled":false,"priority":["canal_a"],"token":"demoAninhado"},
        "periodSummary":{"daily":false,"weekly":false,"hour":22,"token":"demoAninhado"},
        "accountAlerts":{"windows":[true,true,true,true],"remote":[true,true,true,true],"token":"demoAninhado"},
        "quietHours":{"enabled":false,"start":"23:00","end":"07:00","token":"demoAninhado"},
        "shortcuts":{"palette":"Ctrl+K","grid":"Ctrl+Alt+G","columns":"Ctrl+Alt+C","focus":"Ctrl+Alt+F","collapse":"Ctrl+Alt+J","painel":"Ctrl+Alt+H","contas":"Ctrl+Alt+N","atividade":"Ctrl+Alt+A","ajustes":"Ctrl+Alt+T","ultra":"Ctrl+Alt+U","global":"Ctrl+Alt+M","enabled":true,"token":"demoAninhado"}
    }"#,
    )
    .unwrap();
    let saida = export_of(Some(&salvo), Some(&Js::Str("99.0.0".into())), 0.0);
    let texto = saida.arquivo.stringify();
    assert!(!texto.contains("demo"), "{texto}");
    let prefs = saida.arquivo.get("preferencias").unwrap();
    assert_eq!(prefs.get("notify").unwrap().stringify(), r#"{"quedas":true}"#);
    assert_eq!(prefs.get("kick").unwrap().stringify(), r#"{"priorityEnabled":false,"priority":["canal_a"]}"#);
    let atalho = prefs.get("objectives").unwrap().get("tasks").unwrap().as_arr().unwrap()[0].clone();
    assert_eq!(atalho.stringify(), r#"{"id":"tarefa_1","text":"Objetivo de teste","period":"diaria","doneAt":0}"#);
    let faixa = prefs.get("schedules").unwrap().as_arr().unwrap()[1].get("ranges").unwrap().as_arr().unwrap()[0].clone();
    assert_eq!(faixa.stringify(), r#"{"days":[0,1,2,3,4],"start":"08:00","end":"18:00"}"#);
    assert_eq!(prefs.get("accountAlerts").unwrap().stringify(), r#"{"windows":[true,true,true,true],"remote":[true,true,true,true]}"#);
    assert_eq!(prefs.get("quietHours").unwrap().stringify(), r#"{"enabled":false,"start":"23:00","end":"07:00"}"#);
    // Os três objetos validados por chaves exatas ficam fora inteiros quando ganham campo extra, sem vazar nada.
    assert!(prefs.get("alertRules").is_none() && prefs.get("periodSummary").is_none() && prefs.get("shortcuts").is_none());
    let lido = parse_backup(Some(&texto), true);
    assert!(lido.ok, "{}", lido.erro);
}

/// Conferência pesada com um arquivo gerado fora do repositório (`BACKUP_CASOS=<arquivo>`).
#[test]
fn arquivo_extra() {
    if let Ok(caminho) = std::env::var("BACKUP_CASOS") {
        let d = fixture(&std::fs::read_to_string(caminho).expect("arquivo"));
        exportar_igual(&d);
        ler_igual(&d);
        validar_igual(&d);
        misturar_igual(&d);
        enderecos_nunca_mais_frouxos(&d);
    }
}

/// Revisão de 28/12: o backup da versão limpa (atalhos sem ULTRA) também é aceito, e o antigo com ULTRA continua.
/// A prévia usa `parse_backup` em modo estrito, então os dois formatos passam por aqui.
#[test]
fn atalhos_da_versao_limpa_sem_ultra_sao_aceitos_como_os_antigos() {
    let sem_ultra = r#"{"palette":"Ctrl+K","grid":"Ctrl+Alt+G","columns":"Ctrl+Alt+C","focus":"Ctrl+Alt+F","collapse":"Ctrl+Alt+J","painel":"Ctrl+Alt+H","contas":"Ctrl+Alt+N","atividade":"Ctrl+Alt+A","ajustes":"Ctrl+Alt+T","global":"Ctrl+Alt+M","enabled":false}"#;
    let com_ultra = r#"{"palette":"Ctrl+K","grid":"Ctrl+Alt+G","columns":"Ctrl+Alt+C","focus":"Ctrl+Alt+F","collapse":"Ctrl+Alt+J","painel":"Ctrl+Alt+H","contas":"Ctrl+Alt+N","atividade":"Ctrl+Alt+A","ajustes":"Ctrl+Alt+T","ultra":"Ctrl+Alt+U","global":"Ctrl+Alt+M","enabled":false}"#;
    let backup = |pref: &str| format!("{{\"app\":\"pokeidle-multi\",\"formato\":1,\"preferencias\":{pref}}}");
    for (nome, atalhos, aceito) in [
        ("limpo sem ultra", sem_ultra, true),
        ("antigo com ultra", com_ultra, true),
        // A lista nova sem uma tecla de verdade (faltando `global`) continua recusada.
        ("incompleto", r#"{"palette":"Ctrl+K","grid":"Ctrl+Alt+G","columns":"Ctrl+Alt+C","focus":"Ctrl+Alt+F","collapse":"Ctrl+Alt+J","painel":"Ctrl+Alt+H","contas":"Ctrl+Alt+N","atividade":"Ctrl+Alt+A","ajustes":"Ctrl+Alt+T","enabled":false}"#, false),
    ] {
        let texto = backup(&format!("{{\"shortcuts\":{atalhos}}}"));
        let lido = parse_backup(Some(&texto), true);
        assert_eq!(lido.ok, aceito, "{nome}: {}", lido.erro);
        assert_eq!(validate_preferences(&Js::obj([("shortcuts", Js::parse(atalhos).unwrap())])).is_empty(), aceito, "{nome}");
    }
    // Backup completo da versão limpa, com o lembrete da Torre em `torreDia` (chave legada para o Rust): aceito.
    let limpo = backup(&format!(
        "{{\"names\":[\"Ana\",\"Bia\",\"Caio\",\"Davi\"],\"shortcuts\":{sem_ultra},\"torreDia\":{{\"done\":[\"\",\"\",\"\",\"\"],\"remind\":[true,true,true,true],\"remindHour\":[16,16,16,16]}},\"passeRemind\":[true,true,true,true]}}"
    ));
    let lido = parse_backup(Some(&limpo), true);
    assert!(lido.ok, "{}", lido.erro);
    let saida = lido.preferencias.stringify();
    assert!(saida.contains("\"names\":[\"Ana\",\"Bia\",\"Caio\",\"Davi\"]"), "{saida}");
    assert!(saida.contains("\"shortcuts\":"), "{saida}");
    assert!(!saida.contains("ultra"), "{saida}");
}
