//! A janela de uma live, com o navegador e o Windows falsos: login que redireciona, HTTP de erro, script sem resposta,
//! chat, prazos, fechamento confirmado e "Sair". Os achados da revisão de 27/12 têm um teste cada.
use lives::lives_runner::Fechamento;
use ponte::live::{sair, Aberta, Carga, Passo, Quadro, Quadros, Saindo};
use serde_json::{json, Value};
use std::cell::RefCell;

const CANAL: &str = "https://www.twitch.tv/canal";
const SIM: &str = r#"{"result":{"type":"boolean","value":true}}"#;
const NAO: &str = r#"{"result":{"type":"boolean","value":false}}"#;
const ERRO: &str = r#"{"result":{"type":"object"},"exceptionDetails":{"text":"Uncaught"}}"#;
const OK: Carga = Carga::Abriu { http: 200 };

fn entrada(plataforma: &str) -> Aberta {
    let (a, p) = Aberta::nova(&json!({ "platform": plataforma }), false, None, 0.0).unwrap();
    let url = if plataforma == "kick" { "https://kick.com/" } else { "https://www.twitch.tv/login" };
    assert_eq!(p, [Passo::Mostrar, Passo::Navegar(url.into())]);
    a
}
fn live(opcoes: Value) -> Aberta {
    let (a, p) = Aberta::nova(&json!({ "platform": "twitch", "channel": "canal" }), true, Some(&opcoes), 0.0).unwrap();
    assert_eq!(p, [Passo::Navegar(CANAL.into())], "nunca aparece");
    a
}
/// Abre até ficar pronta, sem a recarga da qualidade.
fn pronta(opcoes: Value) -> Aberta {
    let mut a = live(opcoes);
    let p = a.terminou(OK, CANAL, 0.0);
    let (op, script) = script(&p, "qualityPreference");
    assert!(script.starts_with(&format!("if (location.href !== \"{CANAL}\") throw Error(); ")) && script.ends_with(")(true)"));
    assert_eq!(a.respondeu(op, Some(NAO), 0.0), [Passo::Pronta]);
    assert!(a.pronta());
    a
}
fn script(p: &[Passo], trecho: &str) -> (u64, String) {
    let achado = p.iter().find_map(|p| if let Passo::Executar { op, script, .. } = p { script.contains(trecho).then(|| (*op, script.clone())) } else { None });
    achado.unwrap_or_else(|| panic!("sem {trecho}: {p:?}"))
}
fn fechou(failed: bool, ready: bool, stalled: bool) -> Passo {
    Passo::Fechou(Fechamento { failed, ready, stalled })
}

/// Achado 3: o login passa por outras páginas permitidas, com e sem documento novo, e a janela continua.
#[test]
fn o_login_segue_os_redirecionamentos_permitidos() {
    let mut a = entrada("twitch");
    for u in ["https://passport.twitch.tv/x?a=1", "https://id.twitch.tv/oauth2/x", "https://www.twitch.tv/?no-reload=true", "https://www.twitch.tv/canal"] {
        let servidor = u.split('/').nth(2).unwrap();
        assert_eq!(a.mudou(u, 0.0), [Passo::Titulo(servidor.into())], "{u}");
        a.comecou();
        assert_eq!(a.terminou(OK, u, 0.0), [Passo::Titulo(servidor.into())], "{u}");
    }
    // Uma página de erro do site fica à vista: a pessoa decide.
    assert_eq!(a.terminou(Carga::Abriu { http: 403 }, "https://www.twitch.tv/login", 0.0), [Passo::Titulo("www.twitch.tv".into())]);
    assert_eq!(a.terminou(Carga::Falhou, "https://www.twitch.tv/login", 0.0), [Passo::Titulo("www.twitch.tv".into())]);
    let mut k = entrada("kick");
    assert_eq!(k.mudou("https://kick.com/categorias?x=1", 0.0), [Passo::Titulo("kick.com".into())]);
}

#[test]
fn fora_do_destino_a_janela_fecha_inclusive_sem_documento_novo() {
    for u in ["https://kick.com/", "https://www.twitch.tv.evil.com/", "about:blank", "chrome-error://chromewebdata/", ""] {
        assert_eq!(entrada("twitch").mudou(u, 0.0), [Passo::Destruir, fechou(true, false, false)], "{u}");
    }
    // A live que troca de canal pelo history.pushState não passa pelas travas de navegação.
    for u in ["https://www.twitch.tv/outro", "https://www.twitch.tv/canal?x=1", "https://www.twitch.tv/login"] {
        let mut a = pronta(json!({}));
        assert_eq!(a.mudou(u, 0.0), [Passo::Destruir, fechou(true, true, false)], "{u}");
        assert_eq!(a.mudou(CANAL, 0.0), [], "fechada, nada mais acontece");
        assert!(!a.pronta());
    }
}

/// Redirecionamento barrado: na primeira carga, a janela não tem o que mostrar e fecha. Depois, a página de antes segue.
#[test]
fn navegacao_barrada() {
    assert_eq!(live(json!({})).terminou(Carga::Cancelada, "about:blank", 0.0), [Passo::Destruir, fechou(true, false, false)]);
    let mut a = pronta(json!({}));
    a.comecou();
    assert_eq!(a.terminou(Carga::Cancelada, CANAL, 0.0), []);
    assert!(a.pronta());
}

/// Achado 6: HTTP de erro não é a live aberta, nem na primeira carga nem numa recarga.
#[test]
fn http_de_erro_nao_vira_live_pronta() {
    for http in [400, 403, 404, 429, 500, 503] {
        assert_eq!(live(json!({})).terminou(Carga::Abriu { http }, CANAL, 0.0), [Passo::Destruir, fechou(true, false, false)], "{http}");
    }
    let mut a = pronta(json!({}));
    assert_eq!(a.recarregar(0.0), [Passo::Recarregar]);
    a.comecou();
    assert_eq!(a.recarregar(0.0), [], "já está carregando");
    assert_eq!(a.terminou(Carga::Abriu { http: 502 }, CANAL, 0.0), [Passo::Destruir, fechou(true, true, false)]);
}

/// Achado 6: sem resposta do script a live não fica pronta. "Não mudou" só vale dito pela página.
#[test]
fn script_sem_resposta_nao_vira_live_pronta() {
    for r in [None, Some(ERRO), Some("null"), Some(""), Some(r#"{"result":{"type":"undefined"}}"#), Some(r#"{"result":{"type":"string","value":"x"}}"#)] {
        let mut a = live(json!({}));
        let (op, _) = script(&a.terminou(OK, CANAL, 0.0), "qualityPreference");
        assert_eq!(a.respondeu(op, r, 0.0), [Passo::Destruir, fechou(true, false, false)], "{r:?}");
    }
}

#[test]
fn a_qualidade_recarrega_uma_vez_so() {
    let mut a = live(json!({}));
    let (op, _) = script(&a.terminou(OK, CANAL, 0.0), "qualityPreference");
    assert_eq!(a.respondeu(op, Some(SIM), 0.0), [Passo::Navegar(CANAL.into())]);
    assert!(!a.pronta());
    assert_eq!(a.terminou(OK, CANAL, 0.0), [Passo::Pronta]);
    assert_eq!(a.respondeu(op, Some(SIM), 0.0), [], "resposta repetida");
}

/// Achado 6: ligar e desligar o chat vale a cada mudança, e a recarga usa o valor de agora.
#[test]
fn ocultar_o_chat_acompanha_a_opcao() {
    let (liga, desliga) = (json!({ "hideChat": true }), json!({ "hideChat": false }));
    let mut a = pronta(desliga.clone());
    let (op, texto) = script(&a.opcoes(&liga, 0.0), "replaceSync");
    assert!(texto.contains(".right-column, .stream-chat") && texto.contains("display: none !important"));
    assert_eq!(a.respondeu(op, Some(SIM), 0.0), []);
    assert_eq!(a.opcoes(&liga, 0.0), [], "sem mudança, sem script");
    let (sai, texto) = script(&a.opcoes(&desliga, 0.0), "filter(x => x !== f)");
    assert!(texto.contains(&format!("get({op})")), "tira a folha que pôs");
    assert_eq!(a.respondeu(sai, Some(SIM), 0.0), []);
    // Desligado, a recarga não esconde. Ligado de novo, esconde no documento novo.
    a.recarregar(0.0);
    assert_eq!(a.terminou(OK, CANAL, 0.0), []);
    let (op, _) = script(&a.opcoes(&liga, 0.0), "replaceSync");
    a.respondeu(op, Some(ERRO), 0.0); // O site recusou: a live segue, e tenta no próximo documento.
    assert!(a.pronta());
    a.recarregar(0.0);
    script(&a.terminou(OK, CANAL, 0.0), "replaceSync");
}

#[test]
fn prazos_da_carga_e_dos_scripts() {
    let mut a = live(json!({}));
    assert_eq!(a.venceu(29_999.0), []);
    assert_eq!(a.venceu(30_000.0), [Passo::Destruir, fechou(true, false, true)]);
    // A página trava depois de pronta: a leitura não volta em 10 s.
    let mut a = pronta(json!({}));
    assert_eq!(a.venceu(1e9), [], "sem nada pendente, nada vence");
    let (op, _) = script(&a.ler(7, 100.0), "playerStatus");
    assert_eq!(a.venceu(10_099.0), []);
    assert_eq!(a.venceu(10_100.0), [Passo::Destruir, fechou(true, true, true), Passo::Leu { pedido: 7, resposta: None }]);
    assert_eq!(a.respondeu(op, Some(SIM), 0.0), []);
    // Lida a tempo, não vence. A entrada nunca vence: quem demora ali é a pessoa.
    let mut a = pronta(json!({}));
    let (op, _) = script(&a.ler(8, 0.0), "playerStatus");
    assert_eq!(a.respondeu(op, Some(r#"{"result":{"type":"string","value":"tocando"}}"#), 0.0), [Passo::Leu { pedido: 8, resposta: Some("tocando".into()) }]);
    assert_eq!(a.venceu(1e9), []);
    assert_eq!(entrada("kick").venceu(1e9), []);
}

#[test]
fn leitura_com_erro_quedas_e_fechamento() {
    let mut a = live(json!({}));
    assert_eq!(a.ler(1, 0.0), [Passo::Leu { pedido: 1, resposta: Some("desconhecido".into()) }], "abrindo, nem pergunta");
    let mut a = pronta(json!({}));
    let (op, _) = script(&a.ler(2, 0.0), "playerStatus");
    assert_eq!(a.respondeu(op, Some(ERRO), 0.0), [Passo::Leu { pedido: 2, resposta: None }]);
    assert_eq!(a.caiu(0.0), [Passo::Destruir, fechou(true, true, false)]);
    assert_eq!(pronta(json!({})).sem_resposta(0.0), [Passo::Destruir, fechou(true, true, true)]);
    // A pessoa fecha a entrada: não é falha, e não se destrói o que já sumiu.
    let mut e = entrada("twitch");
    assert_eq!(e.sem_resposta(0.0), []);
    assert_eq!(e.fechou(0.0), [fechou(false, false, false)]);
    assert_eq!(e.fechou(0.0), []);
}

#[test]
fn destino_invalido_nem_vira_janela() {
    for alvo in [json!({ "platform": "youtube" }), json!({ "platform": "twitch", "channel": "a/b" }), json!({ "platform": "kick", "channel": "../x" }), json!({})] {
        assert!(Aberta::nova(&alvo, false, None, 0.0).is_err(), "{alvo}");
    }
}

/// Os scripts são os do app atual, letra por letra.
#[test]
fn scripts_iguais_aos_do_app_atual() {
    let js = include_str!("../../../../src/lives-view.js").replace('\r', "");
    let mut a = live(json!({ "hideChat": true }));
    let p = a.terminou(OK, CANAL, 0.0);
    let (op, qualidade) = script(&p, "qualityPreference");
    a.respondeu(op, Some(NAO), 0.0);
    let (_, estado) = script(&a.ler(1, 0.0), "playerStatus");
    for (texto, fim) in [(qualidade, ")(true)"), (estado, ")()")] {
        let funcao = texto.split_once("throw Error(); (").unwrap().1.strip_suffix(fim).unwrap();
        assert!(js.contains(&format!("\n{funcao}\n")), "{funcao}");
    }
}

// ---- saldo ----

fn pronta_na_kick() -> Aberta {
    let (mut a, _) = Aberta::nova(&json!({ "platform": "kick", "channel": "canal" }), false, Some(&json!({})), 0.0).unwrap();
    let (op, _) = script(&a.terminou(OK, "https://kick.com/canal", 0.0), "qualityPreference");
    assert_eq!(a.respondeu(op, Some(NAO), 0.0), [Passo::Pronta]);
    a
}
fn premiou(pedido: u64, resposta: Value) -> Passo {
    Passo::Premiou { pedido, resposta: (!resposta.is_null()).then_some(resposta) }
}

/// Um script só, com a guarda do endereço e da hora na frente, e só com a live aberta e pronta.
#[test]
fn o_script_do_saldo() {
    for (kick, url) in [(true, "https://kick.com/canal"), (false, CANAL)] {
        let mut a = if kick { pronta_na_kick() } else { pronta(json!({})) };
        let (_, s) = script(&a.saldo(7, 1_766_600_010_000.0, 0.0), "saldoDaKick");
        assert!(s.starts_with(&format!("if (location.href !== \"{url}\") throw Error(); if (Date.now() > 1766600010000) throw Error(); (")), "{}", &s[..200]);
        assert!(s.ends_with(&format!(")({kick})")));
    }
    assert_eq!(live(json!({})).saldo(1, 0.0, 0.0), [premiou(1, Value::Null)]);
    assert_eq!(entrada("kick").saldo(1, 0.0, 0.0), [premiou(1, Value::Null)]);
    let mut a = pronta(json!({}));
    a.comecou(); // Recarregando.
    assert_eq!(a.saldo(1, 0.0, 0.0), [premiou(1, Value::Null)]);
    a.fechou(0.0);
    assert_eq!(a.saldo(1, 0.0, 0.0), [premiou(1, Value::Null)]);
}

#[test]
fn respostas_do_saldo() {
    let mut a = pronta_na_kick();
    let (op, _) = script(&a.saldo(3, 0.0, 0.0), "saldoDaKick");
    let r = r#"{"result":{"type":"number","value":42}}"#;
    assert_eq!(a.respondeu(op, Some(r), 0.0), [premiou(3, json!(42))]);
    assert_eq!(a.respondeu(op, Some(r), 0.0), [], "repetida");
    // "Sem saldo" (nulo) é diferente de "o script não respondeu", que é falha. A live continua aberta nos dois.
    let (op, _) = script(&a.saldo(4, 0.0, 0.0), "saldoDaKick");
    assert_eq!(a.respondeu(op, Some(r#"{"result":{"type":"object","subtype":"null","value":null}}"#), 0.0), [Passo::Premiou { pedido: 4, resposta: Some(Value::Null) }]);
    for r in [None, Some(ERRO), Some(""), Some(r#"{"result":{"type":"undefined"}}"#)] {
        let (op, _) = script(&a.saldo(5, 0.0, 0.0), "saldoDaKick");
        assert_eq!(a.respondeu(op, r, 0.0), [premiou(5, Value::Null)]);
    }
    assert!(a.pronta());
    assert_eq!(a.venceu(1e9), []);
    // A página trava com o script em andamento: a janela fecha em 10 s.
    let (op, _) = script(&a.saldo(9, 0.0, 0.0), "saldoDaKick");
    assert_eq!(a.venceu(9_999.0), []);
    assert_eq!(a.venceu(10_000.0), [Passo::Destruir, fechou(true, true, true), premiou(9, Value::Null)]);
    assert_eq!(a.respondeu(op, Some(r), 10_001.0), [], "destravou tarde");
}

/// Revisão de 27/12: desligar a opção ou fechar a live tira a licença do script que ainda não chegou à página.
#[test]
fn desligar_no_meio_cancela_o_script_que_ainda_nao_chegou_a_pagina() {
    let pedir = |a: &mut Aberta| match &a.saldo(9, 0.0, 0.0)[..] {
        [Passo::Executar { op, licenca: Some(l), .. }] => (*op, l.clone()),
        p => panic!("{p:?}"),
    };
    let r = r#"{"result":{"type":"number","value":42}}"#;
    let mut a = pronta(json!({}));
    let (op, licenca) = pedir(&mut a);
    a.opcoes(&json!({ "hideChat": false, "mostrarPontos": true }), 0.0);
    assert!(licenca.vale(), "outra opção mudou");
    a.opcoes(&json!({ "hideChat": false, "mostrarPontos": false }), 0.0);
    assert!(!licenca.vale());
    // Ligar de novo não devolve a licença antiga, e a resposta dela não derruba a live nem anuncia nada.
    a.opcoes(&json!({ "hideChat": false, "mostrarPontos": true }), 0.0);
    assert!(!licenca.vale());
    assert_eq!(a.respondeu(op, Some(r), 0.0), []);
    assert!(a.pronta());
    let (op, licenca) = pedir(&mut a);
    assert!(licenca.vale());
    assert_eq!(a.respondeu(op, Some(r), 0.0), [premiou(9, json!(42))]);
    assert!(!licenca.vale(), "já respondeu");
    let (_, licenca) = pedir(&mut a);
    drop(a); // Travar ou fechar tira a live da lista.
    assert!(!licenca.vale());
}

/// As funções que leem são as do app atual, letra por letra. Nada que vai para a página clica, alcança rede ou segredo.
#[test]
fn o_saldo_e_lido_como_no_app_atual_e_nada_clica() {
    let ler = |t: &str| t.replace('\r', "");
    let daqui = ler(include_str!("../src/recompensas.js"));
    let (tw, kick) = (ler(include_str!("../../../../src/twitch-farm.js")), ler(include_str!("../../../../src/kick-userscript.js")));
    for (origem, nomes) in [(&tw, &["parsePoints"][..]), (&kick, &["parsePoints", "screenPoints"])] {
        for nome in nomes {
            let inicio = origem.find(&format!("\nfunction {nome}(")).unwrap();
            let funcao = &origem[inicio..inicio + origem[inicio..].find("\n}\n").unwrap() + 3];
            assert!(daqui.contains(funcao), "{nome}");
        }
    }
    for fora in ["click", "submit", "dispatchEvent", "Event(", "fetch", "WebSocket", "XMLHttpRequest", "cookie", "Storage", "innerHTML", "eval", "postMessage", "window.open", "import"] {
        assert!(!daqui.contains(fora), "{fora}");
        assert!(!include_str!("../src/live.rs").contains(&format!(".{fora}(")), "{fora}");
    }
}

/// Um Windows que pode recusar destruir, ou reaproveitar o número de uma janela.
#[derive(Default)]
struct Falso {
    vivas: RefCell<Vec<Quadro>>,
    recusa: bool,
    escondidas: RefCell<Vec<Quadro>>,
}
impl Quadros for Falso {
    fn existe(&self, q: Quadro) -> bool {
        self.vivas.borrow().contains(&q)
    }
    fn destruir(&self, q: Quadro) {
        assert!(self.existe(q), "só mexe na janela que ainda é a mesma");
        if !self.recusa {
            self.vivas.borrow_mut().retain(|v| *v != q);
        }
    }
    fn esconder(&self, q: Quadro) -> bool {
        self.escondidas.borrow_mut().push(q);
        true
    }
}

/// Achados 4 e 5: só sai da lista a janela que o Windows confirmou, e um número reaproveitado não é tocado.
#[test]
fn janela_que_nao_fecha_some_da_tela_e_continua_na_lista() {
    let q = |ficha| Quadro { janela: 500, ficha };
    let mut w = Falso { recusa: true, ..Default::default() };
    let s = Saindo::default();
    for ficha in 1..=20 {
        s.entrou(q(ficha)); // Já fechadas, todas com o mesmo número.
    }
    w.vivas.borrow_mut().push(q(21));
    s.entrou(q(21));
    s.entrou(q(21));
    w.vivas.borrow_mut().push(q(22)); // A janela nova que herdou o número, e ninguém mandou fechar.
    assert_eq!(s.conferir(&w), 1);
    assert_eq!(s.quais(), [q(21)]);
    assert_eq!(*w.escondidas.borrow(), [q(21)]);
    w.recusa = false;
    assert_eq!(s.conferir(&w), 0);
    assert_eq!(*w.vivas.borrow(), [q(22)]);
}

/// Achado 5: com uma janela presa, "Sair" não apaga nem diz que saiu.
#[test]
fn sair_so_confirma_com_tudo_fechado_e_apagado() {
    let limpou = RefCell::new(0);
    let limpar = |r: Result<(), String>| { let limpou = &limpou; move || { *limpou.borrow_mut() += 1; r } };
    let mut tentativas = 3;
    let presa = sair(|| 1, || { tentativas -= 1; tentativas > 0 }, limpar(Ok(())));
    assert!(presa.unwrap_err().contains("não fechou"));
    assert_eq!((*limpou.borrow(), tentativas), (0, 0));
    let mut faltam = 3;
    assert_eq!(sair(|| { faltam -= 1; faltam }, || true, limpar(Ok(()))), Ok(()));
    assert_eq!(sair(|| 0, || false, limpar(Err("recusou".into()))), Err("recusou".into()));
    assert_eq!(*limpou.borrow(), 2);
}

/// A leitura do botão Seguir roda na página pronta, só lê o que já está nela, e sem resposta a live continua.
#[test]
fn a_leitura_do_botao_seguir_so_le_e_nao_derruba_a_live() {
    let mut a = pronta(json!({}));
    let passos = a.seguir(7, 0.0);
    let (op, texto) = script(&passos, "followState");
    assert!(texto.starts_with(&format!("if (location.href !== \"{CANAL}\") throw Error(); ")));
    for proibido in ["localStorage", "sessionStorage", "document.cookie", "fetch(", "XMLHttpRequest", ".click(", "addEventListener", "sendBeacon"] {
        assert!(!texto.contains(proibido), "a sonda não pode usar {proibido}");
    }
    let resposta = r#"{"result":{"type":"object","value":{"button":"seguindo","lista":["alfa"]}}}"#;
    assert_eq!(
        a.respondeu(op, Some(resposta), 0.0),
        [Passo::Seguiu { pedido: 7, resposta: Some(json!({ "button": "seguindo", "lista": ["alfa"] })) }]
    );
    // Sem resposta (ou com erro) vira "desconhecido", sem fechar a janela.
    for (pedido, resposta) in [(8u64, None), (9, Some(ERRO)), (10, Some("null"))] {
        let passos = a.seguir(pedido, 0.0);
        let (op, _) = script(&passos, "followState");
        let certos: Vec<Passo> = a.respondeu(op, resposta, 0.0).into_iter().filter(|p| matches!(p, Passo::Seguiu { .. })).collect();
        assert_eq!(certos, [Passo::Seguiu { pedido, resposta: None }], "{resposta:?}");
        assert!(a.pronta(), "a live continua pronta");
    }
    // O prazo da sonda não derruba a live: só devolve o pedido sem resposta.
    let passos = a.seguir(11, 0.0);
    let _ = script(&passos, "followState");
    let vencidos: Vec<Passo> = a.venceu(10_000.0).into_iter().filter(|p| matches!(p, Passo::Seguiu { .. })).collect();
    assert_eq!(vencidos, [Passo::Seguiu { pedido: 11, resposta: None }]);
    assert!(a.pronta() && a.venceu(20_000.0).is_empty(), "nada fecha por causa da sonda de seguir");
    // Resposta repetida ou de pedido que já venceu é ignorada.
    assert_eq!(a.respondeu(op, Some(resposta), 0.0), []);
}
