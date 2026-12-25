//! Quem está na conta agora e desde quando as leituras valem.

use crate::registro::Registro;
use crate::relogio::Ms;
use crate::retrato::{normalizar_jogador, Confirmacao, Equipe, EscolhaPendente, Local, Membro, Modal, Pagina, Recompensa, Retrato};
use crate::{Homologacao, Motivo};

/// Silêncio de estado maior que isso: o que se sabia deixa de valer.
pub const SILENCIO: Ms = 60_000;
/// Leitura da página mais velha que isso não serve para agir.
pub const PAGINA_FRESCA: Ms = 2_000;
/// Vida ou lugar dito há mais que isso não basta para gastar nem para dispensar
/// a enfermeira.
pub const PROVA_FRESCA: Ms = 120_000;

/// Qualquer campo diferente é outra sessão, e nada da anterior continua.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Sessao {
    pub conta: u32,
    pub view: u64,
    pub documento: u64,
    pub conexao: u64,
    pub epoca: u64,
    pub revisao: u64,
    pub jogador: String,
}

/// Acompanha a sessão. `geracao` muda a cada invalidação.
#[derive(Debug, Default)]
pub(crate) struct Vigia {
    pub sessao: Option<Sessao>,
    pub geracao: u64,
    /// Só vale leitura dita DEPOIS deste instante.
    pub barreira: Ms,
    /// Desde quando ninguém toca na conta.
    pub parada_desde: Ms,
    toques: (u64, Option<u64>),
    ultimo_agora: Ms,
    ultimo_estado: Ms,
    cego: bool,
}

pub(crate) fn toques(r: &Retrato) -> (u64, Option<u64>) {
    (r.toques, r.pagina.as_ref().map(|p| p.toques))
}

impl Vigia {
    fn invalidar(&mut self) {
        self.sessao = None;
        self.geracao += 1;
    }

    fn negar(&self, conta: u32, r: &Retrato) -> Result<Sessao, Motivo> {
        r.validar()?;
        if r.conta != conta {
            return Err("retrato de outra conta");
        }
        if r.agora < self.ultimo_agora {
            return Err("o relógio voltou");
        }
        if r.bloqueado {
            return Err("app bloqueado");
        }
        if r.encerrando {
            return Err("app fechando");
        }
        if !r.conectado {
            return Err("sem conexão com o jogo");
        }
        if r.agora - r.ultimo_estado_em > SILENCIO {
            return Err("o jogo parou de mandar o estado");
        }
        let nome = |n: &Option<String>| n.as_deref().and_then(normalizar_jogador);
        match (nome(&r.jogador_conexao), nome(&r.jogador_pagina)) {
            (Some(a), Some(b)) if a == b => Ok(Sessao {
                conta,
                view: r.view,
                documento: r.documento,
                conexao: r.conexao,
                epoca: r.epoca,
                revisao: r.preferencias.revisao,
                jogador: a,
            }),
            _ => Err("jogador não confirmado"),
        }
    }

    pub fn observar(&mut self, conta: u32, r: Option<&Retrato>) -> Result<(), Motivo> {
        let Some(r) = r else {
            self.cego = true;
            self.invalidar();
            return Err("retrato ilegível");
        };
        let nova = match self.negar(conta, r) {
            Ok(s) => s,
            Err(m) => {
                // Prova recebida durante a dúvida também não serve.
                self.barreira = if r.agora < self.ultimo_agora { r.agora } else { self.barreira.max(r.agora) };
                self.ultimo_agora = r.agora;
                self.ultimo_estado = r.ultimo_estado_em.min(r.agora);
                self.invalidar();
                return Err(m);
            }
        };
        self.barreira = self.barreira.max(r.conectado_em.saturating_sub(1));
        if self.cego {
            self.barreira = r.agora;
            self.cego = false;
        }
        if let Some(velha) = &self.sessao {
            let mesma_conexao = velha.conexao == nova.conexao;
            if velha.epoca != nova.epoca
                || (mesma_conexao
                    && (velha.view, velha.documento, &velha.jogador) != (nova.view, nova.documento, &nova.jogador))
            {
                self.barreira = r.agora;
            }
            // Lacuna entre dois estados: só vale o que foi dito depois dela.
            if mesma_conexao && r.ultimo_estado_em.saturating_sub(self.ultimo_estado) > SILENCIO {
                self.barreira = self.barreira.max(self.ultimo_estado);
                self.invalidar();
            }
        }
        if self.sessao.as_ref() != Some(&nova) {
            self.invalidar();
            self.parada_desde = r.agora;
        }
        let t = toques(r);
        if t.0 != self.toques.0 || (t.1.is_some() && t.1 != self.toques.1) {
            self.parada_desde = r.agora;
            self.toques = (t.0, t.1.or(self.toques.1));
        }
        self.sessao = Some(nova);
        self.ultimo_agora = r.agora;
        self.ultimo_estado = r.ultimo_estado_em;
        Ok(())
    }
}

/// O retrato já aceito, com as perguntas que as máquinas fazem.
pub(crate) struct Ctx<'a> {
    pub r: &'a Retrato,
    pub reg: &'a Registro,
    pub jogador: &'a str,
    pub barreira: Ms,
    pub parada_desde: Ms,
    pub homologadas: &'a [Homologacao],
}

impl Ctx<'_> {
    pub fn agora(&self) -> Ms {
        self.r.agora
    }

    fn provado(&self, em: Ms) -> bool {
        em > self.barreira
    }

    pub fn local(&self) -> Option<(&Local, Ms)> {
        self.r.local.as_ref().filter(|l| self.provado(l.em)).map(|l| (&l.valor, l.em))
    }

    pub fn recente(&self, em: Ms) -> bool {
        self.agora().saturating_sub(em) <= PROVA_FRESCA
    }

    pub fn homologada(&self, p: &Pagina) -> Option<&Homologacao> {
        self.homologadas.iter().find(|h| Some(h.versao) == p.versao_jogo.as_deref())
    }

    pub fn no_centro(&self) -> bool {
        matches!(self.local(), Some((Local::Centro, _)))
    }

    pub fn escolha(&self) -> Option<&EscolhaPendente> {
        self.r.escolha.as_ref().filter(|e| self.provado(e.em)).map(|e| &e.valor)
    }

    pub fn ativo(&self) -> Option<u64> {
        self.r.ativo.as_ref().filter(|a| self.provado(a.em)).map(|a| a.valor)
    }

    /// Todos os membros, cada um com HP conhecido e dito depois da barreira.
    pub fn equipe(&self) -> Option<&[Membro]> {
        let Equipe { tamanho, membros } = self.r.equipe.as_ref()?;
        (!membros.is_empty()
            && membros.len() == *tamanho
            && membros.iter().all(|m| m.hp.is_some() && m.hp_max.is_some() && self.provado(m.hp_em)))
        .then_some(membros.as_slice())
    }

    /// Todos de vida cheia, com a prova de cada um recente e dita depois de `desde`.
    pub fn equipe_inteira(&self, desde: Ms) -> bool {
        self.equipe().is_some_and(|e| e.iter().all(|m| m.hp == m.hp_max && m.hp_em > desde && self.recente(m.hp_em)))
    }

    /// Página do jogo, na rota certa e lida agora há pouco.
    pub fn pagina(&self) -> Option<&Pagina> {
        self.r.pagina.as_ref().filter(|p| {
            self.agora() - p.em <= PAGINA_FRESCA
                && p.origem == "https://pokeidle.io"
                && matches!(p.rota.as_str(), "/app" | "/app/")
        })
    }
}

/// Nada aberto por cima do jogo, e isso foi lido (não suposto).
pub(crate) fn tela_limpa(p: &Pagina) -> bool {
    p.modal == Some(Modal::Nenhuma)
        && p.confirmacao == Some(Confirmacao::Nenhuma)
        && p.recompensa == Some(Recompensa::Nenhuma)
}
