//! Porta de `src/passe.js`: pega o prêmio do dia do Passe de Batalha (todas as contas, uma, ou
//! sozinho nas contas que pediram) e lembra à noite das que ficaram sem pegar.
//!
//! Os cliques continuam no script de página `pageClaim`, em JavaScript; aqui fica quem pede, quando,
//! e o que fazer com a resposta.

use crate::js::campo;
use crate::mundo::{ContaAberta, Falha};
use regras::game_clock::{day_key, hour_of};
use serde_json::{json, Value};
use std::collections::{HashMap, VecDeque};

/// Conta que não deu para pegar sozinha: tenta de novo depois disso.
pub const AUTO_RETRY_MS: i64 = 5 * 60_000;
/// Lembrete do Passe parado (o dia vira à meia-noite de Brasília).
pub const REMIND_HOUR: f64 = 21.0;

const OCUPADO: &str = "Aguarde: o passe ainda está sendo pego nas contas.";

/// Scripts de `src/passe.js`, pedidos no mundo da página e com gesto da pessoa (`true`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RoteiroPasse {
    /// `QUERY`: só lê; responde 'pronto', 'nada' ou 'fora'.
    Consultar,
    /// `pageClaim`: abre o Passe, resgata e fecha.
    Pegar,
}

pub trait MundoPasse {
    fn agora(&self) -> i64;
    /// Contas com página viva, na ordem da tela. Com o app fechando, devolver vazio.
    fn abertas(&self) -> Vec<ContaAberta>;
    fn viva(&self, wc: &str) -> bool;
    /// Pede o script. A resposta volta depois, uma única vez, por `Passe::respondeu`; página
    /// destruída ou sem resposta deve voltar como `Err`, senão o Passe continua ocupado.
    fn executar(&mut self, wc: &str, roteiro: RoteiroPasse, pedido: u64) -> Result<(), Falha>;
    /// Pegar sozinho está ligado nesta conta?
    fn sozinho(&self, id: usize) -> bool;
    /// Não mexer agora: conta ampliada, navegando pela caça, entrando na Torre ou **app fechando**.
    /// O original não olha o fechamento. Bloqueio do app não veta (decisão de produto, como hoje).
    fn pular(&self, id: usize) -> bool;
    /// Atualizar a tela.
    fn mudou(&mut self);
    /// Linha de status da conta.
    fn relatar(&mut self, id: usize, texto: &str);
    /// Últimos avisos do resumo.
    fn historico(&mut self, id: usize, texto: &str);
    fn lembrar(&mut self, ids: &[usize]);
    /// Terminou a tarefa devolvida por `atualizar_tudo`, `pegar_tudo` ou `pegar_uma`.
    fn concluiu(&mut self, tarefa: u64, resultado: Value);
}

/// Texto curto para a linha de status da conta na barra.
pub fn descrever(r: &Value) -> String {
    if !r.is_object() && !r.is_array() {
        return "🎟 Passe: a página não respondeu".into();
    }
    let cheio = |k: &str| campo(r, k).as_str().filter(|s| !s.is_empty());
    match campo(r, "status").as_str() {
        Some("ok") => {
            let premios: Vec<&str> =
                campo(r, "prizes").as_array().into_iter().flatten().filter_map(Value::as_str).filter(|p| !p.is_empty()).collect();
            let titulo = cheio("title").map_or("Passe pego", |t| t.trim_end_matches(['!', '.']));
            let lista = if premios.is_empty() { String::new() } else { format!(": {}", premios.join(" + ")) };
            format!("🎟 {titulo}{lista}")
        }
        Some("nada") => "🎟 Passe: nada para pegar agora".into(),
        Some("fora") => "🎟 Passe: a conta não está no jogo".into(),
        Some("ocupada") => "🎟 Passe: feche a janela aberta no jogo e tente de novo".into(),
        _ => format!("🎟 Passe não foi pego{}", cheio("note").map_or(String::new(), |n| format!(" ({n})"))),
    }
}

/// `{id, status, text}` de uma conta.
fn relato(id: usize, r: &Value, texto: &str) -> Value {
    let status = Some(campo(r, "status")).filter(|s| !s.is_null()).cloned().unwrap_or_else(|| "erro".into());
    json!({ "id": id, "status": status, "text": texto })
}

#[derive(Clone, Copy)]
enum Passo {
    /// Consulta de `atualizar_tudo`.
    Consulta,
    PegarSozinho,
    ConsultaSozinho,
    /// Posição na lista de resultados.
    PegarTudo(usize),
    PegarUma,
    ConsultaUma,
}

struct Pedido {
    tarefa: u64,
    conta: ContaAberta,
    passo: Passo,
}

enum Tarefa {
    Atualizar { faltam: usize, resultado: Value },
    Tudo { faltam: usize, resultados: Vec<Value> },
    Uma { resultado: Value },
}

struct Sozinho {
    tarefa: u64,
    fila: VecDeque<ContaAberta>,
}

#[derive(Default)]
pub struct Passe {
    estados: HashMap<usize, String>,
    ultima: HashMap<usize, i64>,
    ocupado: bool,
    sozinho: Option<Sozinho>,
    lembrado: Option<String>,
    tarefas: HashMap<u64, Tarefa>,
    pedidos: HashMap<u64, Pedido>,
    /// Pedidos que já nasceram sem resposta (página destruída).
    nulos: VecDeque<u64>,
    seq: u64,
}

impl Passe {
    pub fn novo() -> Self {
        Self::default()
    }

    pub fn ocupado(&self) -> bool {
        self.ocupado || self.sozinho.is_some()
    }

    /// 'pronto', 'nada', 'fora' ou 'unknown'.
    pub fn estado_de(&self, id: usize) -> &str {
        self.estados.get(&id).map_or("unknown", String::as_str)
    }

    pub fn resumo(&self, m: &dyn MundoPasse) -> Value {
        let abertas = m.abertas();
        let prontas = abertas.iter().filter(|c| self.estado_de(c.id) == "pronto").count();
        json!({ "total": abertas.len(), "ready": prontas, "busy": self.ocupado() })
    }

    /// A conta foi fechada ou trocada. Chamar **depois** de ela sair de `abertas`: o que ainda
    /// esperava resposta da página antiga termina aqui, para não prender as outras contas.
    pub fn esquecer(&mut self, m: &mut dyn MundoPasse, id: usize) {
        self.estados.remove(&id);
        self.ultima.remove(&id);
        let abertas = m.abertas();
        let orfaos = self.pedidos.iter().filter(|(_, p)| p.conta.id == id && !abertas.contains(&p.conta));
        let mut orfaos: Vec<u64> = orfaos.map(|(n, _)| *n).collect();
        orfaos.sort_unstable();
        self.nulos.extend(orfaos);
        self.escoar(m);
    }

    fn proximo(&mut self) -> u64 {
        self.seq += 1;
        self.seq
    }

    fn pedir(&mut self, m: &mut dyn MundoPasse, tarefa: u64, conta: ContaAberta, passo: Passo) {
        let pedido = self.proximo();
        let roteiro = match passo {
            Passo::Consulta | Passo::ConsultaSozinho | Passo::ConsultaUma => RoteiroPasse::Consultar,
            Passo::PegarSozinho | Passo::PegarTudo(_) | Passo::PegarUma => RoteiroPasse::Pegar,
        };
        if !m.viva(&conta.wc) || m.executar(&conta.wc, roteiro, pedido).is_err() {
            self.nulos.push_back(pedido);
        }
        self.pedidos.insert(pedido, Pedido { tarefa, conta, passo });
    }

    fn escoar(&mut self, m: &mut dyn MundoPasse) {
        while let Some(pedido) = self.nulos.pop_front() {
            self.tratar(m, pedido, Value::Null);
        }
    }

    /// Relê o Passe de todas as contas, pega sozinho nas que pediram e confere o lembrete.
    pub fn atualizar_tudo(&mut self, m: &mut dyn MundoPasse) -> u64 {
        let tarefa = self.proximo();
        self.atualizar(m, tarefa, Value::Null);
        self.escoar(m);
        tarefa
    }

    fn atualizar(&mut self, m: &mut dyn MundoPasse, tarefa: u64, resultado: Value) {
        let abertas = m.abertas();
        self.estados.retain(|id, _| abertas.iter().any(|c| c.id == *id));
        self.tarefas.insert(tarefa, Tarefa::Atualizar { faltam: abertas.len(), resultado });
        if abertas.is_empty() {
            return self.consultadas(m, tarefa);
        }
        for conta in abertas {
            self.pedir(m, tarefa, conta, Passo::Consulta);
        }
    }

    fn consultadas(&mut self, m: &mut dyn MundoPasse, tarefa: u64) {
        m.mudou();
        if !self.ocupado() {
            let agora = m.agora();
            let fila: VecDeque<ContaAberta> = m
                .abertas()
                .into_iter()
                .filter(|c| {
                    self.estado_de(c.id) == "pronto"
                        && self.liberada(m, c)
                        && agora - self.ultima.get(&c.id).copied().unwrap_or(0) >= AUTO_RETRY_MS
                })
                .collect();
            if !fila.is_empty() {
                self.sozinho = Some(Sozinho { tarefa, fila });
                return self.proxima_sozinha(m);
            }
        }
        self.fechar_atualizacao(m, tarefa);
    }

    /// Pode pegar sozinho nesta conta agora: é a mesma página, a opção continua ligada e nada veta.
    fn liberada(&self, m: &dyn MundoPasse, c: &ContaAberta) -> bool {
        m.abertas().contains(c) && m.sozinho(c.id) && !m.pular(c.id)
    }

    /// Uma conta de cada vez. Cada conta é conferida de novo na vez dela: a anterior pode ter levado
    /// dezenas de segundos. (O JS só conferia ao montar a fila.)
    fn proxima_sozinha(&mut self, m: &mut dyn MundoPasse) {
        let Some(s) = self.sozinho.as_mut() else { return };
        let tarefa = s.tarefa;
        while let Some(conta) = self.sozinho.as_mut().and_then(|s| s.fila.pop_front()) {
            if !self.liberada(m, &conta) {
                continue;
            }
            self.ultima.insert(conta.id, m.agora());
            return self.pedir(m, tarefa, conta, Passo::PegarSozinho);
        }
        self.sozinho = None;
        m.mudou();
        self.fechar_atualizacao(m, tarefa);
    }

    fn fechar_atualizacao(&mut self, m: &mut dyn MundoPasse, tarefa: u64) {
        self.conferir_lembrete(m);
        if let Some(Tarefa::Atualizar { resultado, .. }) = self.tarefas.remove(&tarefa) {
            m.concluiu(tarefa, resultado);
        }
    }

    fn conferir_lembrete(&mut self, m: &mut dyn MundoPasse) {
        let agora = m.agora();
        let dia = day_key(agora);
        if hour_of(agora) < REMIND_HOUR || self.lembrado.as_ref() == Some(&dia) {
            return;
        }
        let abertas = m.abertas();
        if abertas.iter().any(|c| !self.estados.contains_key(&c.id)) {
            return; // espera saber de todas as contas
        }
        self.lembrado = Some(dia);
        let paradas: Vec<usize> = abertas.iter().map(|c| c.id).filter(|id| self.estado_de(*id) == "pronto").collect();
        if !paradas.is_empty() {
            m.lembrar(&paradas);
        }
    }

    /// Pega em todas as contas ao mesmo tempo (pedido da pessoa). O resultado traz uma linha por conta.
    pub fn pegar_tudo(&mut self, m: &mut dyn MundoPasse) -> Result<u64, String> {
        if self.ocupado() {
            return Err(OCUPADO.into());
        }
        self.ocupado = true;
        m.mudou();
        let tarefa = self.proximo();
        let abertas = m.abertas();
        self.tarefas.insert(tarefa, Tarefa::Tudo { faltam: abertas.len(), resultados: vec![Value::Null; abertas.len()] });
        if abertas.is_empty() {
            self.tudo_pego(m, tarefa);
        }
        for (i, conta) in abertas.into_iter().enumerate() {
            self.pedir(m, tarefa, conta, Passo::PegarTudo(i));
        }
        self.escoar(m);
        Ok(tarefa)
    }

    fn tudo_pego(&mut self, m: &mut dyn MundoPasse, tarefa: u64) {
        self.ocupado = false;
        if let Some(Tarefa::Tudo { resultados, .. }) = self.tarefas.remove(&tarefa) {
            self.atualizar(m, tarefa, resultados.into());
        }
    }

    /// Pega em uma conta só (botão da lista de diárias).
    pub fn pegar_uma(&mut self, m: &mut dyn MundoPasse, id: usize) -> Result<u64, String> {
        let conta = m.abertas().into_iter().find(|c| c.id == id).ok_or("Conta fechada.")?;
        if self.ocupado() {
            return Err(OCUPADO.into());
        }
        self.ocupado = true;
        m.mudou();
        let tarefa = self.proximo();
        self.tarefas.insert(tarefa, Tarefa::Uma { resultado: Value::Null });
        self.pedir(m, tarefa, conta, Passo::PegarUma);
        self.escoar(m);
        Ok(tarefa)
    }

    /// Resposta de um script. Pedido desconhecido ou repetido é ignorado; `Err` = sem resposta.
    pub fn respondeu(&mut self, m: &mut dyn MundoPasse, pedido: u64, resposta: Result<Value, Falha>) {
        self.tratar(m, pedido, resposta.unwrap_or(Value::Null));
        self.escoar(m);
    }

    /// Mostra e guarda o que uma conta pegou.
    fn contar(&self, m: &mut dyn MundoPasse, id: usize, r: &Value) -> String {
        let texto = descrever(r);
        m.relatar(id, &texto);
        if campo(r, "status") == "ok" {
            m.historico(id, &format!("{texto}."));
        }
        texto
    }

    fn tratar(&mut self, m: &mut dyn MundoPasse, pedido: u64, r: Value) {
        let Some(Pedido { tarefa, conta, passo }) = self.pedidos.remove(&pedido) else { return };
        let id = conta.id;
        // A conta fechou ou trocou de página enquanto o script rodava: a resposta não é desta conta.
        // (O JS gravava o estado e o aviso no lugar da conta nova.)
        let mesma = m.abertas().contains(&conta);
        if let (Passo::Consulta | Passo::ConsultaSozinho | Passo::ConsultaUma, true) = (passo, mesma) {
            if let Some(estado @ ("pronto" | "nada" | "fora")) = r.as_str() {
                self.estados.insert(id, estado.to_string());
            }
        }
        match passo {
            Passo::Consulta => {
                if let Some(Tarefa::Atualizar { faltam, .. }) = self.tarefas.get_mut(&tarefa) {
                    *faltam -= 1;
                    if *faltam == 0 {
                        self.consultadas(m, tarefa);
                    }
                }
            }
            Passo::PegarSozinho if mesma => {
                if campo(&r, "status") == "ok" {
                    let texto = descrever(&r);
                    m.relatar(id, &texto);
                    m.historico(id, &format!("{texto} (sozinho)."));
                }
                self.pedir(m, tarefa, conta, Passo::ConsultaSozinho);
            }
            Passo::PegarSozinho | Passo::ConsultaSozinho => self.proxima_sozinha(m),
            Passo::PegarTudo(i) => {
                let r = if mesma { r } else { Value::Null };
                let texto = if mesma { self.contar(m, id, &r) } else { descrever(&r) };
                if let Some(Tarefa::Tudo { faltam, resultados }) = self.tarefas.get_mut(&tarefa) {
                    resultados[i] = relato(id, &r, &texto);
                    *faltam -= 1;
                    if *faltam == 0 {
                        self.tudo_pego(m, tarefa);
                    }
                }
            }
            Passo::PegarUma => {
                self.ocupado = false;
                let r = if mesma { r } else { Value::Null };
                let texto = if mesma { self.contar(m, id, &r) } else { descrever(&r) };
                if let Some(Tarefa::Uma { resultado }) = self.tarefas.get_mut(&tarefa) {
                    *resultado = relato(id, &r, &texto);
                }
                if mesma {
                    self.pedir(m, tarefa, conta, Passo::ConsultaUma);
                } else {
                    self.fechar_uma(m, tarefa);
                }
            }
            Passo::ConsultaUma => self.fechar_uma(m, tarefa),
        }
    }

    fn fechar_uma(&mut self, m: &mut dyn MundoPasse, tarefa: u64) {
        m.mudou();
        if let Some(Tarefa::Uma { resultado }) = self.tarefas.remove(&tarefa) {
            m.concluiu(tarefa, resultado);
        }
    }
}
