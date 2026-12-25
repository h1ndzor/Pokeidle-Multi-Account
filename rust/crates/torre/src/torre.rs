//! Uma conta: junta as máquinas, solta no máximo uma intenção viva por vez e
//! só entrega ordem depois de reconferir tudo com um retrato novo.

use crate::entrada::{Consulta, Entrada, Fase, Pedido};
use crate::escolha_andar::EscolhaAndar;
use crate::intencao::{Acao, Intencao, Ordem};
use crate::lembrete::Lembrete;
use crate::registro::Registro;
use crate::relogio::Ms;
use crate::retrato::Retrato;
use crate::sessao::{toques, Ctx, Vigia};
use crate::troca::Troca;
use crate::Motivo;

/// Versões do jogo em que uma pessoa conferiu, no jogo real, os textos da
/// caixa, os preços e o débito. Vazia: a entrada paga está indisponível.
pub const VERSOES_HOMOLOGADAS: &[&str] = &[];

const VALIDADE: Ms = 2_000;
const VALIDADE_SIM: Ms = 1_000;

#[derive(Clone, Copy, Debug, PartialEq)]
enum Dono {
    Escolha,
    Troca,
    Entrada,
    Lembrete,
}

#[derive(Debug)]
pub struct Torre {
    conta: u32,
    versoes: Vec<String>,
    vigia: Vigia,
    /// De quem são os avisos na tela.
    jogador: String,
    serie: u64,
    viva: Option<(Dono, Intencao)>,
    escolha: EscolhaAndar,
    troca: Troca,
    entrada: Entrada,
    lembrete: Lembrete,
}

macro_rules! ctx {
    ($s:ident, $r:expr, $reg:expr) => {
        Ctx {
            r: $r,
            reg: $reg,
            jogador: $s.vigia.sessao.as_ref().map_or("", |x| x.jogador.as_str()),
            barreira: $s.vigia.barreira,
            parada_desde: $s.vigia.parada_desde,
            versoes: &$s.versoes,
        }
    };
}

impl Torre {
    pub fn nova(conta: u32) -> Self {
        Self::com_versoes(conta, VERSOES_HOMOLOGADAS)
    }

    /// Para ensaio e homologação: aceita versões além das homologadas.
    pub fn com_versoes(conta: u32, versoes: &[&str]) -> Self {
        Self {
            conta,
            versoes: versoes.iter().map(|v| (*v).to_owned()).collect(),
            vigia: Vigia::default(),
            jogador: String::new(),
            serie: 0,
            viva: None,
            escolha: EscolhaAndar::default(),
            troca: Troca::default(),
            entrada: Entrada::default(),
            lembrete: Lembrete::default(),
        }
    }

    fn preparar(&mut self, r: Option<&Retrato>, reg: &Registro) -> Result<(), Motivo> {
        let antes = self.vigia.geracao;
        let valido = self.vigia.observar(self.conta, r);
        if self.vigia.geracao != antes {
            self.viva = None;
            self.escolha.zerar();
            self.troca.zerar();
            self.entrada.zerar(valido.err().unwrap_or("a conta, a conexão ou uma opção mudou"));
        }
        valido?;
        if let Some(s) = self.vigia.sessao.as_ref().filter(|s| s.jogador != self.jogador) {
            self.jogador.clone_from(&s.jogador);
            self.entrada.aviso = "";
            self.troca.aviso = "";
            self.escolha.aviso = "";
        }
        if let Some(r) = r {
            let c = ctx!(self, r, reg);
            self.escolha.observar(&c);
            self.troca.observar(&c);
            self.entrada.observar(&c);
        }
        Ok(())
    }

    fn decidir(&mut self, dono: Dono, r: &Retrato, reg: &Registro) -> Option<Acao> {
        let c = ctx!(self, r, reg);
        match dono {
            Dono::Escolha => self.escolha.decidir(&c),
            Dono::Troca => self.troca.decidir(&c),
            Dono::Entrada => self.entrada.decidir(&c, self.troca.restaurando()),
            Dono::Lembrete => {
                let livre = self.entrada.fase() == Fase::Ociosa;
                self.lembrete.decidir(&c, self.entrada.consulta()).filter(|_| livre)
            }
        }
    }

    /// Olha o jogo e propõe no máximo uma ação. Chame a cada leitura, inclusive
    /// com `None` quando a leitura falhar: é isso que invalida o que estava em curso.
    pub fn passo(&mut self, r: Option<&Retrato>, reg: &Registro) -> Option<Intencao> {
        self.preparar(r, reg).ok()?;
        let r = r?;
        if self.viva.as_ref().is_some_and(|(_, i)| r.agora <= i.expira_em) {
            return None;
        }
        self.viva = None;
        for dono in [Dono::Escolha, Dono::Troca, Dono::Entrada, Dono::Lembrete] {
            let Some(acao) = self.decidir(dono, r, reg) else { continue };
            // Parte da hora: não repete número nem se esta conta for recriada.
            self.serie = (self.serie + 1).max(r.agora);
            let intencao = Intencao {
                id: self.serie,
                sessao: self.vigia.sessao.clone()?,
                toques: toques(r),
                expira_em: r.agora + if acao.gasta() { VALIDADE_SIM } else { VALIDADE },
                acao,
            };
            self.viva = Some((dono, intencao.copia()));
            return Some(intencao);
        }
        None
    }

    /// Troca a intenção por uma ordem de uso único. `r` tem de ser lido agora.
    /// A partir do `Ok`, a máquina trata a ação como feita e nunca a repete.
    pub fn autorizar(&mut self, i: Intencao, r: &Retrato, reg: &Registro) -> Result<Ordem, Motivo> {
        self.preparar(Some(r), reg)?;
        let (dono, viva) = self.viva.take().ok_or("intenção vencida ou já usada")?;
        if viva != i {
            return Err("intenção de outra decisão");
        }
        if r.agora > i.expira_em {
            return Err("intenção vencida");
        }
        if i.acao.mexe_no_jogo() && toques(r) != i.toques {
            // Deixa a própria máquina ver o toque e parar.
            self.decidir(dono, r, reg);
            return Err("você mexeu na conta");
        }
        if self.decidir(dono, r, reg).as_ref() != Some(&i.acao) {
            return Err("o jogo mudou desde a decisão");
        }
        let c = ctx!(self, r, reg);
        match dono {
            Dono::Escolha => self.escolha.autorizada(&i.acao, &c),
            Dono::Troca => self.troca.autorizada(&i.acao, i.id, &c),
            Dono::Entrada => self.entrada.autorizada(&i.acao, i.id, &c),
            Dono::Lembrete => self.lembrete.autorizada(&i.acao, i.id, &c),
        }
        Ok(Ordem { id: i.id, sessao: i.sessao, toques: i.toques, valida_ate: i.expira_em, acao: i.acao })
    }

    /// Pedido da pessoa. Vale agora ou não vale: não fica guardado.
    pub fn pedir(&mut self, pedido: Pedido, r: &Retrato, reg: &Registro) -> Result<(), Motivo> {
        self.preparar(Some(r), reg)?;
        self.viva = None;
        let c = ctx!(self, r, reg);
        self.entrada.pedir(pedido, &c, self.troca.restaurando())
    }

    /// O lembrete da ordem `id` saiu de verdade.
    pub fn lembrete_entregue(&mut self, id: u64) {
        self.lembrete.entregue(id);
    }

    pub fn fase(&self) -> Fase {
        self.entrada.fase()
    }
    pub fn consulta(&self) -> Option<&Consulta> {
        self.entrada.consulta()
    }
    /// Último texto de cada máquina, para a tela.
    pub fn aviso_entrada(&self) -> Motivo {
        self.entrada.aviso
    }
    pub fn aviso_troca(&self) -> Motivo {
        self.troca.aviso
    }
    pub fn aviso_escolha(&self) -> Motivo {
        self.escolha.aviso
    }
}
