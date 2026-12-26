//! Avisos no celular: o que sai, para onde, e onde o link ou token NUNCA aparece. Valores falsos e nenhum serviço de verdade.
mod apoio;
use apoio::{pagina, App};
use ponte::celular::RespostaLeitura;
use serde_json::{json, Value};
use std::sync::atomic::Ordering;

const DISCORD: &str = "https://discord.com/api/webhooks/123456/SEGREDO-discord_falso";
const TELEGRAM: &str = "123456:SEGREDO_telegram_falso_0001";
const NTFY: &str = "https://ntfy.invalid/SEGREDO-ntfy";
const ACEITO: RespostaLeitura = RespostaLeitura::Http { status: 200, corpo: Vec::new() };

fn com_canal(canal: &str, segredo: &str) -> App {
    let mut a = App::novo(json!({}));
    a.ui("remote-options", json!({ "channel": canal })).unwrap();
    a.ui("remote-options", json!({ "secret": format!("  {segredo} "), "chat": if canal == "telegram" { "777888" } else { "" } })).unwrap();
    a.conectar(0, json!({ "nick": "Ana" }));
    a
}

fn situacao(a: &App) -> Value {
    a.n.estado()["remote"]["status"].clone()
}

#[test]
fn cada_servico_recebe_o_pedido_no_formato_dele() {
    for (canal, segredo, url, campo) in [
        ("discord", DISCORD, DISCORD, "content"),
        ("telegram", TELEGRAM, "https://api.telegram.org/bot123456:SEGREDO_telegram_falso_0001/sendMessage", "text"),
        ("ntfy", NTFY, "https://ntfy.invalid/", "message"),
    ] {
        let mut a = com_canal(canal, segredo);
        assert_eq!(a.n.estado()["remote"]["hasSecret"], true);
        a.shiny(0, "Raro");
        let d = a.envios();
        assert_eq!(d.len(), 1, "{canal}: sai na hora");
        assert_eq!((d[0].pedido.url.as_str(), d[0].pedido.method, d[0].pedido.json), (url, "POST", true));
        let corpo: Value = serde_json::from_str(d[0].pedido.body.as_deref().unwrap()).unwrap();
        assert!(corpo[campo].as_str().unwrap().contains("Raro"), "{corpo}");
        assert_eq!(situacao(&a)["ok"], Value::Null, "ainda não se sabe o resultado");
        a.n.envio_respondido(d[0].ficha, ACEITO);
        assert_eq!(situacao(&a), json!({ "ok": true, "text": "enviado", "at": apoio::INICIO }));
    }
}

#[test]
fn um_por_vez_com_intervalo_e_na_ordem() {
    let mut a = com_canal("ntfy", NTFY);
    for n in 1..=3 {
        a.shiny(0, &format!("Raro{n}"));
    }
    let primeiro = a.envios();
    assert_eq!(primeiro.len(), 1);
    a.passar(5_000);
    assert!(a.envios().is_empty(), "o segundo espera a resposta do primeiro");
    a.n.envio_respondido(primeiro[0].ficha, RespostaLeitura::SemConexao);
    assert_eq!(situacao(&a)["text"], "sem conexão");
    a.passar(1_000);
    assert!(a.envios().is_empty(), "e um intervalo");
    let corpos = a.entregar();
    assert!(corpos.len() == 2 && corpos[0]["message"].as_str().unwrap().contains("Raro2") && corpos[1]["message"].as_str().unwrap().contains("Raro3"), "{corpos:?}");
    assert_eq!(a.registro().matches("Um aviso no celular não foi entregue (sem conexão)").count(), 1);
    a.n.envio_respondido(primeiro[0].ficha, ACEITO);
    assert!(a.envios().is_empty(), "resposta repetida não vale");
}

/// O segredo entra pela tela e só sai no pedido de envio.
#[test]
fn o_segredo_nao_aparece_em_lugar_nenhum() {
    for (canal, segredo) in [("discord", DISCORD), ("telegram", TELEGRAM), ("ntfy", NTFY)] {
        let mut a = com_canal(canal, segredo);
        let mut dito = Vec::new();
        a.shiny(0, "Raro");
        for r in [RespostaLeitura::Http { status: 404, corpo: b"SEGREDO".to_vec() }, RespostaLeitura::Abortado, RespostaLeitura::SemConexao] {
            a.sem_valor("remote-test").unwrap();
            a.n.tomar_espera();
            a.colher();
            dito.push(format!("{:?}", a.feitos)); // O que um registro de depuração mostraria.
            for d in a.envios() {
                a.n.envio_respondido(d.ficha, r.clone());
            }
            dito.push(format!("{:?}", a.respostas()));
            a.passar(3_000);
        }
        // Erros com o segredo no pedido.
        for v in [json!({ "secret": format!("{segredo}/../SEGREDO !") }), json!({ "secret": segredo, "chat": "SEGREDO x" }), json!({ "channel": "off", "secret": segredo }), json!({ "secret": { "a": segredo } })] {
            dito.push(a.ui("remote-options", v).unwrap_err());
        }
        a.mundo.cofre.store(false, Ordering::SeqCst);
        dito.push(a.ui("remote-options", json!({ "secret": segredo })).unwrap_err());
        dito.push(a.n.estado().to_string());
        dito.push(a.registro());
        for t in ponte::telas::Tela::todas() {
            dito.push(a.n.publicacao(t).to_string());
        }
        a.n.encerrar();
        for arquivo in walk(&a.pasta) {
            dito.push(String::from_utf8_lossy(&std::fs::read(arquivo).unwrap()).into());
        }
        for d in &dito {
            assert!(!d.contains("SEGREDO"), "{canal}: {d}");
        }
    }
}

fn walk(pasta: &std::path::Path) -> Vec<std::path::PathBuf> {
    std::fs::read_dir(pasta).unwrap().flat_map(|e| { let p = e.unwrap().path(); if p.is_dir() { walk(&p) } else { vec![p] } }).collect()
}

#[test]
fn guardado_cifrado_e_volta_na_abertura_seguinte() {
    let mut a = com_canal("ntfy", NTFY);
    let guardado = a.salvo()["remote"]["secret"].as_str().unwrap().to_string();
    assert!(guardado.starts_with("enc:"), "{guardado}");
    a.reabrir();
    a.sem_valor("remote-test").unwrap();
    assert_eq!(a.envios()[0].pedido.url, "https://ntfy.invalid/");
    // Arquivo levado para outro computador: não abre, a tela pede outro, e o valor guardado continua lá.
    a.mundo.cofre.store(false, Ordering::SeqCst);
    a.reabrir();
    assert_eq!(a.n.estado()["remote"]["hasSecret"], false);
    a.sem_valor("remote-test").unwrap();
    assert!(a.envios().is_empty());
    assert_eq!((situacao(&a)["text"].clone(), a.salvo()["remote"]["secret"].clone()), (json!("canal não configurado"), json!(guardado)));
    assert!(a.registro().contains("não abriu neste Windows"));
}

/// Um valor em claro (versão antiga) vale, e passa a cifrado na próxima gravação.
#[test]
fn valor_antigo_em_claro_passa_a_cifrado() {
    let mut a = App::novo(json!({ "remote": { "channel": "ntfy", "secret": NTFY } }));
    assert_eq!(a.n.estado()["remote"]["hasSecret"], true);
    a.ui("mute", json!({ "id": 0 })).unwrap();
    assert!(a.salvo()["remote"]["secret"].as_str().unwrap().starts_with("enc:"));
    a.sem_valor("remote-test").unwrap();
    assert_eq!(a.envios().len(), 1);
}

/// L2 da pré-revisão de 26/12: sem o cofre, o valor antigo continua em claro no arquivo. A pessoa precisa poder saber.
#[test]
fn valor_antigo_que_nao_pode_ser_cifrado_deixa_aviso_sem_o_valor() {
    let mut a = App::novo(json!({ "remote": { "channel": "ntfy", "secret": NTFY } }));
    let avisos = |a: &mut App| a.registro().matches("continua sem cifra no arquivo").count();
    assert_eq!(avisos(&mut a), 0, "com o cofre bom não há o que avisar");
    // O arquivo ainda tem o valor em claro: a abertura não grava nada.
    a.mundo.cofre.store(false, Ordering::SeqCst);
    a.n = App::abrir(&a.pasta, &a.mundo);
    a.ui("mute", json!({ "id": 0 })).unwrap();
    assert_eq!(a.salvo()["remote"]["secret"], NTFY, "nada se perde");
    assert_eq!(avisos(&mut a), 1);
    assert!(!a.registro().contains("SEGREDO"));
    a.sem_valor("remote-test").unwrap();
    assert_eq!(a.envios().len(), 1, "e os avisos continuam saindo");
    // O cofre voltou: a abertura seguinte cifra.
    a.mundo.cofre.store(true, Ordering::SeqCst);
    a.reabrir();
    a.ui("mute", json!({ "id": 0 })).unwrap();
    assert!(a.salvo()["remote"]["secret"].as_str().unwrap().starts_with("enc:"));
    assert_eq!(avisos(&mut a), 1);
}

#[test]
fn sem_cofre_ou_sem_disco_nada_e_guardado() {
    let mut a = com_canal("ntfy", NTFY);
    let antes = a.salvo();
    a.mundo.cofre.store(false, Ordering::SeqCst);
    let e = a.ui("remote-options", json!({ "secret": "https://ntfy.invalid/outro" })).unwrap_err();
    assert!(e.starts_with("O Windows não conseguiu cifrar"), "{e}");
    assert_eq!(a.salvo(), antes);
    a.mundo.cofre.store(true, Ordering::SeqCst);
    // O que não abre de volta igual, ou não caberia na próxima abertura, também não é guardado.
    a.mundo.mente.store(true, Ordering::SeqCst);
    assert!(a.ui("remote-options", json!({ "secret": "https://ntfy.invalid/outro" })).unwrap_err().starts_with("O Windows não conseguiu cifrar"));
    a.mundo.mente.store(false, Ordering::SeqCst);
    let longo = format!("https://{}invalid/outro", "a.".repeat(1_600));
    assert!(a.ui("remote-options", json!({ "secret": longo })).unwrap_err().starts_with("O Windows não conseguiu cifrar"));
    assert_eq!(a.salvo(), antes);
    a.quebrar_disco();
    assert!(a.ui("remote-options", json!({ "secret": "https://ntfy.invalid/outro" })).unwrap_err().starts_with("Não foi possível salvar"));
    a.sem_valor("remote-test").unwrap();
    assert!(a.envios()[0].pedido.body.as_ref().unwrap().contains("SEGREDO-ntfy"), "continua o de antes");
}

#[test]
fn trocar_de_destino_joga_fora_o_que_estava_na_fila() {
    let mut a = com_canal("ntfy", NTFY);
    a.shiny(0, "Raro1");
    a.shiny(0, "Raro2");
    let saindo = a.envios();
    a.ui("remote-options", json!({ "secret": "https://ntfy.invalid/novo" })).unwrap();
    assert_eq!(a.cancelados(), [saindo[0].ficha]);
    a.n.envio_respondido(saindo[0].ficha, RespostaLeitura::Abortado);
    assert!(a.entregar().is_empty(), "nada do destino antigo sai no novo");
    a.shiny(0, "Raro3");
    let corpos = a.entregar();
    assert_eq!((corpos.len(), &corpos[0]["topic"]), (1, &json!("novo")));
    // Trocar de canal apaga o link e o chat do anterior.
    a.ui("remote-options", json!({ "channel": "telegram" })).unwrap();
    let r = a.n.estado()["remote"].clone();
    assert_eq!((&r["channel"], &r["hasSecret"], &r["chat"], &a.salvo()["remote"]["secret"]), (&json!("telegram"), &json!(false), &json!(""), &json!("")));
}

#[test]
fn opcoes_revogadas_saem_da_fila() {
    for (nome, valor) in [("account-alerts", json!({ "id": 0, "remote": false })), ("remote-options", json!({ "types": { "shiny": false } })), ("quiet-options", json!({ "privacy": true }))] {
        let mut a = com_canal("ntfy", NTFY);
        a.shiny(0, "Raro1");
        a.shiny(0, "Raro2");
        let saindo = a.envios();
        a.ui(nome, valor.clone()).unwrap();
        // Conta e tipo só mexem na fila. O que já está saindo só é derrubado pela privacidade ou pelo destino.
        assert_eq!(a.cancelados(), if nome == "quiet-options" { vec![saindo[0].ficha] } else { vec![] }, "{nome}");
        // Religar em seguida não ressuscita o que saiu.
        let volta = match nome { "account-alerts" => json!({ "id": 0, "remote": true }), "remote-options" => json!({ "types": { "shiny": true } }), _ => json!({ "privacy": false }) };
        a.ui(nome, volta).unwrap();
        a.n.envio_respondido(saindo[0].ficha, ACEITO);
        assert!(a.entregar().is_empty(), "{nome}");
    }
}

#[test]
fn celular_segue_as_opcoes_dele_e_nao_as_do_windows() {
    let mut a = com_canal("ntfy", NTFY);
    let tentar = |a: &mut App| {
        a.shiny(0, "Raro");
        a.entregar().len()
    };
    a.ui("health-options", json!({ "alerts": false, "autoRecover": false })).unwrap();
    a.ui("account-alerts", json!({ "id": 0, "windows": false })).unwrap();
    assert_eq!((tentar(&mut a), a.avisos().len()), (1, 0), "funciona com os avisos do Windows desligados");
    a.ui("account-alerts", json!({ "id": 0, "remote": false })).unwrap();
    assert_eq!(tentar(&mut a), 0);
    a.ui("account-alerts", json!({ "id": 0, "remote": true })).unwrap();
    // Em silêncio (são 15:13): só shiny e lendário passam.
    a.ui("quiet-options", json!({ "enabled": true, "start": "15:00", "end": "16:00" })).unwrap();
    assert_eq!(tentar(&mut a), 1);
    a.ler(0, Some(pagina(json!({ "taken": true }))));
    assert!(a.entregar().is_empty());
    assert_eq!(a.atividade()[0], ("quedas".to_string(), json!(0), true));
    // Privado: sem nome, conta nem espécie.
    a.ui("quiet-options", json!({ "enabled": false, "privacy": true })).unwrap();
    a.shiny(0, "Raro");
    assert_eq!(a.entregar(), [json!({ "topic": "SEGREDO-ntfy", "title": "PokeIdle Multi", "message": "Aviso de uma conta" })]);
}

#[test]
fn testar_responde_quando_o_servico_responde() {
    let mut a = com_canal("telegram", TELEGRAM);
    a.ui("quiet-options", json!({ "enabled": true, "start": "00:00", "end": "23:59", "privacy": true })).unwrap();
    a.sem_valor("remote-test").unwrap();
    let espera = a.n.tomar_espera().unwrap();
    let d = a.envios();
    assert!(d[0].pedido.body.as_ref().unwrap().contains("Teste: os avisos do app vão chegar aqui."));
    a.passar(9_000);
    assert!(a.respostas().is_empty());
    a.n.envio_respondido(d[0].ficha, RespostaLeitura::Http { status: 401, corpo: Vec::new() });
    let r = a.respostas();
    assert_eq!((r[0].0, &r[0].1.as_ref().unwrap()["remote"]["status"]["text"]), (espera, &json!("o Telegram recusou (401)")));
}

#[test]
fn descobrir_o_chat_guarda_e_manda_um_teste() {
    let achou = |id: Value| RespostaLeitura::Http { status: 200, corpo: json!({ "result": [{ "message": { "chat": { "id": id } } }] }).to_string().into_bytes() };
    let mut a = com_canal("telegram", TELEGRAM);
    a.ui("remote-options", json!({ "chat": "" })).unwrap();
    let buscar = |a: &mut App| {
        a.cancelados();
        a.sem_valor("remote-discover").unwrap();
        let espera = a.n.tomar_espera().unwrap();
        let d = a.envios();
        assert!(d.len() == 1 && d[0].pedido.method == "GET" && d[0].pedido.url.ends_with("/getUpdates?limit=100&timeout=0"));
        (espera, d[0].ficha)
    };
    for (r, texto) in [
        (RespostaLeitura::Abortado, "não respondeu em 10 s"), (RespostaLeitura::SemConexao, "Sem conexão"), (RespostaLeitura::Http { status: 401, corpo: Vec::new() }, "recusou o token"),
        (RespostaLeitura::Http { status: 200, corpo: b"<html>".to_vec() }, "ilegível"), (RespostaLeitura::Http { status: 200, corpo: b"{\"result\":[]}".to_vec() }, "mande um \"oi\""), (achou(json!("x y")), "não reconhece"),
    ] {
        let (espera, ficha) = buscar(&mut a);
        a.n.envio_respondido(ficha, r);
        let resposta = a.respostas();
        assert!(resposta.len() == 1 && resposta[0].0 == espera && resposta[0].1.as_ref().unwrap_err().contains(texto), "{resposta:?}");
        assert!(a.envios().is_empty() && a.salvo()["remote"]["chat"] == "");
    }
    let (espera, ficha) = buscar(&mut a);
    a.n.envio_respondido(ficha, achou(json!(-100777)));
    assert!(a.respostas().is_empty(), "a tela espera o teste");
    let teste = a.envios();
    assert!(teste[0].pedido.body.as_ref().unwrap().contains("\"-100777\""));
    a.n.envio_respondido(teste[0].ficha, ACEITO);
    let r = a.respostas();
    assert_eq!((r[0].0, &r[0].1.as_ref().unwrap()["remote"]["chat"], &a.salvo()["remote"]["chat"]), (espera, &json!("-100777"), &json!("-100777")));
    // Trocou o token no meio da busca: o chat achado era do robô antigo.
    let (_, ficha) = buscar(&mut a);
    a.ui("remote-options", json!({ "secret": "999999:OUTRO_telegram_falso_0002" })).unwrap();
    assert_eq!(a.cancelados(), [ficha]);
    a.n.envio_respondido(ficha, achou(json!(555)));
    assert!(a.respostas()[0].1.is_err() && a.salvo()["remote"]["chat"] == "-100777");
    // Sem token do Telegram, nem começa.
    let mut b = com_canal("ntfy", NTFY);
    assert!(b.sem_valor("remote-discover").is_err() && b.n.tomar_espera().is_none() && b.envios().is_empty());
}

#[test]
fn valores_ruins_nao_mudam_nada() {
    let mut a = com_canal("ntfy", NTFY);
    let antes = (a.n.estado(), a.salvo());
    for v in [json!(null), json!([]), json!("x"), json!({ "channel": "sms" }), json!({ "channel": 1 }), json!({ "secret": "http://ntfy.sh/x" }), json!({ "secret": "https://ntfy.sh/a/b" }), json!({ "secret": DISCORD }), json!({ "secret": 5 }),
        json!({ "chat": "a b" }), json!({ "types": [] }), json!({ "types": { "x": true } }), json!({ "types": { "shiny": 1 } }), json!({ "types": { "shiny": false, "x": true } })] {
        assert!(a.ui("remote-options", v.clone()).is_err(), "{v}");
    }
    assert!(a.ui("remote-test", json!(1)).is_err() && a.ui("remote-discover", json!(1)).is_err());
    assert_eq!((a.n.estado(), a.salvo()), antes);
}

/// Leitura com XP em dois momentos: o dia de hoje passa a ter o que resumir.
fn com_historico(a: &mut App) {
    for (min, xp) in [(1, 100), (2, 350)] {
        a.ler(0, Some(pagina(json!({ "session": { "ms": min * 60_000, "xpTreinador": xp, "gold": 5, "abates": 1 } }))));
        a.mundo.relogio.fetch_add(20_000, Ordering::SeqCst);
    }
}

#[test]
fn resumo_de_teste_responde_so_no_fim() {
    let mut a = com_canal("ntfy", NTFY);
    com_historico(&mut a);
    a.sem_valor("period-test").unwrap();
    let espera = a.n.tomar_espera().unwrap();
    let d = a.envios();
    let corpo = d[0].pedido.body.clone().unwrap();
    assert!(d.len() == 1 && corpo.contains("Resumo no celular") && corpo.contains("XP: 250"), "{corpo}");
    assert!(a.respostas().is_empty());
    // Outro clique enquanto este não termina: responde na hora e não manda dois.
    a.sem_valor("period-test").unwrap();
    let outro = a.n.tomar_espera().unwrap();
    assert!(a.envios().is_empty() && a.respostas()[0].0 == outro);
    a.n.envio_respondido(d[0].ficha, RespostaLeitura::Http { status: 500, corpo: Vec::new() });
    let r = a.respostas();
    assert_eq!((r[0].0, &r[0].1.as_ref().unwrap()["remote"]["status"]["text"]), (espera, &json!("o ntfy recusou (500)")));
    assert!(a.ui("period-test", json!(1)).is_err() && a.ui("period-options", json!({ "daily": true })).is_err());
    // Sem canal, a tela não fica esperando.
    a.ui("remote-options", json!({ "channel": "off" })).unwrap();
    a.sem_valor("period-test").unwrap();
    assert!(a.n.tomar_espera().is_some() && a.respostas().len() == 1 && a.envios().is_empty());
}

#[test]
fn resumo_do_dia_e_reservado_no_disco_antes_de_sair() {
    let mut a = com_canal("ntfy", NTFY);
    a.ui("period-options", json!({ "daily": true, "weekly": false, "hour": 18 })).unwrap();
    assert_eq!(a.n.estado()["periodSummary"], json!({ "daily": true, "weekly": false, "hour": 18 }));
    com_historico(&mut a);
    a.passar(20_000);
    let arquivo = a.pasta.join("period-stats.json");
    a.mundo.relogio.fetch_add(27 * 3_600_000, Ordering::SeqCst); // Amanhã, depois das 18h: hoje já é um dia completo.
    // Sem disco não há reserva, e sem reserva nada sai: um resumo repetido a cada 20 s seria pior.
    let conteudo = std::fs::read(&arquivo).unwrap();
    std::fs::remove_file(&arquivo).unwrap();
    std::fs::create_dir(&arquivo).unwrap();
    std::fs::write(arquivo.join("x"), "").unwrap();
    a.passar(90_000);
    let resumos = |a: &mut App| a.envios().into_iter().filter(|d| d.pedido.body.as_ref().unwrap().contains("Resumo no celular")).count();
    assert_eq!((resumos(&mut a), a.registro().matches("O resumo no celular não saiu").count()), (0, 1));
    std::fs::remove_dir_all(&arquivo).unwrap();
    std::fs::write(&arquivo, conteudo).unwrap();
    a.passar(40_000);
    assert_eq!(resumos(&mut a), 1);
    a.passar(120_000);
    a.reabrir();
    a.passar(60_000);
    assert_eq!(resumos(&mut a), 0, "um por dia, mesmo depois de reabrir");
}

/// Reiniciar com um resumo no ar não manda outro na hora: a tentativa já estava gravada.
#[test]
fn resumo_do_estoque_nao_se_repete_ao_reabrir() {
    let mut a = com_canal("ntfy", NTFY);
    a.ui("remote-options", json!({ "types": { "estoqueResumo": true, "shiny": false } })).unwrap();
    let ler = |a: &mut App, qtd: u64| {
        a.quadro(0, json!({ "t": "welcome", "estado": { "nick": "Ana", "items": { "10": qtd }, "automation": { "potionIds": [10], "autoPotion": true } } }));
        a.ler(0, Some(pagina(json!({}))));
        a.envios()
    };
    let saiu = ler(&mut a, 900);
    assert!(saiu.len() == 1 && saiu[0].pedido.body.as_ref().unwrap().contains("Conta 1: Estoque — "));
    assert_eq!((&a.salvo()["estoqueResumoTentativaEm"][0], &a.salvo()["estoqueResumoAt"][0]), (&json!(apoio::INICIO), &json!(0)));
    assert!(a.avisos().is_empty(), "só celular e Atividade");
    a.reabrir();
    a.conectar(0, json!({ "nick": "Ana" }));
    assert!(ler(&mut a, 890).is_empty());
    a.mundo.relogio.fetch_add(10 * 60_000, Ordering::SeqCst);
    let saiu = ler(&mut a, 880);
    assert_eq!(saiu.len(), 1, "sem resposta, tenta de novo depois de 10 min");
    a.n.envio_respondido(saiu[0].ficha, ACEITO);
    assert_eq!((&a.salvo()["estoqueResumoTentativaEm"][0], &a.salvo()["estoqueResumoAt"][0]), (&json!(0), &json!(apoio::INICIO + 600_000)));
}
