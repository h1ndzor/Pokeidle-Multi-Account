//! Lembrete de que a Torre de hoje ainda não foi feita. Decide por conta e
//! só conta como enviado quando quem envia confirma.

use crate::entrada::Consulta;
use crate::intencao::Acao;
use crate::registro::Situacao;
use crate::relogio::{depois_da_renovacao, desde_renovacao, dia_da_torre, inicio_da_entrada, Ms, MINUTO};
use crate::retrato::{EstadoEntrada, Local};
use crate::sessao::Ctx;
use std::collections::BTreeSet;

const FOLGA_DA_AUTOMATICA: Ms = 15 * MINUTO;
const CONSULTA_FRESCA: Ms = 10 * MINUTO;

#[derive(Debug, Default)]
pub(crate) struct Lembrete {
    entregues: BTreeSet<(String, String)>,
    em_voo: Option<(u64, (String, String))>,
    apos: Ms,
}

impl Lembrete {
    pub fn decidir(&self, c: &Ctx, consulta: Option<&Consulta>) -> Option<Acao> {
        let agora = c.agora();
        let pref = &c.r.preferencias;
        let dia = dia_da_torre(agora);
        let mut hora = depois_da_renovacao(pref.hora_lembrete);
        if pref.entrada {
            hora = hora.max(inicio_da_entrada(pref.hora) + FOLGA_DA_AUTOMATICA);
        }
        let fora = matches!(c.local(), Some((l, _)) if !matches!(l, Local::Torre { .. }));
        if !pref.lembrete
            || !fora
            || desde_renovacao(agora) < hora
            || agora < self.apos.min(agora + CONSULTA_FRESCA)
            || c.reg.consultar(c.jogador, &dia) == Situacao::Feita
            || self.entregues.contains(&(c.jogador.to_owned(), dia.clone()))
        {
            return None;
        }
        // A consulta só fala deste jogador e deste dia.
        let consulta = consulta.filter(|k| k.jogador == c.jogador && k.dia == dia);
        let fresca = consulta.filter(|k| agora.saturating_sub(k.em) <= CONSULTA_FRESCA);
        if consulta.is_some_and(|k| k.estado == EstadoEntrada::Usada)
            || fresca.is_some_and(|k| k.estado != EstadoEntrada::Livre || k.pode_pagar == Some(false))
        {
            return None;
        }
        Some(Acao::Lembrar { jogador: c.jogador.to_owned(), dia, certeza: fresca.is_some() })
    }

    pub fn autorizada(&mut self, acao: &Acao, id: u64, c: &Ctx) {
        if let Acao::Lembrar { jogador, dia, .. } = acao {
            self.em_voo = Some((id, (jogador.clone(), dia.clone())));
            self.apos = c.agora() + CONSULTA_FRESCA;
        }
    }

    /// Só a entrega da ordem em curso conta, e conta para o jogador e o dia dela.
    pub fn entregue(&mut self, id: u64) {
        if let Some((_, chave)) = self.em_voo.take_if(|(n, _)| *n == id) {
            self.entregues.retain(|(_, dia)| *dia >= chave.1); // dias passados não voltam
            self.entregues.insert(chave);
        }
    }
}
