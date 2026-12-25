//! Relógio, retrato estrito, registro e uso único da intenção.
#![recursion_limit = "256"]
mod comum;
use comum::*;
use serde_json::{json, Value};
use torre::intencao::Acao;
use torre::registro::{Registro, Situacao};
use torre::relogio::{desde_renovacao, dia_da_torre, na_janela, DIA as DIA_MS, HORA, MINUTO};
use torre::retrato::*;
use torre::{Pedido, Torre};

#[test]
fn dia_da_torre_vira_as_18h_de_brasilia() {
    // 05/12/2026 20:59:59 UTC ainda é o dia 04; 21:00 já é o dia 05.
    let vinte_e_uma = INICIO - HORA;
    assert_eq!(dia_da_torre(vinte_e_uma - 1), "2026-12-04");
    assert_eq!(dia_da_torre(vinte_e_uma), "2026-12-05");
    assert_eq!(desde_renovacao(vinte_e_uma), 0);
    assert_eq!(desde_renovacao(vinte_e_uma - 1), DIA_MS - 1);
    assert_eq!(dia_da_torre(951_868_799_000 + 21 * HORA), "2000-02-29");
    assert_eq!(dia_da_torre(951_868_800_000 + 21 * HORA), "2000-03-01");
    assert_eq!(dia_da_torre(INICIO + 27 * DIA_MS), "2027-01-01");
}

#[test]
fn janela_da_automatica_respeita_hora_e_renovacao() {
    let renovou = INICIO - HORA;
    assert!(!na_janela(renovou + 5 * MINUTO - 1, 18));
    assert!(na_janela(renovou + 5 * MINUTO, 18));
    assert!(na_janela(renovou + DIA_MS - 30 * MINUTO, 18));
    assert!(!na_janela(renovou + DIA_MS - 30 * MINUTO + 1, 18));
    assert!(!na_janela(renovou + 5 * HORA - 1, 23));
    assert!(na_janela(renovou + 5 * HORA, 23));
}

fn texto() -> Value {
    json!({
        "agora": INICIO, "conta": 0, "view": 1, "documento": 1, "conexao": 1, "epoca": 1, "bloqueado": false,
        "encerrando": false, "conectado": true, "conectadoEm": INICIO, "ultimoEstadoEm": INICIO,
        "jogadorConexao": "Ana", "jogadorPagina": "Ana", "ampliada": false, "outraAutomacao": false, "toques": 0,
        "preferencias": { "revisao": 1, "entrada": true, "alvo": 30, "hora": 18, "troca": true, "escolha": true,
                          "lembrete": true, "horaLembrete": 16 },
        "local": { "valor": { "tipo": "torre", "subida": 1, "andar": 5 }, "em": INICIO },
        "ativo": { "valor": 11, "em": INICIO },
        "equipe": { "tamanho": 1, "membros": [{ "id": 11, "hp": 0, "hpMax": 100, "hpEm": INICIO,
                    "poder": 3, "nivel": 5, "temAoe": false, "perfil": "x" }] },
        "escolha": { "valor": { "andar": 5, "tipo": "comum", "ate": INICIO }, "em": INICIO },
        "relogio": { "desvio": -3, "erro": 5 }, "avaliacao": null, "atrasoExtraMs": 0,
        "pagina": { "em": INICIO, "origem": "https://pokeidle.io", "rota": "/app", "versaoJogo": "1", "toques": 0,
            "modal": "torre", "janela": { "id": 1, "abertaPor": null, "estado": "emCurso", "saldo": 0,
                "andares": [{ "alvo": 10, "custo": 1, "selecionado": true, "botao": "livre" }], "entrar": "coberto" },
            "confirmacao": { "tipo": "aberta", "caixa": { "id": 1, "criadaPor": null, "textos": [], "sim": "ausente" } },
            "recompensa": "nenhuma", "botoes": { "abrirTorre": "livre", "fecharModal": "livre", "irCentro": "repetido", "curar": "oculto" },
            "linhas": [{ "id": 11, "botao": "livre" }], "painel": null }
    })
}

fn com(caminho: &str, v: Value) -> Result<Retrato, String> {
    let mut t = texto();
    *t.pointer_mut(caminho).unwrap_or_else(|| panic!("caminho {caminho}")) = v;
    Retrato::ler(&t.to_string())
}

#[test]
fn retrato_estrito_recusa_tipo_errado_e_valor_impossivel() {
    let bom = Retrato::ler(&texto().to_string()).unwrap();
    assert_eq!(bom.equipe.unwrap().membros[0].hp, Some(0.0), "zero é zero, não ausente");
    // G8-r2 item 7: HP em branco ou lista vazia não vira zero.
    for hp in [json!(" "), json!(""), json!([]), json!("0"), json!(true), json!(-1), json!(101)] {
        assert!(com("/equipe/membros/0/hp", hp.clone()).is_err(), "{hp}");
    }
    assert_eq!(com("/equipe/membros/0/hp", Value::Null).unwrap().equipe.unwrap().membros[0].hp, None);
    for (c, v) in [
        ("/preferencias/alvo", json!(35)),
        ("/preferencias/hora", json!(24)),
        ("/preferencias/entrada", json!("true")),
        ("/preferencias/entrada", json!(1)),
        ("/preferencias", Value::Null),
        ("/local/em", json!(INICIO + 1)),
        ("/local/valor/tipo", json!("arena")),
        ("/local/valor/andar", json!("5")),
        ("/equipe/membros/0/hpEm", json!(INICIO + 1)),
        ("/equipe/membros/0/hpMax", json!(0)),
        ("/equipe/membros/0/id", json!(0)),
        ("/pagina/em", json!(INICIO + 1)),
        ("/pagina/janela/saldo", json!("3")),
        ("/pagina/janela/saldo", json!(-3)),
        ("/pagina/modal", json!("mercado")),
        ("/bloqueado", Value::Null),
    ] {
        assert!(com(c, v.clone()).is_err(), "{c} {v}");
    }
    let mut extra = texto();
    extra["novidade"] = json!(1);
    assert!(Retrato::ler(&extra.to_string()).is_err());
    assert!(Retrato::ler("").is_err());
}

#[test]
fn hunt_e_membro_repetido_invalidos() {
    let mut r = retrato(INICIO);
    r.local = Some(lido(Local::Hunt { hunt: "../x?y".into() }, INICIO));
    assert!(r.validar().is_err());
    let mut r = retrato(INICIO);
    r.equipe.as_mut().unwrap().membros[1].id = 11;
    assert!(r.validar().is_err());
}

#[test]
fn registro_por_jogador_sobrevive_ao_disco() {
    let tentar = |j: &str, id: &str, refazer: Option<&str>| Acao::GravarTentativa {
        jogador: j.into(),
        dia: DIA.into(),
        tentativa: id.into(),
        refazer: refazer.map(str::to_owned),
    };
    let r = Registro::default().com(&tentar("ana", "t1", None)).unwrap();
    let r = Registro::ler(r.para_json().as_ref(), None);
    assert_eq!(r.consultar("ana", DIA), Situacao::Tentada("t1"));
    assert_eq!(r.consultar("bia", DIA), Situacao::Livre);
    assert!(r.com(&tentar("ana", "t2", None)).is_err());
    assert_eq!(r.com(&tentar("ana", "t2", Some("t1"))).unwrap().consultar("ana", DIA), Situacao::Tentada("t2"));
    let feita = r.com(&Acao::GravarFeita { jogador: "ana".into(), dia: DIA.into() }).unwrap();
    assert_eq!(feita.consultar("ana", DIA), Situacao::Feita);
    assert!(feita.com(&tentar("ana", "t3", Some("t1"))).is_err(), "feita nunca volta atrás");
    assert!(r.com(&Acao::IrAoCentro).is_err());
}

#[test]
fn registro_ilegivel_ou_antigo_e_duvida() {
    for ruim in [json!([]), json!("x"), json!(null), json!({"2026-12-05": 1}), json!({"ontem": {}}), json!({"2026-12-05": {"ana": "talvez"}})] {
        let r = Registro::ler(Some(&ruim), None);
        assert_eq!(r.consultar("ana", DIA), Situacao::Desconhecida, "{ruim}");
        assert!(r.para_json().is_none(), "não sobrescreve o que não entendeu");
        assert!(r.com(&Acao::GravarFeita { jogador: "ana".into(), dia: DIA.into() }).is_err());
    }
    // `torreAuto.done` da 1.3: data sem jogador.
    let antigo = json!(["", DIA, null, ""]);
    let r = Registro::ler(None, Some(&antigo));
    assert_eq!(r.consultar("ana", DIA), Situacao::Desconhecida);
    assert_eq!(r.consultar("ana", "2026-12-06"), Situacao::Livre);
    let a = Acao::GravarTentativa { jogador: "ana".into(), dia: DIA.into(), tentativa: "t".into(), refazer: None };
    assert!(r.com(&a).is_err(), "nem com a pessoa insistindo");
    assert_eq!(Registro::ler(None, Some(&json!("x"))).consultar("ana", DIA), Situacao::Desconhecida);
}

#[test]
fn registro_guarda_so_os_dias_recentes() {
    let mut r = Registro::default();
    for d in 1..=9 {
        r = r.com(&Acao::GravarFeita { jogador: "ana".into(), dia: format!("2026-12-0{d}") }).unwrap();
    }
    assert_eq!(r.consultar("ana", "2026-12-02"), Situacao::Livre);
    assert_eq!(r.consultar("ana", "2026-12-03"), Situacao::Feita);
}

/// Deixa uma intenção viva de `AbrirTorre` na mão.
fn proposta() -> (Torre, Retrato, Registro, torre::intencao::Intencao) {
    let (mut t, mut r, reg) = (Torre::nova(0), retrato(INICIO), Registro::default());
    conferir(&mut t, &r, &reg);
    let i = t.passo(Some(&r), &reg).unwrap();
    assert_eq!(i.acao(), &Acao::AbrirTorre);
    // Quem recebe já tem na mão uma leitura nova, igual à anterior.
    reler(&mut r, 1);
    (t, r, reg, i)
}

fn conferir(t: &mut Torre, r: &Retrato, reg: &Registro) {
    assert!(t.passo(Some(r), reg).is_none());
    let vista = t.sessao().unwrap().clone();
    t.pedir(Pedido::Conferir, &vista, r, reg).unwrap();
}

fn reler(r: &mut Retrato, ms: u64) {
    r.agora += ms;
    r.pagina.as_mut().unwrap().em = r.agora;
}

#[test]
fn intencao_unica_por_vez_e_ordem_de_uso_unico() {
    let (mut t, r, reg, i) = proposta();
    assert!(t.passo(Some(&r), &reg).is_none(), "uma viva por vez");
    let o = t.autorizar(i, &r, &reg).unwrap();
    assert_eq!((o.acao, o.valida_ate), (Acao::AbrirTorre, INICIO + 2000));
    assert!(t.passo(Some(&r), &reg).is_none(), "não repete o clique");
}

#[test]
fn intencao_expira() {
    let (mut t, mut r, reg, i) = proposta();
    r.agora += 2001;
    r.pagina.as_mut().unwrap().em = r.agora;
    assert_eq!(t.autorizar(i, &r, &reg), Err("intenção vencida"));
}

#[test]
fn intencao_antiga_nao_vale_depois_de_outra_nem_em_outra_conta() {
    let (mut t, mut r, reg, velha) = proposta();
    r.agora += 2001;
    r.pagina.as_mut().unwrap().em = r.agora;
    let nova = t.passo(Some(&r), &reg).unwrap();
    assert!(t.autorizar(velha, &r, &reg).is_err());
    assert!(t.autorizar(nova, &r, &reg).is_err(), "a recusa também gasta a viva");

    // Conta recriada no mesmo número: a intenção da anterior não serve.
    let (_, r, reg, da_velha) = proposta();
    let mut recriada = Torre::nova(0);
    conferir(&mut recriada, &r, &reg);
    assert!(recriada.autorizar(da_velha, &r, &reg).is_err());
}

#[test]
fn cada_mudanca_de_sessao_invalida_a_intencao() {
    type Muda = fn(&mut Retrato);
    let casos: [(&str, Muda); 14] = [
        ("bloquear", |r| r.bloqueado = true),
        ("bloquear e desbloquear", |r| r.epoca += 1),
        ("fechar o app", |r| r.encerrando = true),
        ("desconectar", |r| r.conectado = false),
        ("reconectar", |r| r.conexao += 1),
        ("recarregar", |r| r.documento += 1),
        ("trocar a view", |r| r.view += 1),
        ("trocar de jogador", |r| {
            r.jogador_conexao = Some("Bia".into());
            r.jogador_pagina = Some("Bia".into());
        }),
        ("sem nome no welcome", |r| r.jogador_conexao = None),
        ("sonda de outro jogador", |r| r.jogador_pagina = Some("Velho".into())),
        ("desligar e religar", |r| r.preferencias.revisao += 1),
        ("outra conta", |r| r.conta = 1),
        ("relógio voltou", |r| r.agora -= 1),
        ("silêncio", |r| r.agora += 61_000),
    ];
    for (nome, muda) in casos {
        let (mut t, mut r, reg, i) = proposta();
        muda(&mut r);
        assert!(t.autorizar(i, &r, &reg).is_err(), "{nome}");
        let (mut t, r, reg, i) = proposta();
        let mut ruim = r.clone();
        muda(&mut ruim);
        t.passo(Some(&ruim), &reg);
        assert!(t.autorizar(i, &r, &reg).is_err(), "{nome}, mesmo voltando ao valor de antes");
    }
    let (mut t, r, reg, i) = proposta();
    t.passo(None, &reg);
    assert!(t.autorizar(i, &r, &reg).is_err(), "retrato ilegível no meio");
}

#[test]
fn relogio_que_volta_invalida_mesmo_com_o_resto_coerente() {
    let (mut t, mut r, reg, i) = proposta();
    for em in [&mut r.agora, &mut r.conectado_em, &mut r.ultimo_estado_em] {
        *em -= 500;
    }
    r.local.as_mut().unwrap().em -= 500;
    r.ativo.as_mut().unwrap().em -= 500;
    r.pagina.as_mut().unwrap().em -= 500;
    r.equipe.as_mut().unwrap().membros.iter_mut().for_each(|m| m.hp_em -= 500);
    assert_eq!(t.autorizar(i, &r, &reg), Err("o relógio voltou"));
}

#[test]
fn intencao_de_outra_maquina_nao_serve_nem_com_a_mesma_acao() {
    let (_, r, reg, alheia) = proposta();
    let mut t = Torre::nova(0);
    conferir(&mut t, &r, &reg);
    let minha = t.passo(Some(&r), &reg).unwrap();
    assert_eq!(minha.acao(), alheia.acao());
    assert_eq!(t.autorizar(alheia, &r, &reg), Err("intenção de outra decisão"));
}

#[test]
fn p_b4_o_mesmo_retrato_nao_propoe_e_autoriza() {
    let (mut t, mut r, reg) = (Torre::nova(0), retrato(INICIO), Registro::default());
    conferir(&mut t, &r, &reg);
    let i = t.passo(Some(&r), &reg).unwrap();
    assert_eq!(t.autorizar(i, &r, &reg), Err("a página não foi lida de novo"));
    // O relógio andar sem nova leitura da página também não basta.
    r.agora += 2_001;
    r.pagina.as_mut().unwrap().em = r.agora;
    let i = t.passo(Some(&r), &reg).unwrap();
    r.agora += 1;
    assert_eq!(t.autorizar(i, &r, &reg), Err("a página não foi lida de novo"));
}

#[test]
fn p_b6_dias_no_futuro_nao_apagam_a_marca_de_agora() {
    let mut r = Registro::default();
    for d in 1..=7 {
        r = r.com(&Acao::GravarFeita { jogador: "ana".into(), dia: format!("2027-01-0{d}") }).unwrap();
    }
    let a = Acao::GravarTentativa { jogador: "ana".into(), dia: DIA.into(), tentativa: "t".into(), refazer: None };
    assert_eq!(r.com(&a).unwrap().consultar("ana", DIA), Situacao::Tentada("t"));
}

#[test]
fn ensaio_nao_marca_nem_apaga_nada() {
    let ensaio = Acao::GravarEnsaio { jogador: "ana".into(), dia: DIA.into(), tentativa: "e".into() };
    let r = Registro::default().com(&ensaio).unwrap();
    let r = Registro::ler(r.para_json().as_ref(), None);
    assert_eq!(r.consultar("ana", DIA), Situacao::Livre);
    // Com a data sem dono da 1.x, o ensaio não vira permissão.
    let r = Registro::ler(r.para_json().as_ref(), Some(&json!([DIA])));
    assert_eq!(r.consultar("ana", DIA), Situacao::Desconhecida);
    for a in [
        Acao::GravarFeita { jogador: "ana".into(), dia: DIA.into() },
        Acao::GravarTentativa { jogador: "ana".into(), dia: DIA.into(), tentativa: "t".into(), refazer: None },
    ] {
        assert!(Registro::default().com(&a).unwrap().com(&ensaio).is_err());
    }
}

#[test]
fn r4_marca_salva_com_outra_grafia_continua_valendo() {
    for nome in ["Ana", "ana ", " ANA"] {
        let r = Registro::ler(Some(&json!({ DIA: { nome: { "tentada": "t" } } })), None);
        assert_eq!(r.consultar("ana", DIA), Situacao::Tentada("t"), "{nome:?}");
        let a = Acao::GravarTentativa { jogador: "ana".into(), dia: DIA.into(), tentativa: "t2".into(), refazer: None };
        assert!(r.com(&a).is_err(), "{nome:?}");
        // Quem pergunta ou grava com outra grafia fala do mesmo jogador.
        let r = Registro::default().com(&Acao::GravarFeita { jogador: nome.into(), dia: DIA.into() }).unwrap();
        assert_eq!(r.consultar("ana", DIA), Situacao::Feita, "{nome:?}");
        assert_eq!(r.consultar(nome, DIA), Situacao::Feita, "{nome:?}");
    }
    // Duas marcas para o mesmo jogador, ou nome impossível: não dá para saber.
    for ruim in [
        json!({ DIA: { "Ana": { "tentada": "t" }, "ana": { "ensaiada": "e" } } }),
        json!({ DIA: { " ": "feita" } }),
    ] {
        let r = Registro::ler(Some(&ruim), None);
        assert_eq!(r.consultar("ana", DIA), Situacao::Desconhecida, "{ruim}");
        assert!(r.para_json().is_none());
    }
    assert_eq!(Registro::default().consultar(" ", DIA), Situacao::Desconhecida);
    assert!(Registro::default().com(&Acao::GravarFeita { jogador: " ".into(), dia: DIA.into() }).is_err());
}

#[test]
fn r4_automatica_nao_entra_com_marca_de_outra_grafia() {
    let mut j = Jogo::novo();
    j.reg = Registro::ler(Some(&json!({ DIA: { "Ana": { "tentada": "t" } } })), None);
    j.rodar(120_000);
    assert!(j.log.is_empty(), "{:?}", j.log);
}
