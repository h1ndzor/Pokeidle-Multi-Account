//! Com o app travado pela senha, os caminhos que não são um pedido comum das telas: bandeja, segunda abertura, clique em aviso,
//! ocultar jogos, área de transferência, novidades, agenda e perfis. Nenhum mostra conta nem age.
mod apoio;
use apoio::{App, INICIO};
use ponte::catalogo::FUNCIONAM;
use ponte::nucleo::{Efeito, Nucleo};
use ponte::telas::Tela;
use serde_json::{json, Value};
use std::sync::atomic::Ordering;

const SENHA: &str = "SEGREDO1";
const TRAVADO: &str = "Aplicativo bloqueado.";

fn com_senha(preferencias: Value) -> App {
    let mut a = App::novo(preferencias);
    let v = json!({ "current": "", "password": SENHA, "confirmation": SENHA, "minutes": 5 });
    a.ui("password-save", v).unwrap();
    a.colher();
    a.feitos.clear();
    a
}
fn travar(a: &mut App) {
    a.sem_valor("password-now").unwrap();
    a.colher();
    a.feitos.clear();
    assert!(a.n.bloqueio_completo());
}
fn destravar(a: &mut App) {
    a.n.comando(Tela::Bloqueio, "password-unlock", Some(&SENHA.into())).unwrap();
}
/// Os efeitos pendentes, sem a janela responder a nenhum.
fn pendentes(a: &mut App) -> Vec<Efeito> {
    a.n.tomar_efeitos()
}
/// O que poria uma conta, ou algo dela, à vista de quem está na frente do computador.
fn mostra(e: &Efeito) -> bool {
    match e {
        Efeito::Esconder(esconder) => !esconder,
        Efeito::FocarTela(t) => *t != Tela::Bloqueio,
        Efeito::Som { mudo, .. } => !mudo,
        Efeito::FocarConta(_) | Efeito::AbrirRelatorio | Efeito::CopiarTexto { .. } | Efeito::AbrirPasta(_) | Efeito::AbrirNavegador(_) | Efeito::EscolherArquivo { .. } => true,
        Efeito::Notificar(n) => n.conta.is_some(),
        _ => false,
    }
}
fn so_a_senha(a: &App) {
    assert!(a.n.bloqueado());
    let d = a.n.desenho();
    assert!(d.contas.iter().all(Option::is_none));
    assert!(d.telas.iter().all(|(t, area)| area.is_some() == (*t == Tela::Bloqueio)));
    for t in Tela::todas() {
        assert_eq!(a.n.publicacao(t), if t == Tela::Principal { json!({ "locked": true }) } else { Value::Null }, "{t:?}");
    }
    assert_eq!(a.n.titulo("App"), "App");
}

/// O ícone da bandeja, "Abrir janela", a segunda abertura do programa e o clique num aviso usam o mesmo pedido.
#[test]
fn bandeja_e_segunda_abertura_mostram_so_a_senha() {
    let mut a = com_senha(json!({ "setupDone": true, "trayMode": true }));
    travar(&mut a);
    a.n.janela_visivel(false);
    let abre = [Efeito::MostrarJanela, Efeito::FocarTela(Tela::Bloqueio)];
    a.n.pedir_janela();
    assert_eq!(pendentes(&mut a), abre);
    for conta in [None, Some(0), Some(3), Some(9)] {
        a.n.notificacao_clicada(conta);
        assert_eq!(pendentes(&mut a), abre, "{conta:?}");
    }
    a.n.janela_visivel(true);
    so_a_senha(&a);
    // Destravado, o ícone só mostra a janela, e o aviso volta a abrir a conta dele.
    destravar(&mut a);
    a.colher();
    a.n.pedir_janela();
    assert_eq!(pendentes(&mut a), [Efeito::MostrarJanela]);
    a.n.notificacao_clicada(Some(1));
    assert!(pendentes(&mut a).contains(&Efeito::FocarConta(1)));
}

/// A janela não confirmou que escondeu as contas: quem a pede pela bandeja espera. Confirmado, ela aparece uma vez.
#[test]
fn com_o_bloqueio_incompleto_a_janela_espera() {
    let mut a = com_senha(json!({ "setupDone": true }));
    a.sem_valor("password-now").unwrap();
    assert!(!a.n.pode_mostrar(), "ainda sem resposta");
    pendentes(&mut a);
    a.n.escondeu(true, Err("tempo esgotado".into()));
    assert!(a.n.tomar_minimizar() && !a.n.tomar_minimizar(), "sai uma vez, na frente do resto");
    for _ in 0..2 {
        a.n.pedir_janela();
        assert_eq!(pendentes(&mut a), [Efeito::Esconder(true)], "tenta esconder de novo, e não mostra");
        a.n.escondeu(true, Err("tempo esgotado".into()));
    }
    a.n.escondeu(true, Ok(()));
    assert_eq!(pendentes(&mut a), [Efeito::MostrarJanela, Efeito::FocarTela(Tela::Bloqueio)]);
    a.n.escondeu(true, Ok(()));
    assert_eq!(pendentes(&mut a), []);
    // Um pedido esquecido não reaparece no bloqueio seguinte.
    destravar(&mut a);
    a.colher();
    travar(&mut a);
    assert!(a.feitos.is_empty());
}

/// Um pedido que estava a caminho na hora de travar não sai: nem janela com conta, nem cópia, nem pasta, nem relatório.
#[test]
fn o_que_estava_a_caminho_morre_ao_travar() {
    let mut a = com_senha(json!({ "setupDone": true }));
    a.n.notificacao_clicada(Some(2));
    a.sem_valor("log-open-folder").unwrap();
    a.sem_valor("report-toggle").unwrap();
    a.sem_valor("problem-report-copy").unwrap();
    let espera = a.n.tomar_espera().unwrap();
    a.sem_valor("password-now").unwrap();
    let e = pendentes(&mut a);
    assert!(!e.iter().any(mostra), "{e:?}");
    assert!(!e.contains(&Efeito::MostrarJanela), "a janela pedida antes espera as contas sumirem");
    assert!(e.contains(&Efeito::Responder { espera, resposta: Err(TRAVADO.into()) }));
    a.n.escondeu(true, Ok(()));
    assert_eq!(pendentes(&mut a), [Efeito::MostrarJanela, Efeito::FocarTela(Tela::Bloqueio)]);
    so_a_senha(&a);
}

/// Voltar pela bandeja depois do tempo sem mexer, inclusive com o computador dormindo no meio: o app já aparece travado.
#[test]
fn voltar_da_bandeja_depois_do_limite_encontra_a_senha() {
    let mut a = com_senha(json!({ "setupDone": true, "trayMode": true, "hiddenEconomy": true }));
    a.n.janela_visivel(false);
    a.passar(1_000);
    a.mundo.relogio.fetch_add(301_000, Ordering::SeqCst); // Dormiu; o clique no ícone foi o que o acordou.
    a.feitos.clear();
    // Como a fila do app: confere o tempo antes de atender, e só então faz o pedido.
    a.n.conferir_ociosidade();
    a.colher();
    a.n.pedir_janela();
    a.colher();
    let i = |q: &Efeito| a.feitos.iter().position(|e| e == q);
    assert!(i(&Efeito::Esconder(true)).unwrap() < i(&Efeito::MostrarJanela).unwrap(), "{:?}", a.feitos);
    assert!(!a.feitos.iter().any(mostra), "{:?}", a.feitos);
    a.n.janela_visivel(true);
    assert_eq!(a.n.mostrar_jogos(), None);
    so_a_senha(&a);
}

/// Aberto pelo Windows já com senha: a janela nasce escondida, e o ícone que o Windows recusou também não mostra conta.
#[test]
fn abrir_travado_na_bandeja_so_mostra_a_senha() {
    let mut a = com_senha(json!({ "setupDone": true, "trayMode": true, "hiddenEconomy": true, "keepAwake": true }));
    a.n.encerrar();
    a.n = Nucleo::abrir_com_novidades(&a.pasta, "0.1.0", "## 0.1.0\n\n- Novidade\n", Box::new(a.mundo.clone()));
    a.n.janela_visivel(false);
    assert!(!a.n.pode_mostrar(), "antes de confirmar que escondeu");
    let e = pendentes(&mut a);
    assert!(e.contains(&Efeito::Bandeja(true)) && !e.contains(&Efeito::MostrarJanela), "{e:?}");
    a.n.bandeja_resultado(true, Err("sem ícone".into()));
    a.n.manter_acordado_resultado(true, Err("recusado".into()));
    a.n.pedir_janela(); // Sem ícone, a janela precisa aparecer.
    assert_eq!(pendentes(&mut a), [Efeito::Esconder(true), Efeito::Publicar]);
    a.n.escondeu(true, Ok(()));
    assert_eq!(pendentes(&mut a), [Efeito::MostrarJanela, Efeito::FocarTela(Tela::Bloqueio)]);
    a.n.janela_medida(1360.0, 900.0);
    so_a_senha(&a);
    // A recusa do Windows na abertura não vira um erro na tela da senha.
    let r = a.n.comando(Tela::Bloqueio, "password-unlock", Some(&SENHA.into()));
    assert_eq!(a.n.resposta_depois_dos_efeitos(r), Ok(Value::Null));
    assert_eq!(a.n.estado()["releaseNotes"]["version"], "0.1.0", "as novidades esperaram a senha");
}

/// "Ocultar jogos ao minimizar": restaurar a janela travada não pede para mostrar as contas. Destravar, sim.
#[test]
fn ocultar_jogos_nao_traz_as_contas_de_volta() {
    for economia in [false, true] {
        let mut a = com_senha(json!({ "setupDone": true, "hiddenEconomy": economia }));
        assert_eq!(a.n.mostrar_jogos(), Some(true));
        travar(&mut a);
        for _ in 0..2 {
            assert!(a.n.janela_visivel(false));
            assert_eq!(a.n.mostrar_jogos(), economia.then_some(false), "esconder pode");
            assert!(a.n.janela_visivel(true));
            assert_eq!(a.n.mostrar_jogos(), None, "mostrar não");
            a.n.janela_medida(1000.0, 700.0);
            a.n.janela_medida(1360.0, 900.0);
            let e = pendentes(&mut a);
            assert!(!e.iter().any(mostra), "{e:?}");
            so_a_senha(&a);
        }
        destravar(&mut a);
        assert_eq!(a.n.mostrar_jogos(), Some(true));
        let e = pendentes(&mut a);
        assert!(e.contains(&Efeito::Organizar) && e.contains(&Efeito::Esconder(false)), "{e:?}");
    }
}

/// A cópia do relatório espera outro programa soltar a área, e o app trava. A geração dela não vale mais, nem depois da senha.
#[test]
fn copia_do_relatorio_de_antes_nao_vale_depois() {
    let mut a = com_senha(json!({ "setupDone": true }));
    let pedir = |a: &mut App| {
        a.sem_valor("problem-report-copy").unwrap();
        let espera = a.n.tomar_espera().unwrap();
        (espera, a.tirar(|e| if let Efeito::CopiarTexto { geracao, .. } = e { Some(*geracao) } else { None })[0])
    };
    let (espera, velha) = pedir(&mut a);
    assert!(a.n.trava().vale(velha));
    a.sem_valor("password-now").unwrap();
    assert!(!a.n.trava().vale(velha));
    assert_eq!(a.respostas(), [(espera, Err(TRAVADO.into()))]);
    destravar(&mut a);
    assert!(!a.n.trava().vale(velha), "destravar não a traz de volta");
    // A resposta atrasada não chega a ninguém, mesmo que diga que copiou.
    a.n.texto_copiado(espera, Ok(()));
    assert_eq!(a.respostas(), []);
    let (nova, geracao) = pedir(&mut a);
    assert!(a.n.trava().vale(geracao));
    a.n.texto_copiado(nova, Ok(()));
    assert!(matches!(a.respostas().as_slice(), [(e, Ok(_))] if *e == nova));
}

/// Perfis, agenda, novidades, relatório e opções do Windows, com valores que destravado funcionam: tudo recusado, sem efeito e
/// sem mudar o arquivo.
#[test]
fn travado_os_pedidos_da_etapa_4_nao_agem() {
    let agenda = json!({ "enabled": true, "ranges": [{ "days": [1], "start": "08:00", "end": "09:00" }] });
    let pedidos: Vec<(&str, Option<Value>)> = vec![
        ("profile-apply", Some(json!("Noite"))),
        ("profile-undo", None),
        ("schedule-save", Some(json!({ "id": 0, "pref": agenda }))),
        ("release-notes-dismiss", None),
        ("problem-report-copy", None),
        ("report-toggle", None),
        ("tray-mode", Some(json!(true))),
        ("keep-awake", Some(json!(true))),
        ("economy", Some(json!(true))),
        ("hidden-economy", Some(json!(true))),
    ];
    let mut a = com_senha(json!({ "setupDone": true }));
    a.n.encerrar();
    a.n = Nucleo::abrir_com_novidades(&a.pasta, "0.1.0", "## 0.1.0\n\n- Novidade\n", Box::new(a.mundo.clone()));
    destravar(&mut a);
    a.sem_valor("log-read").unwrap();
    a.ui("profile-apply", json!("Economia")).unwrap(); // Há o que desfazer.
    a.colher();
    travar(&mut a);
    let antes = a.salvo();
    for (nome, valor) in &pedidos {
        assert!(FUNCIONAM.contains(nome), "{nome}");
        for tela in Tela::todas() {
            assert_eq!(a.n.comando(tela, nome, valor.as_ref()), Err(TRAVADO.into()), "{nome} {tela:?}");
        }
    }
    assert_eq!(pendentes(&mut a), []);
    assert_eq!(a.salvo(), antes);
    so_a_senha(&a);
    destravar(&mut a);
    let e = a.n.estado();
    assert_eq!((&e["canUndoProfile"], &e["releaseNotes"]["version"], &e["schedules"][0]["enabled"]), (&json!(true), &json!("0.1.0"), &json!(false)));
    // Prova de que a recusa era só da trava.
    for (nome, valor) in &pedidos {
        a.n.comando(Tela::Principal, nome, valor.as_ref()).unwrap_or_else(|e| panic!("{nome}: {e}"));
    }
}

/// O Windows segura a suspensão de um perfil desfeito, e o app trava: ele continua tentando soltar, sem mostrar nada.
#[test]
fn travado_a_suspensao_continua_sendo_liberada() {
    let mut a = com_senha(json!({ "setupDone": true }));
    a.ui("profile-apply", json!("Noite")).unwrap();
    a.sem_valor("profile-undo").unwrap();
    pendentes(&mut a);
    a.n.manter_acordado_resultado(false, Err("recusou".into()));
    travar(&mut a);
    a.passar(6_000);
    assert!(a.feitos.contains(&Efeito::ManterAcordado(false)) && !a.feitos.iter().any(mostra), "{:?}", a.feitos);
    a.n.manter_acordado_resultado(false, Ok(()));
    so_a_senha(&a);
    destravar(&mut a);
    assert_eq!(a.n.estado()["keepAwake"], json!(false));
}

/// Travado por dias, com horários guardados que mandariam ligar e desligar: a agenda não age.
#[test]
fn agenda_guardada_nao_age_travada() {
    let agora = json!({ "enabled": true, "ranges": [{ "days": [0, 1, 2, 3, 4, 5, 6], "start": "00:00", "end": "00:01" }] });
    let mut a = com_senha(json!({ "setupDone": true, "schedules": [agora, { "enabled": false, "ranges": [] }, { "enabled": false, "ranges": [] }, { "enabled": false, "ranges": [] }] }));
    assert_eq!(a.n.estado()["schedules"][0], agora);
    travar(&mut a);
    for _ in 0..48 {
        a.mundo.relogio.fetch_add(3_600_000, Ordering::SeqCst);
        a.n.bater();
        a.colher();
    }
    assert!(a.mundo.relogio.load(Ordering::SeqCst) > INICIO);
    assert!(!a.feitos.iter().any(|e| mostra(e) || matches!(e, Efeito::Abrir(_) | Efeito::Fechar(_))), "{:?}", a.feitos);
    assert!((0..4).all(|i| a.n.conta_aberta(i)));
    so_a_senha(&a);
}

/// A camada do Windows não roda aqui: o que dá para conferir é que ninguém mostra a janela ou uma conta por fora da trava.
#[test]
fn a_camada_do_windows_passa_pela_trava() {
    let app = include_str!("../../../app/src/app.rs");
    let avisos = include_str!("../../../app/src/notificacoes.rs");
    let trecho = |de: &str, ate: &str| app.split_once(de).unwrap_or_else(|| panic!("{de}")).1.split_once(ate).unwrap_or_else(|| panic!("{ate}")).0;
    assert_eq!(app.matches("self.mostrar()").count(), 1, "só o Efeito::MostrarJanela mostra a janela");
    assert_eq!(app.matches("ctx.mostrar()").count(), 0);
    assert_eq!(app.matches("janela.show()").count(), 4, "mostrar(), o relatório, a abertura do programa e a janela de entrada das lives");
    // A da live nunca aparece: só `ponte::live` pede para mostrar, só na entrada, e não com o app travado.
    assert!(app.contains("Passo::Mostrar if travado => Err(") && app.contains("Passo::Mostrar => l.janela.show()"));
    assert!(trecho("fn mostrar(&self)", "\n  }").trim_start_matches(" -> bool {").contains("if !self.nucleo().pode_mostrar()"));
    assert!(trecho("fn vigiar(", "\n}").contains("avisar(Pedido::SegundaAbertura)"));
    assert!(trecho("fn organizar(", "\n  }").contains("n.mostrar_jogos()"));
    assert_eq!(app.matches(".definir_visivel(").count(), 1, "as contas, na organização");
    assert_eq!(app.matches("webview.show()").count(), 1);
    assert!(trecho("Efeito::CopiarTexto {", "\n        }").contains("trava.vale(geracao)"));
    let (antes, _) = avisos.split_once("programa.Show(").expect("Show");
    assert!(antes.trim_end().ends_with('}') && antes.contains("if !vale()"), "a última pergunta é logo antes de entregar");
}

/// Achados da revisão de 27/12 na parte do Windows. O comportamento é conferido no .exe (autoteste.rs); aqui, a ordem no texto.
#[test]
#[ignore = "comportamento antigo, de propósito"]
fn a_live_so_navega_com_tudo_confirmado() {
    let app = include_str!("../../../app/src/app.rs");
    let navegador = include_str!("../../../app/src/navegador.rs");
    let trecho = |t: &'static str, de: &str, ate: &str| t.split_once(de).unwrap_or_else(|| panic!("{de}")).1.split_once(ate).unwrap_or_else(|| panic!("{ate}")).0;
    let em_ordem = |t: &str, partes: &[&str]| {
        let mut onde = 0;
        for p in partes {
            onde += t[onde..].find(p).unwrap_or_else(|| panic!("fora de ordem ou ausente: {p}")) + p.len();
        }
    };
    // Página vazia com a política vazia, travas, página vazia de novo, silêncio lido de volta. Só depois a política da live.
    em_ordem(trecho(app, "fn janela_de_live(", "\n  }\n"), &["vazia(), PERFIL_LIVES, Politica::Vazia", "navegador::proteger(", "navegador::proteger_live(", "vista.navegar(VAZIA)", "vazia.recv_timeout(", "navegador::sem_som("]);
    em_ordem(trecho(app, "fn abrir_live(", "\n  }\n"), &["self.janela_de_live(", "Politica::Live(", ".insert(ficha", "self.passos_da_live("]);
    assert_eq!(app.matches("Politica::Live(").count(), 1);
    assert_eq!(app.matches("WebviewUrl::External(").count(), 1, "nenhuma webview nasce com um site: só a página vazia");
    // Quadros e pedidos passam pela política da live, em todas as origens; na dúvida, recusa.
    let quadro = trecho(navegador, "core.add_FrameNavigationStarting(", "&mut token");
    em_ordem(quadro, &["args.SetCancel(true)?", "args.Uri(", "navegacao::permite_quadro(", "args.SetCancel(false)?"]);
    let live = trecho(navegador, "pub fn proteger_live(", "\n}\n");
    assert!(live.contains("REQUEST_SOURCE_KINDS_ALL") && live.contains("navegacao::permite_pedido(") && live.contains("!permitido().unwrap_or(false)"));
    // Sair: o sucesso só vem de `live::sair`, que espera as janelas.
    assert!(trecho(app, "fn limpar_lives(", "\n  }\n").contains("live::sair(faltam, esperar, || ctx.apagar_dados_das_lives())"));
    assert_eq!(app.matches("LivesLimpas(r)").count(), 2, "um envio e uma resposta");
}
