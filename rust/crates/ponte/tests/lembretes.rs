//! Lembretes por conta da Torre e do Passe: só notificação, no horário e com a condição do app atual, uma vez por dia.
//! Relógio falso; nada aqui fala com o jogo nem com o Windows.
mod apoio;
use apoio::{pagina, App};
use serde_json::{json, Value};
use std::sync::atomic::Ordering;

/// 24/12/2025, 15:13:20 em Brasília. Às 16:00 faltam 2 800 000 ms; às 21:00, 20 800 000 ms.
const ATE_AS_16H: u64 = 2_800_000;
const ATE_AS_21H: u64 = 20_800_000;

fn aviso(titulo: &str, texto: &str, conta: Option<usize>) -> (String, String, Option<usize>) {
    (titulo.into(), texto.into(), conta)
}

fn dias(prefs: &mut Value, remind: [bool; 4], hora: [i64; 4]) {
    prefs["torreDia"] = json!({ "done": ["", "", "", ""], "remind": remind, "remindHour": hora });
}

#[test]
fn lembrete_da_torre_sai_no_horario_uma_vez_e_le_a_torre_confirmada() {
    let mut prefs = json!({ "enabled": [true, false, false, false], "names": ["Ana", "Bia", "Caio", "Davi"] });
    dias(&mut prefs, [true, true, true, true], [16, 16, 16, 16]);
    let mut a = App::novo(prefs);
    a.conectar(0, json!({ "nick": "Ana" })); // viu o jogo, mas não a Torre
    a.passar(ATE_AS_16H - 10_000);
    assert!(a.avisos().is_empty(), "antes das 16h não avisa");
    a.passar(15_000); // 16:00:05, já com o lote de 4 s
    assert_eq!(a.avisos(), [aviso("Ana", "🗼 O app não viu a Torre de hoje ser feita (renova às 18:00): Ana", Some(0))]);
    a.passar(120_000);
    assert!(a.avisos().is_empty(), "uma vez por dia");
    assert!(a.recargas().is_empty(), "só notificação, sem tocar no jogo");

    // Conta que passou pela Torre hoje (campo confirmado, nesta conexão): não avisa e o dia fica guardado.
    let mut prefs = json!({ "enabled": [true, false, false, false], "names": ["Ana", "Bia", "Caio", "Davi"] });
    dias(&mut prefs, [true, true, true, true], [16, 16, 16, 16]);
    let mut feita = App::novo(prefs);
    feita.conectar(0, json!({ "nick": "Ana", "torre": { "andar": 1, "alvo": 10 } }));
    feita.passar(ATE_AS_16H + 30_000);
    assert!(feita.avisos().is_empty(), "Torre vista hoje não gera lembrete");
    let e = feita.n.estado();
    assert_eq!(e["accounts"][0]["daily"]["torre"], "feita");
    assert_eq!(feita.n.config()["torreAuto"]["done"][0], "2025-12-23", "dia da Torre (renova às 18h)");

    // Mesa conta desligada ou com o lembrete desligado não avisa.
    let mut prefs = json!({ "enabled": [false, false, false, false], "names": ["Ana", "Bia", "Caio", "Davi"] });
    dias(&mut prefs, [true, true, true, true], [16, 16, 16, 16]);
    let mut desligada = App::novo(prefs);
    desligada.passar(ATE_AS_16H + 30_000);
    assert!(desligada.avisos().is_empty());

    let mut prefs = json!({ "enabled": [true, false, false, false], "names": ["Ana", "Bia", "Caio", "Davi"] });
    dias(&mut prefs, [false, true, true, true], [16, 16, 16, 16]);
    let mut calada = App::novo(prefs);
    calada.conectar(0, json!({ "nick": "Ana" }));
    calada.passar(ATE_AS_16H + 30_000);
    assert!(calada.avisos().is_empty());

    // Lembretes do Windows desligados: não sai notificação (a Atividade continua registrando).
    let mut prefs = json!({ "enabled": [true, false, false, false], "names": ["Ana", "Bia", "Caio", "Davi"], "notify": { "reminders": false } });
    dias(&mut prefs, [true, true, true, true], [16, 16, 16, 16]);
    let mut sem_aviso = App::novo(prefs);
    sem_aviso.conectar(0, json!({ "nick": "Ana" }));
    sem_aviso.passar(ATE_AS_16H + 30_000);
    assert!(sem_aviso.avisos().is_empty());
    assert!(sem_aviso.atividade().iter().any(|(t, _, _)| t == "reminders"));
}

#[test]
fn lembrete_da_torre_respeita_o_horario_escolhido_e_so_conta_torre_viva() {
    // Horário escolhido: 17h. Às 16h05 não avisa; às 17h avisa.
    let mut prefs = json!({ "enabled": [true, false, false, false], "names": ["Ana", "Bia", "Caio", "Davi"] });
    dias(&mut prefs, [true, true, true, true], [17, 17, 17, 17]);
    let mut a = App::novo(prefs);
    a.conectar(0, json!({ "nick": "Ana" }));
    a.passar(ATE_AS_16H + 300_000);
    assert!(a.avisos().is_empty(), "às 16h05 ainda não é a hora escolhida");
    a.passar(3_600_000);
    assert_eq!(a.avisos(), [aviso("Ana", "🗼 O app não viu a Torre de hoje ser feita (renova às 18:00): Ana", Some(0))]);

    // Torre num quadro sem boas-vindas válidas não confirma o dia nem cala o lembrete.
    let mut prefs = json!({ "enabled": [true, false, false, false], "names": ["Ana", "Bia", "Caio", "Davi"] });
    dias(&mut prefs, [true, true, true, true], [16, 16, 16, 16]);
    let mut sem_boas_vindas = App::novo(prefs);
    sem_boas_vindas.rede(0, "webSocketCreated", json!({ "requestId": "a", "url": "wss://pokeidle.io/ws" }));
    sem_boas_vindas.quadro(0, json!({ "t": "estado", "estado": { "torre": { "andar": 3, "alvo": 10 } } }));
    assert_eq!(sem_boas_vindas.n.estado()["accounts"][0]["daily"]["torre"], "desconhecida");
    assert_eq!(sem_boas_vindas.n.config()["torreAuto"]["done"][0], "");
    sem_boas_vindas.passar(ATE_AS_16H + 30_000);
    assert_eq!(sem_boas_vindas.avisos(), [aviso("Ana", "🗼 O app não viu a Torre de hoje ser feita (renova às 18:00): Ana", Some(0))]);

    // A Torre confirmada vale como "andamento" só na janela de leitura; depois vira "feita" (o dia já está guardado).
    let mut prefs = json!({ "enabled": [true, false, false, false], "names": ["Ana", "Bia", "Caio", "Davi"] });
    dias(&mut prefs, [true, true, true, true], [16, 16, 16, 16]);
    let mut fresca = App::novo(prefs);
    fresca.conectar(0, json!({ "nick": "Ana", "torre": { "andar": 2, "alvo": 10 } }));
    assert_eq!(fresca.n.estado()["accounts"][0]["daily"]["torre"], "andamento");
    fresca.passar(61_000);
    assert_eq!(fresca.n.estado()["accounts"][0]["daily"]["torre"], "feita");
    fresca.passar(ATE_AS_16H);
    assert!(fresca.avisos().is_empty(), "Torre já vista hoje não gera lembrete");
}

#[test]
fn lembrete_do_passe_sai_as_21h_uma_vez_e_le_o_selo_do_botao() {
    let mut prefs = json!({ "enabled": [true, true, false, false], "names": ["Ana", "Bia", "Caio", "Davi"], "passeRemind": [true, true, true, true] });
    dias(&mut prefs, [false, false, false, false], [16, 16, 16, 16]);
    let mut a = App::novo(prefs);
    // 20:58 em Brasília, antes da hora do lembrete.
    a.mundo.relogio.fetch_add(ATE_AS_21H - 120_000, Ordering::SeqCst);
    a.ler(0, Some(pagina(json!({ "passe": "pronto" }))));
    a.ler(1, Some(pagina(json!({ "passe": "nada" }))));
    let e = a.n.estado();
    assert_eq!((&e["accounts"][0]["daily"]["passe"], &e["accounts"][0]["passe"]), (&json!("pendente"), &json!("pronto")));
    assert_eq!((&e["accounts"][1]["daily"]["passe"], &e["accounts"][1]["passe"]), (&json!("feito"), &json!("nada")));
    // A batida perto das 21h também acerta o aviso das 18h (que já venceu): limpa ele.
    a.passar(1_000);
    let antes = a.avisos();
    assert!(antes.iter().any(|(_, t, _)| t.contains("18h:")), "{antes:?}");
    a.passar(130_000); // passa das 21h, com o lote de 4 s
    let saida = a.avisos();
    assert_eq!(saida, [aviso("Ana", "🎟 Passe de hoje ainda não pego (o dia vira à meia-noite e a trilha volta ao Dia 1): Ana", Some(0))]);
    a.passar(300_000);
    assert!(a.avisos().is_empty(), "uma vez por dia");
    assert!(a.recargas().is_empty(), "só notificação, sem tocar no jogo");

    // Selo "fora" (fora do jogo) aparece na tela como fora, e não dispara lembrete.
    a.ler(0, Some(pagina(json!({ "passe": "fora" }))));
    assert_eq!(a.n.estado()["accounts"][0]["daily"]["passe"], "fora");
}

#[test]
fn lembrete_do_passe_respeita_a_opcao_por_conta_e_so_das_contas_abertas() {
    let prefs = json!({ "enabled": [true, true, false, false], "names": ["Ana", "Bia", "Caio", "Davi"], "passeRemind": [false, true, true, true],
        "torreDia": { "remind": [false, false, false, false] } });
    let mut a = App::novo(prefs);
    a.mundo.relogio.fetch_add(ATE_AS_21H - 120_000, Ordering::SeqCst);
    a.ler(0, Some(pagina(json!({ "passe": "pronto" }))));
    a.ler(1, Some(pagina(json!({ "passe": "pronto" }))));
    a.passar(1_000);
    a.avisos(); // limpa o aviso das 18h
    a.passar(130_000);
    // Só Bia (conta 1, passeRemind true) avisa; Ana está com a opção desligada.
    assert_eq!(a.avisos(), [aviso("Bia", "🎟 Passe de hoje ainda não pego (o dia vira à meia-noite e a trilha volta ao Dia 1): Bia", Some(1))]);

    // Conta aberta sem leitura do Passe: espera saber de todas antes de decidir (não avisa nem marca o dia).
    let prefs = json!({ "enabled": [true, true, false, false], "names": ["Ana", "Bia", "Caio", "Davi"], "passeRemind": [true, true, true, true],
        "torreDia": { "remind": [false, false, false, false] } });
    let mut sem_leitura = App::novo(prefs);
    sem_leitura.mundo.relogio.fetch_add(ATE_AS_21H - 120_000, Ordering::SeqCst);
    sem_leitura.ler(0, Some(pagina(json!({ "passe": "pronto" }))));
    // A conta 1 continua com o selo desconhecido.
    sem_leitura.passar(1_000);
    sem_leitura.avisos();
    sem_leitura.passar(130_000);
    assert!(sem_leitura.avisos().is_empty(), "espera saber de todas as contas abertas");
    // Quando a leitura dela chega, o lembrete sai (a conta 1 não tem prêmio).
    sem_leitura.ler(1, Some(pagina(json!({ "passe": "nada" }))));
    sem_leitura.passar(10_000);
    assert_eq!(sem_leitura.avisos(), [aviso("Ana", "🎟 Passe de hoje ainda não pego (o dia vira à meia-noite e a trilha volta ao Dia 1): Ana", Some(0))]);
}

#[test]
fn estado_das_diarias_le_o_selo_e_a_torre_de_hoje() {
    let mut prefs = json!({ "enabled": [true, false, false, false], "names": ["Ana", "Bia", "Caio", "Davi"] });
    dias(&mut prefs, [false, false, false, false], [16, 16, 16, 16]);
    let mut a = App::novo(prefs);
    assert_eq!(a.n.estado()["accounts"][0]["daily"]["passe"], "desconhecido");
    assert_eq!(a.n.estado()["accounts"][0]["daily"]["torre"], "desconhecida");

    a.ler(0, Some(pagina(json!({ "passe": "fora" }))));
    assert_eq!(a.n.estado()["accounts"][0]["daily"]["passe"], "fora");
    a.ler(0, Some(pagina(json!({ "passe": "pronto" }))));
    assert_eq!(a.n.estado()["accounts"][0]["daily"]["passe"], "pendente");
    a.ler(0, Some(pagina(json!({ "passe": "nada" }))));
    assert_eq!(a.n.estado()["accounts"][0]["daily"]["passe"], "feito");

    a.conectar(0, json!({ "nick": "Ana", "torre": { "andar": 2, "alvo": 10 } }));
    assert_eq!(a.n.estado()["accounts"][0]["daily"]["torre"], "andamento");
    a.passar(1_000);
    a.passar(60_000);
    assert_eq!(a.n.estado()["accounts"][0]["daily"]["torre"], "feita");
    // Nem tudo é lembrete nem comando ao jogo: o estado também não pede recarga.
    assert!(a.recargas().is_empty());
}
