//! Backup das configurações pelos pedidos das telas (`backup-export`, `backup-preview`, `backup-apply`, `backup-restart`).
//! A regra de backup é a do crate `preferencias`; aqui se prova a cola com o disco, a sessão, o bloqueio e o reinício.
#![recursion_limit = "512"]
mod apoio;
use apoio::App;
use ponte::nucleo::{Efeito, Escolha};
use ponte::telas::Tela;
use serde_json::{json, Value};
use std::path::Path;
use std::sync::atomic::Ordering;

const SENHA: &str = "ficticia-SENHA-backup";
const TRAVADO: &str = "Aplicativo bloqueado.";
const FIXTURE: &str = include_str!("fixtures/backup-atual.json");
const REAPLICADO: &str = include_str!("fixtures/backup-atual-reaplicado.json");

/// As preferências locais que o gerador usou para o `backup-atual-reaplicado.json`.
fn atuais() -> Value {
    json!({
        "setupDone": true, "alerts": true, "names": ["Atual Um", "Atual Dois", "Atual Três", "Atual Quatro"],
        "colors": ["#aaaaaa", "#bbbbbb", "#cccccc", "#dddddd"], "url": "https://pokeidle.io",
        "appearance": { "palette": "gelo", "density": "comfortable", "text": "standard", "motion": "system" },
        "economy": false, "keepAwake": false, "trayMode": true, "miniReport": true,
        "periodSummary": { "daily": true, "weekly": true, "hour": 21 }, "startWithWindows": false,
        "remote": { "channel": "telegram", "secret": "ficticio-segredo-atual", "chat": "67890", "types": { "quedas": true } },
        "kick": { "priorityEnabled": false, "priority": [], "token": "ficticio-token-atual-000000000000000000" },
        "window": { "bounds": { "x": 30, "y": 40, "width": 900, "height": 700 }, "maximized": true },
        "votedAt": [5, 6, 7, 8], "seenVersion": "1.4.0-beta.0",
        "twitch": { "enabled": false, "acceptedRisk": false, "autoClaim": false, "channel": "" }
    })
}

fn ui(a: &mut App, nome: &str, valor: Value) -> Result<Value, String> {
    a.n.comando(Tela::Principal, nome, Some(&valor))
}

fn dialogo_backup(a: &mut App) -> (u64, bool, ponte::nucleo::Dialogo) {
    let efeitos = a.tirar(|e| if let Efeito::EscolherArquivoBackup { operacao, abrir, dialogo } = e { Some((*operacao, *abrir, dialogo.clone())) } else { None });
    assert_eq!(efeitos.len(), 1, "esperava uma janela de backup: {:?}", a.feitos);
    efeitos[0].clone()
}

fn exportar_para(a: &mut App, destino: &Path) -> Result<Value, String> {
    assert_eq!(a.sem_valor("backup-export"), Ok(Value::Null));
    let (operacao, abrir, _) = dialogo_backup(a);
    assert!(!abrir);
    a.n.backup_escolheu(operacao, Ok(Escolha { cancelado: false, caminho: Some(destino.to_string_lossy().into()) }))
}

fn prever(a: &mut App, origem: &Path) -> Result<Value, String> {
    assert_eq!(a.sem_valor("backup-preview"), Ok(Value::Null));
    let (operacao, abrir, _) = dialogo_backup(a);
    assert!(abrir);
    a.n.backup_escolheu(operacao, Ok(Escolha { cancelado: false, caminho: Some(origem.to_string_lossy().into()) }))
}

fn aplicar(a: &mut App) -> Result<Value, String> {
    a.sem_valor("backup-apply")
}

fn travados(a: &mut App) -> String {
    let nomes = ["backup-export", "backup-preview", "backup-apply", "backup-restart"];
    for nome in nomes {
        for tela in Tela::todas() {
            assert_eq!(a.n.comando(tela, nome, None), Err(TRAVADO.into()), "{nome} {tela:?}");
        }
    }
    assert_eq!(a.n.estado()["locked"], json!(true));
    a.tirar(|e| match e {
        Efeito::EscolherArquivoBackup { .. } | Efeito::Reiniciar => Some(()),
        _ => None,
    });
    assert!(a.feitos.iter().all(|e| !matches!(e, Efeito::EscolherArquivoBackup { .. } | Efeito::Reiniciar)), "{:?}", a.feitos);
    "ok".into()
}

#[test]
fn ida_e_volta_com_arquivo_gerado_pelo_app_atual() {
    let mut a = App::novo(atuais());
    let arquivo = a.pasta.join("backup-atual.json");
    std::fs::write(&arquivo, FIXTURE).unwrap();
    let antes = std::fs::read(a.pasta.join("preferences.json")).unwrap();
    let quantas = serde_json::from_str::<Value>(FIXTURE).unwrap()["preferencias"].as_object().unwrap().len();
    let p = prever(&mut a, &arquivo).unwrap();
    assert_eq!(p, json!({ "ok": true, "quantas": quantas, "descartadas": 0, "erro": "" }));
    assert_eq!(aplicar(&mut a), Ok(json!({ "ok": true, "reiniciar": true })));
    // Cópia de segurança com os bytes que estavam no disco antes de aplicar.
    assert_eq!(std::fs::read(a.pasta.join("preferences.antes-do-backup.json")).unwrap(), antes);
    let salvo = a.salvo();
    assert_eq!(salvo["names"], json!(["Backup Um", "Backup Dois", "Backup Três", "Backup Quatro"]));
    assert_eq!(salvo["alerts"], json!(false));
    assert_eq!(salvo["miniReport"], json!(true), "chave que o backup não traz fica como estava");
    assert_eq!(salvo["remote"]["secret"], json!("ficticio-segredo-atual"), "segredo local não é tocado");
    assert_eq!(salvo["kick"]["token"], json!("ficticio-token-atual-000000000000000000"));
    assert_eq!(salvo["window"]["maximized"], json!(true));
    assert_eq!(salvo["seenVersion"], json!("1.4.0-beta.0"));
    assert!(salvo.get("twitch").is_some());
    // O que o backup não pode ligar sozinho fica desligado: recuperação automática, manter acordado,
    // recarga por memória e tipos de aviso que já estavam desligados neste computador.
    assert_eq!(salvo["autoRecover"], json!(false));
    assert_eq!(salvo["keepAwake"], json!(false));
    assert_eq!(salvo["memory"]["enabled"], json!(false));
    assert_eq!(salvo["notify"]["lives"], json!(false));
    assert_eq!(salvo["notify"]["estoque"], json!(false));
    // Depois de reabrir, a tela e o arquivo continuam com o backup.
    a.reabrir();
    assert_eq!(a.n.estado()["accounts"][0]["name"], json!("Backup Um"));
    assert_eq!(a.salvo()["alerts"], json!(false));
    // A exportação do Rust depois de aplicar é igual à do app atual sobre o mesmo estado, salvo as
    // diferenças de proteção que o app atual ainda não faz (anotadas abaixo).
    let reaplicado = a.pasta.join("reaplicado.json");
    assert_eq!(exportar_para(&mut a, &reaplicado), Ok(json!(reaplicado.to_string_lossy().into_owned())));
    let reexportado: Value = serde_json::from_str(&std::fs::read_to_string(&reaplicado).unwrap()).unwrap();
    let mut esperado: Value = serde_json::from_str(REAPLICADO).unwrap();
    let p = &mut esperado["preferencias"];
    p["autoRecover"] = json!(false);
    p["keepAwake"] = json!(false);
    p["memory"]["enabled"] = json!(false);
    p["notify"]["lives"] = json!(false);
    p["notify"]["estoque"] = json!(false);
    assert_eq!(reexportado, esperado);
    // O reinício pedido é único e fica registrado.
    assert_eq!(a.sem_valor("backup-restart"), Ok(Value::Null));
    let reiniciar = a.tirar(|e| if matches!(e, Efeito::Reiniciar) { Some(()) } else { None });
    assert_eq!(reiniciar.len(), 1);
    assert_eq!(a.sem_valor("backup-restart"), Ok(Value::Null));
    assert!(a.tirar(|e| if matches!(e, Efeito::Reiniciar) { Some(()) } else { None }).is_empty());
    assert!(a.registro().contains("Reinício para valer o backup aplicado"));
}

#[test]
fn exportacao_sugere_nome_no_downloads_e_cancelar_nao_grava() {
    let mut a = App::novo(json!({ "setupDone": true }));
    let downloads = a.pasta.join("Downloads");
    *a.mundo.downloads.lock().unwrap() = Some(downloads.to_string_lossy().into());
    assert_eq!(a.sem_valor("backup-export"), Ok(Value::Null));
    let (operacao, abrir, dialogo) = dialogo_backup(&mut a);
    assert!(!abrir);
    assert_eq!(dialogo.titulo, "Salvar backup das configurações");
    assert_eq!(dialogo.filtro_nome, "Backup do PokeIdle Multi");
    assert_eq!(dialogo.extensoes, ["json"]);
    // 24/12/2025, 15:13 em Brasília (INICIO do relógio falso).
    assert_eq!(dialogo.caminho_padrao, downloads.join("pokeidle-multi-backup-2025-12-24.json").to_string_lossy());
    let antes = std::fs::read(a.pasta.join("preferences.json")).unwrap();
    assert_eq!(a.n.backup_escolheu(operacao, Ok(Escolha { cancelado: true, caminho: None })), Ok(json!("cancelado")));
    assert!(a.registro().contains("Exportação cancelada"));
    assert_eq!(std::fs::read(a.pasta.join("preferences.json")).unwrap(), antes);
    // Janela de abrir da prévia: cancelada devolve o objeto combinado e não muda nada.
    assert_eq!(a.sem_valor("backup-preview"), Ok(Value::Null));
    let (operacao, abrir, dialogo) = dialogo_backup(&mut a);
    assert!(abrir);
    assert_eq!(dialogo.titulo, "Abrir backup das configurações");
    assert_eq!(dialogo.caminho_padrao, "");
    assert_eq!(
        a.n.backup_escolheu(operacao, Ok(Escolha { cancelado: true, caminho: None })),
        Ok(json!({ "ok": false, "quantas": 0, "descartadas": 0, "erro": "cancelado" }))
    );
    assert!(a.registro().contains("Prévia cancelada"));
    // Erro da janela chega à tela sem gravar.
    assert_eq!(a.sem_valor("backup-export"), Ok(Value::Null));
    let (operacao, _, _) = dialogo_backup(&mut a);
    assert_eq!(a.n.backup_escolheu(operacao, Err("a janela falhou".into())), Err("a janela falhou".into()));
    // Destino proibido (as próprias preferências) é recusado sem tocar no arquivo.
    let proprio = a.pasta.join("preferences.json");
    assert!(exportar_para(&mut a, &proprio).unwrap_err().contains("Escolha outro nome"));
    assert_eq!(std::fs::read(&proprio).unwrap(), antes);
    assert!(a.registro().contains("Exportação recusada"));
}

/// A reprodução do achado 3 pela tela: o arquivo local bruto traz `notify.token` e outros
/// subcampos inventados; a exportação só leva os campos do formato, e o resultado reimporta.
#[test]
fn exportacao_pela_tela_nao_leva_campos_aninhados_fora_da_lista() {
    let mut a = App::novo(json!({ "setupDone": true }));
    let bruto = json!({
        "notify": { "quedas": true, "token": "demo1234" },
        "appearance": { "palette": "gelo", "token": "demoAninhado" },
        "objectives": { "tasks": [{ "id": "tarefa_1", "text": "Objetivo", "period": "diaria", "doneAt": 0, "token": "demoAninhado" }] },
        "remote": { "channel": "ntfy", "secret": "demo0000" }
    });
    std::fs::write(a.pasta.join("preferences.json"), bruto.to_string()).unwrap();
    let destino = a.pasta.join("backup-da-tela.json");
    assert_eq!(exportar_para(&mut a, &destino), Ok(json!(destino.to_string_lossy().into_owned())));
    let texto = std::fs::read_to_string(&destino).unwrap();
    assert!(!texto.contains("demo"), "{texto}");
    let lido: Value = serde_json::from_str(&texto).unwrap();
    assert_eq!(lido["preferencias"]["notify"], json!({ "quedas": true }));
    assert_eq!(lido["preferencias"]["appearance"], json!({ "palette": "gelo" }));
    assert!(lido["preferencias"].get("remote").is_none());
    let p = prever(&mut a, &destino).unwrap();
    assert_eq!(p["ok"], json!(true), "{p}");
}

#[test]
fn arquivos_hostis_sao_recusados_e_a_previa_anterior_deixa_de_valer() {
    let mut a = App::novo(atuais());
    let antes = std::fs::read(a.pasta.join("preferences.json")).unwrap();
    let valido = a.pasta.join("valido.json");
    std::fs::write(&valido, FIXTURE).unwrap();
    assert_eq!(prever(&mut a, &valido).unwrap()["ok"], json!(true), "a prévia boa deixou de valer antes do hostil");
    let grande = format!("{{\"app\":\"pokeidle-multi\",\"formato\":1,\"preferencias\":{{\"names\":[\"{}\",\"\",\"\",\"\"]}}}}", "x".repeat(300 * 1024));
    let hostis: Vec<(&str, String, &str)> = vec![
        ("quebrado.json", "{".into(), "corrompido"),
        ("vazio.json", "  \n".into(), "vazio"),
        ("outro.json", r#"{"app":"outro","formato":1,"preferencias":{}}"#.into(), "não é um backup"),
        ("novo.json", r#"{"app":"pokeidle-multi","formato":2,"preferencias":{}}"#.into(), "formato"),
        ("campo.json", r#"{"app":"pokeidle-multi","formato":1,"extra":true,"preferencias":{}}"#.into(), "campo"),
        ("proibido.json", r#"{"app":"pokeidle-multi","formato":1,"preferencias":{"__proto__":{"a":1}}}"#.into(), "proibida"),
        ("extensao.json", r#"{"app":"pokeidle-multi","formato":1,"preferencias":{"sniper":{"enabled":[true,true,true,true]}}}"#.into(), "não conhece"),
        ("lives.json", r#"{"app":"pokeidle-multi","formato":1,"preferencias":{"livesApp":{"enabled":true}}}"#.into(), "não conhece"),
        ("grande.json", grande, "grande demais"),
        ("limite.json", r#"{"app":"pokeidle-multi","formato":1,"preferencias":{"zoom":[1,1,1,9]}}"#.into(), "fora do limite"),
    ];
    for (nome, texto, esperado) in hostis {
        let arquivo = a.pasta.join(nome);
        std::fs::write(&arquivo, texto).unwrap();
        let p = prever(&mut a, &arquivo).unwrap();
        assert_eq!(p["ok"], json!(false), "{nome}: {p}");
        assert_eq!((p["quantas"].clone(), p["descartadas"].clone()), (json!(0), json!(0)), "{nome}");
        assert!(p["erro"].as_str().unwrap().contains(esperado), "{nome}: {p}");
        let erro = aplicar(&mut a).unwrap_err();
        assert!(erro.contains("Faça a prévia do backup de novo"), "{nome}: {erro}");
        assert_eq!(std::fs::read(a.pasta.join("preferences.json")).unwrap(), antes, "{nome}");
        assert!(!a.pasta.join("preferences.antes-do-backup.json").exists(), "{nome}");
    }
}

#[test]
fn falha_no_meio_da_aplicacao_mantem_as_preferencias_e_permite_tentar_de_novo() {
    let mut a = App::novo(atuais());
    let arquivo = a.pasta.join("backup-atual.json");
    std::fs::write(&arquivo, FIXTURE).unwrap();
    let antes = std::fs::read(a.pasta.join("preferences.json")).unwrap();
    assert_eq!(prever(&mut a, &arquivo).unwrap()["ok"], json!(true));
    // O temporário da gravação das preferências já existe (uma pasta): falha depois de a cópia de segurança ser feita.
    let destino = a.pasta.join("preferences.json").to_string_lossy().into_owned();
    let temporario = preferencias::gravacao::temporary_path(&destino, std::process::id(), &"0".repeat(12));
    std::fs::create_dir_all(&temporario).unwrap();
    let erro = aplicar(&mut a).unwrap_err();
    assert!(erro.contains("O backup não pôde ser aplicado") && erro.contains("As preferências ficaram como estavam"), "{erro}");
    assert_eq!(std::fs::read(a.pasta.join("preferences.json")).unwrap(), antes);
    assert_eq!(std::fs::read(a.pasta.join("preferences.antes-do-backup.json")).unwrap(), antes, "a cópia de volta ficou guardada");
    let registro = a.registro();
    assert!(registro.contains("Falha ao aplicar o backup, ao gravar as preferências"), "{registro}");
    // Sarou o disco: a prévia ainda vale e a aplicação vai até o fim.
    std::fs::remove_dir_all(&temporario).unwrap();
    assert_eq!(aplicar(&mut a), Ok(json!({ "ok": true, "reiniciar": true })));
    assert_eq!(a.salvo()["names"][0], json!("Backup Um"));

    // Falha antes, ao guardar a cópia de segurança: nada é escrito nas preferências.
    let mut b = App::novo(atuais());
    let antes_b = std::fs::read(b.pasta.join("preferences.json")).unwrap();
    let arquivo_b = b.pasta.join("backup-atual.json");
    std::fs::write(&arquivo_b, FIXTURE).unwrap();
    assert_eq!(prever(&mut b, &arquivo_b).unwrap()["ok"], json!(true));
    std::fs::create_dir_all(b.pasta.join("preferences.antes-do-backup.json")).unwrap();
    let erro = aplicar(&mut b).unwrap_err();
    assert!(erro.contains("O backup não pôde ser aplicado") && erro.contains("As preferências ficaram como estavam"), "{erro}");
    assert!(b.registro().contains("Falha ao aplicar o backup, ao guardar a cópia de segurança"));
    assert_eq!(std::fs::read(b.pasta.join("preferences.json")).unwrap(), antes_b);
}

#[test]
fn restaurar_nao_liga_automacao_nem_inicio_com_windows() {
    let mut a = App::novo(json!({ "setupDone": true, "startWithWindows": false }));
    a.mundo.inicio_windows.store(true, Ordering::SeqCst);
    a.mundo.inicio_pedidos.lock().unwrap().clear();
    let backup = json!({
        "app": "pokeidle-multi", "formato": 1, "versao": "1.4.0-beta.1", "criadoEm": "2026-12-10T12:00:00.000Z",
        "preferencias": {
            "names": ["Restaurado 1", "Restaurado 2", "Restaurado 3", "Restaurado 4"],
            "startWithWindows": true,
            "autoHunt": [true, true, true, true],
            "passeAuto": [true, true, true, true],
            "torreAuto": { "enabled": [true, true, true, true], "alvo": [20, 30, 50, 100], "done": ["", "", "", ""], "hour": [18, 18, 18, 18], "remind": [true, true, true, true], "remindHour": [16, 16, 16, 16] },
            "torreSwap": { "enabled": [true, true, true, true] },
            "shortcuts": { "palette": "Ctrl+K", "grid": "Ctrl+Alt+G", "columns": "Ctrl+Alt+C", "focus": "Ctrl+Alt+F", "collapse": "Ctrl+Alt+J", "painel": "Ctrl+Alt+H", "contas": "Ctrl+Alt+N", "atividade": "Ctrl+Alt+A", "ajustes": "Ctrl+Alt+T", "ultra": "Ctrl+Alt+U", "global": "Ctrl+Alt+M", "enabled": true }
        }
    });
    let arquivo = a.pasta.join("com-automacao.json");
    std::fs::write(&arquivo, backup.to_string()).unwrap();
    let p = prever(&mut a, &arquivo).unwrap();
    assert_eq!(p["ok"], json!(true), "{p}");
    assert_eq!(aplicar(&mut a), Ok(json!({ "ok": true, "reiniciar": true })));
    let salvo = a.salvo();
    assert_eq!(salvo["names"][0], json!("Restaurado 1"));
    assert_eq!(salvo["startWithWindows"], json!(false));
    assert_eq!(salvo["autoHunt"], json!([false, false, false, false]));
    assert_eq!(salvo["passeAuto"], json!([false, false, false, false]));
    assert_eq!(salvo["torreAuto"]["enabled"], json!([false, false, false, false]));
    assert_eq!(salvo["torreSwap"]["enabled"], json!([false, false, false, false]));
    assert_eq!(salvo["shortcuts"]["enabled"], json!(false));
    // Ao reabrir, a sincronização do Windows não recebe um pedido para ligar o início sozinho.
    a.mundo.inicio_pedidos.lock().unwrap().clear();
    a.reabrir();
    let pedidos = a.mundo.inicio_pedidos.lock().unwrap().clone();
    assert!(!pedidos.contains(&true), "{pedidos:?}");
    let e = a.n.estado();
    assert_eq!(e["startWithWindows"], json!(false));
    for conta in e["accounts"].as_array().unwrap() {
        assert_eq!(conta["autoHunt"]["enabled"], json!(false));
        assert_eq!(conta["passeAuto"], json!(false));
        assert_eq!(conta["torreAuto"]["enabled"], json!(false));
        assert_eq!(conta["torre"]["enabled"], json!(false));
    }
}

#[test]
fn travado_os_quatro_pedidos_sao_recusados_e_nada_e_gravado() {
    let mut a = App::novo(json!({ "setupDone": true }));
    ui(&mut a, "password-save", json!({ "current": "", "password": SENHA, "confirmation": SENHA, "minutes": 5 })).unwrap();
    a.colher();
    a.feitos.clear();
    // Uma janela de exportação aberta antes de travar não grava depois.
    let antes = std::fs::read(a.pasta.join("preferences.json")).unwrap();
    assert_eq!(a.sem_valor("backup-export"), Ok(Value::Null));
    let (operacao, _, _) = dialogo_backup(&mut a);
    let alvo = a.pasta.join("vazou.json");
    assert_eq!(a.sem_valor("password-now"), Ok(json!({ "enabled": true, "minutes": 5 })));
    a.colher();
    a.feitos.clear();
    assert!(a.n.bloqueado());
    assert_eq!(travados(&mut a), "ok");
    assert_eq!(a.n.backup_escolheu(operacao, Ok(Escolha { cancelado: false, caminho: Some(alvo.to_string_lossy().into()) })), Err(TRAVADO.into()));
    assert!(!alvo.exists());
    assert_eq!(std::fs::read(a.pasta.join("preferences.json")).unwrap(), antes);
    assert!(!a.pasta.join("preferences.antes-do-backup.json").exists());
    // Um pedido de reiniciar de antes do bloqueio também não passa.
    let mut b = App::novo(json!({ "setupDone": true }));
    ui(&mut b, "password-save", json!({ "current": "", "password": SENHA, "confirmation": SENHA, "minutes": 5 })).unwrap();
    b.colher();
    b.feitos.clear();
    assert_eq!(b.sem_valor("backup-restart"), Ok(Value::Null));
    assert!(b.tirar(|e| if matches!(e, Efeito::Reiniciar) { Some(()) } else { None }).len() == 1);
    b.sem_valor("password-now").unwrap();
    b.colher();
    b.feitos.clear();
    assert_eq!(travados(&mut b), "ok");
    assert!(b.tirar(|e| if matches!(e, Efeito::Reiniciar) { Some(()) } else { None }).is_empty());
}

#[test]
fn aplicacao_sem_previa_valida_e_recusada() {
    let mut a = App::novo(atuais());
    let antes = std::fs::read(a.pasta.join("preferences.json")).unwrap();
    let erro = aplicar(&mut a).unwrap_err();
    assert!(erro.contains("Faça a prévia do backup de novo"));
    assert!(a.registro().contains("Backup não aplicado"));
    assert_eq!(std::fs::read(a.pasta.join("preferences.json")).unwrap(), antes);
    assert!(!a.pasta.join("preferences.antes-do-backup.json").exists());
    // Prévia usada uma vez não serve duas vezes.
    let arquivo = a.pasta.join("backup-atual.json");
    std::fs::write(&arquivo, FIXTURE).unwrap();
    assert_eq!(prever(&mut a, &arquivo).unwrap()["ok"], json!(true));
    assert_eq!(aplicar(&mut a), Ok(json!({ "ok": true, "reiniciar": true })));
    let erro = aplicar(&mut a).unwrap_err();
    assert!(erro.contains("Faça a prévia do backup de novo"));
}

#[test]
fn gravar_depois_de_aplicar_nao_desfaz_o_backup() {
    let mut a = App::novo(json!({
        "setupDone": true, "names": ["Antes 1", "Antes 2", "Antes 3", "Antes 4"], "alerts": true,
        "lightMode": false, "economy": false, "trayMode": false
    }));
    let backup = json!({
        "app": "pokeidle-multi", "formato": 1,
        "preferencias": {
            "names": ["Importado 1", "Importado 2", "Importado 3", "Importado 4"],
            "alerts": false, "economy": true, "lightMode": false
        }
    });
    let arquivo = a.pasta.join("backup.json");
    std::fs::write(&arquivo, backup.to_string()).unwrap();
    assert_eq!(prever(&mut a, &arquivo).unwrap()["ok"], json!(true));
    assert_eq!(aplicar(&mut a), Ok(json!({ "ok": true, "reiniciar": true })));
    assert_eq!(a.salvo()["names"][0], json!("Importado 1"));
    // Uma gravação comum até o reinício não pode repor a memória antiga por cima do backup.
    ui(&mut a, "light-mode", json!(true)).unwrap();
    let s = a.salvo();
    assert_eq!((&s["names"][0], &s["alerts"], &s["economy"]), (&json!("Importado 1"), &json!(false), &json!(true)));
    assert_eq!(s["lightMode"], json!(true), "o que a pessoa mudou na memória fica");
    // Outra chave fora do backup também não desfaz nada.
    ui(&mut a, "tray-mode", json!(true)).unwrap();
    let s = a.salvo();
    assert_eq!((&s["names"][0], &s["alerts"], &s["trayMode"]), (&json!("Importado 1"), &json!(false), &json!(true)));
}

const AVISOS: [&str; 12] = ["quedas", "lenta", "shiny", "p5", "drop", "sniper", "reminders", "lives", "liveEnded", "estoque", "kick", "objetivos"];

fn atuais_para_restauracao() -> Value {
    json!({
        "setupDone": true,
        "remote": { "channel": "ntfy", "secret": "ficticio-segredo-local", "chat": "", "types": { "quedas": true } },
        "alerts": false,
        "notify": { "quedas": false, "lenta": false, "shiny": false, "p5": false, "drop": false, "sniper": false,
            "reminders": false, "lives": false, "liveEnded": false, "estoque": false, "kick": false, "objetivos": false },
        "accountAlerts": { "windows": [false, false, false, false], "remote": [false, false, false, false] },
        "alertRules": [],
        "periodSummary": { "daily": false, "weekly": false, "hour": 20 },
        "autoRecover": false,
        "privateAlerts": true,
        "quietHours": { "enabled": true, "start": "23:00", "end": "07:00" },
        "memory": { "enabled": false, "limitMb": 500, "hours": 0 },
        "keepAwake": false,
        "passeRemind": [false, false, false, false],
        "torreAuto": { "enabled": [false, false, false, false], "alvo": [10, 10, 10, 10], "done": ["", "", "", ""],
            "hour": [18, 18, 18, 18], "remind": [false, false, false, false], "remindHour": [16, 16, 16, 16] },
        "enabled": [false, false, false, false],
        "startWithWindows": false,
        "autoHunt": [false, false, false, false],
        "passeAuto": [false, false, false, false],
        "torreSwap": { "enabled": [false, false, false, false] }
    })
}

/// A reprodução do achado 1: canal local já configurado e histórico; o backup manda ligar resumos,
/// recuperação automática e desligar a privacidade. Nada disso pode valer depois de restaurar.
#[test]
fn restauracao_nao_liga_avisos_nem_recuperacao_e_preserva_privacidade() {
    let mut a = App::novo(atuais_para_restauracao());
    let backup = json!({
        "app": "pokeidle-multi", "formato": 1,
        "preferencias": {
            "alerts": true,
            "notify": { "quedas": true, "lenta": true, "shiny": true, "p5": true, "drop": true, "sniper": true,
                "reminders": true, "lives": true, "liveEnded": true, "estoque": true, "kick": true, "objetivos": true },
            "accountAlerts": { "windows": [true, true, true, true], "remote": [true, true, true, true] },
            "alertRules": [{ "enabled": true, "type": "xpH", "account": 0, "limit": 100, "minutes": 5 }],
            "periodSummary": { "daily": true, "weekly": true, "hour": 18 },
            "autoRecover": true,
            "privateAlerts": false,
            "quietHours": { "enabled": false, "start": "01:00", "end": "02:00" },
            "memory": { "enabled": true, "limitMb": 800, "hours": 4 },
            "keepAwake": true,
            "passeRemind": [true, true, true, true],
            "torreAuto": { "enabled": [true, true, true, true], "alvo": [20, 30, 50, 100], "done": ["", "", "", ""],
                "hour": [18, 18, 18, 18], "remind": [true, true, true, true], "remindHour": [16, 16, 16, 16] },
            "torreSwap": { "enabled": [true, true, true, true] },
            "autoHunt": [true, true, true, true],
            "passeAuto": [true, true, true, true],
            "startWithWindows": true,
            "shortcuts": { "palette": "Ctrl+K", "grid": "Ctrl+Alt+G", "columns": "Ctrl+Alt+C", "focus": "Ctrl+Alt+F",
                "collapse": "Ctrl+Alt+J", "painel": "Ctrl+Alt+H", "contas": "Ctrl+Alt+N", "atividade": "Ctrl+Alt+A",
                "ajustes": "Ctrl+Alt+T", "ultra": "Ctrl+Alt+U", "global": "Ctrl+Alt+M", "enabled": true },
            "enabled": [true, true, true, true]
        }
    });
    let arquivo = a.pasta.join("reproducao-achado-1.json");
    std::fs::write(&arquivo, backup.to_string()).unwrap();
    let p = prever(&mut a, &arquivo).unwrap();
    assert_eq!(p["ok"], json!(true), "{p}");
    assert_eq!(aplicar(&mut a), Ok(json!({ "ok": true, "reiniciar": true })));
    let s = a.salvo();
    assert_eq!(s["remote"]["channel"], json!("ntfy"), "canal local continua o mesmo");
    assert_eq!(s["remote"]["secret"], json!("ficticio-segredo-local"), "segredo local não é tocado");
    assert_eq!(s["alerts"], json!(false));
    assert_eq!(s["notify"].as_object().unwrap().len(), 12);
    for tipo in AVISOS {
        assert_eq!(s["notify"][tipo], json!(false), "aviso {tipo}");
    }
    assert_eq!(s["accountAlerts"], json!({ "windows": [false, false, false, false], "remote": [false, false, false, false] }));
    assert_eq!(s["alertRules"][0]["enabled"], json!(false));
    assert_eq!(s["periodSummary"], json!({ "daily": false, "weekly": false, "hour": 18 }));
    assert_eq!(s["autoRecover"], json!(false));
    assert_eq!(s["privateAlerts"], json!(true), "a privacidade local não é desligada");
    assert_eq!(s["quietHours"], json!({ "enabled": true, "start": "23:00", "end": "07:00" }), "o não incomodar local fica");
    assert_eq!(s["memory"]["enabled"], json!(false));
    assert_eq!(s["keepAwake"], json!(false));
    assert_eq!(s["passeRemind"], json!([false, false, false, false]));
    assert_eq!(s["torreAuto"]["enabled"], json!([false, false, false, false]));
    assert_eq!(s["torreAuto"]["remind"], json!([false, false, false, false]));
    assert_eq!(s["torreSwap"]["enabled"], json!([false, false, false, false]));
    assert_eq!(s["autoHunt"], json!([false, false, false, false]));
    assert_eq!(s["passeAuto"], json!([false, false, false, false]));
    assert_eq!(s["startWithWindows"], json!(false));
    assert_eq!(s["shortcuts"]["enabled"], json!(false));
    assert_eq!(s["enabled"], json!([false, false, false, false]));
    // Reabrir não ressuscita nada do arquivo.
    a.reabrir();
    let e = a.n.estado();
    assert_eq!(e["alerts"], json!(false));
    assert_eq!(e["autoRecover"], json!(false));
    assert_eq!(e["privateAlerts"], json!(true));
    assert_eq!(e["periodSummary"], json!({ "daily": false, "weekly": false, "hour": 18 }));
    assert_eq!(e["memory"]["enabled"], json!(false));
    for tipo in AVISOS {
        assert_eq!(e["notify"][tipo], json!(false), "aviso {tipo} depois de reabrir");
    }
    for (i, conta) in e["accounts"].as_array().unwrap().iter().enumerate() {
        assert_eq!(conta["manualEnabled"], json!(false), "conta {i}");
    }
}

/// Percorre TODAS as chaves do formato: cada uma recebe um valor que a ligaria ou reduziria a proteção
/// e o resultado é conferido contra a regra (ação/aviso nunca liga; privacidade/proteção nunca desliga;
/// o que é só preferência volta como no arquivo).
#[test]
fn restauracao_percorre_todas_as_chaves_do_formato() {
    let atual = json!({
        "setupDone": true,
        "remote": { "channel": "off" },
        "alerts": false,
        "notify": { "quedas": false, "lenta": false, "shiny": false, "p5": false, "drop": false, "sniper": false,
            "reminders": false, "lives": false, "liveEnded": false, "estoque": false, "kick": false, "objetivos": false },
        "accountAlerts": { "windows": [false, false, false, false], "remote": [false, false, false, false] },
        "alertRules": [],
        "periodSummary": { "daily": false, "weekly": false, "hour": 20 },
        "autoRecover": false,
        "privateAlerts": true,
        "quietHours": { "enabled": true, "start": "23:00", "end": "07:00" },
        "memory": { "enabled": false, "limitMb": 500, "hours": 0 },
        "keepAwake": false,
        "passeRemind": [false, false, false, false],
        "torreAuto": { "enabled": [false, false, false, false], "alvo": [10, 10, 10, 10], "done": ["", "", "", ""],
            "hour": [18, 18, 18, 18], "remind": [false, false, false, false], "remindHour": [16, 16, 16, 16] },
        "enabled": [false, false, false, false],
        "startWithWindows": false,
        "autoHunt": [false, false, false, false],
        "passeAuto": [false, false, false, false],
        "torreSwap": { "enabled": [false, false, false, false] },
        "schedules": [
            { "enabled": true, "ranges": [{ "days": [0, 1, 2, 3, 4], "start": "08:00", "end": "18:00" }] },
            { "enabled": false, "ranges": [] }, { "enabled": false, "ranges": [] }, { "enabled": false, "ranges": [] }
        ],
        "kick": { "priorityEnabled": false, "priority": [], "enabled": false, "token": "ficticio-local" }
    });
    let backup = json!({
        "app": "pokeidle-multi", "formato": 1,
        "preferencias": {
            "appearance": { "palette": "brasa", "density": "compact", "text": "large", "motion": "off" },
            "rail": { "collapsed": true },
            "focusColumn": { "collapsed": false },
            "performanceProfile": "Noite",
            "viewMode": "colunas",
            "accountCount": 3,
            "alerts": true,
            "notify": { "quedas": true, "lenta": true, "shiny": true, "p5": true, "drop": true, "sniper": true,
                "reminders": true, "lives": true, "liveEnded": true, "estoque": true, "kick": true, "objetivos": true },
            "names": ["Backup 1", "Backup 2", "Backup 3", "Backup 4"],
            "colors": ["#111111", "#222222", "#333333", "#444444"],
            "zoom": [1.5, 1, 0.75, 1.25],
            "muted": [true, false, true, false],
            "browsers": ["internal", "chrome", "edge", "firefox"],
            "lightMode": true,
            "lightPinned": [true, false, true, false],
            "economy": true,
            "memory": { "enabled": true, "limitMb": 800, "hours": 4 },
            "trayMode": true,
            "startWithWindows": true,
            "objectives": { "tasks": [{ "id": "tarefa_1", "text": "Objetivo de teste", "period": "diaria", "doneAt": 0 }] },
            "order": [3, 2, 1, 0],
            "autoHunt": [true, true, true, true],
            "torreAuto": { "enabled": [true, true, true, true], "alvo": [20, 30, 50, 100], "done": ["", "", "", ""],
                "hour": [18, 18, 18, 18], "remind": [true, true, true, true], "remindHour": [16, 16, 16, 16] },
            "torreSwap": { "enabled": [true, true, true, true] },
            "passeAuto": [true, true, true, true],
            "passeRemind": [true, true, true, true],
            "url": "https://beta.pokeidle.io/jogo",
            "schedules": [
                { "enabled": false, "ranges": [] }, { "enabled": false, "ranges": [] },
                { "enabled": false, "ranges": [] }, { "enabled": false, "ranges": [] }
            ],
            "kick": { "priorityEnabled": true, "priority": ["canal_a", "canal-b"] },
            "periodSummary": { "daily": true, "weekly": false, "hour": 18 },
            "alertRules": [{ "enabled": true, "type": "xpH", "account": 0, "limit": 100, "minutes": 5 }],
            "updateChannel": "beta",
            "shortcuts": { "palette": "Ctrl+K", "grid": "Ctrl+Alt+G", "columns": "Ctrl+Alt+C", "focus": "Ctrl+Alt+F",
                "collapse": "Ctrl+Alt+J", "painel": "Ctrl+Alt+H", "contas": "Ctrl+Alt+N", "atividade": "Ctrl+Alt+A",
                "ajustes": "Ctrl+Alt+T", "ultra": "Ctrl+Alt+U", "global": "Ctrl+Alt+M", "enabled": true },
            "autoRecover": true,
            "enabled": [true, true, true, true],
            "zoomFull": [1.5, 1, 1, 2],
            "keepAwake": true,
            "accountAlerts": { "windows": [true, true, true, true], "remote": [true, true, true, true] },
            "quietHours": { "enabled": false, "start": "01:00", "end": "02:00" },
            "privateAlerts": false,
            "miniReport": true
        }
    });
    let chaves: Vec<&str> = backup["preferencias"].as_object().unwrap().keys().map(String::as_str).collect();
    let mut faltam: Vec<&str> = preferencias::backup::ALLOWED.iter().copied().filter(|k| !chaves.contains(k)).collect();
    faltam.sort_unstable();
    assert!(faltam.is_empty(), "o caso não cobre todas as chaves do formato: {faltam:?}");
    assert_eq!(chaves.len(), preferencias::backup::ALLOWED.len(), "chave fora de ALLOWED no caso");

    let mut esperado = backup["preferencias"].clone();
    esperado["alerts"] = json!(false);
    for tipo in AVISOS {
        esperado["notify"][tipo] = json!(false);
    }
    esperado["accountAlerts"] = json!({ "windows": [false, false, false, false], "remote": [false, false, false, false] });
    esperado["alertRules"][0]["enabled"] = json!(false);
    esperado["periodSummary"]["daily"] = json!(false);
    esperado["periodSummary"]["weekly"] = json!(false);
    esperado["autoRecover"] = json!(false);
    esperado["privateAlerts"] = json!(true);
    esperado["quietHours"] = json!({ "enabled": true, "start": "23:00", "end": "07:00" });
    esperado["memory"]["enabled"] = json!(false);
    esperado["keepAwake"] = json!(false);
    esperado["passeRemind"] = json!([false, false, false, false]);
    esperado["torreAuto"]["enabled"] = json!([false, false, false, false]);
    esperado["torreAuto"]["remind"] = json!([false, false, false, false]);
    esperado["torreSwap"]["enabled"] = json!([false, false, false, false]);
    esperado["autoHunt"] = json!([false, false, false, false]);
    esperado["passeAuto"] = json!([false, false, false, false]);
    esperado["startWithWindows"] = json!(false);
    esperado["shortcuts"]["enabled"] = json!(false);
    esperado["enabled"] = json!([false, false, false, false]);
    // Agenda: a que já estava ligada localmente não é afrouxada nem desligada pelo arquivo.
    esperado["schedules"][0] = atual["schedules"][0].clone();
    // A prioridade da Kick combina com o que já estava local (inclusive o token, que não sai do computador).
    esperado["kick"] = json!({ "priorityEnabled": true, "priority": ["canal_a", "canal-b"], "enabled": false, "token": "ficticio-local" });

    let mut a = App::novo(atual);
    let arquivo = a.pasta.join("todas-as-chaves.json");
    std::fs::write(&arquivo, backup.to_string()).unwrap();
    let p = prever(&mut a, &arquivo).unwrap();
    assert_eq!(p["ok"], json!(true), "{p}");
    assert_eq!(aplicar(&mut a), Ok(json!({ "ok": true, "reiniciar": true })));
    let s = a.salvo();
    for chave in preferencias::backup::ALLOWED {
        assert_eq!(s.get(chave), esperado.get(chave), "chave {chave}");
    }
    // O que não está no formato continua local.
    assert_eq!(s["remote"]["channel"], json!("off"));
    assert_eq!(s["kick"]["token"], json!("ficticio-local"));
}
