//! Lembrete da Torre. Prefixos como em `entrada.rs`.
mod comum;
use comum::*;
use torre::intencao::Acao;
use torre::relogio::{HORA, MINUTO};
use torre::retrato::*;
use torre::{Pedido, Torre};

/// 16h de Brasília do dia seguinte: hora padrão do lembrete, dia da Torre 05/12.
const DEZESSEIS: u64 = INICIO + 21 * HORA;

fn jogo(em: u64) -> Jogo {
    let mut j = Jogo::em(em);
    j.pref(|p| {
        p.entrada = false;
        p.lembrete = true;
    });
    j
}

fn entregar(j: &mut Jogo) {
    j.depois = Some(Box::new(|j, a| {
        if matches!(a, Acao::Lembrar { .. }) {
            let id = j.ordens.last().unwrap().id;
            j.torre.lembrete_entregue(id);
        }
    }));
}

#[test]
fn positivo_uma_vez_por_dia_no_horario() {
    let mut j = jogo(DEZESSEIS - MINUTO);
    entregar(&mut j);
    j.rodar(MINUTO - 250);
    assert!(j.log.is_empty());
    j.rodar(HORA);
    assert_eq!(j.log, ["lembrar ana false"], "sem conferência recente, diz que não conferiu");
    j.rodar(24 * HORA);
    assert_eq!(j.conta("lembrar"), 2, "um por dia");
}

#[test]
fn com_a_automatica_ligada_espera_quinze_minutos() {
    let mut j = jogo(INICIO - HORA);
    j.pref(|p| {
        p.entrada = true;
        p.hora_lembrete = 18;
    });
    j.torre = Torre::nova(0);
    entregar(&mut j);
    j.rodar(20 * MINUTO - 250);
    assert!(j.log.is_empty());
    j.rodar(1_000);
    assert_eq!(j.conta("lembrar"), 1);
}

#[test]
fn g2_n5_so_conta_depois_de_entregue() {
    let mut j = jogo(DEZESSEIS);
    j.rodar(9 * MINUTO);
    assert_eq!(j.conta("lembrar"), 1);
    j.rodar(2 * MINUTO);
    assert_eq!(j.conta("lembrar"), 2, "não foi entregue: tenta de novo em 10 min");
    entregar(&mut j);
    j.rodar(HORA);
    assert_eq!(j.conta("lembrar"), 3);
    // Entrega de outra ordem não consome.
    let mut j = jogo(DEZESSEIS);
    j.rodar(1_000);
    j.torre.lembrete_entregue(1);
    j.rodar(11 * MINUTO);
    assert_eq!(j.conta("lembrar"), 2);
}

#[test]
fn g2_n5_bloqueio_antes_do_envio_nao_consome() {
    let mut j = jogo(DEZESSEIS);
    j.antes = quando("Lembrar", |j| j.r.bloqueado = true);
    j.rodar(MINUTO);
    assert!(j.log.is_empty());
    j.r.bloqueado = false;
    j.r.epoca += 1;
    j.rodar(500);
    j.local(Local::Hunt { hunt: "rota-1".into() });
    j.rodar(MINUTO);
    assert_eq!(j.conta("lembrar"), 1);
}

#[test]
fn d3_o1_m3_leitura_de_ana_nao_fala_de_bia() {
    let mut j = jogo(DEZESSEIS - MINUTO);
    j.rodar(1_000);
    j.torre.pedir(Pedido::Conferir, &j.r, &j.reg).unwrap();
    j.antes = quando("FecharTorre", |j| {
        j.fechar();
        j.reconectar("Bia");
    });
    j.rodar(2 * MINUTO);
    assert_eq!(j.conta("lembrar"), 1);
    assert_eq!(j.log.last().unwrap(), "lembrar bia false", "Bia não herda a certeza de Ana");
}

#[test]
fn d_desligar_ou_trocar_de_jogador_na_hora_do_envio() {
    for muda in [(|j| j.pref(|p| p.lembrete = false)) as fn(&mut Jogo), |j| {
        j.pref(|p| p.lembrete = false);
        j.reconectar("Bia");
    }] {
        let mut j = jogo(DEZESSEIS);
        j.antes = quando("Lembrar", muda);
        j.rodar(HORA);
        assert!(j.log.is_empty());
    }
}

#[test]
fn g2_n2_o1_m3_envio_que_cruza_as_18h_nao_sai_com_o_dia_velho() {
    let mut j = jogo(INICIO - HORA - 250 - 250); // último instante do dia anterior
    j.antes = quando("Lembrar", |j| j.avancar(600));
    j.rodar(10 * MINUTO);
    assert!(j.log.is_empty(), "{:?}", j.log);
}

#[test]
fn quem_ja_fez_esta_subindo_ou_sem_tokens_nao_recebe() {
    let mut j = jogo(DEZESSEIS);
    j.dia_ja_feito();
    j.rodar(HORA);
    assert!(j.log.is_empty());
    let mut j = jogo(DEZESSEIS);
    j.na_torre(5);
    j.rodar(HORA);
    assert!(j.log.is_empty());
    let mut j = jogo(DEZESSEIS);
    j.r.local = None;
    j.rodar(HORA);
    assert!(j.log.is_empty(), "sem saber onde está");
    for (tokens, espera) in [(0, 0), (5, 1)] {
        let mut j = jogo(DEZESSEIS - 30_000);
        j.tokens = tokens;
        j.rodar(1_000);
        j.torre.pedir(Pedido::Conferir, &j.r, &j.reg).unwrap();
        j.rodar(MINUTO);
        assert_eq!(j.conta("lembrar ana true"), espera, "{:?}", j.log);
        assert_eq!(j.conta("lembrar"), espera);
    }
}

#[test]
fn g2_n2_conferencia_de_ontem_nao_fala_de_hoje() {
    for estado in [EstadoEntrada::Livre, EstadoEntrada::Usada] {
        let mut j = jogo(INICIO - HORA - 3 * MINUTO); // 17h57
        j.pref(|p| p.hora_lembrete = 18);
        j.estado = Some(estado);
        entregar(&mut j);
        j.rodar(1_000);
        j.torre.pedir(Pedido::Conferir, &j.r, &j.reg).unwrap();
        j.rodar(2 * MINUTO);
        j.log.clear();
        j.rodar(20 * MINUTO);
        assert_eq!(j.log, ["lembrar ana false"], "{estado:?}");
    }
}
