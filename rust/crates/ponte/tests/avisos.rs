//! Avisos do Windows e da Atividade: o que sai, o que fica em silêncio, o que a pessoa escolhe e o que nunca acontece.
mod apoio;
use apoio::{pagina, App};
use ponte::avisador::Notificacao;
use ponte::nucleo::Efeito;
use ponte::telas::Tela;
use serde_json::{json, Value};
use std::sync::atomic::Ordering;

fn aviso(titulo: &str, texto: &str, conta: Option<usize>) -> (String, String, Option<usize>) {
    (titulo.into(), texto.into(), conta)
}

#[test]
fn varios_eventos_da_conta_viram_uma_notificacao() {
    let mut a = App::novo(json!({ "names": ["Ana", "Bia", "Caio", "Davi"] }));
    a.conectar(1, json!({ "nick": "x" }));
    for n in 1..=6 {
        a.shiny(1, &format!("Raro{n}"));
    }
    assert!(a.avisos().is_empty(), "espera 4 s para juntar");
    a.passar(4_000);
    let saiu = a.avisos();
    assert_eq!(saiu.len(), 1, "{saiu:?}");
    let (titulo, texto, conta) = &saiu[0];
    let linhas: Vec<&str> = texto.lines().collect();
    assert_eq!((titulo.as_str(), *conta, linhas.len(), linhas[4]), ("Bia", Some(1), 5, "+2 outros avisos"));
    assert!(linhas[0].contains("Raro1") && linhas[3].contains("Raro4"));
    assert_eq!(a.atividade().len(), 6, "a Atividade guarda todos");
    a.passar(60_000);
    assert!(a.avisos().is_empty(), "não repete");
}

#[test]
fn opcoes_da_pessoa_calam_o_windows_e_a_atividade_continua() {
    let mut a = App::novo(json!({}));
    a.conectar(0, json!({ "nick": "x" }));
    let tentar = |a: &mut App| {
        a.shiny(0, "Raro");
        a.passar(4_000);
        a.avisos().len()
    };
    assert_eq!(tentar(&mut a), 1);
    a.ui("notify-options", json!({ "shiny": false })).unwrap();
    assert_eq!(tentar(&mut a), 0);
    a.ui("notify-options", json!({ "shiny": true })).unwrap();
    a.ui("account-alerts", json!({ "id": 0, "windows": false })).unwrap();
    assert_eq!(tentar(&mut a), 0);
    a.ui("account-alerts", json!({ "id": 0, "windows": true })).unwrap();
    a.ui("health-options", json!({ "alerts": false, "autoRecover": false })).unwrap();
    assert_eq!(tentar(&mut a), 0);
    a.ui("health-options", json!({ "alerts": true, "autoRecover": false })).unwrap();
    assert_eq!(tentar(&mut a), 1);
    assert_eq!(a.atividade(), vec![("shiny".to_string(), json!(0), false); 5]);
    let e = a.n.estado();
    assert_eq!((&e["alerts"], &e["notify"]["shiny"], &e["accounts"][0]["alerts"]["windows"]), (&json!(true), &json!(true), &json!(true)));
}

#[test]
fn nao_incomodar_guarda_na_atividade_e_deixa_passar_o_shiny() {
    // São 15:13. A janela atravessa a meia-noite.
    let mut a = App::novo(json!({ "quietHours": { "enabled": true, "start": "15:00", "end": "07:00" } }));
    assert_eq!(a.n.estado()["quietHours"]["active"], true);
    a.conectar(0, json!({ "nick": "Ana" }));
    a.quadro(0, json!({ "t": "drop.raro", "nick": "Ana", "tipo": "casa", "raridade": "Lendário" }));
    a.shiny(0, "Raro");
    a.n.pagina_falhou(0, 12);
    a.ler(1, Some(pagina(json!({ "taken": true }))));
    a.passar(5_000);
    let saiu = a.avisos();
    assert!(saiu.len() == 1 && saiu[0].1.contains("Raro"), "{saiu:?}");
    let mut vistos = a.atividade();
    vistos.sort_by_key(|(t, c, _)| (t.clone(), c.to_string()));
    assert_eq!(vistos, [("drop".to_string(), json!(0), true), ("quedas".into(), json!(0), true), ("quedas".into(), json!(1), true), ("shiny".into(), json!(0), false)]);
    // Fora da janela, volta a avisar.
    a.ui("quiet-options", json!({ "end": "15:01" })).unwrap();
    assert_eq!(a.n.estado()["quietHours"], json!({ "enabled": true, "start": "15:00", "end": "15:01", "active": false }));
    a.ler(2, Some(pagina(json!({ "taken": true }))));
    assert_eq!(a.avisos().len(), 1);
    assert!(a.ui("quiet-options", json!({ "end": "15:00" })).unwrap_err().contains("não podem ser iguais"));
}

#[test]
fn com_avisos_privados_nao_sai_detalhe_nenhum() {
    let mut a = App::novo(json!({ "names": ["Segredo", "b", "c", "d"], "alertRules": [{ "enabled": true, "type": "drop", "account": -1, "limit": 1, "minutes": 5 }] }));
    a.ui("quiet-options", json!({ "privacy": true })).unwrap();
    assert_eq!(a.n.estado()["privateAlerts"], true);
    a.conectar(0, json!({ "nick": "Ana" }));
    a.shiny(0, "Raro");
    a.quadro(0, json!({ "t": "drop.raro", "nick": "Ana", "tipo": "casa", "raridade": "Lendário" }));
    a.n.pagina_falhou(0, 12);
    a.ler(0, Some(pagina(json!({ "taken": true, "vote": true }))));
    a.passar(5_000);
    let saiu = a.avisos();
    assert!(saiu.len() >= 4, "{saiu:?}");
    assert!(saiu.iter().all(|(t, x, _)| t == "PokeIdle Multi" && x == "Aviso de uma conta"), "{saiu:?}");
    // O teste pedido pela pessoa não fala de conta nenhuma: sai como é.
    a.sem_valor("notify-test").unwrap();
    assert!(a.avisos()[0].1.starts_with("Teste:"));
}

#[test]
fn teste_de_notificacao_responde_so_depois_do_windows() {
    let mut a = App::novo(json!({ "alerts": false, "accountAlerts": { "windows": [false, false, false, false] } }));
    assert_eq!(a.sem_valor("notify-test"), Ok(a.n.estado()));
    let espera = a.n.tomar_espera().expect("a tela espera");
    let n = a.notificacoes();
    assert!(n.len() == 1 && n[0].espera == Some(espera) && a.respostas().is_empty());
    a.n.notificacao_mostrada(Some(espera), Ok(()));
    let r = a.respostas();
    assert!(r.len() == 1 && r[0].0 == espera && r[0].1.as_ref().unwrap()["alerts"] == false);
    // Recusado pelo Windows: a pessoa vê o motivo, e o registro recebe uma linha só.
    for _ in 0..3 {
        a.sem_valor("notify-test").unwrap();
        let espera = a.n.tomar_espera();
        a.n.notificacao_mostrada(espera, Err("código 0x1".into()));
        assert_eq!(a.respostas()[0].1, Err("O Windows não mostrou a notificação: código 0x1.".into()));
    }
    assert_eq!(a.registro().matches("não mostrou a notificação").count(), 1);
    a.notificacoes();
    assert!(a.ui("notify-test", json!(1)).is_err() && a.n.tomar_espera().is_none() && a.notificacoes().is_empty());
}

#[test]
fn clicar_na_notificacao_mostra_a_conta() {
    let mut a = App::novo(json!({}));
    a.n.comando(Tela::Trilho, "open-section", Some(&json!("settings"))).unwrap();
    a.n.notificacao_clicada(Some(2));
    a.colher();
    assert!(a.feitos.contains(&Efeito::MostrarJanela) && a.feitos.contains(&Efeito::FocarConta(2)));
    let e = a.n.estado();
    assert_eq!((&e["selected"], &e["page"]), (&json!(2), &json!("contas")));
    // Conta que foi desligada depois do aviso, ou aviso de todas: só a janela.
    a.ui("enabled", json!({ "id": 1, "enabled": false })).unwrap();
    for c in [Some(1), None] {
        a.colher();
        a.feitos.clear();
        a.n.notificacao_clicada(c);
        a.colher();
        assert_eq!(a.feitos, [Efeito::MostrarJanela]);
        assert_eq!(a.n.estado()["selected"], 2);
    }
}

#[test]
fn valores_ruins_e_falha_de_disco_nao_mudam_nada() {
    let mut a = App::novo(json!({}));
    let antes = a.n.estado();
    for (nome, valores) in [
        ("health-options", vec![json!(null), json!({ "alerts": true }), json!({ "alerts": 1, "autoRecover": true })]),
        ("notify-options", vec![json!(null), json!([]), json!({ "shiny": 1 }), json!({ "outro": true }), json!({ "constructor": true }), json!({ "shiny": false, "outro": true })]),
        ("quiet-options", vec![json!({}), json!({ "start": "25:00" }), json!({ "enabled": "sim" }), json!({ "x": true }), json!({ "start": "07:00" })]),
        ("alert-rules", vec![json!(null), json!([{}]), json!([{ "enabled": true, "type": "xpH", "account": 4, "limit": 1, "minutes": 5 }])]),
        ("account-alerts", vec![json!({ "id": 0 }), json!({ "id": 4, "windows": true }), json!({ "id": 0, "windows": "x" }), json!({ "id": 0, "windows": true, "remote": 1 })]),
    ] {
        for v in valores {
            assert!(a.ui(nome, v.clone()).is_err(), "{nome} {v}");
        }
    }
    a.quebrar_disco();
    for (nome, v) in [("health-options", json!({ "alerts": false, "autoRecover": true })), ("notify-options", json!({ "shiny": false })), ("quiet-options", json!({ "enabled": true, "privacy": true })),
        ("alert-rules", json!([{ "enabled": true, "type": "drop", "account": -1, "limit": 1, "minutes": 5 }])), ("account-alerts", json!({ "id": 0, "windows": false }))] {
        assert!(a.ui(nome, v).unwrap_err().starts_with("Não foi possível salvar"), "{nome}");
    }
    assert_eq!(a.n.estado(), antes);
}

/// A recuperação só recarrega a página que falhou, só com a opção ligada, e no máximo 3 vezes.
#[test]
fn recuperar_sozinho_e_opcao_e_para_na_terceira() {
    let mut a = App::novo(json!({}));
    a.n.pagina_falhou(1, 12);
    a.passar(300_000);
    assert!(a.recargas().is_empty(), "desligada de fábrica");
    assert_eq!(a.avisos(), [aviso("Conta 2 precisa de atenção", "A página não abriu", Some(1))]);

    a.ui("health-options", json!({ "alerts": true, "autoRecover": true })).unwrap();
    let mut quando = Vec::new();
    for s in 1..=300 {
        a.passar(1_000);
        for conta in a.recargas() {
            assert_eq!(conta, 1);
            quando.push(s);
            a.n.pagina_comecou(1);
            a.n.pagina_falhou(1, 12);
        }
    }
    assert_eq!(quando, [15, 45, 105]);
    assert!(a.avisos().is_empty(), "a mesma queda avisa uma vez só");
    // Página boa por 1 minuto encerra o caso; a próxima falha conta do zero.
    a.n.pagina_abriu(1, 200);
    a.passar(61_000);
    a.n.pagina_falhou(1, 12);
    assert_eq!(a.avisos().len(), 1);
    a.passar(15_000);
    assert_eq!(a.recargas(), [1]);
    // Desligar a conta ou a opção cancela o que estava marcado.
    a.ui("enabled", json!({ "id": 1, "enabled": false })).unwrap();
    a.n.pagina_falhou(0, 12);
    a.ui("health-options", json!({ "alerts": true, "autoRecover": false })).unwrap();
    a.passar(300_000);
    assert!(a.recargas().is_empty());
}

/// Desligar a conta encerra o que era da página antiga: nem aviso atrasado, nem recarga da página nova na hora errada.
#[test]
fn conta_desligada_nao_avisa_nem_recarrega_depois() {
    let mut a = App::novo(json!({ "autoRecover": true }));
    a.conectar(1, json!({ "nick": "x" }));
    a.shiny(1, "Raro");
    a.n.pagina_falhou(1, 12);
    a.avisos();
    a.ui("enabled", json!({ "id": 1, "enabled": false })).unwrap();
    a.ui("enabled", json!({ "id": 1, "enabled": true })).unwrap();
    a.passar(10_000);
    assert!(a.avisos().is_empty(), "o lote era da página antiga");
    a.n.pagina_falhou(1, 12);
    a.passar(14_000);
    assert!(a.recargas().is_empty(), "a espera de 15 s é da falha nova");
    a.passar(1_000);
    assert_eq!(a.recargas(), [1]);
}

#[test]
fn sem_rede_no_windows_avisa_e_volta_sozinho() {
    let mut a = App::novo(json!({}));
    a.mundo.online.store(false, Ordering::SeqCst);
    a.passar(60_000);
    assert!(a.avisos().is_empty(), "um Windows que nunca disse ter rede não cobre os jogos");
    a.mundo.online.store(true, Ordering::SeqCst);
    a.passar(16_000);
    a.mundo.online.store(false, Ordering::SeqCst);
    a.passar(60_000);
    let saiu = a.avisos();
    assert_eq!(saiu.len(), 4, "uma por conta: {saiu:?}");
    assert_eq!(saiu[0].1, "Rede indisponível no Windows");
    a.ler(0, Some(pagina(json!({}))));
    assert_eq!(a.n.estado()["accounts"][0]["health"]["problem"], true, "a página responde mesmo sem rede");
    a.mundo.online.store(true, Ordering::SeqCst);
    a.ler(0, Some(pagina(json!({}))));
    assert_eq!(a.n.estado()["accounts"][0]["health"]["problem"], false);
    assert!(a.recargas().is_empty());
}

#[test]
fn lembrete_das_18h_sai_uma_vez_por_dia() {
    let mut a = App::novo(json!({}));
    let faltam = a.n.estado()["game"]["nextDaily"].as_u64().unwrap() - apoio::INICIO;
    a.mundo.relogio.fetch_add(faltam - 2_000, Ordering::SeqCst);
    a.passar(1_000);
    assert!(a.avisos().is_empty());
    a.passar(60_000);
    assert_eq!(a.avisos(), [aviso("PokeIdle Multi", "⏰ 18h: a Torre Eterna renovou (tentativa nova) e o prêmio do Boss trocou.", None)]);
    // O computador dormiu dois dias: um lembrete, e não dois.
    a.mundo.relogio.fetch_add(2 * 86_400_000, Ordering::SeqCst);
    a.passar(10_000);
    assert_eq!(a.avisos().len(), 1);
}

#[test]
fn votos_de_varias_contas_viram_um_aviso() {
    let mut a = App::novo(json!({ "names": ["Ana", "Bia", "Caio", "Davi"] }));
    a.ler(2, Some(pagina(json!({ "vote": true }))));
    // Ler uma conta responde "sem voto" pelas outras: a 3 votou no meio do caminho, mas o aviso dela já estava na fila.
    a.ler(0, Some(pagina(json!({ "vote": true }))));
    a.passar(4_000);
    assert_eq!(a.avisos(), [aviso("PokeIdle Multi", "🗳 Voto disponível no IdleHub: Ana, Caio.", None)]);
    assert!(a.salvo()["votedAt"][2].as_u64().is_some_and(|t| t > 0));
    a.mundo.relogio.fetch_add(24 * 3_600_000, Ordering::SeqCst);
    a.quebrar_disco();
    for _ in 0..3 {
        a.ler(1, Some(pagina(json!({}))));
        a.passar(4_000);
    }
    let votos: Vec<_> = a.avisos().into_iter().filter(|x| x.1.contains("Voto")).collect();
    assert_eq!(votos.len(), 1, "sem disco, não repete a cada leitura: {votos:?}");
    assert!(votos[0].1.starts_with("🗳 Voto liberado de novo no IdleHub (24 h desde o último): "));
}

#[test]
fn regras_da_pessoa_avisam_e_recomecam_quando_mudam() {
    let regra = |tipo: &str, limite: u64| json!({ "enabled": true, "type": tipo, "account": -1, "limit": limite, "minutes": 5 });
    let mut a = App::novo(json!({}));
    a.ui("alert-rules", json!([regra("xpH", 2_000), regra("missing", 1)])).unwrap();
    assert_eq!(a.n.estado()["alertRules"].as_array().unwrap().len(), 2);
    let pouco = || pagina(json!({ "session": { "ms": 3_600_000, "xpTreinador": 1_000, "gold": 5, "abates": 1 } }));
    let ler = |a: &mut App, minutos: u64, r: Option<Value>| {
        for _ in 0..minutos {
            a.ler(0, r.clone());
            a.mundo.relogio.fetch_add(60_000, Ordering::SeqCst);
        }
        a.avisos().into_iter().filter(|x| x.1.contains("XP/h") || x.1.contains("Sem leitura")).collect::<Vec<_>>()
    };
    assert_eq!(ler(&mut a, 7, Some(pouco())), [aviso("Conta 1", "Conta 1: XP/h abaixo de 2000 por 5 min (atual: 1000).", Some(0))]);
    assert!(ler(&mut a, 10, Some(pouco())).is_empty(), "uma vez por queda");
    let saiu = ler(&mut a, 8, None);
    assert_eq!(saiu, [aviso("Conta 1", "Conta 1: Sem leitura do jogo por 5 min.", Some(0))]);
}

#[test]
fn lives_oficiais_avisam_quando_comecam_e_quando_acabam() {
    let live = |no_ar: bool| json!({ "oficiais": [{ "login": "canal", "ativo": true, "aoVivo": no_ar, "espectadores": 3 }] });
    let mut a = App::novo(json!({ "notify": { "lives": true, "liveEnded": true } }));
    a.conectar(0, json!({ "nick": "x", "twitch": live(false) }));
    a.ler(0, Some(pagina(json!({}))));
    assert!(a.avisos().is_empty(), "a primeira informação só mostra como está");
    a.quadro(0, json!({ "t": "estado", "estado": { "twitch": live(true) } }));
    a.ler(0, Some(pagina(json!({}))));
    assert_eq!(a.avisos(), [aviso("PokeIdle Multi", "🎥 canal entrou ao vivo na Twitch (live oficial do PokeIdle).", None)]);
    a.quadro(0, json!({ "t": "estado", "estado": { "twitch": live(false) } }));
    a.ler(0, Some(pagina(json!({}))));
    a.ler(0, Some(pagina(json!({}))));
    assert_eq!(a.avisos(), [aviso("PokeIdle Multi", "🎥 Uma live oficial do PokeIdle terminou na Twitch.", None)]);
}

#[test]
fn objetivos_pendentes_avisam_na_ultima_hora() {
    let mut a = App::novo(json!({}));
    a.ui("objective-add", json!({ "text": "Votar", "period": "diaria" })).unwrap();
    let mut saiu = Vec::new();
    for _ in 0..24 * 60 {
        a.mundo.relogio.fetch_add(59_000, Ordering::SeqCst);
        a.passar(1_000);
        saiu.extend(a.avisos().into_iter().filter(|x| x.1.contains("objetivos do dia")));
    }
    assert_eq!(saiu.iter().map(|x| x.1.as_str()).collect::<Vec<_>>(), ["⏳ Falta 1 hora para os objetivos do dia reiniciarem: 1 pendente."]);
}

/// O nome vem da pessoa e do jogo: não pode virar marcação na notificação, nem quebrar o texto.
#[test]
fn texto_da_notificacao_nao_vira_marcacao() {
    let n = Notificacao { titulo: "<b>&\u{0}Ana\u{7}".into(), texto: "\"x\"\n</text><action/>\u{ffff}Çã 🗳".into(), conta: None, espera: None };
    assert_eq!(n.xml(), "<toast><visual><binding template=\"ToastGeneric\"><text>&lt;b&gt;&amp;Ana</text><text>\"x\"\n&lt;/text&gt;&lt;action/&gt;Çã 🗳</text></binding></visual></toast>");
    let longa = Notificacao { texto: "&".repeat(100_000), ..n };
    assert!(longa.xml().len() < 5_000, "o Windows recusa acima de 5 KB: {}", longa.xml().len());
}
