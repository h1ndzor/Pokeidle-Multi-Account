//! Escolha de vantagem por andar. A política é `escolha::decidir`; aqui fica
//! quando dá para confiar nela. Abster-se deixa o padrão do próprio jogo.

use crate::escolha;
use crate::intencao::Acao;
use crate::relogio::Ms;
use crate::retrato::{Controle, Local, Opcao, Painel, Recompensa, TipoAndar};
use crate::sessao::{toques, Ctx};
use crate::Motivo;
use serde_json::{json, Value};
use std::collections::BTreeSet;

const ATRASO: Ms = 2_000;
const FOLGA: i128 = 3_000;
const MARCAR_MAX: Ms = 3_000;

#[derive(Clone, Debug, PartialEq)]
struct Decisao {
    op: String,
    alvo: Option<u64>,
}

#[derive(Debug)]
struct Vez {
    andar: u32,
    ate: Ms,
    toques: (u64, Option<u64>),
    /// Painel visto pela primeira vez: (id, quando, espera sorteada).
    painel: Option<(u64, Ms, Ms)>,
    decisao: Option<Decisao>,
    marcada_em: Option<Ms>,
}

#[derive(Debug)]
struct Subida {
    id: u64,
    /// Quem estava em campo na entrada; sem ter visto a entrada, `None`.
    principal: Option<u64>,
    vez: Option<Vez>,
    tratadas: BTreeSet<u32>,
    /// AoE pedido e ainda não mostrado pelo jogo.
    aoe_pedido: BTreeSet<u64>,
}

#[derive(Debug, Default)]
pub(crate) struct EscolhaAndar {
    fora_visto: bool,
    subida: Option<Subida>,
    pub aviso: Motivo,
}

fn padrao(tipo: TipoAndar) -> &'static str {
    match tipo {
        TipoAndar::Chefe => "cura",
        TipoAndar::Comum => "dano",
    }
}

/// Uma só opção selecionada, e uma só que corresponda ao pedido.
fn opcoes<'a>(p: &'a Painel, d: &Decisao) -> Option<(&'a Opcao, &'a Opcao)> {
    let mut on = p.opcoes.iter().filter(|o| o.selecionada);
    let mut alvo = p.opcoes.iter().filter(|o| o.op == d.op && o.alvo == d.alvo);
    let par = (on.next()?, alvo.next()?);
    (on.next().is_none() && alvo.next().is_none()).then_some(par)
}

impl EscolhaAndar {
    pub fn zerar(&mut self) {
        *self = Self { aviso: self.aviso, ..Self::default() };
    }

    pub fn observar(&mut self, c: &Ctx) {
        match c.local() {
            None => {}
            Some((Local::Torre { subida, andar }, _)) => {
                if self.subida.as_ref().is_none_or(|s| s.id != *subida) {
                    let entrou = self.fora_visto && *andar == Some(1) && c.r.escolha.is_none();
                    self.subida = Some(Subida {
                        id: *subida,
                        principal: c.ativo().filter(|_| entrou),
                        vez: None,
                        tratadas: BTreeSet::new(),
                        aoe_pedido: BTreeSet::new(),
                    });
                }
                self.fora_visto = false;
                let Some(s) = &mut self.subida else { return };
                for m in c.equipe().into_iter().flatten().filter(|m| m.tem_aoe == Some(true)) {
                    s.aoe_pedido.remove(&m.id);
                }
                let pendente = c.escolha();
                if s.vez.as_ref().is_some_and(|v| pendente.is_none_or(|e| (e.andar, e.ate) != (v.andar, Some(v.ate)))) {
                    if let Some(v) = s.vez.take() {
                        s.tratadas.insert(v.andar);
                    }
                }
                if let (None, Some(e), Some(ate)) = (&s.vez, pendente, pendente.and_then(|e| e.ate)) {
                    if !s.tratadas.contains(&e.andar) {
                        s.vez = Some(Vez { andar: e.andar, ate, toques: toques(c.r), painel: None, decisao: None, marcada_em: None });
                    }
                }
            }
            Some(_) => {
                self.fora_visto = true;
                self.subida = None;
            }
        }
    }

    pub fn decidir(&mut self, c: &Ctx) -> Option<Acao> {
        if !c.r.preferencias.escolha {
            return None;
        }
        match self.tentar(c) {
            Ok(a) => a,
            Err(m) => {
                self.aviso = m;
                if let Some(s) = &mut self.subida {
                    if let Some(v) = s.vez.take() {
                        s.tratadas.insert(v.andar);
                    }
                }
                None
            }
        }
    }

    /// `Err` = abster-se neste andar; `Ok(None)` = esperar.
    fn tentar(&mut self, c: &Ctx) -> Result<Option<Acao>, Motivo> {
        let Some(s) = &mut self.subida else { return Ok(None) };
        let Some(v) = &mut s.vez else { return Ok(None) };
        let agora = c.agora();
        let principal = s.principal.ok_or("não vi a entrada no andar 1")?;
        if c.r.outra_automacao {
            return Err("outra automação está usando a conta");
        }
        let e = c.escolha().ok_or("a escolha sumiu")?;
        if !matches!(c.local(), Some((Local::Torre { andar: Some(a), .. }, _)) if *a == v.andar) {
            return Err("andar divergente");
        }
        let tipo = e.tipo;
        let d = c.r.relogio.ok_or("relógio sem calibração")?;
        let falta = i128::from(v.ate) - i128::from(agora) - i128::from(d.desvio);
        if falta - i128::from(d.erro) < FOLGA {
            return Err("prazo insuficiente");
        }
        let t = toques(c.r);
        if t.0 != v.toques.0 || (t.1.is_some() && v.toques.1.is_some() && t.1 != v.toques.1) {
            return Err("você mexeu na conta");
        }
        let Some(p) = c.pagina() else { return Ok(None) };
        let Some(painel) = p.painel.as_ref().filter(|_| p.recompensa == Some(Recompensa::Escolha)) else {
            return if v.painel.is_some() { Err("o painel sumiu") } else { Ok(None) };
        };
        v.toques.1 = v.toques.1.or(t.1);
        let (id, visto, espera) = *v.painel.get_or_insert((painel.id, agora, ATRASO + c.r.atraso_extra_ms.min(ATRASO)));
        if painel.id != id {
            return Err("painel trocado");
        }
        if painel.tocado {
            return Err("você mexeu no painel");
        }
        if painel.andar != Some(v.andar) || painel.tipo != Some(tipo) {
            return Err("andar ou tipo divergente");
        }
        // Arredonda para cima, como o contador do jogo.
        if painel.segundos.is_none_or(|x| (i128::from(x) - (falta + 999) / 1000).abs() > 2) {
            return Err("prazo divergente");
        }
        if agora - visto < espera {
            return Ok(None);
        }
        if painel.ok != Controle::Livre || p.modal != Some(crate::retrato::Modal::Nenhuma) {
            return Err("painel fora do topo");
        }

        let equipe = c.equipe().ok_or("equipe incompleta ou sem prova atual")?;
        if equipe.iter().any(|m| m.tem_aoe == Some(false) && s.aoe_pedido.contains(&m.id)) && v.marcada_em.is_none() {
            return Err("pedi AoE e o jogo não mostrou o selo");
        }
        let equipe: Vec<Value> = equipe
            .iter()
            .map(|m| {
                json!({ "id": m.id, "hp": m.hp, "hpMax": m.hp_max, "caido": m.hp == Some(0.0),
                        "temAoE": m.tem_aoe, "poder": m.poder, "nivel": m.nivel })
            })
            .collect();
        let tipo_andar = if tipo == TipoAndar::Chefe { "chefe" } else { "comum" };
        let saida = escolha::decidir(&json!({ "tipoAndar": tipo_andar, "equipe": equipe, "principalId": principal }));
        let decisao = Decisao {
            op: saida["opcao"].as_str().unwrap_or("padrao").to_owned(),
            alvo: saida.get("alvoId").and_then(Value::as_u64),
        };
        if decisao.op == "padrao" {
            return Err("a política preferiu o padrão");
        }
        if v.decisao.get_or_insert_with(|| decisao.clone()) != &decisao {
            return Err("a decisão mudou");
        }
        let (atual, alvo) = opcoes(painel, &decisao).ok_or("opção ambígua")?;
        let (op, id_alvo) = (decisao.op, decisao.alvo);
        if atual == alvo {
            return Ok(Some(Acao::ConfirmarEscolha { painel: id, andar: v.andar, op, alvo: id_alvo }));
        }
        if atual.op != padrao(tipo) || atual.alvo.is_some() {
            return Err("seleção inicial alterada");
        }
        if let Some(em) = v.marcada_em {
            return if agora - em > MARCAR_MAX { Err("a marcação não apareceu") } else { Ok(None) };
        }
        if alvo.botao != Controle::Livre {
            return Err("alvo ausente ou coberto");
        }
        Ok(Some(Acao::MarcarOpcao { painel: id, andar: v.andar, op, alvo: id_alvo }))
    }

    pub fn autorizada(&mut self, acao: &Acao, c: &Ctx) {
        let Some(s) = &mut self.subida else { return };
        match acao {
            Acao::MarcarOpcao { op, alvo, .. } => {
                if let Some(v) = &mut s.vez {
                    v.marcada_em = Some(c.agora());
                }
                if let (true, Some(id)) = (op == "aoe", alvo) {
                    s.aoe_pedido.insert(*id);
                }
            }
            Acao::ConfirmarEscolha { andar, .. } => {
                s.vez = None;
                s.tratadas.insert(*andar);
                self.aviso = "pedi a escolha deste andar";
            }
            _ => {}
        }
    }
}
