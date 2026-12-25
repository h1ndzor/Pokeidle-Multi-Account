//! Milhares de roteiros sorteados (semente fixa) com um juiz independente:
//! ele olha só o retrato e o registro do instante da ordem, nunca a máquina.
mod comum;
use comum::*;
use std::collections::{BTreeMap, BTreeSet};
use torre::intencao::Acao;
use torre::registro::Situacao;
use torre::relogio::{dia_da_torre, na_janela, HORA, MINUTO};
use torre::retrato::*;

struct Sorte(u64);
impl Sorte {
    fn ate(&mut self, n: u64) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0 % n
    }
}

fn baguncar(j: &mut Jogo, s: &mut Sorte) {
    match s.ate(37) {
        0 => j.r.bloqueado = !j.r.bloqueado,
        1 => j.r.epoca += 1,
        2 => j.r.conectado = false,
        3 | 4 => {
            let nome = if s.ate(2) == 0 { "Ana" } else { "Bia" };
            j.reconectar(nome);
        }
        5 => j.pref(|p| p.entrada = !p.entrada),
        6 => j.pref(|p| p.alvo = if p.alvo == 30 { 10 } else { 30 }),
        7 => j.r.toques += 1,
        8 => j.pagina().toques += 1,
        9 => j.hp(11, Some(0.0)),
        10 => j.hp(12, None),
        11 | 12 | 13 => j.curar_todos(),
        14 => {
            j.custo_por_dez = 1 + s.ate(3);
            j.redesenhar();
        }
        15 => {
            j.tokens = s.ate(12);
            j.redesenhar();
        }
        16 => j.r.local = None,
        17 | 18 => j.centro(),
        19 | 20 => j.local(Local::Hunt { hunt: "rota-2".into() }),
        21 => j.na_torre(1 + s.ate(9) as u32),
        22 => j.janela(None),
        23 => j.fechar(),
        24 => j.pagina().recompensa = [Some(Recompensa::Nenhuma), Some(Recompensa::Outra), None][s.ate(3) as usize],
        25 => j.pagina().confirmacao = Some(Confirmacao::Nenhuma),
        26 => {
            if let Some(Confirmacao::Aberta { caixa }) = &mut j.pagina().confirmacao {
                let k = s.ate(caixa.textos.len().max(1) as u64) as usize;
                if let Some(t) = caixa.textos.get_mut(k) {
                    *t = "Gasta 9 Boss Tokens.".into();
                }
            }
        }
        27 => j.r.outra_automacao = !j.r.outra_automacao,
        28 => j.r.ampliada = !j.r.ampliada,
        29 => {
            j.r.agora += s.ate(90_000);
            j.pagina().em = 0;
        }
        30 => j.estado = [Some(EstadoEntrada::Livre), Some(EstadoEntrada::Usada), None][s.ate(3) as usize],
        31 => j.disco_falha = !j.disco_falha,
        32 => j.entra = !j.entra,
        33 => j.pagina().versao_jogo = [Some(VERSAO.into()), Some(VERSAO.into()), Some("teste-2".into()), None][s.ate(4) as usize].clone(),
        34 | 35 => j.ligar_para(["Ana", "Bia"][s.ate(2) as usize]),
        _ => j.ativo(11 + s.ate(2)),
    }
}

/// O que tem de ser verdade no instante em que uma ordem sai.
fn julgar(j: &Jogo, a: &Acao) {
    let r = &j.r;
    let nome = r.jogador_conexao.as_ref().unwrap().to_lowercase();
    assert!(!r.bloqueado && !r.encerrando && r.conectado, "{a:?}");
    if !a.mexe_no_jogo() {
        return;
    }
    let p = r.pagina.as_ref().unwrap();
    assert!(r.agora - p.em <= 2_000 && !r.outra_automacao, "{a:?}");
    if let Acao::RecarregarNaHunt { hunt } = a {
        assert!(matches!(r.local.as_ref().unwrap().valor, Local::Centro));
        assert_eq!(p.recompensa, Some(Recompensa::Nenhuma));
        assert_eq!((p.modal, p.confirmacao.clone()), (Some(Modal::Nenhuma), Some(Confirmacao::Nenhuma)));
        assert!(!r.ampliada && !hunt.is_empty());
    }
    let Acao::ApertarSim { versao, janela, caixa, alvo, custo, saldo, textos: lidos, tentativa } = a else { return };
    let dia = dia_da_torre(r.agora);
    assert_eq!(j.reg.consultar(&nome, &dia), Situacao::Tentada(tentativa), "marca antes do gasto");
    assert!(r.preferencias.entrada && na_janela(r.agora, r.preferencias.hora) && !r.ampliada);
    assert_eq!(r.preferencias.entrada_de.as_ref().unwrap().to_lowercase(), nome, "quem ligou é quem paga");
    assert_eq!(versao, VERSAO);
    assert_eq!((p.versao_jogo.as_deref(), *custo), (Some(VERSAO), u64::from(*alvo) / 10));
    assert!(*alvo <= r.preferencias.alvo && custo <= saldo && *custo > 0);
    assert!(matches!(r.local.as_ref().unwrap().valor, Local::Centro));
    let e = r.equipe.as_ref().unwrap();
    assert!(e.membros.iter().all(|m| m.hp == Some(100.0) && r.agora - m.hp_em <= 2 * MINUTO));
    let w = p.janela.as_ref().unwrap();
    assert_eq!((w.id, w.saldo, w.estado), (*janela, Some(*saldo), Some(EstadoEntrada::Livre)));
    let on: Vec<_> = w.andares.iter().filter(|x| x.selecionado).collect();
    assert_eq!((on.len(), on[0].alvo, on[0].custo), (1, *alvo, Some(*custo)));
    let Some(Confirmacao::Aberta { caixa: c }) = &p.confirmacao else { panic!() };
    assert_eq!((c.id, &c.textos, &textos(*alvo, *custo, *saldo)), (*caixa, lidos, lidos));
}

#[test]
fn roteiros_sorteados_nunca_quebram_as_regras() {
    let (mut sims, mut recargas, mut trocas) = (0, 0, 0);
    for semente in 1..=4_000_u64 {
        let mut s = Sorte(semente.wrapping_mul(0x9E37_79B9_7F4A_7C15));
        let mut j = Jogo::em(INICIO + s.ate(20) * HORA);
        if semente % 3 == 0 {
            j.pref(|p| p.troca = true);
            j.notas = vec![(11, 100.0), (12, 200.0)];
        }
        // Metade começa já perto do fim da espera; o caos vem em ritmos diferentes.
        let calma = 1 + s.ate(400);
        let mut por_dia: BTreeMap<(String, String), u32> = BTreeMap::new();
        let mut ids = BTreeSet::new();
        for _ in 0..1_200 {
            j.avancar(250);
            if s.ate(calma) == 0 {
                baguncar(&mut j, &mut s);
            }
            let antes = j.ordens.len();
            let Some(i) = j.torre.passo(Some(&j.r), &j.reg) else { continue };
            j.avancar(1);
            if s.ate(calma) == 0 {
                baguncar(&mut j, &mut s);
            }
            let Ok(o) = j.torre.autorizar(i, &j.r, &j.reg) else { continue };
            julgar(&j, &o.acao);
            assert!(ids.insert(o.id), "número de ordem repetido");
            if let Acao::ApertarSim { .. } = o.acao {
                sims += 1;
                let k = (o.sessao.jogador.clone(), dia_da_torre(j.r.agora));
                let n = por_dia.entry(k).or_default();
                *n += 1;
                assert_eq!(*n, 1, "segunda confirmação automática no dia (semente {semente})");
            }
            recargas += u32::from(matches!(o.acao, Acao::RecarregarNaHunt { .. }));
            trocas += u32::from(matches!(o.acao, Acao::TrocarPokemon { .. }));
            j.executar(&o);
            j.ordens.push(o);
            assert_eq!(j.ordens.len(), antes + 1);
        }
    }
    // O teste só vale se os caminhos positivos acontecem de verdade.
    println!("sims {sims}, recargas {recargas}, trocas {trocas}");
    assert!(sims > 300 && recargas > 50 && trocas > 50, "sims {sims}, recargas {recargas}, trocas {trocas}");
}
