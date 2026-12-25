//! Troca de pokémon durante a subida e devolução do escolhido no fim.

use crate::intencao::Acao;
use crate::relogio::{Ms, MINUTO};
use crate::retrato::{Controle, Local, Nota, Pagina};
use crate::sessao::{tela_limpa, toques, Ctx};
use crate::Motivo;
use std::collections::BTreeMap;

const GANHO: f64 = 1.5;
const INTERVALO: Ms = 45_000;
const ASSENTAR: Ms = 3_000;
const NOTA_MAX: Ms = 30_000;
/// Andar dito há mais que isso não serve para trocar.
const ANDAR_FRESCO: Ms = 60_000;
const CONFIRMAR: Ms = 12_000;
const DEVOLVER_MAX: Ms = 3 * MINUTO;

/// Quem deve estar em campo: `(id, é a volta do escolhido)`, ou `None`.
/// As notas precisam ser finitas e únicas e incluir o ativo e o escolhido.
pub fn escolher_troca(notas: &[Nota], ativo: u64, escolhido: u64) -> Option<(u64, bool)> {
    let repetida = |n: &Nota| notas.iter().filter(|o| o.id == n.id).count() != 1;
    if notas.iter().any(|n| !n.nota.is_finite() || n.nota < 0.0 || repetida(n)) {
        return None;
    }
    let de = |id| notas.iter().find(|n| n.id == id);
    let (em_campo, casa) = (de(ativo)?, de(escolhido)?);
    let mut melhor: Option<&Nota> = None;
    for n in notas.iter().filter(|n| n.usavel) {
        if melhor.is_none_or(|m| n.nota > m.nota) {
            melhor = Some(n);
        }
    }
    let alvo = melhor
        .filter(|m| m.id != casa.id && m.nota > 0.0 && m.nota >= GANHO * casa.nota)
        .unwrap_or(casa);
    if alvo.id == ativo || !alvo.usavel || (alvo.id != casa.id && alvo.nota < GANHO * em_campo.nota) {
        return None;
    }
    Some((alvo.id, alvo.id == casa.id))
}

/// Tudo o que a nota usou. Mudou qualquer coisa, a nota não vale.
#[derive(Clone, Debug, PartialEq)]
struct Impressao {
    subida: u64,
    andar: u32,
    ativo: u64,
    toques: (u64, u64),
    membros: Vec<(u64, bool, Option<f64>, Option<f64>, String)>,
}

#[derive(Debug)]
enum Etapa {
    /// Espera o andar assentar.
    Assentando,
    /// Nota pedida à página; `pedido` é a ordem autorizada.
    Avaliando { pedido: u64, antes: Impressao },
    Trocando { alvo: u64, antes: Impressao },
    /// Nada mais neste andar.
    Feito,
}

#[derive(Debug)]
struct Subida {
    id: u64,
    andar: Option<u32>,
    desde: Ms,
    etapa: Etapa,
    ativo: Option<u64>,
    /// O pokémon que a pessoa deixou em campo.
    escolhido: Option<u64>,
    /// Troca nossa ainda sem confirmação do jogo.
    nossa: Option<(u64, Ms)>,
    /// Hora em que o jogo disse, pela última vez, que a conta estava na Torre.
    vista_em: Ms,
}

#[derive(Debug)]
struct Devolver {
    para: u64,
    saiu_com: u64,
    apos: Ms,
    ate: Ms,
}

#[derive(Debug, Default)]
pub(crate) struct Troca {
    subida: Option<Subida>,
    devolver: Option<Devolver>,
    fora_visto: bool,
    /// Intervalo por jogador; sobrevive a desligar, religar e reconectar.
    ultima: BTreeMap<String, Ms>,
    pub aviso: Motivo,
}

fn impressao(c: &Ctx) -> Option<Impressao> {
    let Some((Local::Torre { subida, andar: Some(andar) }, em)) = c.local() else { return None };
    let (app, Some(pagina)) = toques(c.r) else { return None };
    if c.agora() - em > ANDAR_FRESCO || c.equipe()?.iter().any(|m| m.poder.is_none() || m.nivel.is_none()) {
        return None;
    }
    Some(Impressao {
        subida: *subida,
        andar: *andar,
        ativo: c.ativo()?,
        toques: (app, pagina),
        membros: c
            .equipe()?
            .iter()
            .map(|m| (m.id, m.hp > Some(0.0), m.poder, m.nivel, m.perfil.clone()))
            .collect(),
    })
}

/// A lista da tela tem exatamente a equipe, e a linha do alvo aceita clique.
fn linha_livre(c: &Ctx, p: &Pagina, alvo: u64) -> bool {
    let (Some(linhas), Some(equipe)) = (&p.linhas, c.equipe()) else { return false };
    linhas.len() == equipe.len()
        && equipe.iter().all(|m| linhas.iter().filter(|l| l.id == m.id).count() == 1)
        && linhas.iter().any(|l| l.id == alvo && l.botao == Controle::Livre)
}

impl Troca {
    pub fn zerar(&mut self) {
        *self = Self { ultima: std::mem::take(&mut self.ultima), aviso: self.aviso, ..Self::default() };
    }

    pub fn restaurando(&self) -> bool {
        self.devolver.is_some()
    }

    fn intervalo_ok(&self, c: &Ctx) -> bool {
        self.ultima.get(c.jogador).is_none_or(|t| c.agora().saturating_sub(*t) >= INTERVALO)
    }

    pub fn observar(&mut self, c: &Ctx) {
        let agora = c.agora();
        if let Some(t) = self.ultima.get_mut(c.jogador) {
            *t = (*t).min(agora);
        }
        if self.devolver.as_ref().is_some_and(|d| c.ativo() != Some(d.saiu_com) || agora > d.ate) {
            self.devolver = None; // a primeira mudança encerra, mesmo que depois volte
        }
        match c.local() {
            None => {}
            Some((Local::Torre { subida, andar }, em)) => {
                self.devolver = None;
                if self.subida.as_ref().is_none_or(|s| s.id != *subida) {
                    // Subida que já ia no meio: só age a partir do próximo andar.
                    let etapa = if self.fora_visto { Etapa::Assentando } else { Etapa::Feito };
                    let vazia = Subida { id: *subida, andar: *andar, desde: agora, etapa, ativo: None, escolhido: None, nossa: None, vista_em: em };
                    self.subida = Some(vazia);
                }
                self.fora_visto = false;
                let Some(s) = &mut self.subida else { return };
                s.vista_em = em;
                if andar.is_some() && s.andar != *andar {
                    if s.andar.is_some() {
                        s.etapa = Etapa::Assentando;
                    }
                    s.andar = *andar;
                    s.desde = agora;
                }
                if s.nossa.is_some_and(|(_, ate)| agora > ate) {
                    s.nossa = None;
                    self.aviso = "o jogo não confirmou a troca";
                }
                let ativo = c.ativo();
                if ativo.is_some() && ativo != s.ativo {
                    let nossa = s.nossa.is_some_and(|(alvo, _)| Some(alvo) == ativo);
                    let desmaiou = c.equipe().is_some_and(|e| e.iter().any(|m| Some(m.id) == s.ativo && m.hp == Some(0.0)));
                    if nossa {
                        s.nossa = None;
                    } else if !desmaiou || s.escolhido.is_none() {
                        s.escolhido = ativo; // na dúvida, foi a pessoa
                        s.nossa = None;
                    }
                    s.ativo = ativo;
                }
            }
            // Só hunt ou Centro, ditos depois da Torre, provam que a subida acabou.
            Some((Local::Hunt { .. } | Local::Centro, em)) if self.subida.as_ref().is_none_or(|s| em > s.vista_em) => {
                self.fora_visto = true;
                let Some(s) = self.subida.take() else { return };
                if let (Some(ativo), Some(para)) = (s.ativo, s.escolhido) {
                    if c.ativo() == Some(ativo) && ativo != para {
                        self.devolver = Some(Devolver { para, saiu_com: ativo, apos: agora + ASSENTAR, ate: agora + DEVOLVER_MAX });
                    }
                }
            }
            Some(_) => {
                // A subida pode continuar. Pokémon que mudou aqui não foi troca nossa.
                if self.subida.as_ref().is_some_and(|s| c.ativo().is_some() && c.ativo() != s.ativo) {
                    self.subida = None;
                }
            }
        }
    }

    pub fn decidir(&mut self, c: &Ctx) -> Option<Acao> {
        if !c.r.preferencias.troca || c.r.outra_automacao || c.r.escolha.is_some() {
            return None;
        }
        let p = c.pagina().filter(|p| tela_limpa(p) && p.painel.is_none())?;
        let agora = c.agora();
        if let Some(d) = &self.devolver {
            let vivo = c.equipe()?.iter().any(|m| m.id == d.para && m.hp > Some(0.0));
            let fora = matches!(c.local(), Some((Local::Hunt { .. } | Local::Centro, _)));
            let calma = agora - c.parada_desde >= ASSENTAR;
            let pode = fora && agora >= d.apos && calma && vivo && self.intervalo_ok(c) && linha_livre(c, p, d.para);
            return pode.then_some(Acao::TrocarPokemon { alvo: d.para });
        }
        let intervalo_ok = self.intervalo_ok(c);
        let s = self.subida.as_mut()?;
        let atual = impressao(c);
        loop {
            match &s.etapa {
                Etapa::Feito => return None,
                Etapa::Assentando => {
                    let i = atual?;
                    return (agora - s.desde >= ASSENTAR).then_some(Acao::AvaliarAndar { subida: i.subida, andar: i.andar });
                }
                Etapa::Avaliando { pedido, antes } => {
                    if atual.as_ref() != Some(antes) || agora - s.desde > NOTA_MAX {
                        self.aviso = "algo mudou enquanto avaliava o andar: sem troca";
                        s.etapa = Etapa::Feito;
                        return None;
                    }
                    let a = c.r.avaliacao.as_ref().filter(|a| a.pedido == *pedido)?;
                    let completa = a.notas.len() == antes.membros.len()
                        && antes.membros.iter().all(|m| a.notas.iter().any(|n| n.id == m.0));
                    let decisao = s.escolhido.filter(|_| completa).and_then(|e| escolher_troca(&a.notas, antes.ativo, e));
                    s.etapa = match decisao {
                        Some((alvo, _)) if intervalo_ok => Etapa::Trocando { alvo, antes: antes.clone() },
                        _ => Etapa::Feito,
                    };
                }
                Etapa::Trocando { alvo, antes } => {
                    let vivo = antes.membros.iter().any(|m| m.0 == *alvo && m.1);
                    let tarde = agora - s.desde > NOTA_MAX;
                    if atual.as_ref() != Some(antes) || tarde || !vivo || !intervalo_ok || !linha_livre(c, p, *alvo) {
                        self.aviso = "a equipe ou a lista mudou: sem troca neste andar";
                        s.etapa = Etapa::Feito;
                        return None;
                    }
                    return Some(Acao::TrocarPokemon { alvo: *alvo });
                }
            }
        }
    }

    pub fn autorizada(&mut self, acao: &Acao, id: u64, c: &Ctx) {
        let agora = c.agora();
        match acao {
            Acao::AvaliarAndar { .. } => {
                if let (Some(s), Some(antes)) = (&mut self.subida, impressao(c)) {
                    s.etapa = Etapa::Avaliando { pedido: id, antes };
                    s.desde = agora;
                }
            }
            Acao::TrocarPokemon { alvo } => {
                // Reserva antes do clique: clique sem resposta também conta.
                self.ultima.insert(c.jogador.to_owned(), agora);
                if self.devolver.take().is_some() {
                    self.aviso = "pedi a volta do seu pokémon escolhido";
                } else if let Some(s) = &mut self.subida {
                    s.nossa = Some((*alvo, agora + CONFIRMAR));
                    s.etapa = Etapa::Feito;
                    self.aviso = "pedi a troca para este andar";
                }
            }
            _ => {}
        }
    }
}
