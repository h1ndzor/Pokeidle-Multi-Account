//! Porta de `src/ultra.js`: liga e desliga o modo ULTRA Economia do próprio jogo em todas as contas.
//!
//! O clique continua no script de página `pageAction`, em JavaScript; aqui fica a ordem das contas e o
//! que se sabe de cada uma. Só age quando a pessoa usa o botão ⚡ ULTRA.

use crate::js::sim;
use crate::mundo::{ContaAberta, Falha};
use serde_json::{json, Value};
use std::collections::{HashMap, VecDeque};

/// Depois de carregar, o jogo leva alguns segundos para entrar (e aplicar o ULTRA salvo).
pub const ESPERAS_APOS_CARREGAR: [i64; 2] = [8_000, 25_000];

/// Scripts de `src/ultra.js`, pedidos no mundo da página e com gesto da pessoa (`true`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RoteiroUltra {
    /// `QUERY`: só lê; responde `{on, saved}`.
    Consultar,
    /// `pageAction(true|false)`; responde 'on', 'saved' ou 'off'.
    Aplicar(bool),
}

pub trait MundoUltra {
    /// Contas com página viva, na ordem da tela. Com o app fechando, devolver vazio: é o único veto
    /// que para uma aplicação já começada. O bloqueio do app não para (decisão de produto, como hoje).
    fn abertas(&self) -> Vec<ContaAberta>;
    fn viva(&self, wc: &str) -> bool;
    /// Pede o script. A resposta volta depois, uma única vez, por `Ultra::respondeu`; página
    /// destruída ou sem resposta deve voltar como `Err`, senão o ULTRA continua ocupado.
    fn executar(&mut self, wc: &str, roteiro: RoteiroUltra, pedido: u64) -> Result<(), Falha>;
    /// Chamar `Ultra::carregou_ha_pouco(id)` depois de `ms`.
    fn agendar(&mut self, ms: i64, id: usize);
    /// Atualizar a tela.
    fn mudou(&mut self);
    /// Terminou a tarefa devolvida por `atualizar_tudo` (nulo) ou `aplicar`/`alternar` (resumo).
    fn concluiu(&mut self, tarefa: u64, resultado: Value);
}

#[derive(Clone, Copy, PartialEq)]
enum Passo {
    Consulta,
    /// Consulta avulsa, de uma conta que carregou há pouco.
    ConsultaAvulsa,
    Aplicar,
}

struct Pedido {
    tarefa: u64,
    conta: ContaAberta,
    passo: Passo,
}

struct Aplicacao {
    tarefa: u64,
    quer: bool,
    fila: VecDeque<ContaAberta>,
}

struct Atualizacao {
    faltam: usize,
    /// Veio de `aplicar`: termina com o resumo.
    com_resumo: bool,
}

#[derive(Default)]
pub struct Ultra {
    estados: HashMap<usize, &'static str>,
    aplicacao: Option<Aplicacao>,
    atualizacoes: HashMap<u64, Atualizacao>,
    pedidos: HashMap<u64, Pedido>,
    /// Pedidos que já nasceram sem resposta (página destruída).
    nulos: VecDeque<u64>,
    seq: u64,
}

impl Ultra {
    pub fn novo() -> Self {
        Self::default()
    }

    pub fn ocupado(&self) -> bool {
        self.aplicacao.is_some()
    }

    /// 'on', 'saved', 'off' ou 'unknown'.
    pub fn estado_de(&self, id: usize) -> &'static str {
        self.estados.get(&id).copied().unwrap_or("unknown")
    }

    fn contar(&self, m: &dyn MundoUltra) -> (usize, usize, usize) {
        let abertas = m.abertas();
        let de = |e: &str| abertas.iter().filter(|c| self.estado_de(c.id) == e).count();
        (abertas.len(), de("on"), de("saved"))
    }

    pub fn resumo(&self, m: &dyn MundoUltra) -> Value {
        let (total, on, saved) = self.contar(m);
        json!({ "total": total, "on": on, "saved": saved, "busy": self.ocupado() })
    }

    fn proximo(&mut self) -> u64 {
        self.seq += 1;
        self.seq
    }

    fn pedir(&mut self, m: &mut dyn MundoUltra, tarefa: u64, conta: ContaAberta, passo: Passo, roteiro: RoteiroUltra) {
        let pedido = self.proximo();
        if !m.viva(&conta.wc) || m.executar(&conta.wc, roteiro, pedido).is_err() {
            self.nulos.push_back(pedido);
        }
        self.pedidos.insert(pedido, Pedido { tarefa, conta, passo });
    }

    fn escoar(&mut self, m: &mut dyn MundoUltra) {
        while let Some(pedido) = self.nulos.pop_front() {
            self.tratar(m, pedido, Value::Null);
        }
    }

    /// Relê o ULTRA de todas as contas.
    pub fn atualizar_tudo(&mut self, m: &mut dyn MundoUltra) -> u64 {
        let tarefa = self.proximo();
        self.atualizar(m, tarefa, false);
        self.escoar(m);
        tarefa
    }

    fn atualizar(&mut self, m: &mut dyn MundoUltra, tarefa: u64, com_resumo: bool) {
        let abertas = m.abertas();
        self.estados.retain(|id, _| abertas.iter().any(|c| c.id == *id));
        self.atualizacoes.insert(tarefa, Atualizacao { faltam: abertas.len(), com_resumo });
        if abertas.is_empty() {
            return self.atualizadas(m, tarefa);
        }
        for conta in abertas {
            self.pedir(m, tarefa, conta, Passo::Consulta, RoteiroUltra::Consultar);
        }
    }

    fn atualizadas(&mut self, m: &mut dyn MundoUltra, tarefa: u64) {
        m.mudou();
        if let Some(a) = self.atualizacoes.remove(&tarefa) {
            let resultado = if a.com_resumo { self.resumo(m) } else { Value::Null };
            m.concluiu(tarefa, resultado);
        }
    }

    /// Liga (ou desliga) em todas as contas, uma de cada vez, e relê todas no fim.
    pub fn aplicar(&mut self, m: &mut dyn MundoUltra, quer: bool) -> Result<u64, String> {
        if self.ocupado() {
            return Err("Aguarde: o ULTRA ainda está sendo aplicado nas contas.".into());
        }
        let tarefa = self.proximo();
        self.aplicacao = Some(Aplicacao { tarefa, quer, fila: VecDeque::new() });
        m.mudou();
        let fila = m.abertas().into();
        self.aplicacao = Some(Aplicacao { tarefa, quer, fila });
        self.proxima(m);
        self.escoar(m);
        Ok(tarefa)
    }

    /// Liga em todas se alguma ainda não está em ULTRA (nem com a escolha salva); senão, desliga.
    pub fn alternar(&mut self, m: &mut dyn MundoUltra) -> Result<u64, String> {
        let (total, on, saved) = self.contar(m);
        self.aplicar(m, !(total > 0 && on + saved == total))
    }

    fn proxima(&mut self, m: &mut dyn MundoUltra) {
        while let Some(a) = self.aplicacao.as_mut() {
            let (tarefa, quer) = (a.tarefa, a.quer);
            let Some(conta) = a.fila.pop_front() else {
                self.aplicacao = None;
                return self.atualizar(m, tarefa, true);
            };
            // A conta pode ter fechado ou trocado de página enquanto as anteriores eram atendidas:
            // não clica em página que não é mais a dela. (O JS só conferia se a página estava viva.)
            if m.abertas().contains(&conta) {
                return self.pedir(m, tarefa, conta, Passo::Aplicar, RoteiroUltra::Aplicar(quer));
            }
        }
    }

    /// Resposta de um script. Pedido desconhecido ou repetido é ignorado; `Err` = sem resposta.
    pub fn respondeu(&mut self, m: &mut dyn MundoUltra, pedido: u64, resposta: Result<Value, Falha>) {
        self.tratar(m, pedido, resposta.unwrap_or(Value::Null));
        self.escoar(m);
    }

    fn tratar(&mut self, m: &mut dyn MundoUltra, pedido: u64, r: Value) {
        let Some(Pedido { tarefa, conta, passo }) = self.pedidos.remove(&pedido) else { return };
        let lido = match passo {
            Passo::Aplicar => match r.as_str() {
                Some("on") => Some("on"),
                Some("saved") => Some("saved"),
                Some("off") => Some("off"),
                _ => None,
            },
            _ if !r.is_object() && !r.is_array() => None,
            _ if sim(&r, "on") => Some("on"),
            _ if sim(&r, "saved") => Some("saved"),
            _ => Some("off"),
        };
        // Resposta de página que não é mais a da conta não vale para a conta nova.
        if let (Some(estado), true) = (lido, m.abertas().contains(&conta)) {
            self.estados.insert(conta.id, estado);
        }
        match passo {
            Passo::Aplicar => self.proxima(m),
            Passo::ConsultaAvulsa => m.mudou(),
            Passo::Consulta => {
                if let Some(a) = self.atualizacoes.get_mut(&tarefa) {
                    a.faltam -= 1;
                    if a.faltam == 0 {
                        self.atualizadas(m, tarefa);
                    }
                }
            }
        }
    }

    /// A página da conta acabou de carregar: relê duas vezes, mais tarde.
    pub fn pagina_carregou(&self, m: &mut dyn MundoUltra, id: usize) {
        for ms in ESPERAS_APOS_CARREGAR {
            m.agendar(ms, id);
        }
    }

    /// Venceu uma das esperas de `pagina_carregou`.
    pub fn carregou_ha_pouco(&mut self, m: &mut dyn MundoUltra, id: usize) {
        if let Some(conta) = m.abertas().into_iter().find(|c| c.id == id) {
            self.pedir(m, 0, conta, Passo::ConsultaAvulsa, RoteiroUltra::Consultar);
            self.escoar(m);
        }
    }

    /// A conta foi fechada ou trocada. Chamar **depois** de ela sair de `abertas`: o que ainda
    /// esperava resposta da página antiga termina aqui, para não prender as outras contas.
    pub fn esquecer(&mut self, m: &mut dyn MundoUltra, id: usize) {
        self.estados.remove(&id);
        m.mudou();
        let abertas = m.abertas();
        let orfaos = self.pedidos.iter().filter(|(_, p)| p.conta.id == id && !abertas.contains(&p.conta));
        let mut orfaos: Vec<u64> = orfaos.map(|(n, _)| *n).collect();
        orfaos.sort_unstable();
        self.nulos.extend(orfaos);
        self.escoar(m);
    }
}
