//! Lives escondidas com seguidas primeiro, troca automática e "só avisar".
//! Testes por regra, com o navegador/janela falsos do `apoio`: ordem, queda, só avisar, limite de troca,
//! desconhecido e favorito manual.
mod apoio;
use apoio::App;
use lives::lives_runner::Fechamento;
use ponte::avisador::{AcaoNotificacao, Notificacao};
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

/// O argumento do botão "Trocar", como o Windows devolve no clique.
fn botao(n: &Notificacao) -> String {
    n.acao.as_ref().map(AcaoNotificacao::argumento).unwrap_or_default()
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

/// Item 1: o que a pessoa fecha à mão não volta sozinho, nem com o retorno assíncrono do
/// fechamento, nem depois de 10 minutos.
#[test]
fn fechada_a_mao_nao_reabre_sozinha_nem_com_retorno_assincrono_ou_10_min() {
    let (tw, kk) = ([("canala", 100), ("canalb", 80)], []);
    let mut a = com_lives(2, 0, &tw, &kk);
    a.n.lives_pronta(1);
    a.n.lives_pronta(2);
    a.colher();
    ui(&mut a, "lives-app-favorite", json!({ "platform": "twitch", "channel": "canala", "favorite": true })).unwrap();
    ui(&mut a, "lives-app-close", json!({ "platform": "twitch", "channel": "canala" })).unwrap();
    a.feitos.clear();
    assert_eq!(canais_abertos(&a), ["twitch:canalb"]);
    // O fechamento da janela ainda chega depois, como no app.
    a.n.lives_fechou(1, Fechamento { failed: true, ready: true, stalled: false });
    a.colher();
    assert_eq!(canais_abertos(&a), ["twitch:canalb"]);
    assistir(&mut a, 6_000, &tw, &kk);
    assert_eq!(canais_abertos(&a), ["twitch:canalb"]);
    assistir(&mut a, 610_000, &tw, &kk);
    assert_eq!(canais_abertos(&a), ["twitch:canalb"]);
    assert!(abrir_lives(&a.feitos).is_empty(), "fechada à mão não reabre sozinha: {:?}", abrir_lives(&a.feitos));
    assert!(fechar_lives(&a.feitos).is_empty());
    assert!(a.notificacoes().is_empty());
}

#[test]
fn fechada_a_mao_reabre_com_abrir_de_novo_ou_quando_a_live_encerra_e_volta() {
    let (tw, kk) = ([("canala", 100), ("canalb", 80)], []);
    let mut a = com_lives(2, 0, &tw, &kk);
    ui(&mut a, "lives-app-favorite", json!({ "platform": "twitch", "channel": "canala", "favorite": true })).unwrap();
    ui(&mut a, "lives-app-close", json!({ "platform": "twitch", "channel": "canala" })).unwrap();
    assistir(&mut a, 6_000, &tw, &kk);
    assert_eq!(canais_abertos(&a), ["twitch:canalb"]);
    // Decisão explícita de abrir: a favorita volta.
    sem_valor(&mut a, "lives-app-open").unwrap();
    let mut abertos = canais_abertos(&a);
    abertos.sort();
    assert_eq!(abertos, ["twitch:canala", "twitch:canalb"]);
    // Fecha à mão de novo; B cai e A continua oficial, mas não volta.
    ui(&mut a, "lives-app-close", json!({ "platform": "twitch", "channel": "canala" })).unwrap();
    a.feitos.clear();
    assert_eq!(canais_abertos(&a), ["twitch:canalb"]);
    a.n.lives_fechou(2, Fechamento { failed: true, ready: false, stalled: false });
    a.colher();
    assistir(&mut a, 6_000, &tw, &kk);
    assert!(canais_abertos(&a).is_empty(), "A continua fechada à mão");
    // A encerra (some das oficiais) e depois volta: aí sim pode ser escolhida.
    assistir(&mut a, 6_000, &[("canalb", 80)], &kk);
    assert!(canais_abertos(&a).is_empty());
    assistir(&mut a, 6_000, &[("canala", 100)], &kk);
    assert_eq!(canais_abertos(&a), ["twitch:canala"]);
}

/// Item 2: a última live cai sem substituta; avisa mesmo assim e continua procurando.
#[test]
fn ultima_live_cai_avisa_mesmo_sem_substituta_e_continua_buscando() {
    let mut a = com_lives(1, 0, &[("canala", 100)], &[]);
    assert_eq!(canais_abertos(&a), ["twitch:canala"]);
    a.feitos.clear();
    a.n.lives_fechou(1, Fechamento { failed: true, ready: false, stalled: false });
    a.colher();
    assert!(canais_abertos(&a).is_empty());
    let avisos = a.notificacoes();
    assert_eq!(avisos.len(), 1, "avisa mesmo sem substituta");
    assert!(avisos[0].texto.contains("canala") && avisos[0].texto.contains("continuo procurando"), "{}", avisos[0].texto);
    assert!(avisos[0].acao.is_none());
    // O mesmo estado não repete o aviso, e o relógio continua batendo.
    assistir(&mut a, 60_000, &[("canala", 100)], &[]);
    assert!(a.notificacoes().is_empty());
    assert!(canais_abertos(&a).is_empty());
    // Outra oficial aparece: a vaga é preenchida e há aviso.
    assistir(&mut a, 6_000, &[("canala", 100), ("canalb", 80)], &[]);
    assert_eq!(canais_abertos(&a), ["twitch:canalb"]);
    let avisos = a.notificacoes();
    assert_eq!(avisos.len(), 1);
    assert!(avisos[0].texto.contains("canalb"), "{}", avisos[0].texto);
    let abertas = abrir_lives(&a.feitos);
    assert_eq!(abertas.len(), 1);
    assert_eq!(abertas[0]["alvo"], json!({ "platform": "twitch", "channel": "canalb" }));
}

#[test]
fn ultima_live_cai_em_so_avisar_avisa_e_o_botao_abre_quando_surge_candidata() {
    let mut a = com_lives(1, 0, &[("canala", 100)], &[]);
    ui(&mut a, "lives-app-swap", json!("notify")).unwrap();
    a.feitos.clear();
    a.n.lives_fechou(1, Fechamento { failed: true, ready: false, stalled: false });
    a.colher();
    assert!(canais_abertos(&a).is_empty());
    let avisos = a.notificacoes();
    assert_eq!(avisos.len(), 1);
    assert!(avisos[0].texto.contains("canala"), "{}", avisos[0].texto);
    assert!(avisos[0].acao.is_none(), "sem candidata não há o que trocar");
    // Candidata aparece: ainda não abre sozinho; avisa com o botão Trocar.
    assistir(&mut a, 6_000, &[("canala", 100), ("canalb", 80)], &[]);
    assert!(canais_abertos(&a).is_empty());
    let avisos = a.notificacoes();
    assert_eq!(avisos.len(), 1);
    assert!(matches!(&avisos[0].acao, Some(AcaoNotificacao::TrocarLive { plataforma, .. }) if plataforma == "twitch"));
    assert!(avisos[0].texto.contains("canalb"), "{}", avisos[0].texto);
    a.n.notificacao_acao(&botao(&avisos[0]));
    a.colher();
    assert_eq!(canais_abertos(&a), ["twitch:canalb"]);
}

/// Item 3: "desconhecido" nunca cede lugar por prioridade; só quem a página confirmou como
/// "não segue" (e não é favorito) cede.
#[test]
fn desconhecido_nao_cede_lugar_a_favorita_que_entrou() {
    let mut a = com_lives(1, 0, &[("canala", 100), ("canalb", 80)], &[]);
    a.n.lives_pronta(1);
    a.colher();
    let l = &a.n.estado()["livesApp"]["lives"][0];
    assert_eq!((&l["seguindo"], &l["seguido"], &l["favorito"]), (&json!("desconhecido"), &json!(false), &json!(false)));
    a.feitos.clear();
    // Marcar B como favorita não pode retirar A, que não foi confirmada como "não segue".
    ui(&mut a, "lives-app-favorite", json!({ "platform": "twitch", "channel": "canalb", "favorite": true })).unwrap();
    assistir(&mut a, 6_000, &[("canala", 100), ("canalb", 80)], &[]);
    assert_eq!(canais_abertos(&a), ["twitch:canala"]);
    assert!(abrir_lives(&a.feitos).is_empty() && fechar_lives(&a.feitos).is_empty());
    assert!(a.notificacoes().is_empty());
}

#[test]
fn seguida_funcionando_nao_e_trocada_quando_outra_favorita_entra() {
    let tw = [("seguida", 100), ("outra", 5)];
    let mut a = App::novo(json!({}));
    ui(&mut a, "lives-app-config", config(1, 0, false)).unwrap();
    a.conectar(0, json!({ "nick": "x" }));
    no_ar(&mut a, &tw, &[]);
    ui(&mut a, "lives-app-favorite", json!({ "platform": "twitch", "channel": "seguida", "favorite": true })).unwrap();
    sem_valor(&mut a, "lives-app-open").unwrap();
    a.feitos.clear();
    ui(&mut a, "lives-app-favorite", json!({ "platform": "twitch", "channel": "outra", "favorite": true })).unwrap();
    assistir(&mut a, 660_000, &tw, &[]);
    assert_eq!(canais_abertos(&a), ["twitch:seguida"]);
    assert!(abrir_lives(&a.feitos).is_empty() && fechar_lives(&a.feitos).is_empty());
    assert!(a.notificacoes().is_empty());
}

/// Item 4: sem página real não há sinal seguro; a leitura automática foi removida e só o
/// favorito manual conta como seguida.
#[test]
fn leitura_automatica_removida_e_so_favorito_manual() {
    let mut a = com_lives(1, 0, &[("canala", 100), ("canalb", 80)], &[]);
    a.feitos.clear();
    a.n.lives_pronta(1);
    let pedidos: Vec<u64> = a.tirar(|e| if let Efeito::SeguirLive { pedido, .. } = e { Some(*pedido) } else { None });
    assert!(pedidos.is_empty(), "a página não é mais consultada para seguir");
    // Mesmo uma resposta forjada não marca a lista lateral nem o próprio canal.
    a.n.lives_seguiu(1, Some(json!({ "button": "seguindo", "lista": ["canala", "canalb"] })));
    let l = &a.n.estado()["livesApp"]["lives"][0];
    assert_eq!((&l["seguindo"], &l["seguido"], &l["favorito"]), (&json!("desconhecido"), &json!(false), &json!(false)));
    // Só o favorito manual vale.
    let e = ui(&mut a, "lives-app-favorite", json!({ "platform": "twitch", "channel": "canala", "favorite": true })).unwrap();
    let l = &e["livesApp"]["lives"][0];
    assert_eq!((&l["favorito"], &l["seguindo"], &l["seguido"]), (&json!(true), &json!("desconhecido"), &json!(true)));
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
    assert!(matches!(&avisos[0].acao, Some(AcaoNotificacao::TrocarLive { plataforma, .. }) if plataforma == "twitch"));
    assert!(avisos[0].texto.contains("canalb"), "{}", avisos[0].texto);
    let xml = avisos[0].xml();
    let argumento = botao(&avisos[0]);
    assert!(xml.contains(&format!("<action content=\"Trocar\" arguments=\"{argumento}\"/>")), "{xml}");
    // O mesmo estado não repete a notificação.
    no_ar(&mut a, &[("canalb", 80), ("canalc", 70)], &[]);
    a.passar(6_000);
    assert!(a.notificacoes().is_empty());
    // Um argumento que não é do app não faz nada.
    a.n.notificacao_acao("lives-trocar:youtube");
    a.n.notificacao_acao("qualquer");
    a.n.notificacao_acao("lives-trocar:twitch");
    assert!(abrir_lives(&a.feitos).is_empty());
    // O botão Trocar abre a próxima da ordem.
    a.n.notificacao_acao(&argumento);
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
fn favorito_manual_vale_como_seguida_e_formato_errado_e_recusado() {
    let mut a = com_lives(1, 0, &[("canala", 100)], &[]);
    let l = &a.n.estado()["livesApp"]["lives"][0];
    assert_eq!((&l["favorito"], &l["seguindo"], &l["seguido"]), (&json!(false), &json!("desconhecido"), &json!(false)));
    let e = ui(&mut a, "lives-app-favorite", json!({ "platform": "twitch", "channel": "canala", "favorite": true })).unwrap();
    let l = &e["livesApp"]["lives"][0];
    assert_eq!((&l["favorito"], &l["seguindo"], &l["seguido"]), (&json!(true), &json!("desconhecido"), &json!(true)));
    assert_eq!(e["livesApp"]["favorites"], json!(["twitch:canala"]));
    // Desmarcar volta a "desconhecido".
    let e = ui(&mut a, "lives-app-favorite", json!({ "platform": "twitch", "channel": "canala", "favorite": false })).unwrap();
    assert_eq!(e["livesApp"]["lives"][0]["seguido"], json!(false));
    assert_eq!(e["livesApp"]["favorites"], json!([]));
    // Formato errado é recusado e não muda nada.
    assert!(ui(&mut a, "lives-app-favorite", json!({ "platform": "twitch", "channel": "canala", "favorite": "sim" })).is_err());
    assert!(ui(&mut a, "lives-app-favorite", json!({ "platform": "twitch", "channel": "canala" })).is_err());
    assert_eq!(a.n.estado()["livesApp"]["favorites"], json!([]));
}

#[test]
fn favoritos_e_modo_de_troca_sobrevivem_a_fechar_o_app_sem_abrir_lives() {
    let mut a = App::novo(json!({}));
    ui(&mut a, "lives-app-swap", json!("notify")).unwrap();
    ui(&mut a, "lives-app-favorite", json!({ "platform": "twitch", "channel": "canala", "favorite": true })).unwrap();
    ui(&mut a, "lives-app-favorite", json!({ "platform": "twitch", "channel": "canalb", "favorite": true })).unwrap();
    // O arquivo guarda só o modo e os nomes dos canais.
    let salvo: Value = serde_json::from_str(&std::fs::read_to_string(a.pasta.join("lives-app.json")).unwrap()).unwrap();
    assert_eq!(salvo, json!({ "favorites": ["twitch:canala", "twitch:canalb"], "swap": "notify" }));
    a.feitos.clear();
    a.reabrir();
    let e = a.n.estado();
    assert_eq!(e["livesApp"]["swap"], json!("notify"));
    assert_eq!(e["livesApp"]["favorites"], json!(["twitch:canala", "twitch:canalb"]));
    assert_eq!(e["livesApp"]["lives"], json!([]));
    assert!(abrir_lives(&a.feitos).is_empty(), "reabrir não abre lives sozinho");
    assert!(a.notificacoes().is_empty());
}

#[test]
fn arquivo_de_ajustes_corrompido_nao_derruba_o_app() {
    let mut a = App::novo(json!({}));
    std::fs::write(a.pasta.join("lives-app.json"), "{isto não é json").unwrap();
    a.reabrir();
    let e = a.n.estado();
    assert_eq!(e["livesApp"]["swap"], json!("auto"));
    assert_eq!(e["livesApp"]["favorites"], json!([]));
    assert!(a.registro().contains("lives-app.json"), "avisa no registro");
    // O app continua aceitando escolhas e grava por cima do arquivo ruim.
    ui(&mut a, "lives-app-swap", json!("notify")).unwrap();
    ui(&mut a, "lives-app-favorite", json!({ "platform": "twitch", "channel": "canala", "favorite": true })).unwrap();
    let salvo: Value = serde_json::from_str(&std::fs::read_to_string(a.pasta.join("lives-app.json")).unwrap()).unwrap();
    assert_eq!(salvo["swap"], json!("notify"));
    assert_eq!(salvo["favorites"], json!(["twitch:canala"]));
}

#[test]
fn falha_ao_gravar_ajustes_nao_desfaz_a_escolha() {
    let mut a = App::novo(json!({}));
    std::fs::create_dir_all(a.pasta.join("lives-app.json")).unwrap();
    ui(&mut a, "lives-app-swap", json!("notify")).unwrap();
    ui(&mut a, "lives-app-favorite", json!({ "platform": "twitch", "channel": "canala", "favorite": true })).unwrap();
    let e = a.n.estado();
    assert_eq!(e["livesApp"]["swap"], json!("notify"));
    assert_eq!(e["livesApp"]["favorites"], json!(["twitch:canala"]));
    let reg = a.registro();
    assert!(reg.contains("Não foi possível guardar favoritos"), "{reg}");
    // Nenhum temporário fica para trás.
    let sobrando: Vec<_> = std::fs::read_dir(&a.pasta)
        .unwrap()
        .filter_map(|x| x.ok())
        .filter(|x| x.file_name().to_string_lossy().starts_with("lives-app.json."))
        .collect();
    assert!(sobrando.is_empty());
}
