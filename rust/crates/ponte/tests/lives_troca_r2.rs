//! Lives: as reproduções da segunda revisão e uma sequência longa.
//! (A) falta de leitura do jogo (reconexão, quadros parados, reconexão parcial) não solta a live
//! fechada à mão; (B) no "só avisar", uma proposta por vaga, sem repetir por mudança de ordem, e o
//! botão só age sobre a proposta do próprio aviso.
//! Só usa o que a base já tinha (o botão é lido do XML), para rodar também antes da correção.
mod apoio;
use apoio::App;
use lives::lives_runner::Fechamento;
use ponte::avisador::Notificacao;
use ponte::nucleo::Efeito;
use serde_json::{json, Value};

fn config(max_twitch: i64, max_kick: i64) -> Value {
    json!({
        "acceptedRisk": true, "enabled": true, "autoBau": false, "mostrarPontos": false, "dailyKick": false,
        "maxTwitch": max_twitch, "maxKick": max_kick, "quality160": false, "saveData": false, "hideChat": false, "memoryGuard": false
    })
}

fn ui(a: &mut App, nome: &str, valor: Value) -> Result<Value, String> {
    let r = a.n.comando(ponte::telas::Tela::Principal, nome, (!valor.is_null()).then_some(&valor));
    a.colher();
    r
}

fn no_ar(a: &mut App, twitch: &[(&str, i64)], kick: &[(&str, i64)]) {
    let tw: Vec<Value> = twitch.iter().map(|(c, v)| json!({ "login": c, "ativo": true, "aoVivo": true, "espectadores": v })).collect();
    let kk: Vec<Value> = kick.iter().map(|(c, v)| json!({ "slug": c, "ativo": true, "aoVivo": true, "espectadores": v })).collect();
    a.quadro(0, json!({ "t": "estado", "estado": { "twitch": { "oficiais": tw }, "kick": { "oficiais": kk } } }));
}

/// O jogo cai (fim do WebSocket) e a página leva `ms` para reconectar; volta com um welcome sem lives.
fn reconectar(a: &mut App, ms: u64) {
    a.rede(0, "webSocketClosed", json!({ "requestId": "a" }));
    a.passar(ms);
    a.conectar(0, json!({ "nick": "x" }));
}

fn abertas(a: &[Efeito]) -> Vec<String> {
    a.iter()
        .filter_map(|e| if let Efeito::AbrirLive { alvo, .. } = e { Some(format!("{}:{}", alvo["platform"].as_str()?, alvo["channel"].as_str()?)) } else { None })
        .collect()
}

fn canais_abertos(a: &App) -> Vec<String> {
    let mut v: Vec<String> = a.n.estado()["livesApp"]["lives"]
        .as_array()
        .unwrap()
        .iter()
        .map(|l| format!("{}:{}", l["platform"].as_str().unwrap_or(""), l["channel"].as_str().unwrap_or("")))
        .collect();
    v.sort();
    v
}

/// O argumento do botão do aviso, como o Windows devolve no clique (lido do XML do toast).
fn botao(n: &Notificacao) -> Option<String> {
    let xml = n.xml();
    let resto = &xml[xml.find("arguments=\"")? + 11..];
    Some(resto[..resto.find('"')?].to_string())
}

fn assistir(a: &mut App, ms: u64, twitch: &[(&str, i64)], kick: &[(&str, i64)]) {
    let mut falta = ms;
    while falta > 0 {
        let passo = falta.min(6_000);
        no_ar(a, twitch, kick);
        a.passar(passo);
        falta -= passo;
    }
}

/// Liga, informa as oficiais e abre; as janelas confirmam que carregaram.
fn com_lives(max_twitch: i64, max_kick: i64, twitch: &[(&str, i64)], kick: &[(&str, i64)]) -> App {
    let mut a = App::novo(json!({}));
    ui(&mut a, "lives-app-config", config(max_twitch, max_kick)).unwrap();
    a.conectar(0, json!({ "nick": "x" }));
    no_ar(&mut a, twitch, kick);
    ui(&mut a, "lives-app-open", Value::Null).unwrap();
    for ficha in 1..=8 {
        a.n.lives_pronta(ficha);
    }
    a.colher();
    a.feitos.clear();
    a
}

const AB: [(&str, i64); 2] = [("canala", 100), ("canalb", 80)];

/// Revisão 2, impedimento, cenário 1: o jogo desconecta 6 s e volta com a mesma lista.
#[test]
fn reconexao_de_6_s_nao_reabre_a_live_fechada_a_mao() {
    let mut a = com_lives(2, 0, &AB, &[]);
    assert_eq!(canais_abertos(&a), ["twitch:canala", "twitch:canalb"]);
    ui(&mut a, "lives-app-close", json!({ "platform": "twitch", "channel": "canala" })).unwrap();
    assert_eq!(canais_abertos(&a), ["twitch:canalb"]);
    a.feitos.clear();
    reconectar(&mut a, 6_000);
    assert!(canais_abertos(&a).is_empty(), "sem lista, o runner fecha as janelas (como o app atual)");
    assert!(a.notificacoes().is_empty(), "falta de leitura não é queda: sem aviso");
    assistir(&mut a, 6_000, &AB, &[]);
    assert!(!abertas(&a.feitos).contains(&"twitch:canala".to_string()), "reabriu a fechada à mão: {:?}", abertas(&a.feitos));
    assistir(&mut a, 660_000, &AB, &[]);
    assert!(!abertas(&a.feitos).contains(&"twitch:canala".to_string()), "reabriu a fechada à mão: {:?}", abertas(&a.feitos));
    // A que só caiu por falta de leitura volta; a fechada à mão, não.
    assert_eq!(canais_abertos(&a), ["twitch:canalb"]);
}

/// Revisão 2, impedimento, cenário 2: favorita fechada à mão e 130 s sem quadros, sem desconexão.
#[test]
fn quadros_parados_por_130_s_nao_reabrem_a_favorita_fechada_a_mao() {
    let mut a = com_lives(2, 0, &AB, &[]);
    ui(&mut a, "lives-app-favorite", json!({ "platform": "twitch", "channel": "canala", "favorite": true })).unwrap();
    ui(&mut a, "lives-app-close", json!({ "platform": "twitch", "channel": "canala" })).unwrap();
    a.feitos.clear();
    a.passar(130_000);
    assistir(&mut a, 12_000, &AB, &[]);
    assert!(!abertas(&a.feitos).contains(&"twitch:canala".to_string()), "reabriu a favorita fechada à mão: {:?}", abertas(&a.feitos));
    assert_eq!(canais_abertos(&a), ["twitch:canalb"]);
}

/// Reconexão parcial: o jogo volta mandando só a Kick. Sem lista da Twitch, nada da Twitch é
/// decidido; com uma lista da Twitch válida e vazia, aí sim a live acabou e pode voltar depois.
#[test]
fn reconexao_parcial_so_solta_a_dispensada_com_lista_valida_da_propria_plataforma() {
    let mut a = com_lives(2, 1, &AB, &[("kanal", 50)]);
    ui(&mut a, "lives-app-close", json!({ "platform": "twitch", "channel": "canala" })).unwrap();
    a.feitos.clear();
    reconectar(&mut a, 6_000);
    // Só a Kick chegou; a Twitch fica sem leitura.
    for _ in 0..3 {
        a.quadro(0, json!({ "t": "estado", "estado": { "kick": { "oficiais": [{ "slug": "kanal", "ativo": true, "aoVivo": true, "espectadores": 50 }] } } }));
        a.passar(6_000);
    }
    assert!(abertas(&a.feitos).iter().all(|k| k.starts_with("kick:")), "sem lista da Twitch nada da Twitch abre: {:?}", abertas(&a.feitos));
    assistir(&mut a, 12_000, &AB, &[("kanal", 50)]);
    assert!(!abertas(&a.feitos).contains(&"twitch:canala".to_string()), "{:?}", abertas(&a.feitos));
    assert_eq!(canais_abertos(&a), ["kick:kanal", "twitch:canalb"]);
    // Agora a lista válida da Twitch mostra a A fora do ar: encerramento comprovado. Quando ela volta
    // e há vaga (a B caiu), pode ser escolhida de novo.
    assistir(&mut a, 6_000, &[("canalb", 80)], &[("kanal", 50)]);
    a.feitos.clear();
    assistir(&mut a, 6_000, &[("canala", 100)], &[("kanal", 50)]);
    assert_eq!(abertas(&a.feitos), ["twitch:canala"], "voltou depois do fim comprovado");
}

/// Revisão 2, "só avisar": a audiência de A oscila em volta da de B por 60 s. Uma vaga, um aviso.
#[test]
fn so_avisar_com_audiencia_oscilando_avisa_uma_vez_por_vaga() {
    let mut a = com_lives(1, 0, &[("canalc", 100)], &[]);
    ui(&mut a, "lives-app-swap", json!("notify")).unwrap();
    a.feitos.clear();
    a.n.lives_fechou(1, Fechamento { failed: true, ready: false, stalled: false });
    a.colher();
    let inicial = a.notificacoes();
    assert_eq!(inicial.len(), 1, "aviso sem substituta");
    assert_eq!(botao(&inicial[0]), None);
    for i in 0..10 {
        no_ar(&mut a, &[("canala", if i % 2 == 0 { 82 } else { 80 }), ("canalb", 81)], &[]);
        a.passar(6_000);
    }
    let avisos = a.notificacoes();
    assert_eq!(avisos.len(), 1, "um aviso para a vaga, não um por mudança de ordem: {:?}", avisos.iter().map(|n| &n.texto).collect::<Vec<_>>());
    assert!(avisos[0].texto.contains("canala"), "{}", avisos[0].texto);
    assert!(abertas(&a.feitos).is_empty());
    // O botão abre exatamente a proposta do aviso, mesmo que a ordem agora prefira B.
    no_ar(&mut a, &[("canala", 80), ("canalb", 81)], &[]);
    a.n.notificacao_acao(&botao(&avisos[0]).unwrap());
    a.colher();
    assert_eq!(abertas(&a.feitos), ["twitch:canala"]);
    assert!(a.notificacoes().is_empty());
}

/// Aviso antigo não abre outra candidata: quando a proposta muda, o botão velho não vale mais.
#[test]
fn botao_de_aviso_antigo_nao_abre_outra_candidata() {
    let mut a = com_lives(1, 0, &[("canalc", 100)], &[]);
    ui(&mut a, "lives-app-swap", json!("notify")).unwrap();
    a.feitos.clear();
    a.n.lives_fechou(1, Fechamento { failed: true, ready: false, stalled: false });
    a.colher();
    a.notificacoes();
    assistir(&mut a, 6_000, &[("canala", 82), ("canalb", 81)], &[]);
    let de_a = a.notificacoes();
    assert_eq!(de_a.len(), 1);
    assert!(de_a[0].texto.contains("canala"));
    // A encerra: a proposta passa para B, com aviso próprio.
    assistir(&mut a, 6_000, &[("canalb", 81)], &[]);
    let de_b = a.notificacoes();
    assert_eq!(de_b.len(), 1, "{:?}", de_b.iter().map(|n| &n.texto).collect::<Vec<_>>());
    assert!(de_b[0].texto.contains("canalb"), "{}", de_b[0].texto);
    // A volta: B continua valendo, nada de aviso novo.
    assistir(&mut a, 12_000, &[("canala", 90), ("canalb", 81)], &[]);
    assert!(a.notificacoes().is_empty());
    // O botão do aviso de A (proposta vencida) não abre nada; o de B abre B.
    no_ar(&mut a, &[("canala", 90), ("canalb", 81)], &[]);
    a.n.notificacao_acao(&botao(&de_a[0]).unwrap());
    a.colher();
    assert!(abertas(&a.feitos).is_empty(), "aviso antigo abriu {:?}", abertas(&a.feitos));
    a.n.notificacao_acao(&botao(&de_b[0]).unwrap());
    a.colher();
    assert_eq!(abertas(&a.feitos), ["twitch:canalb"]);
    // Usado uma vez: clicar de novo não abre outra.
    a.feitos.clear();
    a.n.notificacao_acao(&botao(&de_b[0]).unwrap());
    a.colher();
    assert!(abertas(&a.feitos).is_empty());
}

/// Sequência longa: desconexões, quadros parados, quedas, oscilação e fechamento manual, nos dois modos.
/// A fechada à mão nunca reabre sozinha e nenhum aviso se repete para a mesma vaga.
#[test]
fn sequencia_longa_sem_reabertura_indevida_nem_aviso_repetido() {
    let tw_osc = |i: u64| [("canala", 100), ("canalb", if i % 2 == 0 { 70 } else { 50 }), ("canalc", 60)];
    let kk = [("kanal", 50), ("kanal2", 40)];
    let mut a = com_lives(2, 1, &tw_osc(0), &kk);
    assert_eq!(canais_abertos(&a), ["kick:kanal", "twitch:canala", "twitch:canalb"]);
    let a_aberta = |a: &App| abertas(&a.feitos).contains(&"twitch:canala".to_string());

    // 1. Fecha A à mão; a audiência oscila por 2 min: nada abre, nada fecha, nenhum aviso.
    ui(&mut a, "lives-app-close", json!({ "platform": "twitch", "channel": "canala" })).unwrap();
    a.feitos.clear();
    for i in 0..20 {
        assistir(&mut a, 6_000, &tw_osc(i), &kk);
    }
    assert!(abertas(&a.feitos).is_empty() && a.notificacoes().is_empty());
    assert_eq!(canais_abertos(&a), ["kick:kanal", "twitch:canalb"]);

    // 2. Duas desconexões e 130 s de quadros parados: A nunca volta; as que só perderam a leitura voltam.
    for _ in 0..2 {
        reconectar(&mut a, 6_000);
        assistir(&mut a, 12_000, &tw_osc(0), &kk);
        assert!(!a_aberta(&a), "{:?}", abertas(&a.feitos));
        assert_eq!(canais_abertos(&a), ["kick:kanal", "twitch:canalb"]);
    }
    a.passar(130_000);
    assistir(&mut a, 12_000, &tw_osc(0), &kk);
    assert!(!a_aberta(&a));
    assert_eq!(canais_abertos(&a), ["kick:kanal", "twitch:canalb"]);
    for ficha in 1..=40 {
        a.n.lives_pronta(ficha);
    }
    a.colher();
    a.notificacoes();
    a.feitos.clear();

    // 3. "Só avisar". B encerra de verdade (sai da lista válida): uma proposta, nunca a A. A oscilação
    // de C com D e a volta de B (recente) não repetem; uma desconexão no meio não repete; o botão abre
    // a proposta do aviso.
    ui(&mut a, "lives-app-swap", json!("notify")).unwrap();
    let sem_b = |i: u64| [("canala", 100), ("canalc", if i % 2 == 0 { 60 } else { 30 }), ("canald", 45)];
    let tw_cd = |i: u64| [("canala", 100), ("canalb", 70), ("canalc", if i % 2 == 0 { 60 } else { 30 }), ("canald", 45)];
    let mut avisos = Vec::new();
    for i in 0..4 {
        assistir(&mut a, 6_000, &sem_b(i), &kk);
        avisos.extend(a.notificacoes());
    }
    assert!(!canais_abertos(&a).contains(&"twitch:canalb".to_string()));
    for i in 0..10 {
        assistir(&mut a, 6_000, &tw_cd(i), &kk);
        avisos.extend(a.notificacoes());
    }
    reconectar(&mut a, 6_000);
    for i in 0..5 {
        assistir(&mut a, 6_000, &tw_cd(i), &kk);
        avisos.extend(a.notificacoes());
    }
    let twitch: Vec<&Notificacao> = avisos.iter().filter(|n| n.texto.contains("Live Twitch")).collect();
    assert_eq!(twitch.len(), 1, "um aviso para a vaga da Twitch: {:?}", twitch.iter().map(|n| &n.texto).collect::<Vec<_>>());
    assert!(abertas(&a.feitos).iter().all(|k| !k.starts_with("twitch:")), "só avisar não abre sozinho: {:?}", abertas(&a.feitos));
    let proposta = twitch[0].texto.clone();
    assert!(proposta.contains("canalb") && !proposta.contains("canala"), "a fechada à mão não é proposta: {proposta}");
    // A desconexão fechou a Kick sem queda: uma proposta para essa vaga, uma vez só.
    let kick: Vec<&Notificacao> = avisos.iter().filter(|n| n.texto.contains("Live Kick")).collect();
    assert_eq!(kick.len(), 1, "{:?}", kick.iter().map(|n| &n.texto).collect::<Vec<_>>());
    no_ar(&mut a, &tw_cd(0), &kk);
    a.n.notificacao_acao(&botao(twitch[0]).unwrap());
    a.colher();
    let abriu: Vec<String> = abertas(&a.feitos).into_iter().filter(|k| k.starts_with("twitch:")).collect();
    assert_eq!(abriu.len(), 1);
    assert!(proposta.contains(&format!("Próxima: {}", abriu[0].trim_start_matches("twitch:"))), "abriu {abriu:?}, aviso: {proposta}");

    // 4. Dez minutos depois, ainda nada da A e nenhum aviso repetido.
    a.feitos.clear();
    for i in 0..110 {
        assistir(&mut a, 6_000, &tw_cd(i), &kk);
    }
    assert!(!a_aberta(&a));
    let resto: Vec<String> = a.notificacoes().into_iter().map(|n| n.texto).collect();
    assert!(resto.is_empty(), "nenhum aviso repetido: {resto:?}");

    // 5. Só a decisão explícita traz a A de volta.
    ui(&mut a, "lives-app-swap", json!("auto")).unwrap();
    a.feitos.clear();
    ui(&mut a, "lives-app-open", Value::Null).unwrap();
    assert!(a_aberta(&a), "abrir de novo solta a fechada à mão: {:?}", abertas(&a.feitos));
}
