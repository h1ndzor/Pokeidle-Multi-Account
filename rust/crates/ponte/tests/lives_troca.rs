//! Lives escondidas com seguidas primeiro, troca automática e "só avisar".
//! Testes por regra, com o navegador/janela falsos do `apoio`: ordem, queda, só avisar, limite de troca,
//! desconhecido e favorito manual.
mod apoio;
use apoio::App;
use lives::lives_runner::Fechamento;
use ponte::avisador::AcaoNotificacao;
use ponte::nucleo::Efeito;
use serde_json::{json, Value};

fn config(max_twitch: i64, max_kick: i64, pontos: bool) -> Value {
    json!({
        "acceptedRisk": true, "enabled": true, "autoBau": false, "mostrarPontos": pontos, "dailyKick": false,
        "maxTwitch": max_twitch, "maxKick": max_kick, "quality160": false, "saveData": false, "hideChat": false, "memoryGuard": false
    })
}

fn ui(a: &mut App, nome: &str, valor: Value) -> Result<Value, String> {
    let r = a.n.comando(ponte::telas::Tela::Principal, nome, (!valor.is_null()).then_some(&valor));
    a.colher();
    r
}

fn sem_valor(a: &mut App, nome: &str) -> Result<Value, String> {
    let r = a.sem_valor(nome);
    a.colher();
    r
}

/// O jogo manda a lista inteira de oficiais das duas plataformas.
fn no_ar(a: &mut App, twitch: &[(&str, i64)], kick: &[(&str, i64)]) {
    let tw: Vec<Value> = twitch.iter().map(|(c, v)| json!({ "login": c, "ativo": true, "aoVivo": true, "espectadores": v })).collect();
    let kk: Vec<Value> = kick.iter().map(|(c, v)| json!({ "slug": c, "ativo": true, "aoVivo": true, "espectadores": v })).collect();
    a.quadro(0, json!({ "t": "estado", "estado": { "twitch": { "oficiais": tw }, "kick": { "oficiais": kk } } }));
}

fn abrir_lives(a: &[Efeito]) -> Vec<Value> {
    a.iter()
        .filter_map(|e| if let Efeito::AbrirLive { alvo, url, entrada, .. } = e {
            Some(json!({ "alvo": alvo, "url": url, "entrada": entrada }))
        } else {
            None
        })
        .collect()
}

fn fechar_lives(a: &[Efeito]) -> Vec<u64> {
    a.iter().filter_map(|e| if let Efeito::FecharLive(j) = e { Some(*j) } else { None }).collect()
}

fn canais_abertos(a: &App) -> Vec<String> {
    a.n.estado()["livesApp"]["lives"]
        .as_array()
        .unwrap()
        .iter()
        .map(|l| format!("{}:{}", l["platform"].as_str().unwrap_or(""), l["channel"].as_str().unwrap_or("")))
        .collect()
}

/// Como a pessoa: liga as lives, informa as oficiais, abre, e espera o relógio de 5 s.
fn com_lives(max_twitch: i64, max_kick: i64, twitch: &[(&str, i64)], kick: &[(&str, i64)]) -> App {
    let mut a = App::novo(json!({}));
    ui(&mut a, "lives-app-config", config(max_twitch, max_kick, false)).unwrap();
    a.conectar(0, json!({ "nick": "x" }));
    no_ar(&mut a, twitch, kick);
    sem_valor(&mut a, "lives-app-open").unwrap();
    a.feitos.clear();
    a
}

/// Passa o tempo mandando o jogo de novo de vez em quando, para a lista de oficiais não expirar.
fn assistir(a: &mut App, ms: u64, twitch: &[(&str, i64)], kick: &[(&str, i64)]) {
    let mut falta = ms;
    while falta > 0 {
        let passo = falta.min(30_000);
        no_ar(a, twitch, kick);
        a.passar(passo);
        falta -= passo;
    }
}

#[test]
fn ordem_seguidas_primeiro_e_sem_seguida_usa_parceiro_nao_seguido() {
    let mut a = App::novo(json!({}));
    ui(&mut a, "lives-app-config", config(1, 0, false)).unwrap();
    a.conectar(0, json!({ "nick": "x" }));
    no_ar(&mut a, &[("grandona", 1000), ("pequena", 5)], &[]);
    // Favorito marcado antes de abrir: a seguida vem primeiro, mesmo com menos audiência.
    ui(&mut a, "lives-app-favorite", json!({ "platform": "twitch", "channel": "pequena", "favorite": true })).unwrap();
    sem_valor(&mut a, "lives-app-open").unwrap();
    assert_eq!(canais_abertos(&a), ["twitch:pequena"]);
    // Sem nenhuma seguida no ar, o parceiro não seguido é usado.
    ui(&mut a, "lives-app-favorite", json!({ "platform": "twitch", "channel": "pequena", "favorite": false })).unwrap();
    ui(&mut a, "lives-app-close", json!({ "platform": "twitch", "channel": "pequena" })).unwrap();
    a.feitos.clear();
    sem_valor(&mut a, "lives-app-open").unwrap();
    assert_eq!(abrir_lives(&a.feitos)[0]["alvo"], json!({ "platform": "twitch", "channel": "grandona" }));
    assert_eq!(canais_abertos(&a), ["twitch:grandona"]);
}

#[test]
fn saldo_conhecido_desempata_as_seguidas() {
    let mut a = App::novo(json!({}));
    ui(&mut a, "lives-app-config", config(2, 0, true)).unwrap();
    a.conectar(0, json!({ "nick": "x" }));
    no_ar(&mut a, &[("grandona", 1000), ("pequena", 5)], &[]);
    sem_valor(&mut a, "lives-app-open").unwrap();
    let fichas = abrir_lives(&a.feitos).len() as u64;
    assert_eq!(fichas, 2);
    for ficha in 1..=fichas {
        a.n.lives_pronta(ficha);
    }
    // O saldo é lido por canal: a pequena tem mais pontos.
    no_ar(&mut a, &[("grandona", 1000), ("pequena", 5)], &[]);
    a.passar(6_000);
    // A ficha 1 é a grandona e a 2 é a pequena (abertura por audiência).
    let antes = a.n.estado()["livesApp"]["lives"].as_array().unwrap().clone();
    assert_eq!((antes[0]["channel"].as_str(), antes[1]["channel"].as_str()), (Some("grandona"), Some("pequena")));
    let pedidos: Vec<(u64, u64)> = a.tirar(|e| if let Efeito::SaldoLive { janela, pedido, .. } = e { Some((*janela, *pedido)) } else { None });
    assert_eq!(pedidos.len(), 2);
    for (janela, pedido) in pedidos {
        a.n.lives_premiou(pedido, Some(if janela == 1 { json!(100) } else { json!(900) }));
    }
    let lives = a.n.estado()["livesApp"]["lives"].as_array().unwrap().clone();
    assert!(lives.iter().any(|l| l["channel"] == json!("pequena") && l["pontos"] == json!(900)), "a pequena recebeu 900: {lives:?}");
    assert!(lives.iter().any(|l| l["channel"] == json!("grandona") && l["pontos"] == json!(100)), "a grandona recebeu 100: {lives:?}");
    // Reabre: com uma vaga, entre as duas seguidas ganha a que tem mais saldo conhecido.
    for canal in ["grandona", "pequena"] {
        ui(&mut a, "lives-app-favorite", json!({ "platform": "twitch", "channel": canal, "favorite": true })).unwrap();
        ui(&mut a, "lives-app-close", json!({ "platform": "twitch", "channel": canal })).unwrap();
    }
    ui(&mut a, "lives-app-config", config(1, 0, true)).unwrap();
    a.feitos.clear();
    sem_valor(&mut a, "lives-app-open").unwrap();
    let abertas = abrir_lives(&a.feitos);
    assert_eq!(abertas.len(), 1);
    let canal = abertas[0]["alvo"]["channel"].as_str().unwrap().to_string();
    assert_eq!(canal, "pequena", "entre seguidas, o maior saldo conhecido ganha");
}

#[test]
fn queda_ou_encerramento_troca_pela_proxima_da_ordem_e_avisa() {
    let mut a = com_lives(1, 0, &[("canala", 100)], &[]);
    assert_eq!(canais_abertos(&a), ["twitch:canala"]);
    // A live encerra e duas entram: a próxima por audiência assume e o aviso sai no Windows.
    no_ar(&mut a, &[("canalb", 80), ("canalc", 70)], &[]);
    a.passar(6_000);
    assert_eq!(fechar_lives(&a.feitos), [1]);
    assert_eq!(abrir_lives(&a.feitos).iter().map(|j| j["alvo"]["channel"].clone()).collect::<Vec<_>>(), [json!("canalb")]);
    assert_eq!(canais_abertos(&a), ["twitch:canalb"]);
    assert_eq!(a.n.estado()["livesApp"]["error"], json!(""));
    let avisos = a.notificacoes();
    assert_eq!(avisos.len(), 1);
    assert_eq!(avisos[0].titulo, "PokeIdle Multi");
    assert!(avisos[0].texto.contains("Live Twitch"), "{}", avisos[0].texto);
    assert!(avisos[0].texto.contains("canala") && avisos[0].texto.contains("canalb"), "{}", avisos[0].texto);
    assert!(avisos[0].acao.is_none(), "no padrão troca sozinha, sem botão");
    // Agora a segura cai (janela fechou) ainda oficial: a seguinte assume.
    a.feitos.clear();
    a.n.lives_pronta(2);
    a.n.lives_fechou(2, Fechamento { failed: true, ready: false, stalled: false });
    a.colher();
    assert_eq!(fechar_lives(&a.feitos), [2]);
    assert_eq!(abrir_lives(&a.feitos).iter().map(|j| j["alvo"]["channel"].clone()).collect::<Vec<_>>(), [json!("canalc")]);
    let avisos = a.notificacoes();
    assert_eq!(avisos.len(), 1);
    assert!(avisos[0].texto.contains("canalb") && avisos[0].texto.contains("canalc"), "{}", avisos[0].texto);
}

#[test]
fn seguida_funcionando_nao_e_trocada_e_nao_seguida_cede_a_seguida_que_entrou() {
    let mut a = com_lives(1, 0, &[("grandona", 100)], &[]);
    ui(&mut a, "lives-app-favorite", json!({ "platform": "twitch", "channel": "seguida", "favorite": true })).unwrap();
    // Uma seguida entra com menos audiência: a não seguida cede.
    no_ar(&mut a, &[("grandona", 100), ("seguida", 5)], &[]);
    a.passar(6_000);
    assert_eq!(fechar_lives(&a.feitos), [1]);
    assert_eq!(abrir_lives(&a.feitos).iter().map(|j| j["alvo"]["channel"].clone()).collect::<Vec<_>>(), [json!("seguida")]);
    assert_eq!(canais_abertos(&a), ["twitch:seguida"]);
    let avisos = a.notificacoes();
    assert_eq!(avisos.len(), 1);
    assert!(avisos[0].texto.contains("seguida") && avisos[0].texto.contains("grandona"), "{}", avisos[0].texto);
    // Outra seguida entra depois, e a que está funcionando não é trocada, nem passados 10 minutos.
    ui(&mut a, "lives-app-favorite", json!({ "platform": "twitch", "channel": "outra", "favorite": true })).unwrap();
    a.feitos.clear();
    no_ar(&mut a, &[("grandona", 100), ("seguida", 5), ("outra", 5000)], &[]);
    assistir(&mut a, 660_000, &[("grandona", 100), ("seguida", 5), ("outra", 5000)], &[]);
    assert_eq!(canais_abertos(&a), ["twitch:seguida"]);
    assert!(abrir_lives(&a.feitos).is_empty() && fechar_lives(&a.feitos).is_empty());
    assert!(a.notificacoes().is_empty());
}

#[test]
fn limite_de_uma_troca_a_cada_10_min_por_plataforma() {
    let mut a = App::novo(json!({}));
    ui(&mut a, "lives-app-config", config(2, 0, false)).unwrap();
    a.conectar(0, json!({ "nick": "x" }));
    no_ar(&mut a, &[("grandona", 100), ("media", 90)], &[]);
    sem_valor(&mut a, "lives-app-open").unwrap();
    assert_eq!(canais_abertos(&a), ["twitch:grandona", "twitch:media"]);
    for ficha in 1..=2 {
        a.n.lives_pronta(ficha);
    }
    for canal in ["primeira", "segunda"] {
        ui(&mut a, "lives-app-favorite", json!({ "platform": "twitch", "channel": canal, "favorite": true })).unwrap();
    }
    a.feitos.clear();
    // A primeira seguida entra: a pior não seguida (media) cede, e isso conta como a troca da plataforma.
    no_ar(&mut a, &[("grandona", 100), ("media", 90), ("primeira", 5)], &[]);
    a.passar(6_000);
    assert_eq!(abrir_lives(&a.feitos).iter().map(|j| j["alvo"]["channel"].clone()).collect::<Vec<_>>(), [json!("primeira")]);
    assert_eq!(canais_abertos(&a), ["twitch:grandona", "twitch:primeira"]);
    a.feitos.clear();
    // A segunda seguida entra antes dos 10 min: não troca de novo.
    no_ar(&mut a, &[("grandona", 100), ("media", 90), ("primeira", 5), ("segunda", 4)], &[]);
    assistir(&mut a, 540_000, &[("grandona", 100), ("media", 90), ("primeira", 5), ("segunda", 4)], &[]);
    assert_eq!(canais_abertos(&a), ["twitch:grandona", "twitch:primeira"]);
    assert!(abrir_lives(&a.feitos).is_empty() && fechar_lives(&a.feitos).is_empty());
    assert!(a.notificacoes().is_empty());
    // Passados os 10 min, a outra não seguida cede à segunda seguida.
    assistir(&mut a, 70_000, &[("grandona", 100), ("media", 90), ("primeira", 5), ("segunda", 4)], &[]);
    assert_eq!(canais_abertos(&a), ["twitch:primeira", "twitch:segunda"]);
    assert_eq!(abrir_lives(&a.feitos).iter().map(|j| j["alvo"]["channel"].clone()).collect::<Vec<_>>(), [json!("segunda")]);
    assert_eq!(fechar_lives(&a.feitos).len(), 1);
    assert_eq!(a.notificacoes().len(), 1);
}

#[test]
fn so_avisar_nao_troca_sozinho_e_o_botao_trocar_faz_a_troca() {
    let mut a = com_lives(1, 0, &[("canala", 100)], &[]);
    let e = ui(&mut a, "lives-app-swap", json!("notify")).unwrap();
    assert_eq!(e["livesApp"]["swap"], json!("notify"));
    no_ar(&mut a, &[("canalb", 80), ("canalc", 70)], &[]);
    a.passar(6_000);
    // A queda fecha a janela e avisa, mas não abre a próxima sozinha.
    assert_eq!(fechar_lives(&a.feitos), [1]);
    assert!(abrir_lives(&a.feitos).is_empty());
    assert_eq!(canais_abertos(&a), Vec::<String>::new());
    let avisos = a.notificacoes();
    assert_eq!(avisos.len(), 1);
    assert_eq!(avisos[0].acao, Some(AcaoNotificacao::TrocarLive { plataforma: "twitch".into() }));
    assert!(avisos[0].texto.contains("canalb"), "{}", avisos[0].texto);
    let xml = avisos[0].xml();
    assert!(xml.contains("<action content=\"Trocar\" arguments=\"lives-trocar:twitch\"/>"), "{xml}");
    // O mesmo estado não repete a notificação.
    no_ar(&mut a, &[("canalb", 80), ("canalc", 70)], &[]);
    a.passar(6_000);
    assert!(a.notificacoes().is_empty());
    // Um argumento que não é do app não faz nada.
    a.n.notificacao_acao("lives-trocar:youtube");
    a.n.notificacao_acao("qualquer");
    assert!(abrir_lives(&a.feitos).is_empty());
    // O botão Trocar abre a próxima da ordem.
    a.n.notificacao_acao("lives-trocar:twitch");
    a.colher();
    assert_eq!(abrir_lives(&a.feitos).iter().map(|j| j["alvo"]["channel"].clone()).collect::<Vec<_>>(), [json!("canalb")]);
    assert_eq!(canais_abertos(&a), ["twitch:canalb"]);
    assert!(a.notificacoes().is_empty(), "o clique não cria outro aviso");
    // Voltar ao padrão: a próxima queda já troca sozinha.
    ui(&mut a, "lives-app-swap", json!("auto")).unwrap();
    a.n.lives_pronta(2);
    a.feitos.clear();
    a.n.lives_fechou(2, Fechamento { failed: true, ready: false, stalled: false });
    a.colher();
    assert_eq!(abrir_lives(&a.feitos).iter().map(|j| j["alvo"]["channel"].clone()).collect::<Vec<_>>(), [json!("canalc")]);
    // Valores fora da lista são recusados pelo guarda.
    assert!(ui(&mut a, "lives-app-swap", json!("sempre")).is_err());
    assert!(ui(&mut a, "lives-app-swap", json!(true)).is_err());
}

#[test]
fn so_avisar_na_troca_por_seguida_que_entrou_tambem_espera_o_botao() {
    let mut a = com_lives(1, 0, &[("grandona", 100)], &[]);
    ui(&mut a, "lives-app-favorite", json!({ "platform": "twitch", "channel": "seguida", "favorite": true })).unwrap();
    ui(&mut a, "lives-app-swap", json!("notify")).unwrap();
    no_ar(&mut a, &[("grandona", 100), ("seguida", 5)], &[]);
    a.passar(6_000);
    assert_eq!(canais_abertos(&a), ["twitch:grandona"]);
    assert!(abrir_lives(&a.feitos).is_empty() && fechar_lives(&a.feitos).is_empty());
    let avisos = a.notificacoes();
    assert_eq!(avisos.len(), 1);
    assert_eq!(avisos[0].acao, Some(AcaoNotificacao::TrocarLive { plataforma: "twitch".into() }));
    a.n.notificacao_acao("lives-trocar:twitch");
    a.colher();
    assert_eq!(fechar_lives(&a.feitos), [1]);
    assert_eq!(abrir_lives(&a.feitos).iter().map(|j| j["alvo"]["channel"].clone()).collect::<Vec<_>>(), [json!("seguida")]);
    assert_eq!(canais_abertos(&a), ["twitch:seguida"]);
}

#[test]
fn desconhecido_nunca_vira_nao_segue_e_a_lista_lateral_marca_seguida() {
    let mut a = com_lives(1, 0, &[("grandona", 100), ("baixinha", 5)], &[]);
    // A leitura do botão vem desconhecida (sem achar o botão): não é "não segue" e não é seguida.
    a.n.lives_pronta(1);
    let pedidos: Vec<u64> = a.tirar(|e| if let Efeito::SeguirLive { pedido, .. } = e { Some(*pedido) } else { None });
    assert_eq!(pedidos.len(), 1);
    a.n.lives_seguiu(pedidos[0], Some(json!({ "button": "desconhecido", "lista": [] })));
    let l = &a.n.estado()["livesApp"]["lives"][0];
    assert_eq!((&l["seguindo"], &l["seguido"], &l["favorito"]), (&json!("desconhecido"), &json!(false), &json!(false)));
    assert_eq!(canais_abertos(&a), ["twitch:grandona"], "desconhecido não troca nada");
    // Resposta de pedido que não existe é ignorada.
    a.n.lives_seguiu(999, Some(json!({ "button": "seguindo", "lista": ["baixinha"] })));
    assert_eq!(canais_abertos(&a), ["twitch:grandona"]);
    // Outra janela, nova leitura: a página mostra na lista lateral que "baixinha" é seguida.
    ui(&mut a, "lives-app-close", json!({ "platform": "twitch", "channel": "grandona" })).unwrap();
    a.feitos.clear();
    sem_valor(&mut a, "lives-app-open").unwrap();
    assert_eq!(canais_abertos(&a), ["twitch:grandona"]);
    a.feitos.clear();
    a.n.lives_pronta(2);
    let pedidos: Vec<u64> = a.tirar(|e| if let Efeito::SeguirLive { pedido, .. } = e { Some(*pedido) } else { None });
    assert_eq!(pedidos.len(), 1);
    // Sem resposta, fica desconhecido e a live continua; esta resposta traz a lista lateral.
    a.n.lives_seguiu(pedidos[0], Some(json!({ "button": "desconhecido", "lista": ["baixinha"] })));
    a.colher();
    assert_eq!(fechar_lives(&a.feitos), [2]);
    assert_eq!(abrir_lives(&a.feitos).iter().map(|j| j["alvo"]["channel"].clone()).collect::<Vec<_>>(), [json!("baixinha")]);
    assert_eq!(canais_abertos(&a), ["twitch:baixinha"]);
    let l = &a.n.estado()["livesApp"]["lives"][0];
    assert_eq!((&l["seguindo"], &l["seguido"]), (&json!("sim"), &json!(true)));
}

#[test]
fn favorito_manual_vale_como_seguida_e_vence_a_leitura_da_pagina() {
    let mut a = com_lives(1, 0, &[("canala", 100)], &[]);
    a.n.lives_pronta(1);
    let pedidos: Vec<u64> = a.tirar(|e| if let Efeito::SeguirLive { pedido, .. } = e { Some(*pedido) } else { None });
    assert_eq!(pedidos.len(), 1);
    a.n.lives_seguiu(pedidos[0], Some(json!({ "button": "nao", "lista": [] })));
    let l = &a.n.estado()["livesApp"]["lives"][0];
    assert_eq!((&l["favorito"], &l["seguindo"], &l["seguido"]), (&json!(false), &json!("nao"), &json!(false)));
    // Marcar à mão vale como seguida, mesmo a página dizendo "não segue".
    let e = ui(&mut a, "lives-app-favorite", json!({ "platform": "twitch", "channel": "canala", "favorite": true })).unwrap();
    let l = &e["livesApp"]["lives"][0];
    assert_eq!((&l["favorito"], &l["seguindo"], &l["seguido"]), (&json!(true), &json!("nao"), &json!(true)));
    assert_eq!(e["livesApp"]["favorites"], json!(["twitch:canala"]));
    // Desmarcar volta a valer a leitura (não segue).
    let e = ui(&mut a, "lives-app-favorite", json!({ "platform": "twitch", "channel": "canala", "favorite": false })).unwrap();
    assert_eq!(e["livesApp"]["lives"][0]["seguido"], json!(false));
    assert_eq!(e["livesApp"]["favorites"], json!([]));
    // Formato errado é recusado e não muda nada.
    assert!(ui(&mut a, "lives-app-favorite", json!({ "platform": "twitch", "channel": "canala", "favorite": "sim" })).is_err());
    assert!(ui(&mut a, "lives-app-favorite", json!({ "platform": "twitch", "channel": "canala" })).is_err());
    assert_eq!(a.n.estado()["livesApp"]["favorites"], json!([]));
}
