//! O que já foi feito na Torre em cada dia, por jogador, em qualquer conta.
//! Puro: quem usa grava `para_json()` no disco e SÓ DEPOIS troca o `Registro`
//! em uso pelo novo. Assim a máquina só vê marca que está no disco.

use crate::intencao::Acao;
use crate::retrato::normalizar_jogador;
use crate::Motivo;
use serde_json::{json, Map, Value};
use std::collections::{BTreeMap, BTreeSet};

const DIAS_GUARDADOS: usize = 7;

#[derive(Clone, Debug, PartialEq)]
pub enum Marca {
    /// Só prova que o disco grava; para todo o resto, o dia continua livre.
    Ensaiada(String),
    /// Gravada antes do "Sim"; vale mesmo que a resposta se perca.
    Tentada(String),
    Feita,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Situacao<'a> {
    Livre,
    Tentada(&'a str),
    Feita,
    /// Registro ilegível, ou data antiga sem dono: não dá para saber.
    Desconhecida,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Registro {
    dias: BTreeMap<String, BTreeMap<String, Marca>>,
    sem_dono: BTreeSet<String>,
    ilegivel: bool,
}

fn dia_valido(d: &str) -> bool {
    d.len() == 10
        && d.bytes().enumerate().all(|(i, b)| if i == 4 || i == 7 { b == b'-' } else { b.is_ascii_digit() })
}

fn ler_marca(v: &Value) -> Option<Marca> {
    match v {
        Value::String(s) if s == "feita" => Some(Marca::Feita),
        Value::Object(m) if m.len() == 1 => {
            let (chave, id) = m.iter().next()?;
            let id = id.as_str().filter(|s| !s.is_empty())?.to_owned();
            match chave.as_str() {
                "tentada" => Some(Marca::Tentada(id)),
                "ensaiada" => Some(Marca::Ensaiada(id)),
                _ => None,
            }
        }
        _ => None,
    }
}

fn ler_dias(v: &Value) -> Option<BTreeMap<String, BTreeMap<String, Marca>>> {
    v.as_object()?
        .iter()
        .map(|(dia, jogadores)| {
            let mut lidos = BTreeMap::new();
            for (j, m) in jogadores.as_object()? {
                // Duas grafias do mesmo jogador: não dá para saber qual marca vale.
                if lidos.insert(normalizar_jogador(j)?, ler_marca(m)?).is_some() {
                    return None;
                }
            }
            dia_valido(dia).then(|| (dia.clone(), lidos))
        })
        .collect()
}

impl Registro {
    /// `salvo`: o que `para_json` gravou, ou `None` se nunca houve registro.
    /// `antigo`: `torreAuto.done` das versões 1.x (data por número de conta,
    /// sem o jogador). Qualquer coisa ilegível deixa o registro inteiro em
    /// dúvida: não dá para saber se já se tentou hoje.
    pub fn ler(salvo: Option<&Value>, antigo: Option<&Value>) -> Self {
        let duvida = Self { ilegivel: true, ..Self::default() };
        let Some(dias) = salvo.map_or(Some(BTreeMap::new()), ler_dias) else { return duvida };
        let mut sem_dono = BTreeSet::new();
        if let Some(antigo) = antigo {
            let Some(lista) = antigo.as_array() else { return duvida };
            for d in lista {
                match d {
                    Value::Null => {}
                    Value::String(s) if s.is_empty() => {}
                    Value::String(s) if dia_valido(s) => {
                        sem_dono.insert(s.clone());
                    }
                    _ => return duvida,
                }
            }
        }
        Self { dias, sem_dono, ilegivel: false }
    }

    /// `None` quando o que está no disco não foi entendido: não sobrescreva.
    pub fn para_json(&self) -> Option<Value> {
        if self.ilegivel {
            return None;
        }
        let dias = self.dias.iter().map(|(dia, js)| {
            let js: Map<_, _> = js
                .iter()
                .map(|(j, m)| {
                    let v = match m {
                        Marca::Feita => json!("feita"),
                        Marca::Tentada(id) => json!({ "tentada": id }),
                        Marca::Ensaiada(id) => json!({ "ensaiada": id }),
                    };
                    (j.clone(), v)
                })
                .collect();
            (dia.clone(), Value::Object(js))
        });
        Some(Value::Object(dias.collect()))
    }

    pub fn consultar(&self, jogador: &str, dia: &str) -> Situacao<'_> {
        if self.ilegivel {
            return Situacao::Desconhecida;
        }
        let Some(jogador) = normalizar_jogador(jogador) else { return Situacao::Desconhecida };
        match self.dias.get(dia).and_then(|js| js.get(&jogador)) {
            Some(Marca::Feita) => Situacao::Feita,
            Some(Marca::Tentada(id)) => Situacao::Tentada(id),
            Some(Marca::Ensaiada(_)) | None if self.sem_dono.contains(dia) => Situacao::Desconhecida,
            Some(Marca::Ensaiada(_)) | None => Situacao::Livre,
        }
    }

    pub(crate) fn ensaiou(&self, jogador: &str, dia: &str, tentativa: &str) -> bool {
        matches!(self.dias.get(dia).and_then(|js| js.get(jogador)), Some(Marca::Ensaiada(id)) if id == tentativa)
    }

    /// O registro com a marca pedida. Não toca no disco.
    pub fn com(&self, acao: &Acao) -> Result<Self, Motivo> {
        let (jogador, dia, marca) = match acao {
            Acao::GravarTentativa { jogador, dia, tentativa, refazer } => {
                match (self.consultar(jogador, dia), refazer) {
                    (Situacao::Livre, None) => {}
                    (Situacao::Tentada(atual), Some(vista)) if atual == vista => {}
                    (Situacao::Desconhecida, _) => return Err("registro da Torre em dúvida"),
                    _ => return Err("entrada já tentada hoje"),
                }
                (jogador, dia, Marca::Tentada(tentativa.clone()))
            }
            Acao::GravarEnsaio { jogador, dia, tentativa } => {
                if self.consultar(jogador, dia) != Situacao::Livre {
                    return Err("o dia não está livre");
                }
                (jogador, dia, Marca::Ensaiada(tentativa.clone()))
            }
            Acao::GravarFeita { jogador, dia } => (jogador, dia, Marca::Feita),
            _ => return Err("ação que não é de registro"),
        };
        if self.ilegivel {
            return Err("registro da Torre em dúvida");
        }
        if !dia_valido(dia) {
            return Err("dia inválido");
        }
        let jogador = normalizar_jogador(jogador).ok_or("jogador ilegível")?;
        let mut novo = self.clone();
        novo.dias.entry(dia.clone()).or_default().insert(jogador, marca);
        while novo.dias.len() > DIAS_GUARDADOS {
            // Datas futuras (relógio que esteve errado) não expulsam a de agora.
            let Some(velho) = novo.dias.keys().find(|d| *d != dia).cloned() else { break };
            novo.dias.remove(&velho);
        }
        Ok(novo)
    }
}
