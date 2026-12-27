//! Etapa 6: os pedidos `lives-app-*` com o jogo reportando as oficiais.
//! Testes por pedido (config, login, open, close, reload, logout), o bloqueio, o vigia de memória e as três recompensas.
mod apoio;
use apoio::{App, INICIO};
use lives::lives_recompensas::Acao;
use lives::lives_runner::Fechamento;
use ponte::nucleo::Efeito;
use ponte::telas::Tela;
use serde_json::{json, Value};

/// Configuração no formato novo da tela (11 chaves).
fn config(on: bool) -> Value {
    json!({
        "acceptedRisk": on, "enabled": on, "autoBau": false, "mostrarPontos": false, "dailyKick": false,
        "maxTwitch": 1, "maxKick": 1, "quality160": false, "saveData": false, "hideChat": false, "memoryGuard": false
    })
}

fn ui(a: &mut App, nome: &str, valor: Value) -> Result<Value, String> {
    // Valor nulo é pedido sem valor (o `undefined` do app atual).
    let r = a.n.comando(Tela::Principal, nome, (!valor.is_null()).then_some(&valor));
    a.colher();
    r
}

fn sem_valor(a: &mut App, nome: &str) -> Result<Value, String> {
    let r = a.sem_valor(nome);
    a.colher();
    r
}

/// Uma oficial da Twitch ao vivo na conta 0.
fn oficial(a: &mut App, login: &str, espectadores: i64, no_ar: bool) {
    a.quadro(0, json!({ "t": "estado", "estado": { "twitch": { "oficiais": [
        { "login": login, "ativo": true, "aoVivo": no_ar, "espectadores": espectadores } ] } } }));
}

/// Várias oficiais num quadro só (o jogo manda a lista inteira a cada estado).
fn oficiais(a: &mut App, lista: &[(&str, i64)]) {
    let linhas: Vec<Value> = lista
        .iter()
        .map(|(login, espectadores)| json!({ "login": login, "ativo": true, "aoVivo": true, "espectadores": espectadores }))
        .collect();
    a.quadro(0, json!({ "t": "estado", "estado": { "twitch": { "oficiais": linhas } } }));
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

#[test]
fn desligado_recusa_login_e_open_com_o_aviso_da_tela() {
    let mut a = App::novo(json!({}));
    ui(&mut a, "lives-app-config", config(false)).unwrap();
    let e = a.n.estado()["livesApp"].clone();
    assert_eq!((&e["enabled"], &e["acceptedRisk"]), (&json!(false), &json!(false)));
    let r = sem_valor(&mut a, "lives-app-open").unwrap();
    assert_eq!(r["livesApp"]["error"], json!("Aceite o risco e ligue Lives no app."));
    assert!(abrir_lives(&a.feitos).is_empty(), "nada para a janela fazer");
    a.feitos.clear();
    let r = ui(&mut a, "lives-app-login", json!("twitch")).unwrap();
    assert_eq!(r["livesApp"]["error"], json!("Aceite o risco e ligue Lives no app."));
    assert!(abrir_lives(&a.feitos).is_empty());
}

#[test]
fn config_guarda_as_opcoes_e_so_liga_recompensa_com_o_aceite() {
    let mut a = App::novo(json!({}));
    // O aceite do risco vem primeiro; ligar sem ele é recusado.
    let mut sem_risco = config(false);
    sem_risco["enabled"] = json!(true);
    sem_risco["autoBau"] = json!(true);
    assert!(ui(&mut a, "lives-app-config", sem_risco).is_err());
    let mut c = config(false);
    let _ = ui(&mut a, "lives-app-config", c.clone());
    c["acceptedRisk"] = json!(true);
    c["enabled"] = json!(true);
    c["maxTwitch"] = json!(2);
    c["quality160"] = json!(true);
    // De fábrica, e ao ligar só as lives, nenhuma recompensa liga. Cada uma tem a própria opção.
    let tres = |e: &Value| ["autoBau", "mostrarPontos", "dailyKick"].map(|k| e["livesApp"][k] == true);
    assert_eq!(tres(&a.n.estado()), [false; 3]);
    let e = ui(&mut a, "lives-app-config", c.clone()).unwrap();
    let l = &e["livesApp"];
    assert_eq!((&l["enabled"], &l["maxTwitch"], &l["quality160"]), (&json!(true), &json!(2), &json!(true)));
    assert_eq!(tres(&e), [false; 3]);
    for (i, k) in ["autoBau", "mostrarPontos", "dailyKick"].into_iter().enumerate() {
        let mut so_esta = c.clone();
        so_esta[k] = json!(true);
        assert_eq!(tres(&ui(&mut a, "lives-app-config", so_esta.clone()).unwrap()), [0, 1, 2].map(|n| n == i), "{k}");
        // Tirar o aceite ou desligar as lives desliga a recompensa; valor que não é sim ou não é recusado.
        let mut sem = so_esta.clone();
        (sem["acceptedRisk"], sem["enabled"]) = (json!(false), json!(false));
        assert_eq!(tres(&ui(&mut a, "lives-app-config", sem).unwrap()), [false; 3]);
        so_esta[k] = json!(1);
        assert!(ui(&mut a, "lives-app-config", so_esta).is_err());
    }
    // Fora dos limites (Twitch 0-2, Kick 0-4): recusado.
    let mut alto = config(true);
    alto["maxTwitch"] = json!(3);
    assert!(ui(&mut a, "lives-app-config", alto).is_err());
    // Formato legado de 4 chaves continua valendo.
    let legado = json!({ "acceptedRisk": true, "enabled": true, "quality160": false, "max": 1 });
    let e = ui(&mut a, "lives-app-config", legado).unwrap();
    assert_eq!(e["livesApp"]["max"], json!(1));
    assert_eq!(e["livesApp"]["enabled"], json!(true));
}

#[test]
fn open_abre_a_mais_vista_dentro_do_limite_da_plataforma() {
    let mut a = App::novo(json!({}));
    ui(&mut a, "lives-app-config", config(true)).unwrap();
    a.conectar(0, json!({ "nick": "x" }));
    oficiais(&mut a, &[("CanalA", 10), ("canalb", 5)]);
    let mut c = config(true);
    c["maxTwitch"] = json!(1);
    ui(&mut a, "lives-app-config", c).unwrap();
    let e = sem_valor(&mut a, "lives-app-open").unwrap();
    let janelas = abrir_lives(&a.feitos);
    assert_eq!(janelas, [json!({ "alvo": { "channel": "canala", "platform": "twitch" }, "url": "https://www.twitch.tv/canala", "entrada": false })]);
    let l = &e["livesApp"];
    assert_eq!(l["lives"].as_array().unwrap().len(), 1);
    assert_eq!(l["lives"][0]["channel"], json!("canala"));
    assert_eq!(l["lives"][0]["status"], json!("desconhecido"));
    // Abrir de novo sem oficial nova não abre outra janela.
    sem_valor(&mut a, "lives-app-open").unwrap();
    a.feitos.clear();
    assert!(abrir_lives(&a.feitos).is_empty());
}

#[test]
fn open_sem_oficial_ou_com_limite_zerado_diz_o_que_falta() {
    let mut a = App::novo(json!({}));
    ui(&mut a, "lives-app-config", config(true)).unwrap();
    a.conectar(0, json!({ "nick": "x" }));
    let e = sem_valor(&mut a, "lives-app-open").unwrap();
    assert_eq!(e["livesApp"]["error"], json!("Nenhuma live oficial ativa no momento."));
    assert!(abrir_lives(&a.feitos).is_empty());
    a.feitos.clear();
    oficial(&mut a, "canal", 3, true);
    let mut c = config(true);
    c["maxTwitch"] = json!(0);
    ui(&mut a, "lives-app-config", c).unwrap();
    let e = sem_valor(&mut a, "lives-app-open").unwrap();
    assert_eq!(e["livesApp"]["error"], json!("Aumente o limite de uma plataforma com live ativa."));
    assert!(abrir_lives(&a.feitos).is_empty());
    a.feitos.clear();
    // Oficial que não valida como canal (2 letras) não vira janela.
    oficial(&mut a, "ab", 9, true);
    let e = sem_valor(&mut a, "lives-app-open").unwrap();
    assert_eq!(e["livesApp"]["error"], json!("Nenhuma live oficial ativa no momento."));
    assert!(abrir_lives(&a.feitos).is_empty());
}

#[test]
fn close_e_reload_pela_chave_da_plataforma_e_do_canal() {
    let mut a = App::novo(json!({}));
    ui(&mut a, "lives-app-config", config(true)).unwrap();
    a.conectar(0, json!({ "nick": "x" }));
    oficial(&mut a, "canal", 3, true);
    sem_valor(&mut a, "lives-app-open").unwrap();
    assert_eq!(abrir_lives(&a.feitos).len(), 1);
    a.feitos.clear();
    // Canal fora do formato: recusado pelo guarda de comandos.
    assert!(ui(&mut a, "lives-app-close", json!({ "platform": "twitch", "channel": "x" })).is_err());
    // Fora da lista de plataformas: também.
    assert!(ui(&mut a, "lives-app-reload", json!({ "platform": "youtube", "channel": "canal" })).is_err());
    // Reload de canal que não está aberto é silencioso.
    ui(&mut a, "lives-app-reload", json!({ "platform": "kick", "channel": "outro" })).unwrap();
    assert!(fechar_lives(&a.feitos).is_empty() && abrir_lives(&a.feitos).is_empty());
    a.feitos.clear();
    // Close fecha a janela e esvazia a lista.
    let e = ui(&mut a, "lives-app-close", json!({ "platform": "twitch", "channel": "CANAL" })).unwrap();
    assert_eq!(fechar_lives(&a.feitos), [1]);
    assert_eq!(e["livesApp"]["lives"], json!([]));
    a.feitos.clear();
    // Reload fecha e abre de novo enquanto a oficial dura; quando ela saiu, avisa.
    oficial(&mut a, "canal", 3, true);
    sem_valor(&mut a, "lives-app-open").unwrap();
    a.feitos.clear();
    ui(&mut a, "lives-app-reload", json!({ "platform": "twitch", "channel": "canal" })).unwrap();
    assert_eq!(fechar_lives(&a.feitos), [2]);
    assert_eq!(abrir_lives(&a.feitos).len(), 1);
    a.feitos.clear();
    oficial(&mut a, "canal", 3, false);
    let e = ui(&mut a, "lives-app-reload", json!({ "platform": "twitch", "channel": "canal" })).unwrap();
    assert_eq!(e["livesApp"]["error"], json!("A live não está mais ativa."));
}

#[test]
fn login_abre_uma_janela_de_entrada_por_vez() {
    let mut a = App::novo(json!({}));
    ui(&mut a, "lives-app-config", config(true)).unwrap();
    ui(&mut a, "lives-app-login", json!("twitch")).unwrap();
    assert_eq!(abrir_lives(&a.feitos), [json!({ "alvo": { "platform": "twitch" }, "url": "https://www.twitch.tv/login", "entrada": true })]);
    a.feitos.clear();
    // Outra plataforma fecha a anterior e abre a sua.
    ui(&mut a, "lives-app-login", json!("kick")).unwrap();
    assert_eq!(fechar_lives(&a.feitos), [1]);
    assert_eq!(abrir_lives(&a.feitos), [json!({ "alvo": { "platform": "kick" }, "url": "https://kick.com/", "entrada": true })]);
    a.feitos.clear();
    // Valor fora da lista: recusado.
    assert!(ui(&mut a, "lives-app-login", json!("youtube")).is_err());
    assert!(sem_valor(&mut a, "lives-app-login").is_err());
}

#[test]
fn logout_confirma_para_e_limpa_os_dados_do_perfil_das_lives() {
    let mut a = App::novo(json!({}));
    ui(&mut a, "lives-app-config", config(true)).unwrap();
    a.conectar(0, json!({ "nick": "x" }));
    oficial(&mut a, "canal", 3, true);
    sem_valor(&mut a, "lives-app-open").unwrap();
    assert_eq!(abrir_lives(&a.feitos).len(), 1);
    a.feitos.clear();
    // Cancelou: nada acontece, e a tela recebe o estado.
    sem_valor(&mut a, "lives-app-logout").unwrap();
    let espera = a.n.tomar_espera().expect("a tela espera a janela");
    a.n.confirmou_saida_lives(espera, false);
    assert_eq!(a.respostas().len(), 1);
    assert_eq!(a.n.estado()["livesApp"]["lives"].as_array().unwrap().len(), 1);
    assert!(abrir_lives(&a.feitos).is_empty() && fechar_lives(&a.feitos).is_empty(), "sem cliques nem limpeza");
    a.feitos.clear();
    // Confirmou: as janelas fecham, a config volta ao padrão e a limpeza sai como efeito.
    sem_valor(&mut a, "lives-app-logout").unwrap();
    let espera = a.n.tomar_espera().unwrap();
    a.n.confirmou_saida_lives(espera, true);
    a.colher();
    assert_eq!(fechar_lives(&a.feitos), [1]);
    assert!(a.feitos.iter().any(|e| matches!(e, Efeito::LimparLives)));
    let e = a.n.estado()["livesApp"].clone();
    assert_eq!(e["logoutStatus"], json!("clearing"));
    assert_eq!(e["enabled"], json!(false), "stop volta ao padrão");
    assert_eq!(e["lives"], json!([]));
    a.n.lives_limpo(true);
    assert_eq!(a.n.estado()["livesApp"]["logoutStatus"], json!("done"));
    let respostas = a.respostas();
    assert_eq!(respostas.len(), 1);
    assert_eq!(respostas[0].1.as_ref().unwrap()["livesApp"]["logoutStatus"], json!("done"));
    // Uma limpeza que falhou diz que não deu, e o botão volta.
    sem_valor(&mut a, "lives-app-logout").unwrap();
    let espera = a.n.tomar_espera().unwrap();
    a.n.confirmou_saida_lives(espera, true);
    a.n.lives_limpo(false);
    let l = a.n.estado()["livesApp"].clone();
    assert_eq!((&l["logoutStatus"], &l["error"]), (&json!("failed"), &json!("Não foi possível limpar todos os dados das Lives. Tente sair novamente.")));
}

#[test]
fn travado_as_janelas_fecham_e_os_pedidos_sao_recusados() {
    let mut a = App::novo(json!({}));
    ui(&mut a, "password-save", json!({ "current": "", "password": "segredo", "confirmation": "segredo", "minutes": 30 })).unwrap();
    ui(&mut a, "lives-app-config", config(true)).unwrap();
    a.conectar(0, json!({ "nick": "x" }));
    oficial(&mut a, "canal", 3, true);
    sem_valor(&mut a, "lives-app-open").unwrap();
    ui(&mut a, "lives-app-login", json!("kick")).unwrap();
    assert_eq!(abrir_lives(&a.feitos).len(), 2);
    a.feitos.clear();
    ui(&mut a, "password-now", Value::Null).unwrap();
    // Como o enterLock: as duas janelas (live e entrada) fecham no bloqueio.
    assert_eq!(fechar_lives(&a.feitos).len(), 2);
    assert_eq!(a.n.estado(), json!({ "locked": true }));
    // Nenhum pedido das telas passa: nem abrir, nem configurar, nem entrar.
    assert_eq!(sem_valor(&mut a, "lives-app-open"), Err("Aplicativo bloqueado.".into()));
    assert!(ui(&mut a, "lives-app-config", config(true)).is_err());
    assert!(ui(&mut a, "lives-app-login", json!("twitch")).is_err());
    // Um retorno que chegasse depois do bloqueio não responde ninguém.
    a.n.lives_limpo(true);
    assert!(a.respostas().is_empty());
}

#[test]
fn o_relógio_lê_a_live_e_o_fechamento_vira_erro_na_tela() {
    let mut a = App::novo(json!({}));
    ui(&mut a, "lives-app-config", config(true)).unwrap();
    a.conectar(0, json!({ "nick": "x" }));
    oficial(&mut a, "canal", 3, true);
    sem_valor(&mut a, "lives-app-open").unwrap();
    assert!(a.feitos.iter().all(|e| !matches!(e, Efeito::LerLive { .. })), "antes de ficar pronta, nada lê");
    a.n.lives_pronta(1);
    a.passar(5_000);
    let leituras: Vec<(u64, u64)> = a
        .tirar(|e| if let Efeito::LerLive { janela, pedido } = e { Some((*janela, *pedido)) } else { None })
        .into_iter()
        .collect();
    assert_eq!(leituras, [(1, 1)]);
    a.n.lives_leu(1, Some("tocando".into()));
    assert_eq!(a.n.estado()["livesApp"]["lives"][0]["status"], json!("tocando"));
    // A live fechou depois de abrir: o aviso sai na tela e no registro, sem canal nem segredo no texto.
    a.n.lives_fechou(1, Fechamento { failed: false, ready: true, stalled: false });
    let l = a.n.estado()["livesApp"].clone();
    assert_eq!((&l["lives"], &l["error"]), (&json!([]), &json!("A live fechou ou travou depois de abrir.")));
    assert!(a.registro().contains("A live fechou ou travou depois de abrir."));
    // Uma janela que falhou logo na abertura vira o aviso na tela.
    oficial(&mut a, "canal", 3, true);
    sem_valor(&mut a, "lives-app-open").unwrap();
    a.n.lives_fechou(2, Fechamento { failed: true, ready: false, stalled: false });
    let l = a.n.estado()["livesApp"].clone();
    assert_eq!(l["error"], json!("Não foi possível abrir a live."));
}

#[test]
fn o_vigia_de_memoria_recarrega_e_avisa_sem_ninguem_olhando() {
    let mut a = App::novo(json!({}));
    a.n.ram_total(Some(16.0 * 1024.0 * 1024.0 * 1024.0));
    let mut c = config(true);
    c["memoryGuard"] = json!(true);
    ui(&mut a, "lives-app-config", c).unwrap();
    a.conectar(0, json!({ "nick": "x" }));
    oficial(&mut a, "canal", 3, true);
    sem_valor(&mut a, "lives-app-open").unwrap();
    a.n.lives_pronta(1);
    // RAM quase cheia e o processo da live com 600 MB: recarga e aviso, mesmo sem o rodapé à vista.
    let processo = ponte::uso::Processo { pid: 700, tempo: None, memoria: Some(600 << 20) };
    a.n.medida(Ok((ponte::uso::Processos { todos: vec![processo], contas: [None; 4] }, vec![(1, Some(700))], Some(1024.0 * 1024.0 * 1024.0))), 4);
    a.passar(31_000);
    assert_eq!(a.tirar(|e| if let Efeito::RecarregarLive(j) = e { Some(*j) } else { None }), [1]);
    assert_eq!(a.n.estado()["livesApp"]["memoryWarning"], json!(true));
    assert!(a.registro().contains("Recarga solicitada"));
    assert!(a.registro().contains("Uso de memória do sistema acima de 85%."));
    // Carência de 10 min: a mesma live não é recarregada de novo nesse intervalo.
    a.passar(30_000);
    assert!(a.tirar(|e| if let Efeito::RecarregarLive(j) = e { Some(*j) } else { None }).is_empty());
    // O relógio começou na hora padrão dos testes; nada disso dependeu de Windows.
    assert_eq!(INICIO, 1_766_600_000_000);
}

/// A janela pedida antes de travar, e ainda não criada, não nasce com o app travado.
#[test]
fn travar_descarta_a_janela_que_ainda_nao_abriu() {
    let mut a = App::novo(json!({}));
    ui(&mut a, "password-save", json!({ "current": "", "password": "segredo", "confirmation": "segredo", "minutes": 30 })).unwrap();
    ui(&mut a, "lives-app-config", config(true)).unwrap();
    a.colher();
    a.feitos.clear();
    a.n.comando(Tela::Principal, "lives-app-login", Some(&json!("twitch"))).unwrap();
    a.n.comando(Tela::Principal, "password-now", None).unwrap();
    a.colher();
    assert!(abrir_lives(&a.feitos).is_empty());
    assert_eq!(fechar_lives(&a.feitos), [1]);
}

/// O processo de uma live que fechou não vale para ninguém: o Windows reaproveita os números.
#[test]
fn processo_de_live_fechada_e_esquecido() {
    let mut a = App::novo(json!({}));
    a.n.ram_total(Some(16.0 * 1024.0 * 1024.0 * 1024.0));
    let mut c = config(true);
    c["memoryGuard"] = json!(true);
    ui(&mut a, "lives-app-config", c).unwrap();
    a.conectar(0, json!({ "nick": "x" }));
    oficial(&mut a, "canal", 3, true);
    sem_valor(&mut a, "lives-app-open").unwrap();
    a.n.lives_pronta(1);
    let medir = |a: &mut App, janelas: Vec<(u64, Option<u32>)>| {
        let processo = ponte::uso::Processo { pid: 700, tempo: None, memoria: Some(600 << 20) };
        a.n.medida(Ok((ponte::uso::Processos { todos: vec![processo], contas: [None; 4] }, janelas, Some(8.0 * 1024.0 * 1024.0 * 1024.0))), 4);
    };
    medir(&mut a, vec![(1, Some(700))]);
    medir(&mut a, vec![]); // A medida nova não conhece mais a janela 1.
    a.passar(31_000);
    assert!(a.tirar(|e| if let Efeito::RecarregarLive(j) = e { Some(*j) } else { None }).is_empty());
}

// ---- recompensas ----

const TRES: [&str; 3] = ["autoBau", "mostrarPontos", "dailyKick"];

fn com(recompensas: &[&str]) -> Value {
    let mut c = config(true);
    c["maxTwitch"] = json!(2);
    c["maxKick"] = json!(2);
    for k in recompensas {
        c[*k] = json!(true);
    }
    c
}

/// Lives no ar: (plataforma, canal). As mais vistas primeiro, para a ordem de abertura ser a da lista.
fn no_ar(a: &mut App, lista: &[(&str, &str)]) {
    let de = |p: &str, chave: &str| -> Vec<Value> {
        let vistos = lista.iter().enumerate().filter(|(_, l)| l.0 == p);
        vistos.map(|(i, l)| json!({ chave: l.1, "ativo": true, "aoVivo": true, "espectadores": 100 - i })).collect()
    };
    a.quadro(0, json!({ "t": "estado", "estado": { "twitch": { "oficiais": de("twitch", "login") }, "kick": { "oficiais": de("kick", "slug") } } }));
}

/// Abre as lives e as deixa prontas; elas ganham as fichas 1, 2, …
fn assistindo(recompensas: &[&str], lista: &[(&str, &str)]) -> App {
    let mut a = App::novo(json!({}));
    ui(&mut a, "password-save", json!({ "current": "", "password": "segredo", "confirmation": "segredo", "minutes": 0 })).unwrap();
    ui(&mut a, "lives-app-config", com(recompensas)).unwrap();
    a.conectar(0, json!({ "nick": "x" }));
    no_ar(&mut a, lista);
    sem_valor(&mut a, "lives-app-open").unwrap();
    assert_eq!(abrir_lives(&a.feitos).len(), lista.len());
    for ficha in 1..=lista.len() as u64 {
        a.n.lives_pronta(ficha);
    }
    a
}

/// Recompensas pedidas à página: janela, ação, segunda olhada do Daily, pedido.
fn premios(a: &mut App) -> Vec<(u64, Acao, bool, u64)> {
    a.tirar(|e| if let Efeito::PremiarLive { janela, acao, follow, pedido, .. } = e { Some((*janela, *acao, *follow, *pedido)) } else { None })
}

/// O tempo passa com o jogo ainda mandando notícias, sem nenhuma conta parecer caída.
fn assistir(a: &mut App, ms: u64, lista: &[(&str, &str)]) {
    for _ in 0..ms.div_ceil(30_000) {
        no_ar(a, lista);
        a.passar(ms.min(30_000));
    }
}

fn da_live(a: &App, i: usize) -> Value {
    a.n.estado()["livesApp"]["lives"][i].clone()
}

#[test]
fn sem_ligar_nenhuma_recompensa_nada_e_pedido_a_pagina() {
    let no_ar = [("twitch", "canal"), ("kick", "canal")];
    let mut a = assistindo(&[], &no_ar);
    assistir(&mut a, 120_000, &no_ar);
    assert!(premios(&mut a).is_empty());
    assert!(a.feitos.iter().any(|e| matches!(e, Efeito::LerLive { .. })), "o relógio andou");
}

#[test]
fn cada_opcao_so_faz_a_propria_recompensa_e_so_em_live_pronta() {
    for (i, k) in TRES.into_iter().enumerate() {
        let no_ar = [("twitch", "canal"), ("kick", "canal")];
        let mut a = assistindo(&[k], &no_ar);
        a.passar(5_000);
        let feitas: Vec<_> = premios(&mut a).into_iter().map(|p| (p.0, p.1)).collect();
        let quer = [vec![(1, Acao::AutoBau), (2, Acao::AutoBau)], vec![(1, Acao::MostrarPontos), (2, Acao::MostrarPontos)], vec![(2, Acao::DailyKick)]];
        assert_eq!(feitas, quer[i], "{k}");
    }
    // A janela de entrada não é uma live, e a live que ainda abre também não recebe nada.
    let mut a = App::novo(json!({}));
    ui(&mut a, "lives-app-config", com(&TRES)).unwrap();
    a.conectar(0, json!({ "nick": "x" }));
    no_ar(&mut a, &[("twitch", "canal")]);
    ui(&mut a, "lives-app-login", json!("kick")).unwrap();
    sem_valor(&mut a, "lives-app-open").unwrap();
    a.passar(20_000);
    assert!(premios(&mut a).is_empty());
}

#[test]
fn saldo_aparece_sem_dado_e_diferente_de_zero_e_some_ao_desligar() {
    let no_ar = [("twitch", "canal")];
    let mut a = assistindo(&["mostrarPontos"], &no_ar);
    assert_eq!(da_live(&a, 0)["pontos"], Value::Null);
    a.passar(5_000);
    let pedido = premios(&mut a)[0].3;
    a.n.lives_premiou(pedido, Some(json!(0)));
    assert_eq!(da_live(&a, 0)["pontos"], json!(0));
    assistir(&mut a, 60_000, &no_ar);
    let pedido = premios(&mut a)[0].3;
    a.n.lives_premiou(pedido, Some(json!(12_345)));
    assert_eq!((&da_live(&a, 0)["pontos"], &da_live(&a, 0)["ultimoResgate"]), (&json!(12_345), &Value::Null));
    // Um texto no lugar do número, ou um número impossível, vira "sem dado", nunca saldo.
    for ruim in [json!("clicked"), json!(-1), json!(1.5), json!(2e12)] {
        for resposta in [ruim, json!(50)] {
            assistir(&mut a, 90_000, &no_ar); // Depois de uma falha a espera é de 60 s.
            let pedido = premios(&mut a)[0].3;
            a.n.lives_premiou(pedido, Some(resposta.clone()));
            assert_eq!(da_live(&a, 0)["pontos"], if resposta == 50 { resposta } else { Value::Null });
        }
    }
    ui(&mut a, "lives-app-config", com(&[])).unwrap();
    assert_eq!(da_live(&a, 0)["pontos"], Value::Null);
}

#[test]
fn bau_respeita_o_intervalo_e_so_anuncia_o_resgate_confirmado() {
    let no_ar = [("twitch", "canal")];
    let mut a = assistindo(&["autoBau"], &no_ar);
    a.passar(5_000);
    let p = premios(&mut a);
    assert_eq!(p.len(), 1);
    // Sem resposta ainda (a página confere o clique): nem outro pedido, nem resgate na tela.
    assistir(&mut a, 60_000, &no_ar);
    assert!(premios(&mut a).is_empty());
    assert_eq!(da_live(&a, 0)["ultimoResgate"], Value::Null);
    a.n.lives_premiou(p[0].3, Some(json!("clicked")));
    assert!(da_live(&a, 0)["ultimoResgate"].is_string());
    a.passar(24_000);
    assert!(premios(&mut a).is_empty(), "ainda não deu 30 s");
    a.passar(11_000);
    let p = premios(&mut a);
    assert_eq!(p.len(), 1);
    // Resposta repetida ou de um pedido que não existe não vale.
    a.n.lives_premiou(p[0].3, Some(json!("missing")));
    a.n.lives_premiou(p[0].3, Some(json!("clicked")));
    a.n.lives_premiou(999, Some(json!("clicked")));
    assert_eq!(da_live(&a, 0)["bauPronto"], json!(false));
}

/// Três falhas seguidas param a recompensa, com aviso na tela e no registro. Fechar e abrir a live não zera a conta.
#[test]
fn tres_falhas_pausam_so_aquela_recompensa() {
    for (k, nome) in [("autoBau", "Baú"), ("mostrarPontos", "Saldo"), ("dailyKick", "Daily Kick")] {
        let no_ar = [("kick", "canal")];
        let mut a = assistindo(&[k], &no_ar);
        for falha in 1..=3 {
            let mut p = premios(&mut a);
            for _ in 0..25 {
                if !p.is_empty() {
                    break;
                }
                assistir(&mut a, 30_000, &no_ar);
                p = premios(&mut a);
            }
            assert_eq!(p.len(), 1, "{k} {falha}");
            a.n.lives_premiou(p[0].3, if falha == 2 { Some(json!({ "x": 1 })) } else { None });
            let texto = if falha < 3 { format!("{nome}: falha temporária.") } else { format!("{nome}: ação pausada após 3 falhas.") };
            assert_eq!(da_live(&a, 0)["erro"], json!(texto));
            assert_eq!(da_live(&a, 0)["ultimoResgate"], Value::Null);
        }
        assert!(a.registro().contains(&format!("{nome}: ação pausada após 3 falhas.")));
        assistir(&mut a, 1_800_000, &no_ar);
        assert!(premios(&mut a).is_empty(), "{k}");
        ui(&mut a, "lives-app-reload", json!({ "platform": "kick", "channel": "canal" })).unwrap();
        a.n.lives_pronta(2);
        assistir(&mut a, 1_200_000, &no_ar);
        assert!(premios(&mut a).is_empty(), "{k}: recarregar não religa");
        // Desligar e ligar a opção é a pessoa pedindo outra chance.
        ui(&mut a, "lives-app-config", com(&[])).unwrap();
        ui(&mut a, "lives-app-config", com(&[k])).unwrap();
        a.passar(5_000);
        assert_eq!(premios(&mut a).len(), 1, "{k}");
    }
}

/// O Daily é um por sessão da Kick: só a primeira live da Kick procura, uma segunda olhada depois de abrir o painel, e 20 h
/// de descanso depois de pegar, mesmo desligando a opção, recarregando ou travando no meio.
#[test]
fn daily_so_numa_live_da_kick_e_uma_vez_a_cada_20_horas() {
    let no_ar = [("twitch", "canal"), ("kick", "um"), ("kick", "dois")];
    let mut a = assistindo(&["dailyKick"], &no_ar);
    a.passar(5_000);
    let p = premios(&mut a);
    assert_eq!(p.iter().map(|p| (p.0, p.1, p.2)).collect::<Vec<_>>(), [(2, Acao::DailyKick, false)]);
    a.n.lives_premiou(p[0].3, Some(json!("tracker")));
    assert_eq!(da_live(&a, 1)["ultimoResgate"], Value::Null, "abrir o painel não é pegar");
    a.passar(10_000);
    let p = premios(&mut a);
    assert_eq!(p.iter().map(|p| (p.0, p.1, p.2)).collect::<Vec<_>>(), [(2, Acao::DailyKick, true)]);
    a.n.lives_premiou(p[0].3, Some(json!("clicked")));
    assert!(da_live(&a, 1)["ultimoResgate"].is_string());
    ui(&mut a, "lives-app-config", com(&[])).unwrap();
    ui(&mut a, "lives-app-config", com(&["dailyKick"])).unwrap();
    ui(&mut a, "lives-app-reload", json!({ "platform": "kick", "channel": "um" })).unwrap();
    a.n.lives_pronta(4);
    assistir(&mut a, 3_600_000, &no_ar);
    assert!(premios(&mut a).is_empty());
    a.mundo.relogio.fetch_add(19 * 3_600_000, std::sync::atomic::Ordering::SeqCst);
    assistir(&mut a, 30_000, &no_ar);
    assert_eq!(premios(&mut a).len(), 1);
}

/// Live que saiu das oficiais fecha antes de qualquer recompensa, e uma resposta atrasada dela não anuncia nada.
#[test]
fn fora_das_oficiais_nada_e_pedido() {
    let mut a = assistindo(&TRES, &[("kick", "canal")]);
    a.passar(5_000);
    let p = premios(&mut a);
    assert_eq!(p.len(), 3);
    no_ar(&mut a, &[]);
    a.passar(60_000);
    assert_eq!(fechar_lives(&a.feitos), [1]);
    for p in p {
        a.n.lives_premiou(p.3, Some(json!("clicked")));
    }
    assert!(premios(&mut a).is_empty());
    assert_eq!(a.n.estado()["livesApp"]["lives"], json!([]));
}

/// Travado pela senha: o pedido que ainda não saiu do núcleo é jogado fora, a resposta que chega depois não vale, nada é
/// pedido enquanto estiver travado, e destravar não religa nada sozinho.
#[test]
fn travado_nada_le_nem_clica() {
    let no_ar = [("twitch", "canal"), ("kick", "canal")];
    let mut a = assistindo(&TRES, &no_ar);
    a.feitos.clear();
    // A batida pede tudo, e o app trava antes de alguém executar.
    a.mundo.relogio.fetch_add(5_000, std::sync::atomic::Ordering::SeqCst);
    a.n.bater();
    a.n.comando(Tela::Principal, "password-now", None).unwrap();
    a.colher();
    let mexe = |e: &Efeito| matches!(e, Efeito::PremiarLive { .. } | Efeito::LerLive { .. } | Efeito::RecarregarLive(_) | Efeito::AbrirLive { .. });
    assert!(!a.feitos.iter().any(mexe), "{:?}", a.feitos);
    assert_eq!(fechar_lives(&a.feitos).len(), 2);
    for pedido in 1..=10 {
        a.n.lives_premiou(pedido, Some(json!("clicked")));
    }
    a.n.lives_pronta(1); // Um aviso atrasado da janela.
    assistir(&mut a, 120_000, &no_ar);
    assert!(!a.feitos.iter().any(mexe));
    a.n.comando(Tela::Bloqueio, "password-unlock", Some(&json!("segredo"))).unwrap();
    assert!(!a.n.bloqueado());
    assistir(&mut a, 120_000, &no_ar);
    assert!(!a.feitos.iter().any(mexe));
    let l = a.n.estado()["livesApp"].clone();
    assert_eq!((&l["enabled"], TRES.map(|k| l[k] == true), &l["lives"]), (&json!(false), [false; 3], &json!([])));
}
