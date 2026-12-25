//! Entrada diária. O prefixo do nome diz de onde veio o cenário:
//! `a` auditoria de 23/12 · `g1`/`g2` revisões G8 · `d` D2 · `o1`/`o2` Opus r1/r2 ·
//! `p` pré-revisão e `r` revisão final de 25/12 do Rust.
mod comum;
use comum::*;
use torre::intencao::Acao;
use torre::registro::{Registro, Situacao};
use torre::relogio::{DIA as DIA_MS, HORA, MINUTO};
use torre::retrato::*;
use torre::{Fase, Homologacao, Pedido, Torre};

const ENTRAR: Pedido = Pedido::Entrar { apesar_de: None };
const TUDO: [&str; 10] = ["abrir", "fechar", "ensaio", "centro", "abrir", "andar 30", "entrar", "marca", "sim 30", "feita"];

fn pedir(j: &mut Jogo, p: Pedido) -> Result<(), &'static str> {
    j.pedir(p)
}

/// Roda dois minutos e exige zero confirmações.
fn sem_sim(nome: &str, prepara: impl FnOnce(&mut Jogo)) -> Jogo {
    let mut j = Jogo::novo();
    prepara(&mut j);
    j.rodar(120_000);
    assert_eq!(j.sim(), 0, "{nome}: {:?}", j.log);
    assert_eq!(j.tokens, 10, "{nome}");
    j
}

/// Muda algo com a caixa aberta, logo antes de autorizar `acao`.
fn mudando(nome: &str, acao: &'static str, f: impl FnOnce(&mut Jogo) + 'static) -> Jogo {
    sem_sim(nome, |j| j.antes = quando(acao, f))
}

/// Marca sem resposta do dia, se houver.
fn tentada(reg: &Registro) -> Option<String> {
    match reg.consultar("ana", DIA) {
        Situacao::Tentada(id) => Some(id.to_owned()),
        _ => None,
    }
}

fn na_torre() -> Jogo {
    let mut j = Jogo::novo();
    j.rodar(70_000);
    assert_eq!(j.fase(), Fase::NaTorre, "{:?} {:?}", j.log, j.recusas);
    j.log.clear();
    j
}

// ---- Controles positivos ----

#[test]
fn positivo_entra_uma_vez_e_volta_para_a_hunt() {
    let mut j = Jogo::novo();
    j.rodar(120_000);
    assert_eq!(j.log, TUDO);
    assert_eq!(j.tokens, 7);
    assert_eq!(j.reg.consultar("ana", DIA), Situacao::Feita);
    j.curar_todos(); // o jogo continua dizendo a vida
    j.centro();
    j.rodar(DIA_MS - 4 * HORA);
    assert_eq!(j.log[10..], ["recarga rota-1"]);
}

#[test]
fn positivo_cura_antes_de_entrar_e_antes_de_voltar() {
    let mut j = Jogo::novo();
    j.hp(12, Some(40.0));
    j.rodar(120_000);
    assert_eq!((j.sim(), j.conta("curar")), (1, 1));
    j.hp(11, Some(0.0));
    j.centro();
    j.rodar(30_000);
    assert_eq!(j.log[11..], ["curar", "recarga rota-1"]);
}

#[test]
fn positivo_do_centro_nao_inventa_hunt_para_voltar() {
    let mut j = Jogo::novo();
    j.centro();
    j.rodar(120_000);
    assert_eq!((j.sim(), j.conta("centro")), (1, 0));
    j.centro();
    j.rodar(60_000);
    assert_eq!(j.conta("recarga"), 0);
}

#[test]
fn positivo_pedido_manual_vale_desligado_ampliado_e_fora_da_hora() {
    let mut j = Jogo::em(INICIO - HORA + MINUTO); // 18h01
    j.pref(|p| p.entrada = false);
    j.r.ampliada = true;
    j.rodar(60_000);
    assert!(j.log.is_empty());
    pedir(&mut j, ENTRAR).unwrap();
    j.rodar(20_000);
    assert_eq!(j.sim(), 1);
}

#[test]
fn positivo_escolhe_o_maior_andar_que_cabe() {
    for (tokens, espera) in [(0, None), (1, Some("sim 10")), (2, Some("sim 20")), (9, Some("sim 30"))] {
        let mut j = Jogo::novo();
        j.tokens = tokens;
        j.rodar(120_000);
        assert_eq!(j.log.iter().find(|x| x.starts_with("sim")).map(String::as_str), espera);
        assert!(espera.is_some() || j.conta("centro") == 0, "sem tokens não sai da hunt");
    }
}

// ---- Entrada paga só com leitor homologado ----

#[test]
fn entrada_paga_nasce_indisponivel() {
    let mut j = Jogo::novo();
    j.torre = Torre::nova(0);
    j.rodar(DIA_MS);
    assert!(j.log.is_empty(), "{:?}", j.log);
    assert_eq!(pedir(&mut j, ENTRAR), Err("entrada paga indisponível nesta versão do jogo"));
    pedir(&mut j, Pedido::Conferir).unwrap();
    j.rodar(10_000);
    assert_eq!(j.log, ["abrir", "fechar"]);
    for versao in [None, Some("teste-2".to_owned())] {
        sem_sim("versão", |j| j.pagina().versao_jogo = versao);
    }
}

#[test]
fn so_o_sim_gasta_e_ele_leva_tudo_o_que_foi_conferido() {
    let mut j = Jogo::novo();
    j.rodar(120_000);
    let gastos: Vec<_> = j.ordens.iter().filter(|o| o.acao.gasta()).collect();
    assert_eq!(gastos.len(), 1);
    let Acao::ApertarSim { versao, alvo, custo, saldo, textos: t, .. } = &gastos[0].acao else { panic!() };
    assert_eq!((versao.as_str(), *alvo, *custo, *saldo), (VERSAO, 30, 3, 10));
    assert_eq!(t, &textos(30, 3, 10));
    assert_eq!((gastos[0].sessao.jogador.as_str(), gastos[0].toques), ("ana", (0, Some(0))));
    assert_eq!(pos(&j, "marca") + 1, pos(&j, "sim 30"), "a marca vem antes");
}

fn pos(j: &Jogo, x: &str) -> usize {
    j.log.iter().position(|y| y == x).unwrap()
}

// ---- Matriz: qualquer invalidação, em qualquer passo ----

#[test]
fn matriz_invalidar_em_qualquer_passo_nao_deixa_efeito() {
    type Muda = fn(&mut Jogo);
    let mudancas: [(&str, Muda); 13] = [
        ("bloquear", |j| j.r.bloqueado = true),
        ("desligar", |j| j.pref(|p| p.entrada = false)),
        ("trocar de jogador", |j| {
            j.pref(|p| p.entrada = false); // Bia não ligou nada
            j.reconectar("Bia");
        }),
        ("desconectar", |j| j.r.conectado = false),
        ("silenciar", |j| {
            j.estado_vivo = false;
            j.r.agora += 61_000;
            j.r.pagina.as_mut().unwrap().em = j.r.agora;
        }),
        ("fechar o app", |j| j.r.encerrando = true),
        ("sair do jogo", |j| j.pagina().origem = "https://example.invalid".into()),
        ("outra rota", |j| j.pagina().rota = "/painel".into()),
        ("outra automação", |j| j.r.outra_automacao = true),
        ("lugar desconhecido", |j| j.r.local = None),
        ("arena", |j| j.local(Local::Outro)),
        ("nome sumiu", |j| j.r.jogador_pagina = None),
        ("página travou", |j| j.r.pagina = None),
    ];
    // O `jogo mexido` não conta gravação em disco, que não toca na conta.
    let efeitos = |j: &Jogo| j.ordens.iter().filter(|o| o.acao.mexe_no_jogo()).count();
    for acao in ["AbrirTorre", "FecharTorre", "IrAoCentro", "Curar", "SelecionarAndar", "ApertarEntrar", "GravarTentativa", "ApertarSim"] {
        for (nome, muda) in mudancas {
            for depois in [false, true] {
                let mut j = Jogo::novo();
                j.hp(12, Some(40.0));
                let visto = std::rc::Rc::new(std::cell::Cell::new(None));
                let v = visto.clone();
                let gancho = quando(acao, move |j: &mut Jogo| {
                    v.set(Some(j.ordens.iter().filter(|o| o.acao.mexe_no_jogo()).count()));
                    muda(j);
                });
                if depois { j.depois = gancho } else { j.antes = gancho }
                // Quinze minutos: passa da espera entre tentativas.
                j.rodar(60_000);
                for _ in 0..840 {
                    if j.r.pagina.is_some() { j.avancar(1000) } else { j.r.agora += 1000; j.r.ultimo_estado_em = j.r.agora }
                    j.passo();
                }
                let antes = visto.get().unwrap_or_else(|| panic!("{acao} não aconteceu"));
                assert_eq!(efeitos(&j), antes, "{nome} em {acao} (depois: {depois}): {:?}", j.log);
            }
        }
    }
}

#[test]
fn matriz_toque_em_qualquer_passo_para_a_tentativa() {
    type Toca = fn(&mut Jogo);
    let toques: [Toca; 2] = [|j| j.r.toques += 1, |j| j.pagina().toques += 1];
    for acao in ["AbrirTorre", "FecharTorre", "IrAoCentro", "SelecionarAndar", "ApertarEntrar", "GravarTentativa", "ApertarSim"] {
        for toca in toques {
            let mut j = Jogo::novo();
            j.antes = quando(acao, toca);
            j.rodar(62_000);
            let antes = j.log.clone();
            j.rodar(8 * MINUTO);
            assert_eq!(j.log, antes, "{acao}");
            assert_eq!(j.sim(), 0);
            assert_eq!(j.torre.aviso_entrada(), "você mexeu na conta", "{acao}");
        }
    }
}

// ---- Auditoria ----

#[test]
fn a01_sim_so_na_caixa_exata_que_nasceu_do_entrar() {
    for titulo in ["Abandonar a Torre?", "Vender tudo?", "Entrar na Torre? ", "Enter the Tower?", ""] {
        let mut j = Jogo::novo();
        let t = titulo.to_owned();
        j.depois = quando("ApertarEntrar", move |j| j.caixa().textos[0] = t);
        j.rodar(70_000);
        // Espaço a mais é o mesmo texto; o resto, inclusive tradução, recusa.
        assert_eq!(j.sim(), usize::from(titulo.trim() == "Entrar na Torre?"), "{titulo}");
        if j.sim() == 0 {
            assert!(j.r.pagina.as_ref().unwrap().confirmacao != Some(Confirmacao::Nenhuma), "não aperta Não nem fecha");
        }
    }
}

#[test]
fn a01_andar_selecionado_muda_durante_a_espera() {
    mudando("outro andar", "ApertarSim", |j| {
        j.selecionado = 100;
        j.redesenhar();
    });
    mudando("dois andares", "ApertarSim", |j| j.pagina().janela.as_mut().unwrap().andares[0].selecionado = true);
}

#[test]
fn a01_janela_ou_caixa_da_pessoa_fica_intocada() {
    let j = sem_sim("mercado", |j| j.pagina().modal = Some(Modal::Outra));
    assert!(j.log.is_empty());
    let j = sem_sim("torre aberta pela pessoa", |j| j.janela(None));
    assert!(j.log.is_empty());
    let j = sem_sim("caixa já aberta", |j| {
        let c = Caixa { id: 1, criada_por: None, textos: textos(30, 3, 10), sim: Controle::Livre };
        j.pagina().confirmacao = Some(Confirmacao::Aberta { caixa: c });
    });
    assert!(j.log.is_empty());
}

#[test]
fn a02_desligar_reduzir_ampliar_ou_passar_da_hora_interrompe() {
    for acao in ["Curar", "ApertarSim"] {
        let ferido = |j: &mut Jogo| j.hp(12, Some(40.0));
        for (nome, muda) in [
            ("desligar", (|j| j.pref(|p| p.entrada = false)) as fn(&mut Jogo)),
            ("ampliar", |j| j.r.ampliada = true),
        ] {
            let j = sem_sim(nome, |j| {
                ferido(j);
                j.antes = quando(acao, muda);
            });
            assert_eq!(j.conta("recarga"), 0);
        }
    }
    // Reduzir o alvo: a tentativa de 30 morre; a próxima, dez minutos depois, é de 10.
    let mut j = Jogo::novo();
    j.antes = quando("IrAoCentro", |j| j.pref(|p| p.alvo = 10));
    j.rodar(120_000);
    assert_eq!(j.sim(), 0);
    j.rodar(10 * MINUTO);
    assert_eq!((j.sim(), j.conta("sim 10")), (1, 1), "{:?}", j.log);
    // Já com a marca do dia gravada, a automática não volta: só a pessoa decide.
    let mut j = Jogo::novo();
    j.antes = quando("ApertarSim", |j| j.pref(|p| p.alvo = 10));
    j.rodar(HORA);
    assert_eq!(j.sim(), 0);
    assert!(matches!(j.reg.consultar("ana", DIA), Situacao::Tentada(_)));
    // 17h29min59 → 17h30.
    let mut j = Jogo::em(INICIO - HORA + DIA_MS - 30 * MINUTO - 61_000);
    j.rodar(60_500);
    assert!(j.conta("abrir") >= 1, "começou dentro da hora: {:?}", j.log);
    j.rodar(120_000);
    assert_eq!(j.sim(), 0, "{:?}", j.log);
}

#[test]
fn a03_conta_nova_no_mesmo_numero_nao_herda_nada() {
    // Sem mudar a preferência: a máquina de Ana morre e Bia começa do zero.
    let mut j = Jogo::novo();
    j.hp(12, Some(40.0));
    j.antes = quando("Curar", |j| {
        j.r.view += 1;
        j.r.documento += 1;
        j.reconectar("Bia");
        j.local(Local::Hunt { hunt: "rota-9".into() });
    });
    j.rodar(61_000);
    let ate_aqui = j.log.len();
    j.rodar(30_000);
    assert_eq!(j.log.len(), ate_aqui);
    assert_eq!(j.fase(), Fase::Ociosa);
    j.rodar(120_000);
    assert_eq!(j.log.len(), ate_aqui, "quem ligou foi Ana");
    j.ligar_para("Bia");
    j.rodar(120_000);
    assert_eq!(j.sim(), 1, "Bia ligou: tem a vez dela");
    assert_eq!(j.reg.consultar("ana", DIA), Situacao::Livre);
    assert_eq!(j.reg.consultar("bia", DIA), Situacao::Feita);
    j.centro();
    j.rodar(30_000);
    assert_eq!(j.log.last().unwrap(), "recarga rota-9", "nunca a hunt de Ana");
}

#[test]
fn a03_espera_do_fim_da_subida_nao_recarrega_a_outra_conta() {
    let mut j = na_torre();
    j.centro();
    j.rodar(4_000);
    assert_eq!(j.fase(), Fase::Voltando);
    j.reconectar("Bia");
    j.centro();
    j.rodar(50_000);
    assert_eq!(j.conta("recarga"), 0);
}

#[test]
fn a04_estado_antigo_apos_desconectar_nao_serve() {
    let j = sem_sim("caiu antes do horário", |j| {
        j.centro();
        j.rodar(1_000);
        j.r.conectado = false;
    });
    assert!(j.log.is_empty());
    // Reabriu, mas o welcome não disse o lugar: vale o silêncio, não o antigo.
    let j = sem_sim("welcome sem estado", |j| {
        j.centro();
        j.rodar(1_000);
        j.r.conexao += 1;
        j.r.conectado_em = j.r.agora + 250;
        j.r.ultimo_estado_em = j.r.agora;
    });
    assert!(j.log.is_empty(), "{:?}", j.log);
}

#[test]
fn a04_andar_congelado_atravessando_18h_nao_marca_o_dia_novo() {
    let mut j = Jogo::em(INICIO - HORA - MINUTO); // 17h59
    j.pref(|p| p.entrada = false);
    j.na_torre(9);
    j.rodar(3 * MINUTO);
    assert_eq!(j.conta("feita"), 0);
    // Entrou às 17h59 vista pelo app: o dia é o da entrada.
    let mut j = Jogo::em(INICIO - HORA - MINUTO);
    j.pref(|p| p.entrada = false);
    j.rodar(30_000);
    j.na_torre(1);
    j.rodar(3 * MINUTO);
    assert_eq!(j.reg.consultar("ana", "2026-12-04"), Situacao::Feita);
    assert_eq!(j.reg.consultar("ana", DIA), Situacao::Livre);
}

#[test]
fn a05_andar_ou_lugar_ilegivel_nao_e_fim_da_subida() {
    let mut j = na_torre();
    for l in [None, Some(Local::Torre { subida: 1, andar: None })] {
        j.r.local = l.map(|l| lido(l, j.r.agora));
        j.rodar(5 * MINUTO);
        assert_eq!((j.fase(), j.log.len()), (Fase::NaTorre, 0));
    }
}

#[test]
fn a05_torre_que_reaparece_cancela_a_volta() {
    let mut j = na_torre();
    j.centro();
    j.rodar(4_000);
    j.na_torre(9);
    j.rodar(60_000);
    assert_eq!((j.fase(), j.log.len()), (Fase::NaTorre, 0));
}

#[test]
fn a05_confirmacao_atrasada_vira_duvida_sem_segunda_tentativa() {
    let mut j = Jogo::novo();
    j.entra = false;
    j.rodar(90_000);
    assert_eq!((j.sim(), j.fase()), (1, Fase::Ociosa));
    assert!(j.torre.aviso_entrada().contains("não mostrou a Torre"));
    assert_eq!(j.conta("recarga"), 0, "sem prova de falha, não recarrega");
    j.na_torre(1);
    j.rodar(1_000);
    assert_eq!(j.reg.consultar("ana", DIA), Situacao::Feita, "apareceu depois: reconcilia");
    j.rodar(2 * HORA);
    assert_eq!(j.sim(), 1);
}

#[test]
fn a06_bloqueio_pausa_tudo_e_so_volta_com_estado_novo() {
    let mut j = Jogo::novo();
    j.centro();
    j.r.bloqueado = true;
    j.rodar(2 * MINUTO);
    assert!(j.log.is_empty());
    assert!(pedir(&mut j, ENTRAR).is_err() && pedir(&mut j, Pedido::Conferir).is_err());
    j.r.bloqueado = false;
    j.r.epoca += 1;
    j.rodar(30 * MINUTO);
    assert!(j.log.is_empty(), "sem o jogo repetir o lugar: {:?}", j.log);
    j.centro();
    j.rodar(20 * MINUTO);
    assert_eq!(j.sim(), 1, "lugar e, pela enfermeira, a equipe voltaram a ser provados: {:?}", j.log);
    assert_eq!(j.conta("curar"), 1);
}

#[test]
fn a10_sem_cura_confirmada_nao_entra() {
    for c in [Controle::Ausente, Controle::Desabilitado, Controle::Coberto, Controle::Repetido, Controle::Oculto] {
        let j = sem_sim("enfermeira", |j| {
            j.hp(12, Some(40.0));
            j.pagina().botoes.curar = c;
        });
        assert_eq!((j.conta("curar"), j.conta("recarga")), (0, 1), "volta para a hunt: {:?}", j.log);
    }
    let j = sem_sim("cura sem efeito", |j| {
        j.hp(12, Some(40.0));
        j.cura_funciona = false;
    });
    assert_eq!(j.conta("curar"), 1, "um clique, sem insistir");
}

#[test]
fn a11_recompensa_nunca_recebe_clique_e_impede_a_recarga() {
    for tela in [Recompensa::Outra, Recompensa::Escolha] {
        let mut j = na_torre();
        j.centro();
        j.pagina().recompensa = Some(tela);
        j.rodar(5 * MINUTO);
        assert!(j.log.is_empty(), "{:?}", j.log);
        assert!(j.torre.aviso_entrada().contains("tela aberta"));
    }
    // Tela que surge só no fim da espera.
    let mut j = na_torre();
    j.centro();
    j.rodar(7_000);
    j.pagina().recompensa = Some(Recompensa::Outra);
    j.rodar(60_000);
    assert!(j.log.is_empty());
}

// ---- Revisões G8 ----

#[test]
fn g1_aviso_de_ana_nao_aparece_para_bia() {
    let mut j = Jogo::novo();
    j.entra = false;
    j.rodar(90_000);
    let aviso = j.torre.aviso_entrada();
    assert!(aviso.contains("confira a conta"));
    j.pref(|p| p.entrada = false);
    j.r.conectado = false;
    j.rodar(1_000);
    j.reconectar("Ana");
    j.rodar(1_000);
    assert_eq!(j.torre.aviso_entrada(), aviso, "a mesma pessoa continua vendo");
    j.r.conectado = false;
    j.rodar(1_000);
    j.reconectar("Bia");
    j.rodar(1_000);
    assert_eq!(j.torre.aviso_entrada(), "");
}

#[test]
fn g1_toque_em_qualquer_ponto_desde_antes_do_primeiro_efeito() {
    let j = mudando("toque ao selecionar", "SelecionarAndar", |j| j.pagina().toques += 1);
    assert_eq!(j.conta("entrar"), 0);
}

#[test]
fn g1_desligar_e_religar_durante_a_cura_nao_retoma() {
    let j = sem_sim("rev", |j| {
        j.hp(12, Some(40.0));
        j.antes = quando("Curar", |j| {
            j.pref(|p| p.entrada = false);
            j.pref(|p| p.entrada = true);
        });
    });
    assert_eq!(j.conta("curar"), 0);
}

#[test]
fn g1_centro_vira_arena_durante_a_cura() {
    let j = sem_sim("arena", |j| {
        j.hp(12, Some(40.0));
        j.depois = quando("Curar", |j| j.local(Local::Outro));
    });
    assert_eq!((j.conta("recarga"), j.conta("abrir")), (0, 1));
}

#[test]
fn g1_marca_de_ana_nao_vale_para_bia() {
    let mut j = na_torre();
    j.centro();
    j.rodar(1_000);
    j.estado = Some(EstadoEntrada::Livre);
    j.tokens = 10;
    j.reconectar("Bia");
    j.ligar_para("Bia");
    j.rodar(120_000);
    assert_eq!(j.sim(), 1, "{:?}", j.log);
    assert_eq!(j.reg.consultar("bia", DIA), Situacao::Feita);
}

#[test]
fn g1_nunca_fica_preso_ocupado() {
    for acao in ["AbrirTorre", "IrAoCentro", "Curar", "ApertarEntrar", "ApertarSim"] {
        let mut j = Jogo::novo();
        j.hp(12, Some(40.0));
        // O clique "sai" e nada mais acontece no jogo.
        j.depois = quando(acao, |j| {
            j.fechar();
            j.pagina().confirmacao = Some(Confirmacao::Nenhuma);
            j.hp(12, Some(40.0));
            j.local(if j.conta("centro") > 0 && j.log.last().unwrap() != "centro" { Local::Centro } else { Local::Hunt { hunt: "rota-1".into() } });
            j.entra = false;
            j.cura_funciona = false;
        });
        j.rodar(60_000 + 5 * MINUTO);
        assert_eq!(j.fase(), Fase::Ociosa, "{acao}: {:?}", j.log);
        assert!(j.sim() <= 1);
    }
}

#[test]
fn g1_entrada_manual_com_automatica_desligada_tambem_volta() {
    let mut j = Jogo::novo();
    j.pref(|p| p.entrada = false);
    j.rodar(1_000);
    pedir(&mut j, ENTRAR).unwrap();
    j.rodar(20_000);
    assert_eq!(j.sim(), 1);
    j.centro();
    j.rodar(80_000);
    assert_eq!(j.conta("recarga rota-1"), 1);
}

#[test]
fn g2_caixa_que_apareceu_antes_do_entrar_nao_e_aceita() {
    mudando("caixa antes", "ApertarEntrar", |j| {
        let c = Caixa { id: 9, criada_por: None, textos: textos(30, 3, 10), sim: Controle::Livre };
        j.pagina().confirmacao = Some(Confirmacao::Aberta { caixa: c });
    });
    sem_sim("clique sem efeito e caixa alheia", |j| {
        j.depois = quando("ApertarEntrar", |j| j.caixa().criada_por = None);
    });
}

#[test]
fn g2_preco_ou_saldo_que_muda_em_qualquer_momento() {
    for acao in ["FecharTorre", "SelecionarAndar", "ApertarEntrar", "GravarTentativa", "ApertarSim"] {
        let j = mudando("3 → 9", acao, |j| {
            j.custo_por_dez = 3;
            j.redesenhar();
        });
        assert!(j.torre.aviso_entrada().contains("mudou"), "{acao}: {}", j.torre.aviso_entrada());
    }
    let mut j = Jogo::novo();
    j.antes = quando("ApertarSim", |j| j.pagina().janela.as_mut().unwrap().saldo = Some(9));
    j.rodar(120_000);
    assert_eq!(j.sim(), 0);
}

#[test]
fn g2_torre_que_aparece_antes_do_sim_cancela() {
    mudando("já subindo", "ApertarSim", |j| j.na_torre(9));
}

#[test]
fn g2_n1_caixa_nao_reconhecida_nao_recebe_nenhum_botao() {
    let mut j = Jogo::novo();
    j.depois = quando("ApertarEntrar", |j| j.caixa().textos[0] = "Vender tudo?".into());
    j.rodar(70_000);
    assert_eq!(j.log.last().unwrap(), "entrar", "nem Sim, nem Não, nem fechar");
}

#[test]
fn g2_n2_consulta_que_cruza_a_renovacao_e_descartada() {
    let mut j = Jogo::em(INICIO - HORA - 3_000); // 17h59min57
    j.pref(|p| p.entrada = false);
    j.estado = None;
    j.rodar(1_000);
    pedir(&mut j, Pedido::Conferir).unwrap();
    j.rodar(1_000);
    assert_eq!(j.log, ["abrir"]);
    j.avancar(2_000); // 18h00min01, e só então a resposta velha chega
    j.pagina().janela.as_mut().unwrap().estado = Some(EstadoEntrada::Usada);
    j.passo();
    j.rodar(60_000);
    assert_eq!(j.conta("feita"), 0);
    assert!(j.torre.consulta().is_none());
    assert_eq!(j.reg.consultar("ana", DIA), Situacao::Livre);
}

#[test]
fn g2_n3_desligar_durante_a_subida_encerra_sem_ficar_preso() {
    // Divergência decidida: desligar invalida tudo, inclusive a volta.
    let mut j = na_torre();
    j.pref(|p| p.entrada = false);
    j.rodar(1_000);
    j.centro();
    j.rodar(5 * MINUTO);
    assert_eq!((j.fase(), j.log.len()), (Fase::Ociosa, 0));
    // E no meio da espera da volta.
    let mut j = na_torre();
    j.centro();
    j.rodar(4_000);
    j.pref(|p| p.entrada = false);
    j.rodar(5 * MINUTO);
    assert_eq!((j.fase(), j.log.len()), (Fase::Ociosa, 0));
}

#[test]
fn g2_n4_depois_da_duvida_so_a_pessoa_libera() {
    let mut j = Jogo::novo();
    j.entra = false;
    j.rodar(90_000);
    assert_eq!(j.sim(), 1);
    pedir(&mut j, Pedido::Conferir).unwrap();
    j.rodar(10_000);
    assert_eq!(j.torre.consulta().unwrap().estado, EstadoEntrada::Livre);
    j.rodar(2 * HORA);
    assert_eq!(j.sim(), 1, "conferir livre não solta a automática");
    assert_eq!(pedir(&mut j, ENTRAR), Err("entrada já tentada hoje: confira a conta"));
    let Situacao::Tentada(vista) = j.reg.consultar("ana", DIA) else { panic!() };
    let apesar_de = Some(vista.to_owned());
    pedir(&mut j, Pedido::Entrar { apesar_de }).unwrap();
    j.rodar(20_000);
    assert_eq!(j.sim(), 2);
}

// ---- D2 ----

#[test]
fn d_conferir_abre_le_e_fecha_e_nao_age_quando_nao_abre() {
    let mut j = Jogo::novo();
    j.pref(|p| p.entrada = false);
    j.rodar(500);
    pedir(&mut j, Pedido::Conferir).unwrap();
    j.rodar(10_000);
    assert_eq!(j.log, ["abrir", "fechar"]);
    let k = j.torre.consulta().unwrap();
    assert_eq!((k.estado, k.pode_pagar), (EstadoEntrada::Livre, Some(true)));

    let mut j = Jogo::novo();
    j.pref(|p| p.entrada = false);
    j.rodar(500);
    j.depois = quando("AbrirTorre", |j| j.fechar()); // o clique não abriu nada
    pedir(&mut j, Pedido::Conferir).unwrap();
    j.rodar(20_000);
    assert_eq!((j.log.len(), j.fase()), (1, Fase::Ociosa));
    assert!(j.torre.consulta().is_none(), "falha ao abrir não vira leitura");
}

#[test]
fn d_confirmacao_em_voo_sobrevive_a_qualquer_perda_de_resposta() {
    type Perde = fn(&mut Jogo);
    let perdas: [Perde; 6] = [
        |j| j.reconectar("Ana"),
        |j| j.pref(|_| ()),
        |j| j.r.epoca += 1,
        |j| j.r.documento += 1,
        |j| j.pagina().toques += 1,
        |j| j.fechar(),
    ];
    for perde in perdas {
        let mut j = Jogo::novo();
        j.entra = false;
        j.depois = quando("ApertarSim", perde);
        j.rodar(70_000);
        assert_eq!(j.sim(), 1);
        j.centro();
        j.curar_todos();
        for _ in 0..12 {
            j.rodar(11 * MINUTO);
            j.centro();
        }
        assert_eq!(j.sim(), 1, "nunca a segunda");
    }
}

#[test]
fn d_4_estado_vazio_depois_do_silencio_nao_renova_o_antigo() {
    let j = sem_sim("estado {}", |j| {
        j.centro();
        j.rodar(1_000);
        j.r.agora += 61_000; // silêncio; depois mensagens de estado que não dizem o lugar
    });
    assert!(j.log.is_empty(), "{:?}", j.log);
}

#[test]
fn d_4_sonda_do_jogador_anterior_nao_serve() {
    let j = sem_sim("Velho", |j| {
        j.r.jogador_conexao = None; // welcome sem nome
        j.r.jogador_pagina = Some("Velho".into());
    });
    assert!(j.log.is_empty());
}

#[test]
fn d_5_hunt_nova_na_segunda_cura_nao_e_sobrescrita() {
    let mut j = na_torre();
    j.hp(11, Some(10.0));
    j.centro();
    j.depois = quando("Curar", |j| j.local(Local::Hunt { hunt: "rota-2".into() }));
    j.rodar(60_000);
    assert_eq!(j.log, ["curar"]);
}

#[test]
fn d_6_bloqueio_com_a_janela_carregando_nao_fecha_nada() {
    let mut j = Jogo::novo();
    j.estado = None;
    j.rodar(1_000);
    pedir(&mut j, Pedido::Conferir).unwrap();
    j.rodar(1_000);
    j.r.bloqueado = true;
    j.pagina().janela.as_mut().unwrap().estado = Some(EstadoEntrada::Livre);
    j.rodar(30_000);
    assert_eq!(j.log, ["abrir"]);
}

#[test]
fn d_7_equipe_incompleta_nao_autoriza() {
    type Muda = fn(&mut Jogo);
    let casos: [Muda; 4] = [
        |j| j.hp(11, None),
        |j| {
            j.r.equipe.as_mut().unwrap().membros.remove(0); // sobrou um subconjunto
        },
        |j| j.r.equipe = None,
        |j| j.r.equipe.as_mut().unwrap().membros[0].hp_max = None,
    ];
    for muda in casos {
        mudando("equipe", "ApertarSim", muda);
    }
}

// ---- Opus r1 ----

#[test]
fn o1_a1_equipe_perde_a_condicao_depois_da_cura() {
    for acao in ["SelecionarAndar", "ApertarEntrar", "GravarTentativa", "ApertarSim"] {
        for hp in [Some(0.0), Some(99.0), None] {
            mudando("ferido", acao, move |j| j.hp(11, hp));
        }
    }
    // Manual também.
    sem_sim("manual ferido", |j| {
        j.pref(|p| p.entrada = false);
        j.rodar(500);
        j.antes = quando("ApertarSim", |j| j.hp(11, Some(0.0)));
        pedir(j, ENTRAR).unwrap();
    });
}

#[test]
fn o1_a2_preco_ou_saldo_ilegivel_nem_sai_da_hunt() {
    type Muda = fn(&mut JanelaTorre);
    let casos: [(&str, Muda); 5] = [
        ("sem saldo", |w| w.saldo = None),
        ("um custo ilegível", |w| w.andares[6].custo = None),
        ("custo zero", |w| w.andares[2].custo = Some(0)),
        ("andar repetido", |w| w.andares[0].alvo = 30),
        ("sem andares", |w| w.andares.clear()),
    ];
    for (nome, muda) in casos {
        let j = sem_sim(nome, |j| {
            j.depois = Some(Box::new(move |j, a| {
                if *a == Acao::AbrirTorre {
                    muda(j.pagina().janela.as_mut().unwrap());
                }
            }));
        });
        assert_eq!(j.log, ["abrir", "fechar"], "{nome}");
    }
    // Só na segunda abertura.
    let mut n = 0;
    let j = sem_sim("segunda abertura", |j| {
        j.depois = Some(Box::new(move |j, a| {
            n += usize::from(*a == Acao::AbrirTorre);
            if n == 2 && *a == Acao::AbrirTorre {
                j.pagina().janela.as_mut().unwrap().saldo = None;
            }
        }));
    });
    assert_eq!((j.conta("abrir"), j.conta("andar")), (2, 0));
}

#[test]
fn o1_a3_mesmo_jogador_em_outra_conta_nao_tenta_de_novo() {
    let mut a = Jogo::novo();
    a.entra = false;
    a.rodar(90_000);
    assert_eq!(a.sim(), 1);
    // App reiniciado: registro lido do disco, Ana agora na conta 1.
    let mut b = Jogo::em(a.r.agora);
    b.reg = Registro::ler(a.reg.para_json().as_ref(), None);
    b.torre = Torre::com_versoes(1, &[HOMOLOGADA]);
    b.r.conta = 1;
    b.r.jogador_conexao = Some(" ANA".into());
    b.rodar(2 * HORA);
    assert!(b.log.is_empty(), "{:?}", b.log);
    // Bia, no mesmo registro, tem a vez dela.
    b.reconectar("Bia");
    b.ligar_para("Bia");
    b.rodar(120_000);
    assert_eq!(b.sim(), 1);
}

#[test]
fn o1_a3_duas_contas_ao_mesmo_tempo_so_uma_confirma() {
    let (mut a, mut b) = (Jogo::novo(), Jogo::novo());
    b.torre = Torre::com_versoes(1, &[HOMOLOGADA]);
    b.r.conta = 1;
    for _ in 0..600 {
        for (x, y) in [(true, false), (false, true)] {
            let (este, outro) = if x { (&mut a, &mut b) } else { (&mut b, &mut a) };
            let _ = y;
            este.avancar(250);
            este.passo();
            outro.reg = este.reg.clone(); // um registro só no disco
        }
    }
    assert_eq!(a.sim() + b.sim(), 1, "{:?} {:?}", a.log, b.log);
}

#[test]
fn o1_a3_registro_de_outra_posicao_apos_a_caixa_veta() {
    for quando_ in ["GravarTentativa", "ApertarSim"] {
        mudando("outra conta gravou", quando_, |j| {
            let a = Acao::GravarTentativa { jogador: "ana".into(), dia: DIA.into(), tentativa: "outra".into(), refazer: tentada(&j.reg) };
            j.reg = j.reg.com(&a).unwrap();
        });
    }
}

#[test]
fn o1_a4_sinal_de_vida_nao_reabilita_estado_antigo() {
    // Só pong e sonda: `ultimo_estado_em` parado.
    let j = sem_sim("pong", |j| {
        j.centro();
        j.rodar(10_000);
        j.estado_vivo = false;
        j.r.toques += 1; // a conta só fica "parada" depois do limite do silêncio
        j.avancar(250);
        j.passo();
        let vista = j.torre.sessao().unwrap().clone();
        j.avancar(61_000);
        assert_eq!(j.torre.pedir(ENTRAR, &vista, &j.r, &j.reg), Err("o jogo parou de mandar o estado"));
    });
    assert!(j.log.is_empty(), "{:?}", j.log);
}

#[test]
fn o1_m1_toque_entre_a_saida_e_o_passo_seguinte() {
    let toques: [fn(&mut Jogo); 3] = [
        |j| j.r.toques += 1,
        |j| j.pagina().toques += 1,
        |j| {
            j.r.toques += 1;
            j.pagina().toques += 1;
        },
    ];
    for toca in toques {
        let mut j = na_torre();
        j.centro();
        toca(&mut j);
        j.rodar(5 * MINUTO);
        assert!(j.log.is_empty());
        assert!(j.torre.aviso_entrada().contains("assumiu"));
    }
    // Durante a subida, com a Torre ainda na tela, mexer não cancela a volta.
    let mut j = na_torre();
    j.r.toques += 3;
    j.pagina().toques += 2;
    j.rodar(1_000);
    j.centro();
    j.rodar(50_000);
    assert!(j.log.is_empty(), "p_b3: espera um minuto sem toque: {:?}", j.log);
    j.rodar(20_000);
    assert_eq!(j.log, ["curar", "recarga rota-1"], "a vida lida já tinha mais de 2 min");
}

#[test]
fn o1_m4_janela_substituta_ou_botao_ambiguo_nao_recebe_clique() {
    let j = sem_sim("substituta", |j| j.depois = quando("AbrirTorre", |j| j.janela(None)));
    assert_eq!(j.log, ["abrir"]);
    // Trocada depois de lida, com a mesma origem declarada.
    let mut j = Jogo::novo();
    j.antes = quando("FecharTorre", |j| {
        let de = j.r.pagina.as_ref().unwrap().janela.as_ref().unwrap().aberta_por;
        j.janela(de);
    });
    j.rodar(120_000);
    assert_eq!(j.log, ["abrir"]);
    for c in [Controle::Repetido, Controle::Coberto, Controle::Oculto, Controle::Desabilitado, Controle::Ausente] {
        let j = sem_sim("botão", |j| j.pagina().botoes.abrir_torre = c);
        assert!(j.log.is_empty());
    }
}

// ---- Opus r2 ----

#[test]
fn o2_a4_prova_parcial_da_equipe_nao_libera_o_sim() {
    // Depois do bloqueio só o membro 11 renova o HP; o 12 fica com o antigo.
    let mut j = Jogo::novo();
    j.centro();
    j.rodar(1_000);
    j.r.epoca += 1;
    j.avancar(250);
    j.passo();
    j.avancar(250);
    j.centro();
    j.cura_funciona = false;
    j.depois = quando("Curar", |j| j.hp(11, Some(100.0)));
    j.rodar(5 * MINUTO);
    assert_eq!((j.conta("curar"), j.sim(), j.conta("entrar")), (1, 0, 0), "{:?}", j.log);
    // Silêncio com a caixa aberta; volta só o lugar.
    for acao in ["GravarTentativa", "ApertarSim"] {
        let j = mudando("silêncio na caixa", acao, |j| {
            j.r.agora += 61_000;
            j.r.ultimo_estado_em = j.r.agora;
            j.pagina().em = 0;
            let agora = j.r.agora;
            j.pagina().em = agora;
            j.centro();
        });
        assert_eq!(j.sim(), 0);
    }
}

#[test]
fn o2_a2_quantia_estranha_na_caixa_para_qualquer_saldo() {
    for tokens in 9..=13 {
        for extra in [3, 7, 9, 10, 12] {
            let mut j = Jogo::novo();
            j.tokens = tokens;
            j.depois = quando("ApertarEntrar", move |j| {
                j.caixa().textos.insert(1, format!("Gasta {extra} Boss Tokens."));
            });
            j.rodar(90_000);
            assert_eq!((j.sim(), j.conta("marca")), (0, 0), "saldo {tokens}, gasta {extra}");
        }
    }
}

#[test]
fn o2_a2_andar_preco_ou_saldo_da_caixa_divergente() {
    let casos: [(usize, &str); 9] = [
        (0, "Vender tudo?"), // D2 N1: mesmos nós, outra pergunta
        (2, "Subir até: Andar 100"),
        (2, "Subir até: Torre inteira"),
        (1, "−9"),
        (1, "3"),
        (3, "Você tem 10 Boss Tokens e fica com 1 depois de entrar."),
        (3, "Você tem 12 Boss Tokens e fica com 7 depois de entrar."),
        (5, "Subir (×9)"),
        (5, "Confirmar"),
    ];
    for (k, texto) in casos {
        for acao in ["GravarTentativa", "ApertarSim"] {
            mudando(texto, acao, move |j| j.caixa().textos[k] = texto.into());
        }
    }
    mudando("texto a menos", "ApertarSim", |j| {
        j.caixa().textos.pop();
    });
    mudando("caixa nova com texto igual", "ApertarSim", |j| j.caixa().id += 1);
}

#[test]
fn o2_n1_entrar_e_comando_pago_mesmo_com_a_automatica_desligada() {
    // Corrige a instrução "não gasta nada": quem não quer gastar usa Conferir.
    let mut j = Jogo::novo();
    j.pref(|p| p.entrada = false);
    j.rodar(500);
    pedir(&mut j, Pedido::Conferir).unwrap();
    j.rodar(DIA_MS / 24);
    assert!(j.ordens.iter().all(|o| !o.acao.gasta()));
    pedir(&mut j, ENTRAR).unwrap();
    j.rodar(20_000);
    assert_eq!(j.sim(), 1);
}

#[test]
fn o2_m2_qualquer_tela_aberta_no_centro_segura_a_recarga() {
    type Abre = fn(&mut Jogo);
    let telas: [(&str, Abre); 6] = [
        ("loot", |j| j.pagina().recompensa = Some(Recompensa::Outra)),
        ("modal", |j| j.pagina().modal = Some(Modal::Outra)),
        ("janela da Torre da pessoa", |j| j.janela(None)),
        ("confirmação", |j| {
            let c = Caixa { id: 5, criada_por: None, textos: vec![], sim: Controle::Livre };
            j.pagina().confirmacao = Some(Confirmacao::Aberta { caixa: c });
        }),
        ("recompensa ilegível", |j| j.pagina().recompensa = None),
        ("modal ilegível", |j| j.pagina().modal = None),
    ];
    for (nome, abre) in telas {
        let mut j = na_torre();
        j.centro();
        abre(&mut j);
        j.rodar(5 * MINUTO);
        assert!(j.log.is_empty(), "{nome}: {:?}", j.log);
        assert_eq!(j.fase(), Fase::Ociosa, "{nome}");
        // E surgindo entre a proposta e a autorização da recarga.
        let mut j = na_torre();
        j.centro();
        j.antes = quando("RecarregarNaHunt", abre);
        j.rodar(5 * MINUTO);
        assert!(j.log.is_empty(), "{nome} no despacho: {:?}", j.log);
    }
}

#[test]
fn o2_m1_documento_novo_apos_a_saida_nao_herda_a_volta() {
    let mut j = na_torre();
    j.r.documento += 1;
    j.pagina().toques = 0; // a escuta anterior sumiu
    j.reconectar("Ana");
    j.centro();
    j.rodar(5 * MINUTO);
    assert!(j.log.is_empty());
}

// ---- Marca antes do gasto ----

#[test]
fn disco_que_falha_impede_o_sim() {
    let j = sem_sim("disco parado desde o começo", |j| j.disco_falha = true);
    assert_eq!(j.log, ["abrir", "fechar", "ensaio"], "p_b5: nem sai da hunt");
    let j = sem_sim("disco parou depois do ensaio", |j| j.depois = quando("IrAoCentro", |j| j.disco_falha = true));
    assert_eq!(j.conta("marca"), 1);
}

#[test]
fn registro_em_duvida_impede_a_entrada() {
    let salvo = serde_json::json!([1]);
    let j = sem_sim("ilegível", |j| j.reg = Registro::ler(Some(&salvo), None));
    assert!(j.log.is_empty());
    let antigo = serde_json::json!([DIA, "", "", ""]);
    let j = sem_sim("dia da 1.3 sem dono", |j| j.reg = Registro::ler(None, Some(&antigo)));
    assert!(j.log.is_empty());
}

#[test]
fn entrada_usada_no_jogo_vira_feita_e_nao_insiste() {
    let mut j = Jogo::novo();
    j.estado = Some(EstadoEntrada::Usada);
    j.rodar(3 * HORA);
    assert_eq!(j.log, ["abrir", "feita", "fechar"]);
}

#[test]
fn falha_no_centro_fecha_a_propria_janela_e_volta() {
    let mut n = 0;
    let mut j = Jogo::novo();
    j.depois = Some(Box::new(move |j, a| {
        n += usize::from(*a == Acao::AbrirTorre);
        if n == 2 && *a == Acao::AbrirTorre {
            j.custo_por_dez = 3;
            j.redesenhar();
        }
    }));
    j.rodar(120_000);
    assert_eq!(j.log, ["abrir", "fechar", "ensaio", "centro", "abrir", "fechar", "recarga rota-1"]);
}

#[test]
fn volta_espera_a_conta_ampliada_ou_ocupada_e_desiste() {
    for muda in [(|j| j.r.ampliada = true) as fn(&mut Jogo), |j| j.r.outra_automacao = true] {
        let mut j = na_torre();
        muda(&mut j);
        j.centro();
        j.rodar(5 * MINUTO);
        assert_eq!((j.log.len(), j.fase()), (0, Fase::Ociosa));
    }
}

#[test]
fn escolhido_desmaiado_no_fim_cura_devolve_e_so_entao_volta() {
    let mut j = Jogo::novo();
    j.pref(|p| p.troca = true);
    j.notas = vec![(11, 100.0), (12, 200.0)];
    j.rodar(80_000);
    assert_eq!((j.fase(), j.conta("troca 12")), (Fase::NaTorre, 1), "{:?}", j.log);
    j.log.clear();
    j.hp(11, Some(0.0));
    j.hp(12, Some(0.0));
    j.centro();
    j.rodar(2 * MINUTO);
    assert_eq!(j.log, ["curar", "troca 11", "recarga rota-1"]);
}

#[test]
fn caixa_certa_mas_tela_ou_estado_mudou() {
    for acao in ["GravarTentativa", "ApertarSim"] {
        mudando("entrada usada", acao, |j| j.pagina().janela.as_mut().unwrap().estado = Some(EstadoEntrada::Usada));
        mudando("recompensa por cima", acao, |j| j.pagina().recompensa = Some(Recompensa::Outra));
        for c in [Controle::Coberto, Controle::Desabilitado, Controle::Repetido, Controle::Oculto, Controle::Ausente] {
            mudando("Sim indisponível", acao, move |j| j.caixa().sim = c);
        }
    }
}

#[test]
fn sim_exige_leitura_do_ultimo_segundo() {
    let mut j = Jogo::novo();
    while j.conta("marca") == 0 {
        j.rodar(250);
    }
    j.avancar(1); // leitura depois da marca…
    j.r.agora += 1_001; // …que já envelheceu
    j.r.ultimo_estado_em = j.r.agora;
    assert!(j.torre.passo(Some(&j.r), &j.reg).is_none());
    j.avancar(1);
    assert!(j.torre.passo(Some(&j.r), &j.reg).unwrap().acao().gasta());
}

#[test]
fn entrada_vista_por_cima_da_renovacao_nao_marca_dia_nenhum() {
    let mut j = Jogo::em(INICIO - HORA - 250);
    j.pref(|p| p.entrada = false);
    j.passo();
    j.avancar(500); // 18h00min00s250: não dá para saber de que lado foi
    j.na_torre(1);
    j.rodar(3 * MINUTO);
    assert_eq!(j.conta("feita"), 0);
}

#[test]
fn centro_dito_antes_da_torre_nao_e_fim_da_subida() {
    let mut j = na_torre();
    let em = j.r.local.as_ref().unwrap().em;
    j.r.local = Some(lido(Local::Centro, em - 5));
    j.rodar(5 * MINUTO);
    assert_eq!((j.fase(), j.log.len()), (Fase::NaTorre, 0));
}

#[test]
fn janela_que_sobra_na_subida_so_fecha_se_ninguem_mexeu() {
    for (toque, espera) in [(false, 2), (true, 1)] {
        let mut j = Jogo::novo();
        let guardada = std::rc::Rc::new(std::cell::RefCell::new(None));
        let g = guardada.clone();
        j.antes = quando("ApertarSim", move |j| *g.borrow_mut() = j.pagina().janela.clone());
        j.depois = quando("ApertarSim", move |j| {
            j.pagina().modal = Some(Modal::Torre);
            j.pagina().janela = guardada.borrow_mut().take();
            j.r.toques += u64::from(toque);
        });
        j.rodar(120_000);
        assert_eq!((j.sim(), j.conta("fechar")), (1, espera), "toque {toque}: {:?}", j.log);
    }
}

// ---- Pré-revisão de 25/12 ----

#[test]
fn p_a1_versao_que_deixa_de_ser_a_homologada_para_tudo() {
    for acao in ["AbrirTorre", "GravarEnsaio", "IrAoCentro", "SelecionarAndar", "ApertarEntrar", "GravarTentativa", "ApertarSim"] {
        for versao in [Some("teste-2"), None] {
            let mut j = Jogo::novo();
            let feitas = std::rc::Rc::new(std::cell::Cell::new(0));
            let f = feitas.clone();
            j.antes = quando(acao, move |j| {
                f.set(j.log.len());
                j.pagina().versao_jogo = versao.map(str::to_owned);
            });
            j.rodar(HORA);
            assert_eq!((j.sim(), j.log.len()), (0, feitas.get()), "{versao:?} em {acao}: {:?}", j.log);
        }
    }
}

#[test]
fn p_a2_automatica_so_vale_para_quem_ligou() {
    for de in [None, Some("Bia".to_owned())] {
        let j = sem_sim("ligada por outro", |j| j.r.preferencias.entrada_de = de);
        assert!(j.log.is_empty());
        assert!(j.torre.aviso_entrada().contains("ligue de novo"));
    }
    // A autorização some no meio, mesmo que a revisão não tenha mudado.
    for acao in ["IrAoCentro", "GravarTentativa", "ApertarSim"] {
        mudando("sem autorização", acao, |j| j.r.preferencias.entrada_de = None);
    }
    // Bia entra na conta sem ninguém mexer na opção.
    let j = sem_sim("Bia no lugar de Ana", |j| j.reconectar("Bia"));
    assert!(j.log.is_empty());
    // Maiúscula e espaço não fazem outro jogador.
    let mut j = Jogo::novo();
    j.r.preferencias.entrada_de = Some(" ANA ".into());
    j.rodar(120_000);
    assert_eq!(j.sim(), 1);
}

#[test]
fn p_a2_botao_so_vale_para_a_sessao_da_tela() {
    type Muda = fn(&mut Jogo);
    let casos: [Muda; 3] = [|j| j.reconectar("Bia"), |j| j.reconectar("Ana"), |j| j.r.epoca += 1];
    for muda in casos {
        for pedido in [ENTRAR, Pedido::Conferir] {
            let mut j = Jogo::novo();
            j.pref(|p| p.entrada = false);
            j.rodar(1_000);
            let vista = j.torre.sessao().unwrap().clone();
            muda(&mut j);
            assert_eq!(j.torre.pedir(pedido, &vista, &j.r, &j.reg), Err("a conta mudou desde que você apertou"));
            j.rodar(60_000);
            assert!(j.log.is_empty());
        }
    }
}

#[test]
fn p_m1_jogador_novo_na_mesma_conexao_nao_herda_lugar_nem_vida() {
    let mut j = Jogo::novo();
    j.rodar(1_000);
    j.r.jogador_conexao = Some("Bia".into());
    j.r.jogador_pagina = Some("Bia".into());
    j.ligar_para("Bia");
    j.rodar(5 * MINUTO);
    assert!(j.log.is_empty(), "o lugar era de Ana: {:?}", j.log);
    j.local(Local::Hunt { hunt: "rota-9".into() });
    j.rodar(20_000);
    assert_eq!((j.conta("curar"), j.sim()), (1, 1), "a vida também: {:?}", j.log);
    j.centro();
    j.rodar(20_000);
    assert_eq!(j.log.last().unwrap(), "recarga rota-9");
}

#[test]
fn p_m2_vida_ou_lugar_de_horas_atras_passa_pela_enfermeira() {
    for no_centro in [false, true] {
        let mut j = Jogo::novo();
        j.pref(|p| p.hora = 23);
        if no_centro {
            j.centro();
        }
        j.rodar(4 * HORA + 2 * MINUTO); // o jogo fala, mas não repete a vida
        assert_eq!((j.conta("curar"), j.sim()), (1, 1), "{:?}", j.log);
        assert!(pos(&j, "curar") < pos(&j, "sim 30"));
    }
    // Vida nova não basta se o Centro foi dito há horas.
    let mut j = Jogo::novo();
    j.centro();
    j.pref(|p| p.hora = 20);
    j.rodar(HORA - 250);
    j.curar_todos();
    j.rodar(MINUTO);
    assert_eq!((j.conta("curar"), j.sim()), (1, 1), "{:?}", j.log);
}

#[test]
fn p_m2_vida_que_envelhece_com_a_caixa_aberta_para() {
    for (idade, espera) in [(119_000, 1), (120_001, 0)] {
        let mut j = Jogo::novo();
        j.pref(|p| p.hora = 20); // conectada há uma hora: a leitura é desta sessão, só é velha
        j.antes = quando("ApertarSim", move |j| {
            let em = j.r.agora - idade;
            j.r.equipe.as_mut().unwrap().membros[1].hp_em = em;
        });
        j.rodar(HORA + MINUTO);
        assert_eq!((j.conta("marca"), j.sim()), (1, espera), "{idade}: {:?}", j.log);
    }
}

#[test]
fn p_m3_duas_maquinas_da_mesma_conta_nao_se_confundem() {
    let (mut a, mut b) = (Jogo::novo(), Jogo::novo());
    // Mesmos retratos no mesmo milissegundo; a marca das duas sai antes de o disco responder.
    for j in [&mut a, &mut b] {
        j.depois = quando("GravarEnsaio", |j| j.disco_falha = true);
    }
    let marca = |j: &Jogo| j.ordens.iter().find(|o| matches!(o.acao, Acao::GravarTentativa { .. })).map(|o| o.acao.clone());
    while marca(&a).is_none() || marca(&b).is_none() {
        a.avancar(250);
        b.avancar(250);
        let (x, y) = (a.torre.passo(Some(&a.r), &a.reg), b.torre.passo(Some(&b.r), &b.reg));
        assert_eq!(x.is_some(), y.is_some());
        let (Some(x), Some(y)) = (x, y) else { continue };
        assert_ne!(x, y, "a intenção de uma não é a da outra");
        for (j, i) in [(&mut a, x), (&mut b, y)] {
            j.avancar(1);
            let o = j.torre.autorizar(i, &j.r, &j.reg).unwrap();
            let acao = o.acao.clone();
            j.executar(&o);
            j.ordens.push(o);
            if let Some(mut f) = j.depois.take() {
                f(j, &acao);
                j.depois = Some(f);
            }
        }
    }
    let disco = a.reg.com(&marca(&a).unwrap()).unwrap();
    assert!(disco.com(&marca(&b).unwrap()).is_err());
    (a.reg, b.reg) = (disco.clone(), disco);
    a.rodar(60_000);
    b.rodar(60_000);
    assert_eq!((a.sim(), b.sim()), (1, 0), "{:?} {:?}", a.log, b.log);
}

#[test]
fn p_m4_apesar_da_duvida_so_vale_para_a_tentativa_vista() {
    let refazer = |id: &str| Pedido::Entrar { apesar_de: Some(id.into()) };
    let gravar = |id: &str, refazer| Acao::GravarTentativa { jogador: "ana".into(), dia: DIA.into(), tentativa: id.into(), refazer };
    // Sem marca nenhuma, não há dúvida a passar por cima.
    let mut j = Jogo::novo();
    assert_eq!(pedir(&mut j, refazer("t1")), Err("a tentativa que você viu não é mais a do dia"));
    // A marca é outra: a pessoa não viu essa.
    j.reg = j.reg.com(&gravar("t2", None)).unwrap();
    assert!(pedir(&mut j, refazer("t1")).is_err());
    assert!(j.reg.com(&gravar("t3", Some("t1".into()))).is_err(), "nem na gravação");
    // Outra conta tenta no meio do pedido.
    for acao in ["ApertarEntrar", "GravarTentativa", "ApertarSim"] {
        let mut j = Jogo::novo();
        j.reg = j.reg.com(&gravar("t1", None)).unwrap();
        j.antes = quando(acao, |j| {
            let a = Acao::GravarTentativa { jogador: "ana".into(), dia: DIA.into(), tentativa: "t2".into(), refazer: tentada(&j.reg) };
            j.reg = j.reg.com(&a).unwrap();
        });
        pedir(&mut j, refazer("t1")).unwrap();
        j.rodar(60_000);
        assert_eq!(j.sim(), 0, "{acao}: {:?}", j.log);
        assert_eq!(j.reg.consultar("ana", DIA), Situacao::Tentada("t2"));
    }
}

#[test]
fn p_m5_preco_fora_da_tabela_homologada_nao_e_pago() {
    let mut j = Jogo::novo();
    (j.custo_por_dez, j.tokens) = (1_000, 100_000);
    j.rodar(5 * MINUTO);
    assert_eq!(j.log, ["abrir", "fechar"]);
    // Um só andar diferente, mesmo que não seja o escolhido, já é outra tabela.
    let mut j = Jogo::novo();
    j.depois = quando("AbrirTorre", |j| j.pagina().janela.as_mut().unwrap().andares[6].custo = Some(11));
    j.rodar(5 * MINUTO);
    assert_eq!(j.log, ["abrir", "fechar"]);
    // Mais barato também não foi conferido.
    let mut j = Jogo::novo();
    j.torre = Torre::com_versoes(0, &[Homologacao { precos: &[(10, 2), (20, 4), (30, 6)], ..HOMOLOGADA }]);
    j.rodar(5 * MINUTO);
    assert_eq!(j.sim(), 0);
}

#[test]
fn p_b1_entrada_nao_comeca_perto_das_18h() {
    for (falta, espera) in [(5 * MINUTO, false), (1_000, false), (6 * MINUTO, true)] {
        let mut j = Jogo::em(INICIO - HORA - falta);
        j.pref(|p| p.entrada = false);
        assert_eq!(pedir(&mut j, ENTRAR).is_ok(), espera, "faltando {falta} ms");
        j.rodar(20_000);
        assert_eq!(j.sim(), usize::from(espera));
        assert!(pedir(&mut Jogo::em(INICIO - HORA - falta), Pedido::Conferir).is_ok());
    }
}

#[test]
fn p_b2_cura_que_nunca_confirma_desiste_na_quinta_vez() {
    let mut j = Jogo::novo();
    j.hp(12, Some(40.0));
    j.cura_funciona = false;
    j.depois = Some(Box::new(|j, a| {
        if matches!(a, Acao::RecarregarNaHunt { .. }) {
            j.local(Local::Hunt { hunt: "rota-1".into() });
        }
    }));
    j.rodar(20 * HORA);
    assert_eq!((j.conta("centro"), j.conta("recarga")), (5, 5));
    j.pref(|_| ()); // mexer em opção não zera o limite
    j.rodar(HORA);
    assert_eq!(j.conta("centro"), 5);
    j.rodar(3 * HORA);
    assert!(j.conta("centro") > 5, "dia novo, limite novo");
}

#[test]
fn p_b7_usada_com_o_disco_parado_abre_a_janela_uma_vez() {
    let mut j = Jogo::novo();
    j.estado = Some(EstadoEntrada::Usada);
    j.disco_falha = true;
    j.rodar(12 * HORA);
    assert_eq!(j.conta("abrir"), 1);
    assert!(j.conta("feita") > 1, "continua tentando gravar");
}

#[test]
fn p_b8_subida_que_atravessa_as_18h_nao_marca_o_dia_novo() {
    type Pisca = fn(&mut Jogo);
    let casos: [(&str, Pisca); 3] = [
        ("outro lugar", |j| j.local(Local::Outro)),
        ("centro por um instante, mesma subida", |j| j.centro()),
        ("outro lugar depois de reconectar", |j| {
            j.reconectar("Ana");
            j.local(Local::Outro);
        }),
    ];
    for (nome, pisca) in casos {
        let mut j = Jogo::em(INICIO - HORA - MINUTO);
        j.pref(|p| p.entrada = false);
        j.na_torre(3);
        j.rodar(2 * MINUTO);
        pisca(&mut j);
        j.rodar(1_000);
        j.na_torre(4);
        j.rodar(MINUTO);
        assert_eq!(j.reg.consultar("ana", DIA), Situacao::Livre, "{nome}");
    }
}

#[test]
fn r2_versao_que_muda_para_outra_homologada_para_tudo() {
    // As duas versões estão na lista; na segunda, o andar 30 custa 2, não 3.
    let outra = Homologacao { versao: "teste-2", precos: &[(10, 1), (20, 2), (30, 2), (40, 4), (50, 5), (60, 6), (100, 10)] };
    for precos in [outra.precos, HOMOLOGADA.precos] {
        for acao in ["ApertarSim", "GravarTentativa", "ApertarEntrar", "SelecionarAndar", "IrAoCentro", "GravarEnsaio", "AbrirTorre"] {
            let mut j = Jogo::novo();
            j.torre = Torre::com_versoes(0, &[HOMOLOGADA, Homologacao { precos, ..outra }]);
            let feitas = std::rc::Rc::new(std::cell::Cell::new(usize::MAX));
            let f = feitas.clone();
            j.antes = quando(acao, move |j| {
                f.set(j.log.len());
                j.pagina().versao_jogo = Some("teste-2".into());
            });
            j.rodar(5 * MINUTO); // uma tentativa só
            assert_eq!((j.sim(), j.log.len()), (0, feitas.get()), "{acao}: {:?}", j.log);
        }
    }
}

#[test]
fn r3_leituras_espacadas_nao_levam_a_ordem_para_depois_das_18h() {
    let renova = INICIO - HORA;
    // Segundos, a partir do botão, em que chega cada leitura (menos de 60 s entre elas).
    let leituras = [0, 55, 110, 165, 220, 240, 260, 275, 290, 300];
    // O botão é apertado `antes` da renovação; a última leitura propõe o "Sim".
    let roteiro = |antes: u64| {
        let inicio = renova - antes;
        let mut j = Jogo::em(inicio);
        j.pref(|p| p.entrada = false);
        for m in &mut j.r.equipe.as_mut().unwrap().membros {
            m.hp_em = inicio - 1;
        }
        pedir(&mut j, ENTRAR).unwrap();
        for s in leituras {
            let falta = inicio + s * 1_000 - j.r.agora;
            j.avancar(falta);
            j.passo();
        }
        for o in j.ordens.iter().filter(|o| o.acao.gasta() || matches!(o.acao, Acao::GravarTentativa { .. })) {
            assert!(o.valida_ate + 20_000 < renova, "{antes}: {o:?}");
        }
        j
    };
    // 17:54:59,750: o "Sim" sairia às 17:59:59,750 e valeria até 18:00:00,750.
    let mut j = roteiro(5 * MINUTO + 250);
    assert_eq!((j.sim(), j.conta("marca")), (0, 0), "{:?}", j.log);
    // Fecha a janela que abriu e devolve a conta para a hunt, sem gasto.
    j.rodar(30_000);
    assert_eq!((j.sim(), j.conta("recarga rota-1")), (0, 1), "{:?}", j.log);
    // Com folga, o mesmo espaçamento entra: a trava é o horário, não a demora.
    assert_eq!(roteiro(6 * MINUTO).sim(), 1);
    for antes in (5 * MINUTO + 250..6 * MINUTO).step_by(250) {
        roteiro(antes);
    }
}
