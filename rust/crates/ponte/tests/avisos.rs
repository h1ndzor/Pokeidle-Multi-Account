//! Avisos do Windows e da Atividade: o que sai, o que fica em silêncio, o que a pessoa escolhe e o que nunca acontece.
mod apoio;
use apoio::{pagina, App};
use ponte::avisador::{AcaoNotificacao, Notificacao};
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
        ("health-options", vec![json!(null), json!({ "alerts": 1 }), json!({ "alerts": 1, "autoRecover": true }), json!({ "alerts": true, "autoRecover": "x" })]),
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
    let n = Notificacao { titulo: "<b>&\u{0}Ana\u{7}".into(), texto: "\"x\"\n</text><action/>\u{ffff}Çã 🗳".into(), conta: None, espera: None, geracao: None, acao: None };
    assert_eq!(n.xml(), "<toast><visual><binding template=\"ToastGeneric\"><text>&lt;b&gt;&amp;Ana</text><text>\"x\"\n&lt;/text&gt;&lt;action/&gt;Çã 🗳</text></binding></visual></toast>");
    let longa = Notificacao { texto: "&".repeat(100_000), ..n };
    assert!(longa.xml().len() < 5_000, "o Windows recusa acima de 5 KB: {}", longa.xml().len());
}

/// Passa o tempo e devolve em que segundo cada recarga foi pedida. As consultas ficam sem resposta.
fn recargas_em(a: &mut App, segundos: u64) -> Vec<u64> {
    let mut quando = Vec::new();
    for s in 1..=segundos {
        a.passar(1_000);
        quando.extend(a.recargas().iter().map(|_| s));
    }
    quando
}

fn com_problema(a: &App, i: usize) -> Value {
    a.n.estado()["accounts"][i]["health"]["problem"].clone()
}

/// M1 da pré-revisão de 26/12. A página de erro do navegador também responde à consulta, e diz "fora do jogo": isso não
/// prova que o jogo voltou. Vale para a que não abriu, a que o servidor recusou e a que caiu.
#[test]
fn pagina_de_erro_nao_vira_pagina_boa_quando_a_rede_volta() {
    let falhas: [(&str, fn(&mut App)); 3] = [
        ("não abriu", |a| a.n.pagina_falhou(0, 12)),
        ("HTTP 503", |a| a.n.pagina_abriu(0, 503)),
        ("caiu", |a| a.n.pagina_caiu(0)),
    ];
    for (nome, falhar) in falhas {
        let mut a = App::novo(json!({ "autoRecover": true }));
        a.passar(16_000);
        a.mundo.online.store(false, Ordering::SeqCst);
        a.n.pagina_comecou(0);
        falhar(&mut a);
        a.passar(20_000);
        a.mundo.online.store(true, Ordering::SeqCst);
        a.recargas();
        a.ler(0, Some(json!({ "inGame": false })));
        assert_eq!(com_problema(&a, 0), true, "{nome}: o cartão Recarregar fica");
        assert_eq!((com_problema(&a, 1), com_problema(&a, 2)), (json!(false), json!(false)), "{nome}: as páginas boas voltam sozinhas");
        let quando = recargas_em(&mut a, 300);
        assert_eq!(quando.len(), 3, "{nome}: {quando:?}");
        // Abriu de novo: o caso acabou, e a próxima queda da rede volta a sair sozinha, até na tela de login.
        a.n.pagina_abriu(0, 200);
        assert_eq!(com_problema(&a, 0), false, "{nome}");
        a.mundo.online.store(false, Ordering::SeqCst);
        a.passar(16_000);
        assert_eq!(com_problema(&a, 0), true, "{nome}");
        a.mundo.online.store(true, Ordering::SeqCst);
        a.ler(0, Some(json!({ "inGame": false })));
        assert_eq!(com_problema(&a, 0), false, "{nome}");
    }
}

/// O jogo na tela prova que a página está boa, mesmo que o servidor a tenha mandado com um número de erro.
#[test]
fn jogo_aberto_encerra_a_queda_da_rede() {
    let mut a = App::novo(json!({}));
    a.passar(16_000);
    a.n.pagina_abriu(0, 404);
    a.mundo.online.store(false, Ordering::SeqCst);
    a.passar(16_000);
    a.mundo.online.store(true, Ordering::SeqCst);
    a.ler(0, Some(pagina(json!({}))));
    assert_eq!(com_problema(&a, 0), false);
}

/// Consultas pedidas e ainda sem resposta: conta e número.
fn consultas(a: &mut App) -> Vec<(usize, u64)> {
    a.tirar(|e| if let Efeito::Consultar { conta, ficha, .. } = e { Some((*conta, *ficha)) } else { None })
}

/// M2 da pré-revisão de 26/12: a página trava logo depois de uma consulta, e a próxima só sairia depois da recarga.
#[test]
fn pagina_que_travou_e_voltou_nao_recarrega() {
    let travar = |a: &mut App| {
        a.passar(20_000);
        a.ler(0, Some(pagina(json!({}))));
        a.passar(1_000);
        assert!(consultas(a).is_empty());
        a.n.processo_falhou(0, 2, None, None);
        assert_eq!(com_problema(a, 0), true);
        consultas(a)
    };
    let mut a = App::novo(json!({ "autoRecover": true }));
    let pedidas = travar(&mut a);
    assert!(pedidas.len() == 1 && pedidas[0].0 == 0, "pergunta na hora, e só a ela: {pedidas:?}");
    // O navegador repete o aviso enquanto a página está travada: a pergunta pendente serve, sem empilhar outras.
    a.passar(1_000);
    a.n.processo_falhou(0, 2, None, None);
    assert!(consultas(&mut a).is_empty());
    a.n.consulta(0, pedidas[0].1, Some(&pagina(json!({})).to_string()));
    assert_eq!(com_problema(&a, 0), false);
    assert!(recargas_em(&mut a, 300).is_empty(), "o jogo já funcionava");

    // Continua travada: recarrega aos 15 s, como antes.
    let mut a = App::novo(json!({ "autoRecover": true }));
    travar(&mut a);
    assert_eq!(recargas_em(&mut a, 20), [15]);

    // A consulta dos 20 s já estava no ar quando travou: a resposta dela basta.
    let mut a = App::novo(json!({ "autoRecover": true }));
    a.passar(21_000);
    let no_ar = consultas(&mut a).into_iter().find(|c| c.0 == 0).unwrap();
    a.n.processo_falhou(0, 2, None, None);
    assert!(consultas(&mut a).is_empty());
    a.n.consulta(0, no_ar.1, Some(&pagina(json!({})).to_string()));
    assert!(com_problema(&a, 0) == false && recargas_em(&mut a, 100).is_empty());

    // Conta desligada: nem cartão, nem pergunta.
    let mut a = App::novo(json!({ "enabled": [false, true, true, true] }));
    a.n.processo_falhou(0, 2, None, None);
    assert!(consultas(&mut a).is_empty());
}

/// Fora do jogo (login) nada roda na página: quem responde às consultas pendentes da conta 0 é o app, na hora.
fn responder_pelo_app(a: &mut App) -> usize {
    let c: Vec<_> = consultas(a).into_iter().filter(|c| c.0 == 0).collect();
    c.iter().for_each(|c| a.n.consulta_fora_do_jogo(0, c.1));
    c.len()
}

/// Nenhuma resposta dada pelo app prova que a página de login destravou: nem a da pergunta imediata, nem as seguintes, que
/// têm outra ficha (revisão final da etapa 3).
#[test]
fn resposta_do_app_no_login_nao_destrava_a_pagina() {
    let travar = |recuperar: bool| {
        let mut a = App::novo(json!({ "autoRecover": recuperar }));
        a.passar(20_000);
        a.ler(0, Some(json!({ "inGame": false })));
        consultas(&mut a);
        a.passar(10_000);
        a.n.processo_falhou(0, 2, None, None);
        assert_eq!(responder_pelo_app(&mut a), 1, "a pergunta imediata");
        assert_eq!(com_problema(&a, 0), true);
        a
    };
    // A consulta dos 20 s vence 10 s depois da trava, antes da recarga dos 15 s.
    let mut a = travar(true);
    assert!(recargas_em(&mut a, 10).is_empty());
    assert_eq!(responder_pelo_app(&mut a), 1, "a consulta periódica cai dentro do intervalo");
    assert_eq!(com_problema(&a, 0), true, "a segunda resposta também é do app");
    assert_eq!(recargas_em(&mut a, 6), [5], "travada de verdade, ainda é recuperada aos 15 s");
    // A página que a recarga abriu encerra o caso.
    a.n.pagina_comecou(0);
    a.n.pagina_abriu(0, 200);
    assert_eq!(com_problema(&a, 0), false);

    // Abrir um painel consulta na hora: mesma regra. Sem a recuperação automática, o cartão também fica.
    for recuperar in [true, false] {
        let mut a = travar(recuperar);
        a.passar(1_000);
        a.n.comando(Tela::Trilho, "open-section", Some(&json!("summary"))).unwrap();
        assert_eq!(responder_pelo_app(&mut a), 1, "o painel consulta");
        assert_eq!(com_problema(&a, 0), true, "recuperar={recuperar}");
    }

    // A rede cai e volta com a página travada: o cartão passa a falar da rede, e a trava continua.
    let mut a = travar(false);
    a.mundo.online.store(false, Ordering::SeqCst);
    a.passar(20_000);
    a.mundo.online.store(true, Ordering::SeqCst);
    assert_eq!(responder_pelo_app(&mut a), 1);
    assert_eq!(com_problema(&a, 0), true, "a volta da rede não destrava a página");
    // Agora a resposta é da página: ela destravou.
    a.ler(0, Some(json!({ "inGame": false })));
    assert_eq!(com_problema(&a, 0), false);
}

/// Sem trava, a resposta do app serve como sempre: a queda de rede sai também no login.
#[test]
fn queda_de_rede_no_login_sai_com_a_resposta_do_app() {
    let mut a = App::novo(json!({ "autoRecover": true }));
    a.n.pagina_abriu(0, 200);
    a.passar(16_000);
    a.mundo.online.store(false, Ordering::SeqCst);
    a.passar(20_000);
    assert_eq!(com_problema(&a, 0), true);
    a.mundo.online.store(true, Ordering::SeqCst);
    assert_eq!(responder_pelo_app(&mut a), 1);
    assert_eq!(com_problema(&a, 0), false);
}

/// L3 da pré-revisão de 26/12: o Windows aceita a notificação e diz depois que ela falhou. Uma linha, e não uma por aviso.
#[test]
fn notificacao_que_falha_depois_de_aceita_nao_enche_o_registro() {
    let mut a = App::novo(json!({}));
    let linhas = |a: &mut App| a.registro().matches("não mostrou a notificação").count();
    let aviso = |a: &mut App, motivo: &str| {
        a.n.notificacao_mostrada(None, Ok(()));
        a.n.notificacao_mostrada(None, Err(motivo.into()));
    };
    (0..5).for_each(|_| aviso(&mut a, "código 0x1"));
    assert_eq!(linhas(&mut a), 1);
    // Um motivo diferente é outra notícia; alternar entre os dois, não.
    (0..5).for_each(|_| ["código 0x2", "código 0x1"].iter().for_each(|m| aviso(&mut a, m)));
    assert_eq!(linhas(&mut a), 2);
    a.mundo.relogio.fetch_add(3_600_000, Ordering::SeqCst);
    aviso(&mut a, "código 0x1");
    assert_eq!(linhas(&mut a), 3, "uma hora depois, continua falhando: vale lembrar");
}

/// O botão "Trocar" das lives vai no XML e só aceita o argumento que o próprio programa gerou.
#[test]
fn notificacao_com_botao_trocar_tem_acao_no_xml_e_argumento_fechado() {
    let n = Notificacao {
        titulo: "PokeIdle Multi".into(), texto: "Live Twitch: canala caiu ou encerrou. Próxima: canalb.".into(),
        conta: None, espera: None, geracao: None, acao: Some(AcaoNotificacao::TrocarLive { plataforma: "kick".into(), proposta: 7 }),
    };
    let xml = n.xml();
    assert!(xml.starts_with("<toast><visual>") && xml.ends_with("</actions></toast>"), "{xml}");
    assert!(xml.contains("<action content=\"Trocar\" arguments=\"lives-trocar:kick:7\"/>"), "{xml}");
    assert_eq!(AcaoNotificacao::de_argumento("lives-trocar:twitch:1"), Some(AcaoNotificacao::TrocarLive { plataforma: "twitch".into(), proposta: 1 }));
    assert_eq!(AcaoNotificacao::de_argumento("lives-trocar:kick:42"), Some(AcaoNotificacao::TrocarLive { plataforma: "kick".into(), proposta: 42 }));
    // O botão sempre traz o número da proposta: sem ele (ou com outra coisa) não vale.
    for ruim in [
        "", "default", "lives-trocar:", "lives-trocar:twitch", "lives-trocar:kick", "lives-trocar:youtube:1", "lives-trocar:twitch:extra",
        "lives-trocar:twitch:", "lives-trocar:twitch:01", "lives-trocar:twitch:-1", "lives-trocar:twitch:1:2", "lives-trocar:TWITCH:1",
        "lives-trocar:twitch:9999999999999999", "outra",
    ] {
        assert_eq!(AcaoNotificacao::de_argumento(ruim), None, "{ruim}");
    }
    // Sem ação, o XML é exatamente o de antes (sem <actions>).
    let sem = Notificacao { acao: None, ..n };
    assert!(!sem.xml().contains("<actions"));
}
