//! Troca de pokémon na subida e devolução do escolhido. Prefixos como em `entrada.rs`.
mod comum;
use comum::*;
use torre::retrato::*;
use torre::escolher_troca;

fn subindo() -> Jogo {
    let mut j = Jogo::novo();
    j.pref(|p| {
        p.entrada = false;
        p.troca = true;
    });
    j.dia_ja_feito();
    j.notas = vec![(11, 100.0), (12, 200.0)];
    j.rodar(1_000); // vista fora da Torre
    j.na_torre(1);
    j
}

/// Já trocou 11 → 12 no andar 1.
fn trocado() -> Jogo {
    let mut j = subindo();
    j.rodar(5_000);
    assert_eq!(j.log, ["avaliar", "troca 12"], "{:?}", j.recusas);
    j.log.clear();
    j
}

fn nota(id: u64, nota: f64, usavel: bool) -> Nota {
    Nota { id, nota, usavel }
}

#[test]
fn politica_de_troca() {
    let n = |a: f64, b: f64, c: f64| vec![nota(1, a, true), nota(2, b, true), nota(3, c, true)];
    assert_eq!(escolher_troca(&n(100.0, 150.0, 1.0), 1, 1), Some((2, false)));
    assert_eq!(escolher_troca(&n(100.0, 149.0, 1.0), 1, 1), None);
    assert_eq!(escolher_troca(&n(100.0, 120.0, 1.0), 2, 1), Some((1, true)), "vantagem acabou");
    assert_eq!(escolher_troca(&n(10.0, 100.0, 120.0), 2, 1), None, "não troca um reforço por outro quase igual");
    assert_eq!(escolher_troca(&n(100.0, 200.0, 200.0), 1, 1), Some((2, false)), "empate: o primeiro");
    // Na dúvida, nada.
    assert_eq!(escolher_troca(&n(0.0, 0.0, 0.0), 1, 1), None, "zero contra zero não é ganho");
    assert_eq!(escolher_troca(&n(1.0, f64::NAN, 9.0), 1, 1), None);
    assert_eq!(escolher_troca(&n(1.0, f64::INFINITY, 9.0), 1, 1), None);
    assert_eq!(escolher_troca(&n(1.0, -1.0, 9.0), 1, 1), None);
    assert_eq!(escolher_troca(&n(1.0, 9.0, 9.0), 7, 1), None, "ativo sem nota");
    assert_eq!(escolher_troca(&n(1.0, 9.0, 9.0), 1, 7), None, "escolhido sem nota");
    assert_eq!(escolher_troca(&[nota(1, 1.0, true), nota(1, 9.0, true)], 1, 1), None);
    assert_eq!(escolher_troca(&[], 1, 1), None);
    assert_eq!(escolher_troca(&[nota(1, 1.0, true), nota(2, 9.0, false)], 1, 1), None);
}

#[test]
fn positivo_troca_uma_vez_por_andar_e_devolve_no_fim() {
    let mut j = trocado();
    j.rodar(60_000);
    assert!(j.log.is_empty(), "uma por andar");
    j.notas = vec![(11, 100.0), (12, 100.0)];
    j.na_torre(2);
    j.rodar(10_000);
    assert_eq!(j.log, ["avaliar", "troca 11"], "a vantagem acabou: volta o escolhido");
    j.log.clear();

    let mut j = trocado();
    j.rodar(50_000);
    j.centro();
    j.rodar(60_000);
    assert_eq!(j.log, ["troca 11"]);
}

#[test]
fn intervalo_minimo_e_reservado_antes_do_clique() {
    let mut j = trocado();
    j.notas = vec![(11, 200.0), (12, 100.0)];
    j.na_torre(2);
    j.rodar(20_000);
    assert_eq!(j.log, ["avaliar"], "menos de 45 s");
    // Clique sem efeito visível também conta.
    let mut j = subindo();
    j.depois = quando("TrocarPokemon", |j| j.ativo(11));
    j.rodar(5_000);
    j.na_torre(2);
    j.rodar(20_000);
    assert_eq!(j.conta("troca"), 1);
}

#[test]
fn a06_bloqueio_e_sinal_antigo_nao_trocam() {
    type Muda = fn(&mut Jogo);
    let casos: [(&str, Muda); 9] = [
        ("bloquear", |j| j.r.bloqueado = true),
        ("bloqueio curto", |j| j.r.epoca += 1),
        ("desligar", |j| j.pref(|p| p.troca = false)),
        ("desconectar", |j| j.r.conectado = false),
        ("reconectar", |j| j.reconectar("Ana")),
        ("recarregar", |j| j.r.documento += 1),
        ("jogador", |j| j.reconectar("Bia")),
        ("silêncio", |j| {
            j.r.agora += 61_000;
            j.r.ultimo_estado_em = j.r.agora;
            let em = j.r.agora;
            j.pagina().em = em;
        }),
        ("escolha pendente", |j| {
            let em = j.r.agora;
            j.r.escolha = Some(lido(EscolhaPendente { andar: 1, tipo: TipoAndar::Comum, ate: Some(em + 9_000) }, em));
        }),
    ];
    for (nome, muda) in casos {
        for acao in ["AvaliarAndar", "TrocarPokemon"] {
            let mut j = subindo();
            j.antes = quando(acao, muda);
            j.rodar(60_000);
            assert_eq!(j.conta("troca"), 0, "{nome} em {acao}: {:?}", j.log);
        }
    }
}

#[test]
fn a07_equipe_em_duvida_nao_e_avaliada() {
    type Muda = fn(&mut Jogo);
    let casos: [Muda; 7] = [
        // A nota é feita com poder e nível: sem eles, não há nota confiável.
        |j| j.r.equipe.as_mut().unwrap().membros[1].poder = None,
        |j| j.r.equipe.as_mut().unwrap().membros[0].nivel = None,
        // Andar dito há mais de um minuto não serve para trocar.
        |j| {
            j.pagina().modal = Some(Modal::Outra);
            j.rodar(61_000);
            j.pagina().modal = Some(Modal::Nenhuma);
        },
        |j| j.hp(11, None),
        |j| j.r.equipe = None,
        |j| j.r.ativo = None,
        |j| {
            j.r.equipe.as_mut().unwrap().membros.pop();
        },
    ];
    for muda in casos {
        let mut j = subindo();
        muda(&mut j);
        j.rodar(20_000);
        assert!(j.log.is_empty());
    }
    // Desmaio recebido por delta: o candidato caído não vai a campo.
    let mut j = subindo();
    j.antes = quando("TrocarPokemon", |j| j.hp(12, Some(0.0)));
    j.rodar(20_000);
    assert_eq!(j.conta("troca"), 0);
}

#[test]
fn a07_desmaio_nao_vira_escolha_da_pessoa() {
    let mut j = subindo();
    j.notas = vec![(11, 100.0), (12, 100.0)];
    j.rodar(5_000);
    j.hp(11, Some(0.0));
    j.ativo(12); // o jogo trocou
    j.rodar(1_000);
    j.centro();
    j.rodar(30_000);
    assert_eq!(j.conta("troca"), 0, "desmaiado não volta");
    j.curar_todos();
    j.rodar(30_000);
    assert_eq!(j.conta("troca 11"), 1, "curado, volta: {:?}", j.log);
}

#[test]
fn a08_nota_atrasada_nao_sobrevive_a_mudancas() {
    type Muda = fn(&mut Jogo);
    let casos: [(&str, Muda); 9] = [
        ("andar", |j| j.na_torre(2)),
        ("subida nova, tudo igual", |j| j.local(Local::Torre { subida: 2, andar: Some(1) })),
        ("ativo", |j| j.ativo(12)),
        ("poder", |j| j.r.equipe.as_mut().unwrap().membros[1].poder = Some(900.0)),
        ("poder ilegível", |j| j.r.equipe.as_mut().unwrap().membros[1].poder = None),
        ("espécie", |j| j.r.equipe.as_mut().unwrap().membros[1].perfil = "WATER".into()),
        ("desmaio", |j| j.hp(11, Some(0.0))),
        ("centro", |j| j.centro()),
        ("toque", |j| j.pagina().toques += 1),
    ];
    for (nome, muda) in casos {
        let mut j = subindo();
        j.depois = quando("AvaliarAndar", muda);
        j.rodar(4_000);
        assert_eq!(j.conta("troca"), 0, "{nome}: {:?}", j.log);
    }
    // Resposta de um pedido anterior.
    let mut j = subindo();
    j.depois = quando("AvaliarAndar", |j| j.r.avaliacao.as_mut().unwrap().pedido -= 1);
    j.rodar(60_000);
    assert_eq!(j.log, ["avaliar"]);
}

#[test]
fn a08_espera_do_andar_antigo_nao_vale_para_o_novo() {
    let mut j = subindo();
    j.rodar(2_750);
    j.na_torre(2);
    j.rodar(2_750);
    assert!(j.log.is_empty(), "o andar 2 ainda não assentou");
    j.rodar(1_000);
    assert_eq!(j.conta("avaliar"), 1);
}

#[test]
fn a08_religar_mantem_o_intervalo_e_nao_age_no_andar_em_curso() {
    let mut j = trocado();
    j.pref(|p| p.troca = false);
    j.rodar(500);
    j.pref(|p| p.troca = true);
    j.notas = vec![(11, 200.0), (12, 100.0)];
    j.rodar(10_000);
    assert!(j.log.is_empty(), "o andar em curso já passou");
    j.na_torre(2);
    j.rodar(10_000);
    assert_eq!(j.log, ["avaliar"], "e os 45 s continuam valendo");
}

#[test]
fn a09_linha_ambigua_coberta_ou_pagina_errada() {
    type Muda = fn(&mut Pagina);
    let casos: [(&str, Muda); 12] = [
        ("a mais", |p| p.linhas.as_mut().unwrap().push(Linha { id: 99, botao: Controle::Livre })),
        ("repetida", |p| p.linhas.as_mut().unwrap().insert(0, Linha { id: 12, botao: Controle::Oculto })),
        ("coberta", |p| p.linhas.as_mut().unwrap()[1].botao = Controle::Coberto),
        ("desabilitada", |p| p.linhas.as_mut().unwrap()[1].botao = Controle::Desabilitado),
        ("oculta", |p| p.linhas.as_mut().unwrap()[1].botao = Controle::Oculto),
        ("de outra equipe", |p| p.linhas.as_mut().unwrap()[0].id = 99),
        ("lista ausente", |p| p.linhas = None),
        ("modal", |p| p.modal = Some(Modal::Outra)),
        ("recompensa", |p| p.recompensa = Some(Recompensa::Outra)),
        ("modal ilegível", |p| p.modal = None),
        ("origem", |p| p.origem = "https://example.invalid".into()),
        ("rota", |p| p.rota = "/ranking".into()),
    ];
    for (nome, muda) in casos {
        let mut j = subindo();
        j.antes = quando("TrocarPokemon", move |j| muda(j.pagina()));
        j.rodar(4_000);
        assert_eq!(j.conta("troca"), 0, "{nome}");
    }
    // Leitura velha não autoriza; só a seguinte, fresca, pode.
    let mut j = subindo();
    j.antes = quando("TrocarPokemon", |j| j.pagina().em -= 2_001);
    j.rodar(4_000);
    assert_eq!((j.recusas.len(), j.conta("troca")), (1, 1));
}

#[test]
fn a14_escolha_da_pessoa_depois_da_saida_e_respeitada() {
    // Ida direta para outro, e ida e volta para o mesmo de saída.
    for volta in [false, true] {
        let mut j = trocado();
        j.centro();
        j.rodar(1_000);
        j.ativo(11);
        j.rodar(1_000);
        if volta {
            j.ativo(12);
        }
        j.rodar(5 * 60_000);
        assert!(j.log.is_empty(), "volta {volta}: {:?}", j.log);
    }
}

#[test]
fn a14_troca_inexplicada_na_subida_vira_a_escolha() {
    let mut j = trocado();
    j.ativo(11);
    j.rodar(1_000);
    j.ativo(12); // a pessoa quis o 12
    j.rodar(1_000);
    j.centro();
    j.rodar(5 * 60_000);
    assert!(j.log.is_empty());
}

#[test]
fn d8_troca_de_jogador_no_mesmo_objeto_durante_a_nota() {
    let mut j = subindo();
    j.depois = quando("AvaliarAndar", |j| {
        j.r.jogador_conexao = Some("Bia".into());
        j.r.jogador_pagina = Some("Bia".into());
    });
    j.rodar(60_000);
    assert_eq!(j.conta("troca"), 0);
}

#[test]
fn lugar_desconhecido_nao_e_saida_da_torre() {
    let mut j = trocado();
    j.r.local = None;
    j.rodar(60_000);
    assert!(j.log.is_empty());
}

#[test]
fn devolucao_desiste_em_tres_minutos() {
    let mut j = trocado();
    j.hp(11, Some(0.0));
    j.centro();
    j.rodar(3 * 60_000 + 1_000);
    j.curar_todos();
    j.rodar(60_000);
    assert!(j.log.is_empty());
}

#[test]
fn devolucao_espera_a_pessoa_parar_de_mexer() {
    let mut j = trocado();
    j.rodar(50_000);
    j.centro();
    j.antes = quando("TrocarPokemon", |j| j.r.toques += 1);
    j.rodar(5_000);
    assert!(j.log.is_empty(), "{:?}", j.log);
    assert_eq!(j.recusas, ["você mexeu na conta"]);
    j.rodar(3_000);
    assert_eq!(j.log, ["troca 11"]);
}

#[test]
fn nota_de_quem_nao_esta_na_equipe_descarta_todas() {
    let mut j = subindo();
    j.notas.push((99, 50.0));
    j.rodar(60_000);
    assert_eq!(j.log, ["avaliar"]);
}

#[test]
fn r1_devolucao_so_com_a_saida_provada_e_ainda_na_tela() {
    // `Outro` por um retrato e depois lugar ausente: a subida pode não ter acabado.
    let mut j = trocado();
    j.rodar(50_000);
    j.local(Local::Outro);
    j.passo();
    j.r.local = None;
    j.rodar(60_000);
    assert!(j.log.is_empty(), "lugar ausente: {:?}", j.log);
    j.na_torre(1);
    j.rodar(10_000);
    assert!(j.log.is_empty(), "a mesma subida voltou: {:?}", j.log);
    // A devolução não se perdeu: sai quando a saída for provada.
    j.centro();
    j.rodar(60_000);
    assert_eq!(j.log, ["troca 11"]);

    // `Outro` que não passa também não é saída.
    let mut j = trocado();
    j.rodar(50_000);
    j.local(Local::Outro);
    j.rodar(60_000);
    assert!(j.log.is_empty(), "{:?}", j.log);

    // Saída provada, mas o lugar some antes da troca: espera ele voltar.
    for some in [None, Some(Local::Outro)] {
        let mut j = trocado();
        j.rodar(50_000);
        j.centro();
        j.passo();
        j.r.local = some.map(|l| lido(l, j.r.agora));
        j.rodar(20_000);
        assert!(j.log.is_empty(), "{:?}", j.log);
        j.centro();
        j.rodar(10_000);
        assert_eq!(j.log, ["troca 11"]);
    }

    // Some entre a proposta e a autorização.
    let mut j = trocado();
    j.rodar(50_000);
    j.antes = quando("TrocarPokemon", |j| j.r.local = None);
    j.centro();
    j.rodar(20_000);
    assert!(j.log.is_empty(), "{:?}", j.log);

    // Centro dito antes da última vez em que a Torre apareceu.
    let mut j = trocado();
    let antes = j.r.agora - 1;
    j.rodar(50_000);
    j.na_torre(1);
    j.passo();
    j.r.local = Some(lido(Local::Centro, antes));
    j.rodar(20_000);
    assert!(j.log.is_empty(), "{:?}", j.log);
}

#[test]
fn r1_quem_troca_enquanto_o_lugar_e_outro_fica_com_a_escolha() {
    let mut j = trocado();
    j.rodar(50_000);
    j.local(Local::Outro);
    j.ativo(11);
    j.passo();
    j.ativo(12);
    j.passo();
    j.centro();
    j.rodar(60_000);
    assert!(j.log.is_empty(), "{:?}", j.log);
}
