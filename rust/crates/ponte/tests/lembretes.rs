//! Lembretes por conta da Torre e do Passe: só notificação, no horário e com a condição do app atual, uma vez por dia.
//! Relógio falso; nada aqui fala com o jogo nem com o Windows.
mod apoio;
use apoio::{pagina, App};
use ponte::nucleo::Efeito;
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

/// Responde as consultas periódicas que já saíram (sem abrir painel), com a ficha real e o selo do momento.
fn responder(a: &mut App, selo: &dyn Fn(usize, u64) -> Value) {
    let fichas = a.tirar(|e| if let Efeito::Consultar { conta, ficha } = e { Some((*conta, *ficha)) } else { None });
    let agora = a.mundo.relogio.load(Ordering::SeqCst);
    for (conta, ficha) in fichas {
        a.n.consulta(conta, ficha, Some(&selo(conta, agora).to_string()));
    }
}

/// Batidas de 1 s, respondendo cada consulta periódica assim que ela sai.
fn rodar(a: &mut App, ms: u64, selo: &dyn Fn(usize, u64) -> Value) {
    for _ in 0..ms / 1_000 {
        a.passar(1_000);
        responder(a, selo);
    }
}

/// Só os lembretes do Passe (o aviso geral das 18h e os da Torre ficam de fora).
fn do_passe(a: &mut App) -> Vec<(String, String, Option<usize>)> {
    a.avisos().into_iter().filter(|(_, t, _)| t.starts_with("🎟")).collect()
}

fn da_torre(a: &mut App) -> Vec<(String, String, Option<usize>)> {
    a.avisos().into_iter().filter(|(_, t, _)| t.starts_with("🗼")).collect()
}

fn selo(s: &str) -> Value {
    if s == "fora" { json!({ "inGame": false }) } else { pagina(json!({ "passe": s })) }
}

/// Instante do relógio falso às 21:00:00 de Brasília em 24/12/2025.
const AS_21H: u64 = apoio::INICIO + ATE_AS_21H;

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
    // Consultas periódicas respondidas com o mesmo selo, passando das 21h (com o lote de 4 s).
    let selos = |i: usize, _| selo(if i == 0 { "pronto" } else { "nada" });
    rodar(&mut a, 130_000, &selos);
    let saida = a.avisos();
    assert_eq!(saida, [aviso("Ana", "🎟 Passe de hoje ainda não pego (o dia vira à meia-noite e a trilha volta ao Dia 1): Ana", Some(0))]);
    rodar(&mut a, 300_000, &selos);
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
    a.passar(1_000);
    a.avisos(); // limpa o aviso das 18h
    rodar(&mut a, 130_000, &|_, _| selo("pronto"));
    // Só Bia (conta 1, passeRemind true) avisa; Ana está com a opção desligada.
    assert_eq!(a.avisos(), [aviso("Bia", "🎟 Passe de hoje ainda não pego (o dia vira à meia-noite e a trilha volta ao Dia 1): Bia", Some(1))]);

    // Conta aberta sem leitura do Passe: espera saber de todas antes de decidir (não avisa nem marca o dia).
    let prefs = json!({ "enabled": [true, true, false, false], "names": ["Ana", "Bia", "Caio", "Davi"], "passeRemind": [true, true, true, true],
        "torreDia": { "remind": [false, false, false, false] } });
    let mut sem_leitura = App::novo(prefs);
    sem_leitura.mundo.relogio.fetch_add(ATE_AS_21H - 120_000, Ordering::SeqCst);
    sem_leitura.passar(1_000);
    sem_leitura.avisos();
    // A conta 1 responde sem o selo (página que não o mostra): continua desconhecida.
    rodar(&mut sem_leitura, 130_000, &|i, _| if i == 0 { selo("pronto") } else { pagina(json!({})) });
    assert!(sem_leitura.avisos().is_empty(), "espera saber de todas as contas abertas");
    // Quando a leitura dela chega, o lembrete sai (a conta 1 não tem prêmio).
    rodar(&mut sem_leitura, 30_000, &|i, _| selo(if i == 0 { "pronto" } else { "nada" }));
    assert_eq!(sem_leitura.avisos(), [aviso("Ana", "🎟 Passe de hoje ainda não pego (o dia vira à meia-noite e a trilha volta ao Dia 1): Ana", Some(0))]);
}

/// Reprodução da 2ª revisão (Omega, 28/12): uma conta aberta, Torre desligada, boas-vindas, batidas de 1 s desde 20:59:20 de
/// Brasília por 90 s, cada consulta periódica respondida com a ficha real. O selo muda às 21:00; `fechar` derruba a conexão
/// às 20:59:55. Devolve quantos lembretes do Passe saíram. O app atual (`createPasse`) dá 0, 0, 1, 1 e 1.
fn passe_na_virada(antes: &'static str, depois: &'static str, fechar: bool) -> usize {
    let mut prefs = json!({ "enabled": [true, false, false, false], "names": ["Ana", "Bia", "Caio", "Davi"] });
    dias(&mut prefs, [false, false, false, false], [16, 16, 16, 16]);
    let mut a = App::novo(prefs);
    a.mundo.relogio.fetch_add(ATE_AS_21H - 40_000, Ordering::SeqCst);
    a.conectar(0, json!({ "nick": "Ana" }));
    let selos = move |_: usize, t: u64| selo(if t < AS_21H { antes } else { depois });
    rodar(&mut a, 35_000, &selos);
    if fechar {
        a.rede(0, "webSocketClosed", json!({ "requestId": "a" }));
    }
    rodar(&mut a, 55_000, &selos);
    do_passe(&mut a).len()
}

#[test]
fn passe_decide_com_o_selo_lido_depois_das_21h() {
    // Saiu antes das 21h; pegou o prêmio; o selo apareceu na hora; entrou na hora; continuou pronto.
    let vistos = [
        passe_na_virada("pronto", "fora", true),
        passe_na_virada("pronto", "nada", false),
        passe_na_virada("nada", "pronto", false),
        passe_na_virada("fora", "pronto", false),
        passe_na_virada("pronto", "pronto", false),
    ];
    assert_eq!(vistos, [0, 0, 1, 1, 1], "igual ao createPasse do app atual");
}

#[test]
fn passe_nao_decide_com_selo_de_pagina_que_saiu() {
    // Selo "pronto" lido às 21:00:01; a página recomeça e a nova ainda não respondeu: espera a nova.
    let mut prefs = json!({ "enabled": [true, true, false, false], "names": ["Ana", "Bia", "Caio", "Davi"] });
    dias(&mut prefs, [false, false, false, false], [16, 16, 16, 16]);
    let mut a = App::novo(prefs);
    a.mundo.relogio.fetch_add(ATE_AS_21H - 40_000, Ordering::SeqCst);
    // Bia ainda não respondeu às 21:00:01: a decisão fica para a próxima rodada.
    rodar(&mut a, 41_000, &|i, _| if i == 0 { selo("pronto") } else { pagina(json!({})) });
    a.n.pagina_comecou(0); // Ana recarregou: o selo de antes é da página que saiu
    // Só Bia responde; a página nova de Ana ainda não.
    let mut de_ana = Vec::new();
    for _ in 0..30 {
        a.passar(1_000);
        let fichas = a.tirar(|e| if let Efeito::Consultar { conta, ficha } = e { Some((*conta, *ficha)) } else { None });
        for (conta, ficha) in fichas {
            if conta == 0 {
                de_ana.push(ficha);
            } else {
                a.n.consulta(conta, ficha, Some(&selo("nada").to_string()));
            }
        }
    }
    assert!(!de_ana.is_empty());
    assert!(do_passe(&mut a).is_empty(), "o selo da página anterior não vale");
    // A página nova responde: agora decide.
    for ficha in de_ana {
        a.n.consulta(0, ficha, Some(&selo("pronto").to_string()));
    }
    rodar(&mut a, 10_000, &|i, _| selo(if i == 0 { "pronto" } else { "nada" }));
    assert_eq!(do_passe(&mut a).len(), 1);
}

#[test]
fn torre_nao_repete_o_lembrete_ao_reabrir_no_mesmo_dia() {
    let mut prefs = json!({ "enabled": [true, false, false, false], "names": ["Ana", "Bia", "Caio", "Davi"] });
    dias(&mut prefs, [true, true, true, true], [16, 16, 16, 16]);
    let mut a = App::novo(prefs);
    a.conectar(0, json!({ "nick": "Ana" }));
    a.passar(ATE_AS_16H + 5_000);
    assert_eq!(da_torre(&mut a).len(), 1);
    let repetidos: Vec<usize> = (0..3)
        .map(|_| {
            a.reabrir();
            a.conectar(0, json!({ "nick": "Ana" }));
            a.passar(30_000);
            da_torre(&mut a).len()
        })
        .collect();
    assert_eq!(repetidos, [0, 0, 0], "cada reabertura no mesmo dia");
    // Só a data, por tipo e por conta: nada do jogo nem nome.
    assert_eq!(a.salvo()["lembretesAvisados"], json!({ "torre": ["2025-12-23", "", "", ""] }));
    // No dia seguinte da Torre volta a lembrar.
    a.mundo.relogio.fetch_add(86_400_000, Ordering::SeqCst);
    a.passar(10_000);
    assert_eq!(da_torre(&mut a).len(), 1, "um por dia, não um para sempre");
}

#[test]
fn passe_nao_repete_o_lembrete_ao_reabrir_no_mesmo_dia() {
    let mut prefs = json!({ "enabled": [true, false, false, false], "names": ["Ana", "Bia", "Caio", "Davi"] });
    dias(&mut prefs, [false, false, false, false], [16, 16, 16, 16]);
    let mut a = App::novo(prefs);
    a.mundo.relogio.fetch_add(ATE_AS_21H - 40_000, Ordering::SeqCst);
    a.conectar(0, json!({ "nick": "Ana" }));
    rodar(&mut a, 90_000, &|_, _| selo("pronto"));
    assert_eq!(do_passe(&mut a).len(), 1);
    let repetidos: Vec<usize> = (0..3)
        .map(|_| {
            a.reabrir();
            a.conectar(0, json!({ "nick": "Ana" }));
            rodar(&mut a, 90_000, &|_, _| selo("pronto"));
            do_passe(&mut a).len()
        })
        .collect();
    assert_eq!(repetidos, [0, 0, 0], "cada reabertura no mesmo dia");
    assert_eq!(a.salvo()["lembretesAvisados"], json!({ "passe": ["2025-12-24", "", "", ""] }));
    // Outro dia, às 21h: lembra de novo.
    a.mundo.relogio.fetch_add(86_400_000, Ordering::SeqCst);
    rodar(&mut a, 60_000, &|_, _| selo("pronto"));
    assert_eq!(do_passe(&mut a).len(), 1);
}

#[test]
fn sem_disco_o_lembrete_sai_e_nao_repete_ate_fechar() {
    let mut prefs = json!({ "enabled": [true, false, false, false], "names": ["Ana", "Bia", "Caio", "Davi"], "lembretesAvisados": "estragado" });
    dias(&mut prefs, [true, true, true, true], [16, 16, 16, 16]);
    let mut a = App::novo(prefs);
    a.conectar(0, json!({ "nick": "Ana" }));
    a.quebrar_disco();
    a.passar(ATE_AS_16H + 5_000);
    assert_eq!(da_torre(&mut a).len(), 1, "valor estranho no arquivo e disco quebrado não calam o lembrete");
    a.passar(120_000);
    assert!(da_torre(&mut a).is_empty(), "a memória segura o dia");
    assert_eq!(a.n.config()["lembretesAvisados"]["torre"][0], "2025-12-23");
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
