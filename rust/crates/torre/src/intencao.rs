//! O que as máquinas podem pedir. Não existe ação para fechar recompensa,
//! apertar "Não" ou repetir um clique: o que não é seguro não tem como sair.

use crate::relogio::Ms;
use crate::sessao::Sessao;
use serde::Serialize;

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", tag = "tipo")]
pub enum Acao {
    AbrirTorre,
    FecharTorre { janela: u64 },
    IrAoCentro,
    Curar,
    SelecionarAndar { janela: u64, alvo: u32 },
    ApertarEntrar { janela: u64, alvo: u32, custo: u64, saldo: u64 },
    /// Disco: prova que a gravação funciona antes de a conta sair da hunt.
    GravarEnsaio { jogador: String, dia: String, tentativa: String },
    /// Disco. A máquina só segue quando vê a própria marca no `Registro`.
    /// `refazer`: a tentativa sem resposta que a pessoa viu e mandou repetir.
    GravarTentativa { jogador: String, dia: String, tentativa: String, refazer: Option<String> },
    /// A única que gasta Boss Tokens. `versao`: a do jogo cujos preços foram conferidos.
    ApertarSim { versao: String, janela: u64, caixa: u64, alvo: u32, custo: u64, saldo: u64, textos: Vec<String>, tentativa: String },
    /// Disco: o jogo mostrou que a entrada do dia foi usada.
    GravarFeita { jogador: String, dia: String },
    RecarregarNaHunt { hunt: String },
    /// Leitura: a página calcula as notas e devolve em `Avaliacao.pedido`.
    AvaliarAndar { subida: u64, andar: u32 },
    TrocarPokemon { alvo: u64 },
    MarcarOpcao { painel: u64, andar: u32, op: String, alvo: Option<u64> },
    ConfirmarEscolha { painel: u64, andar: u32, op: String, alvo: Option<u64> },
    /// `certeza`: o jogo disse há pouco que a entrada está livre.
    Lembrar { jogador: String, dia: String, certeza: bool },
}

impl Acao {
    pub fn gasta(&self) -> bool {
        matches!(self, Acao::ApertarSim { .. })
    }

    /// Mexe na conta (o resto é disco, leitura ou aviso).
    pub fn mexe_no_jogo(&self) -> bool {
        !matches!(
            self,
            Acao::GravarEnsaio { .. } | Acao::GravarTentativa { .. } | Acao::GravarFeita { .. } | Acao::Lembrar { .. } | Acao::AvaliarAndar { .. }
        )
    }
}

/// Proposta. Não se executa: vira [`Ordem`] só em `Torre::autorizar`.
#[derive(Debug, PartialEq)]
pub struct Intencao {
    pub(crate) id: u64,
    pub(crate) sessao: Sessao,
    pub(crate) toques: (u64, Option<u64>),
    /// Hora da leitura da página em que a proposta se baseou.
    pub(crate) pagina_em: Option<Ms>,
    pub(crate) expira_em: Ms,
    pub(crate) acao: Acao,
}

impl Intencao {
    pub fn acao(&self) -> &Acao {
        &self.acao
    }
    pub fn expira_em(&self) -> Ms {
        self.expira_em
    }
    pub(crate) fn copia(&self) -> Self {
        Self {
            id: self.id,
            sessao: self.sessao.clone(),
            toques: self.toques,
            pagina_em: self.pagina_em,
            expira_em: self.expira_em,
            acao: self.acao.clone(),
        }
    }
}

/// Autorização de uso único. Quem executa confere sessão, toques, validade e
/// os campos da ação de novo, no mesmo instante do clique; se algo mudou, não clica.
#[derive(Debug, PartialEq)]
pub struct Ordem {
    pub id: u64,
    pub sessao: Sessao,
    pub toques: (u64, Option<u64>),
    pub valida_ate: Ms,
    pub acao: Acao,
}
