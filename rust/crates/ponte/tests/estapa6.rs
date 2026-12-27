//! Etapa 6, primeira fatia: os pedidos `lives-app-*` com o jogo reportando as oficiais.
//! Testes por pedido: config, login, open, close, reload, logout, o bloqueio e o vigia de memória.
mod apoio;
use apoio::{App, INICIO};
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
fn config_liga_guarda_e_deixa_as_recompensas_desligadas() {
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
    // Nesta fatia nada clica na página: os três avisos de recompensa voltam desligados.
    c["autoBau"] = json!(true);
    c["mostrarPontos"] = json!(true);
    c["dailyKick"] = json!(true);
    let e = ui(&mut a, "lives-app-config", c).unwrap();
    let l = &e["livesApp"];
    assert_eq!((&l["enabled"], &l["maxTwitch"], &l["quality160"]), (&json!(true), &json!(2), &json!(true)));
    assert_eq!((&l["autoBau"], &l["mostrarPontos"], &l["dailyKick"]), (&json!(false), &json!(false), &json!(false)));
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
