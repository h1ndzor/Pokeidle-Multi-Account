//! Porta de `src/session-flush.js`: gravação das sessões ao sair, com tentativas limitadas e prazo por
//! tentativa. Aqui fica a decisão; quem integra dispara as gravações, mede o tempo e avisa as respostas.
//!
//! - Nunca espera além do prazo: fechar o app não pode travar por uma gravação presa.
//! - Uma conta que falha não impede as outras; só quem falha tenta de novo.
//! - Resposta que chega depois do prazo (ou de outra rodada) não conta.
//! - Sem contas não há tentativa nenhuma: `tried` 0 é "nada a fazer", não "tudo gravado".

pub const TENTATIVAS: f64 = 2.0;
pub const PRAZO_MS: f64 = 10_000.0;

/// O que fazer agora.
#[derive(Clone, Debug, PartialEq)]
pub enum Passo {
    /// Disparar juntas as gravações destas contas; vencem em `ate` (mesmo relógio de `agora`).
    Gravar { rodada: u32, contas: Vec<usize>, ate: f64 },
    /// `{ failed, tried }`.
    Fim { failed: usize, tried: u32 },
}

/// `flushWithLimit({ stores, attempts, timeoutMs })`.
pub struct Gravacao {
    pendentes: Vec<usize>,
    /// Resposta de cada pendente na rodada atual.
    respostas: Vec<Option<bool>>,
    tentativas: f64,
    prazo: f64,
    rodada: u32,
    ate: f64,
    fim: bool,
}

impl Gravacao {
    pub fn new(contas: usize, tentativas: f64, prazo_ms: f64) -> Self {
        // Como o `setTimeout`: fora de 1..=2^31-1 vale 1 ms.
        let prazo = if (1.0..=2_147_483_647.0).contains(&prazo_ms) { prazo_ms } else { 1.0 };
        Gravacao { pendentes: (0..contas).collect(), respostas: Vec::new(), tentativas, prazo, rodada: 0, ate: 0.0, fim: false }
    }

    /// Primeira rodada (ou o fim, se não há o que gravar).
    pub fn comecar(&mut self, agora: f64) -> Passo {
        if !self.pendentes.is_empty() && f64::from(self.rodada) < self.tentativas {
            self.rodada += 1;
            self.ate = agora + self.prazo;
            self.respostas = vec![None; self.pendentes.len()];
            return Passo::Gravar { rodada: self.rodada, contas: self.pendentes.clone(), ate: self.ate };
        }
        self.fim = true;
        Passo::Fim { failed: self.pendentes.len(), tried: self.rodada }
    }

    /// A gravação de `conta`, disparada em `rodada`, terminou. `Some` quando a rodada fechou.
    pub fn respondeu(&mut self, rodada: u32, conta: usize, ok: bool, agora: f64) -> Option<Passo> {
        if self.fim || rodada != self.rodada {
            return None;
        }
        if agora >= self.ate {
            return self.relogio(agora);
        }
        let i = self.pendentes.iter().position(|c| *c == conta)?;
        self.respostas[i].get_or_insert(ok);
        self.fechar(agora)
    }

    /// Chamar quando chegar `ate`: quem não respondeu conta como falha.
    pub fn relogio(&mut self, agora: f64) -> Option<Passo> {
        if self.fim || self.rodada == 0 || agora < self.ate {
            return None;
        }
        for r in &mut self.respostas {
            r.get_or_insert(false);
        }
        self.fechar(agora)
    }

    fn fechar(&mut self, agora: f64) -> Option<Passo> {
        if self.respostas.contains(&None) {
            return None;
        }
        let mut r = self.respostas.iter();
        self.pendentes.retain(|_| r.next() != Some(&Some(true)));
        Some(self.comecar(agora))
    }
}
