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

/// Backup antigo com chaves de extensão/automação e o antigo torreDia continua aceito; elas são descartadas.
#[test]
fn backup_antigo_com_chaves_retiradas_e_aceito_e_descartado() {
    let mut a = App::novo(atuais());
    let arquivo = a.pasta.join("antigo.json");
    let antigo = json!({ "app": "pokeidle-multi", "formato": 1, "versao": "1.4.0", "criadoEm": "2026-12-01T00:00:00.000Z",
        "preferencias": { "names": ["Antigo Um", "Antigo Dois", "Antigo Três", "Antigo Quatro"],
            "sniper": { "enabled": [true, true, true, true] }, "hunt": { "enabled": [true, true, true, true] },
            "huntV2": [{ "pref": {} }], "huntAttempts": [[], [], [], []], "torreEscolha": [true, true, true, true],
            "mobileActionsEnabled": true, "torreDia": { "remind": [false, false, false, false] } } });
    std::fs::write(&arquivo, antigo.to_string()).unwrap();
    let p = prever(&mut a, &arquivo).unwrap();
    assert_eq!((&p["ok"], &p["quantas"], &p["erro"]), (&json!(true), &json!(1), &json!("")), "{p}");
    assert_eq!(p["trazidas"], json!(["Nomes das contas"]));
    assert!(p["descartadas"].as_u64().unwrap() >= 6, "{p}");
    assert_eq!(aplicar(&mut a), Ok(json!({ "ok": true, "reiniciar": true })));
    assert_eq!(a.salvo()["names"], json!(["Antigo Um", "Antigo Dois", "Antigo Três", "Antigo Quatro"]));
    assert!(a.salvo().get("sniper").is_none() && a.salvo().get("hunt").is_none() && a.salvo().get("mobileActionsEnabled").is_none());
}

#[test]
fn ida_e_volta_com_arquivo_gerado_pelo_app_atual() {
    let mut a = App::novo(atuais());
    let arquivo = a.pasta.join("backup-atual.json");
    std::fs::write(&arquivo, FIXTURE).unwrap();
    let antes = std::fs::read(a.pasta.join("preferences.json")).unwrap();
    let quantas = serde_json::from_str::<Value>(FIXTURE).unwrap()["preferencias"].as_object().unwrap().len();
    let p = prever(&mut a, &arquivo).unwrap();
    // A prévia conta só o que entra, e diz pelo nome o que entra e o que fica. O arquivo do app atual não traz `miniReport`.
    assert_eq!((&p["ok"], &p["quantas"], &p["descartadas"], &p["erro"]), (&json!(true), &json!(9), &json!(0), &json!("")));
    assert_eq!(p["trazidas"], json!(["Aparência", "Barra lateral", "Coluna do foco", "Modo de visão", "Nomes das contas",
        "Cores das contas", "Zoom", "Ordem das contas", "Zoom ampliado"]));
    let mantidas: Vec<&str> = p["mantidas"].as_array().unwrap().iter().filter_map(Value::as_str).collect();
    assert_eq!(mantidas.len() + 9, quantas, "nada do arquivo fica sem ser dito");
    for nome in ["Número de contas", "Contas ligadas", "Alertas", "Bandeja", "Modo privacidade", "Não incomodar", "Iniciar com o Windows"] {
        assert!(mantidas.contains(&nome), "{nome}: {mantidas:?}");
    }
    assert_eq!(aplicar(&mut a), Ok(json!({ "ok": true, "reiniciar": true })));
    // Cópia de segurança com os bytes que estavam no disco antes de aplicar.
    assert_eq!(std::fs::read(a.pasta.join("preferences.antes-do-backup.json")).unwrap(), antes);
    let salvo = a.salvo();
    assert_eq!(salvo["names"], json!(["Backup Um", "Backup Dois", "Backup Três", "Backup Quatro"]));
    assert_eq!(salvo["appearance"]["palette"], json!("brasa"));
    assert_eq!(salvo["viewMode"], json!("colunas"));
    assert_eq!(salvo["miniReport"], json!(true), "chave que o backup não traz fica como estava");
    // O resto do arquivo não entra: nem o que ligaria, nem o que desligaria, nem o que só mudaria de valor.
    assert_eq!(salvo["alerts"], json!(true));
    assert_eq!(salvo["trayMode"], json!(true));
    assert_eq!(salvo["url"], json!("https://pokeidle.io"));
    assert_eq!(salvo["periodSummary"], json!({ "daily": true, "weekly": true, "hour": 21 }));
    for chave in ["accountCount", "enabled", "autoRecover", "memory", "notify", "privateAlerts", "quietHours", "schedules", "objectives", "muted"] {
        assert!(salvo.get(chave).is_none(), "{chave} não estava nas preferências locais e não pode chegar pelo backup");
    }
    assert_eq!(salvo["remote"]["secret"], json!("ficticio-segredo-atual"), "segredo local não é tocado");
    assert_eq!(salvo["kick"], atuais()["kick"]);
    assert_eq!(salvo["window"]["maximized"], json!(true));
    assert_eq!(salvo["seenVersion"], json!("1.4.0-beta.0"));
    assert!(salvo.get("twitch").is_some());
    // A exportação do Rust depois de aplicar é a mesma, letra por letra, que o app atual faria do estado local só com
    // as preferências da lista por cima (`gerar-backup-atual.cjs`).
    let reaplicado = a.pasta.join("reaplicado.json");
    assert_eq!(exportar_para(&mut a, &reaplicado), Ok(json!(reaplicado.to_string_lossy().into_owned())));
    assert_eq!(std::fs::read_to_string(&reaplicado).unwrap(), REAPLICADO);
    a.reabrir();
    assert_eq!(a.n.estado()["accounts"][0]["name"], json!("Backup Um"));
    assert_eq!(a.n.estado()["alerts"], json!(true));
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
    // Um pedido de reiniciar que ainda não saiu do núcleo é cancelado pelo bloqueio: nada é tirado da fila antes.
    let mut b = App::novo(json!({ "setupDone": true }));
    ui(&mut b, "password-save", json!({ "current": "", "password": SENHA, "confirmation": SENHA, "minutes": 5 })).unwrap();
    b.colher();
    b.feitos.clear();
    b.n.comando(Tela::Principal, "backup-restart", None).unwrap();
    b.n.comando(Tela::Principal, "password-now", None).unwrap();
    b.colher();
    assert!(b.n.bloqueado());
    assert!(b.feitos.iter().any(|e| matches!(e, Efeito::Esconder(true))), "os efeitos do bloqueio chegaram: {:?}", b.feitos);
    assert!(!b.feitos.iter().any(|e| matches!(e, Efeito::Reiniciar)), "{:?}", b.feitos);
    assert_eq!(travados(&mut b), "ok");
    // Destravado, a pessoa pode pedir de novo.
    b.n.comando(Tela::Bloqueio, "password-unlock", Some(&json!(SENHA))).unwrap();
    b.feitos.clear();
    assert_eq!(b.sem_valor("backup-restart"), Ok(Value::Null));
    assert_eq!(b.tirar(|e| if matches!(e, Efeito::Reiniciar) { Some(()) } else { None }).len(), 1);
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
            "viewMode": "colunas", "zoom": [1.5, 1, 1, 1], "alerts": false, "economy": true, "lightMode": false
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
    assert_eq!((&s["names"][0], &s["viewMode"], &s["alerts"], &s["economy"]), (&json!("Importado 1"), &json!("colunas"), &json!(true), &json!(false)));
    assert_eq!(s["lightMode"], json!(true), "o que a pessoa mudou na memória fica");
    // Outra chave fora do backup também não desfaz nada.
    ui(&mut a, "tray-mode", json!(true)).unwrap();
    let s = a.salvo();
    assert_eq!((&s["names"][0], &s["zoom"][0], &s["trayMode"]), (&json!("Importado 1"), &json!(1.5), &json!(true)));
    // O que a pessoa mudou depois de aplicar vale mais que o backup, também nas chaves da lista.
    ui(&mut a, "identity", json!({ "id": 0, "name": "Escolhido depois", "color": "#123456" })).unwrap();
    let s = a.salvo();
    assert_eq!((&s["names"][0], &s["viewMode"], &s["zoom"][0]), (&json!("Escolhido depois"), &json!("colunas"), &json!(1.5)));
}

/// O que restaurar pode mudar, escrito de novo aqui de propósito: aumentar a lista do programa reprova este teste.
const INERTES: [&str; 10] = ["appearance", "rail", "focusColumn", "viewMode", "names", "colors", "zoom", "order", "zoomFull", "miniReport"];

fn atalhos(ligado: bool) -> Value {
    json!({ "palette": "Ctrl+K", "grid": "Ctrl+Alt+G", "columns": "Ctrl+Alt+C", "focus": "Ctrl+Alt+F", "collapse": "Ctrl+Alt+J",
        "painel": "Ctrl+Alt+H", "contas": "Ctrl+Alt+N", "atividade": "Ctrl+Alt+A", "ajustes": "Ctrl+Alt+T", "ultra": "Ctrl+Alt+U",
        "global": "Ctrl+Alt+M", "enabled": ligado })
}

/// As 41 chaves do formato, todas válidas, com tudo que é liga/desliga em `ligado`. Os dois lados diferem em TODAS as chaves.
fn completo(ligado: bool) -> Value {
    let quatro = json!([ligado, ligado, ligado, ligado]);
    let avisos: serde_json::Map<String, Value> =
        ["quedas", "lenta", "shiny", "p5", "drop", "sniper", "reminders", "lives", "liveEnded", "estoque", "kick", "objetivos"]
            .into_iter().map(|k| (k.to_string(), json!(ligado))).collect();
    let lado = |sim: Value, nao: Value| if ligado { sim } else { nao };
    json!({
        "appearance": lado(json!({ "palette": "brasa", "density": "compact", "text": "large", "motion": "off" }),
            json!({ "palette": "gelo", "density": "comfortable", "text": "standard", "motion": "system" })),
        "rail": { "collapsed": ligado }, "focusColumn": { "collapsed": ligado },
        "performanceProfile": lado(json!("Noite"), json!("Jogando")),
        "viewMode": lado(json!("colunas"), json!("grid")),
        "accountCount": lado(json!(4), json!(3)),
        "alerts": ligado, "notify": avisos,
        "names": lado(json!(["Lado A1", "Lado A2", "Lado A3", "Lado A4"]), json!(["Lado B1", "Lado B2", "Lado B3", "Lado B4"])),
        "colors": lado(json!(["#111111", "#222222", "#333333", "#444444"]), json!(["#aaaaaa", "#bbbbbb", "#cccccc", "#dddddd"])),
        "zoom": lado(json!([1.5, 1.25, 0.75, 2]), json!([1, 1, 1, 1])),
        "muted": quatro, "browsers": lado(json!(["internal", "chrome", "edge", "firefox"]), json!(["default", "default", "default", "default"])),
        "lightMode": ligado, "lightPinned": quatro, "economy": ligado,
        "memory": { "enabled": ligado, "limitMb": lado(json!(800), json!(500)), "hours": lado(json!(4), json!(0)) },
        "trayMode": ligado, "startWithWindows": ligado,
        "objectives": { "tasks": [{ "id": lado(json!("tarefa_a"), json!("tarefa_b")), "text": "Objetivo de teste", "period": "diaria", "doneAt": 0 }] },
        "order": lado(json!([3, 2, 1, 0]), json!([0, 1, 2, 3])),
        "autoHunt": quatro,
        "torreAuto": { "enabled": quatro, "alvo": lado(json!([20, 30, 50, 100]), json!([10, 10, 10, 10])), "done": ["", "", "", ""],
            "hour": [18, 18, 18, 18], "remind": quatro, "remindHour": [16, 16, 16, 16] },
        "torreSwap": { "enabled": quatro }, "passeAuto": quatro, "passeRemind": quatro,
        "url": lado(json!("https://beta.pokeidle.io/jogo"), json!("https://pokeidle.io")),
        "schedules": [
            { "enabled": ligado, "ranges": [{ "days": [0, 1, 2, 3, 4], "start": "08:00", "end": "18:00" }] },
            { "enabled": false, "ranges": [] }, { "enabled": false, "ranges": [] }, { "enabled": false, "ranges": [] }
        ],
        "kick": { "priorityEnabled": ligado, "priority": lado(json!(["canal_a", "canal-b"]), json!([])) },
        "periodSummary": { "daily": ligado, "weekly": ligado, "hour": lado(json!(18), json!(21)) },
        "alertRules": [{ "enabled": ligado, "type": "xpH", "account": 0, "limit": 100, "minutes": 5 }],
        "updateChannel": lado(json!("beta"), json!("stable")),
        "shortcuts": atalhos(ligado),
        "autoRecover": ligado, "enabled": quatro,
        "zoomFull": lado(json!([1.5, 1, 1, 2]), json!([1, 1, 1, 1])),
        "keepAwake": ligado,
        "accountAlerts": { "windows": quatro, "remote": quatro },
        "quietHours": { "enabled": ligado, "start": "23:00", "end": lado(json!("07:00"), json!("06:00")) },
        "privateAlerts": ligado, "miniReport": ligado
    })
}

/// Um computador já em uso: as 41 chaves e também o que nunca faz parte do formato.
fn computador(ligado: bool) -> Value {
    let mut v = completo(ligado);
    for (k, x) in json!({
        "setupDone": true, "seenVersion": "0.0.9", "votedAt": [5, 6, 7, 8], "hiddenEconomy": ligado, "estritoSites": true,
        "remote": { "channel": "ntfy", "secret": "ficticio-segredo-local", "chat": "", "types": { "quedas": true } },
        "kick": { "priorityEnabled": ligado, "priority": ["canal_local"], "enabled": false, "token": "0123456789abcdef0123456789abcdef" },
        "sniper": { "enabled": [ligado, ligado, ligado, ligado], "autoUpdate": ligado },
        "twitch": { "enabled": false, "acceptedRisk": false, "autoClaim": false, "channel": "" },
        "window": { "bounds": { "x": 30, "y": 40, "width": 900, "height": 700 }, "maximized": true },
        "chaveDeUmaVersaoFutura": { "enabled": ligado }
    }).as_object().unwrap() {
        v[k] = x.clone();
    }
    v
}

fn importar(a: &mut App, preferencias: &Value) -> Value {
    let arquivo = a.pasta.join("importado.json");
    std::fs::write(&arquivo, json!({ "app": "pokeidle-multi", "formato": 1, "preferencias": preferencias }).to_string()).unwrap();
    let antes = std::fs::read(a.pasta.join("preferences.json")).ok();
    let p = prever(a, &arquivo).unwrap();
    assert_eq!(p["ok"], json!(true), "{p}");
    if p["quantas"] == json!(0) {
        // Revisão 3 do backup: prévia sem nada restaurável não fica pendente. Aplicar direto recusa,
        // e nada é gravado — nem a cópia de segurança, nem as preferências (nem em nova tentativa).
        let erro = aplicar(a).expect_err("sem nada restaurável, aplicar devia recusar");
        assert!(erro.contains("prévia"), "{erro}");
        assert_eq!(std::fs::read(a.pasta.join("preferences.json")).ok(), antes, "nada devia ser gravado");
        assert!(!a.pasta.join("preferences.antes-do-backup.json").exists(), "cópia de segurança não devia existir");
        assert!(aplicar(a).is_err(), "uma segunda tentativa também devia recusar");
        return p;
    }
    assert_eq!(aplicar(a), Ok(json!({ "ok": true, "reiniciar": true })));
    p
}

/// Reinício como o de "Reiniciar agora": abre do disco, sem gravar mais nada.
fn reiniciar(a: &mut App) {
    a.n = App::abrir(&a.pasta, &a.mundo);
}

/// Toda chave que existe em um dos lados e não é da lista tem de estar idêntica, inclusive presente ou ausente.
fn so_mudou_o_inerte(antes: &Value, depois: &Value, onde: &str) {
    let chaves: std::collections::BTreeSet<&String> = [antes, depois].iter().flat_map(|v| v.as_object().unwrap().keys()).collect();
    let mudaram: Vec<_> = chaves.into_iter().filter(|k| !INERTES.contains(&k.as_str()) && antes.get(k.as_str()) != depois.get(k.as_str())).collect();
    assert!(mudaram.is_empty(), "{onde}: mudaram fora da lista: {mudaram:?}");
}

#[test]
fn nenhuma_chave_fora_da_lista_muda() {
    let formato = preferencias::backup::ALLOWED;
    let (a_favor, contra) = (completo(true), completo(false));
    for chave in formato {
        assert!(a_favor.get(chave).is_some(), "o caso não cobre {chave}");
        assert_ne!(a_favor[chave], contra[chave], "{chave} igual dos dois lados não prova nada");
    }
    assert_eq!(a_favor.as_object().unwrap().len(), formato.len());
    // Nos dois sentidos: o arquivo não liga o que está desligado, nem desliga o que está ligado.
    for ligado in [false, true] {
        let arquivo = completo(!ligado);
        // Uma chave por vez, e a última volta com todas juntas.
        for chave in formato.iter().map(|k| Some(*k)).chain([None]) {
            let trazido = match chave {
                Some(k) => json!({ k: arquivo[k].clone() }),
                None => arquivo.clone(),
            };
            let onde = format!("local ligado={ligado}, arquivo com {}", chave.unwrap_or("todas"));
            let mut a = App::novo(computador(ligado));
            let (disco, valendo) = (a.salvo(), a.n.config().clone());
            importar(&mut a, &trazido);
            so_mudou_o_inerte(&disco, &a.salvo(), &onde);
            for k in INERTES {
                let esperado = if chave.is_none_or(|c| c == k) { &arquivo[k] } else { &disco[k] };
                assert_eq!(&a.salvo()[k], esperado, "{onde}: {k}");
            }
            // O que vale depois de reabrir também é o de antes, fora a lista.
            reiniciar(&mut a);
            so_mudou_o_inerte(&valendo, a.n.config(), &format!("{onde}, reaberto"));
        }
    }
}

/// Revisão 2, achado 1: disco no modo de 3 contas com a quarta ainda marcada (ou sem o vetor), e um arquivo com só o modo de 4.
#[test]
fn restaurar_nao_reabre_a_quarta_conta() {
    let quatro = json!([true, true, true, true]);
    for disco in [json!({ "setupDone": true, "accountCount": 3, "enabled": quatro }), json!({ "setupDone": true, "accountCount": 3 })] {
        for arquivo in [json!({ "accountCount": 4 }), json!({ "accountCount": 4, "enabled": quatro }), json!({ "enabled": quatro })] {
            let mut a = App::novo(disco.clone());
            importar(&mut a, &arquivo);
            assert_eq!(a.salvo(), disco, "{arquivo}");
            reiniciar(&mut a);
            assert!(!a.n.conta_aberta(3), "{disco} + {arquivo}");
            assert_eq!(a.n.config()["accountCount"], json!(3));
        }
    }
    // E reduzir pelo arquivo não deixa a quarta marcada para uma aplicação seguinte reabrir.
    let mut a = App::novo(json!({ "setupDone": true, "accountCount": 4, "enabled": [true, true, true, false] }));
    importar(&mut a, &json!({ "accountCount": 3, "enabled": quatro }));
    reiniciar(&mut a);
    importar(&mut a, &json!({ "accountCount": 4 }));
    reiniciar(&mut a);
    assert!(!a.n.conta_aberta(3));
    assert_eq!(a.salvo()["enabled"], json!([true, true, true, false]));
}

/// Revisão 2, achado 2: cópias da regra que já estava ligada multiplicavam os avisos.
#[test]
fn restaurar_nao_cria_nem_duplica_regra_de_alerta() {
    let regra = json!({ "type": "xpH", "account": 0, "limit": 100, "minutes": 5, "enabled": true });
    let mut a = App::novo(json!({ "setupDone": true, "alertRules": [regra] }));
    importar(&mut a, &json!({ "alertRules": [regra, regra, regra] }));
    assert_eq!(a.salvo()["alertRules"], json!([regra]));
    let mut b = App::novo(json!({ "setupDone": true, "alertRules": [] }));
    importar(&mut b, &json!({ "alertRules": [regra] }));
    assert_eq!(b.salvo()["alertRules"], json!([]));
}

/// Revisão 2, achado 3: a bandeja muda o que o X faz (o app passa a continuar rodando escondido).
#[test]
fn restaurar_nao_mexe_na_bandeja_nem_no_inicio_com_o_windows() {
    for local in [false, true] {
        let mut a = App::novo(json!({ "setupDone": true, "trayMode": local, "startWithWindows": local }));
        a.mundo.inicio_windows.store(true, Ordering::SeqCst);
        importar(&mut a, &json!({ "trayMode": !local, "startWithWindows": !local }));
        a.mundo.inicio_pedidos.lock().unwrap().clear();
        let mut n = ponte::nucleo::Nucleo::abrir(&a.pasta, "0.1.0", Box::new(a.mundo.clone()));
        assert_eq!(n.tomar_efeitos().contains(&Efeito::Bandeja(true)), local);
        assert_eq!(*a.mundo.inicio_pedidos.lock().unwrap(), [local]);
    }
}

/// Revisão 2, achado 4: duas aplicações antes de reiniciar. O que uma protegia a outra desfazia; agora nenhuma mexe, e o
/// que a pessoa protege na tela entre as duas também fica.
#[test]
fn aplicacoes_seguidas_nao_desfazem_protecao() {
    let mut a = App::novo(json!({ "setupDone": true, "privateAlerts": false, "autoRecover": true, "names": ["L1", "L2", "L3", "L4"] }));
    let quieto = json!({ "enabled": true, "start": "23:00", "end": "07:00" });
    importar(&mut a, &json!({ "privateAlerts": true, "autoRecover": false, "viewMode": "colunas" }));
    assert_eq!((&a.salvo()["privateAlerts"], &a.salvo()["autoRecover"]), (&json!(false), &json!(true)), "o arquivo não mexe em proteção nenhuma");
    ui(&mut a, "quiet-options", json!({ "enabled": true, "start": "23:00", "end": "07:00", "privacy": true })).unwrap();
    importar(&mut a, &json!({ "privateAlerts": false, "autoRecover": true, "quietHours": { "enabled": false, "start": "01:00", "end": "02:00" }, "names": ["N1", "N2", "N3", "N4"] }));
    let confere = |v: &Value| {
        assert_eq!((&v["privateAlerts"], &v["quietHours"]), (&json!(true), &quieto));
        // As duas aplicações valem juntas no que é da lista.
        assert_eq!((&v["viewMode"], &v["names"][0]), (&json!("colunas"), &json!("N1")));
    };
    confere(&a.salvo());
    ui(&mut a, "light-mode", json!(true)).unwrap();
    confere(&a.salvo());
    reiniciar(&mut a);
    confere(a.n.config());
}

/// Na primeira abertura ainda não há arquivo. Aplicar não pode criar um que faça o assistente inicial parecer concluído.
#[test]
fn aplicar_sem_arquivo_de_preferencias_nao_pula_o_assistente() {
    let primeira_abertura = || {
        let mut a = App::novo(json!({}));
        std::fs::remove_file(a.pasta.join("preferences.json")).unwrap();
        reiniciar(&mut a);
        assert_eq!(a.n.config()["setupDone"], json!(false));
        a
    };
    // Referência: a mesma primeira abertura, com uma gravação comum no lugar do backup.
    let mut comum = primeira_abertura();
    ui(&mut comum, "light-mode", json!(false)).unwrap();
    let gravado = comum.salvo();
    reiniciar(&mut comum);

    let mut a = primeira_abertura();
    // Sem prévia, nada é criado.
    assert!(aplicar(&mut a).is_err());
    assert!(!a.pasta.join("preferences.json").exists());
    importar(&mut a, &completo(false));
    so_mudou_o_inerte(&gravado, &a.salvo(), "primeira abertura");
    reiniciar(&mut a);
    assert_eq!(a.n.config()["names"][0], json!("Lado B1"));
    assert_eq!(a.n.config()["setupDone"], json!(false));
    so_mudou_o_inerte(comum.n.config(), a.n.config(), "primeira abertura, reaberto");
}

/// Revisão 2, achado 5: um valor local de tipo errado num campo permitido não sai, e o arquivo exportado sempre reimporta.
#[test]
fn exportacao_nao_leva_valor_que_a_propria_leitura_recusaria() {
    let mut a = App::novo(json!({ "setupDone": true }));
    let bruto = json!({ "notify": { "quedas": "demo1234" }, "viewMode": "demo1234", "zoom": [1, 1, 1, 9], "names": ["Um", "Dois", "Três", "Quatro"] });
    std::fs::write(a.pasta.join("preferences.json"), bruto.to_string()).unwrap();
    let destino = a.pasta.join("saida.json");
    exportar_para(&mut a, &destino).unwrap();
    let texto = std::fs::read_to_string(&destino).unwrap();
    assert!(!texto.contains("demo"), "{texto}");
    assert_eq!(serde_json::from_str::<Value>(&texto).unwrap()["preferencias"], json!({ "names": ["Um", "Dois", "Três", "Quatro"] }));
    assert_eq!(prever(&mut a, &destino).unwrap()["ok"], json!(true));
}

/// Revisão 1, achado 4: o tamanho informado pode mentir ou mudar antes da leitura. /dev/zero diz 0 e nunca acaba.
#[cfg(target_os = "linux")]
#[test]
fn a_leitura_para_no_limite_mesmo_se_o_tamanho_informado_mentir() {
    let mut a = App::novo(json!({ "setupDone": true }));
    let p = prever(&mut a, Path::new("/dev/zero")).unwrap();
    assert_eq!(p["ok"], json!(false));
    assert!(p["erro"].as_str().unwrap().contains("grande demais"), "{p}");
}
