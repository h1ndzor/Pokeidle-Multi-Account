//! Retrato estrito do jogo num instante. Quem lê a página e as mensagens
//! monta; as máquinas só decidem com o que está aqui.
//!
//! `None` é sempre "não sei", nunca "não há": "não há janela" é
//! `Modal::Nenhuma`. Campo com tipo errado, chave desconhecida ou valor
//! impossível derruba o retrato inteiro, e retrato derrubado invalida tudo.

use crate::relogio::Ms;
use crate::Motivo;
use serde::Deserialize;

/// Andares que o jogo oferece como alvo.
pub const ALVOS: [u32; 7] = [10, 20, 30, 40, 50, 60, 100];
const MAIOR_SEGURO: u64 = 9_007_199_254_740_991;
/// Ano 2100. Os números de ordem partem da hora: hora absurda não entra.
const RELOGIO_MAX: Ms = 4_102_444_800_000;

/// Valor com a hora em que o JOGO o disse (não a hora em que foi relido).
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Lido<T> {
    pub valor: T,
    pub em: Ms,
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Retrato {
    pub agora: Ms,
    pub conta: u32,
    /// Gerações: mudam quando a view, o documento, a conexão ou a trava mudam.
    pub view: u64,
    pub documento: u64,
    pub conexao: u64,
    pub epoca: u64,
    pub bloqueado: bool,
    pub encerrando: bool,
    pub conectado: bool,
    /// Hora do `welcome` válido desta conexão.
    pub conectado_em: Ms,
    /// Última mensagem de ESTADO (pong e sonda não contam).
    pub ultimo_estado_em: Ms,
    pub jogador_conexao: Option<String>,
    pub jogador_pagina: Option<String>,
    pub ampliada: bool,
    pub outra_automacao: bool,
    /// Toques da pessoa vistos pelo aplicativo.
    pub toques: u64,
    pub preferencias: Preferencias,
    pub local: Option<Lido<Local>>,
    pub ativo: Option<Lido<u64>>,
    pub equipe: Option<Equipe>,
    pub escolha: Option<Lido<EscolhaPendente>>,
    pub relogio: Option<Desvio>,
    pub avaliacao: Option<Avaliacao>,
    pub pagina: Option<Pagina>,
    /// Sorteio de 0 a 2000 ms somado à espera da escolha por andar.
    pub atraso_extra_ms: u64,
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Preferencias {
    /// Aumenta a cada mudança, inclusive desligar e religar.
    pub revisao: u64,
    pub entrada: bool,
    /// Jogador que estava na conta quando a pessoa ligou a entrada automática.
    /// Ela gasta Boss Tokens, então não vale para mais ninguém.
    pub entrada_de: Option<String>,
    pub alvo: u32,
    pub hora: u8,
    pub troca: bool,
    pub escolha: bool,
    pub lembrete: bool,
    pub hora_lembrete: u8,
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", tag = "tipo", deny_unknown_fields)]
pub enum Local {
    Hunt { hunt: String },
    Centro,
    /// `subida` identifica a subida; `andar` ausente é andar ilegível.
    Torre { subida: u64, andar: Option<u32> },
    Outro,
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Equipe {
    /// Quantos o jogo diz que há; diferente da lista é equipe incompleta.
    pub tamanho: usize,
    pub membros: Vec<Membro>,
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Membro {
    pub id: u64,
    pub hp: Option<f64>,
    pub hp_max: Option<f64>,
    /// Quando o jogo disse o HP DESTE membro.
    pub hp_em: Ms,
    pub poder: Option<f64>,
    pub nivel: Option<f64>,
    pub tem_aoe: Option<bool>,
    /// Resumo de tudo o mais que entra na nota: espécie, tipos, TM e o que vale
    /// para a equipe toda (nível do treinador, rotação do dia, ampliação).
    pub perfil: String,
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EscolhaPendente {
    pub andar: u32,
    pub tipo: TipoAndar,
    /// Fim do prazo no relógio do servidor.
    pub ate: Option<Ms>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TipoAndar {
    Chefe,
    Comum,
}

/// Servidor = relógio local + `desvio`, com erro de até `erro` ms.
#[derive(Clone, Copy, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Desvio {
    pub desvio: i64,
    pub erro: u64,
}

/// Resposta da página ao pedido `AvaliarAndar` de mesmo número.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Avaliacao {
    pub pedido: u64,
    pub notas: Vec<Nota>,
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Nota {
    pub id: u64,
    pub nota: f64,
    pub usavel: bool,
}

/// Uma leitura da página, toda no mesmo instante.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Pagina {
    pub em: Ms,
    pub origem: String,
    pub rota: String,
    pub versao_jogo: Option<String>,
    /// Toques que a escuta deste documento viu.
    pub toques: u64,
    pub modal: Option<Modal>,
    pub janela: Option<JanelaTorre>,
    pub confirmacao: Option<Confirmacao>,
    pub recompensa: Option<Recompensa>,
    pub botoes: Botoes,
    /// Lista "Equipe" da tela.
    pub linhas: Option<Vec<Linha>>,
    pub painel: Option<Painel>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Modal {
    Nenhuma,
    Torre,
    Outra,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Recompensa {
    Nenhuma,
    Escolha,
    Outra,
}

/// Só `Livre` (único, visível, habilitado e no topo) aceita clique.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Controle {
    Livre,
    Ausente,
    Oculto,
    Coberto,
    Desabilitado,
    Repetido,
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Botoes {
    pub abrir_torre: Controle,
    pub fechar_modal: Controle,
    pub ir_centro: Controle,
    pub curar: Controle,
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct JanelaTorre {
    /// Identidade do miolo: abrir ou trocar a janela dá outro número.
    pub id: u64,
    /// Ordem `AbrirTorre` que fez esta janela surgir; `None` = não foi o app.
    pub aberta_por: Option<u64>,
    pub estado: Option<EstadoEntrada>,
    pub saldo: Option<u64>,
    pub andares: Vec<Andar>,
    pub entrar: Controle,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum EstadoEntrada {
    Livre,
    Usada,
    EmCurso,
    Fechada,
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Andar {
    pub alvo: u32,
    pub custo: Option<u64>,
    pub selecionado: bool,
    pub botao: Controle,
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", tag = "tipo", deny_unknown_fields)]
pub enum Confirmacao {
    Nenhuma,
    Aberta { caixa: Caixa },
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Caixa {
    pub id: u64,
    /// Ordem `ApertarEntrar` que fez esta caixa surgir.
    pub criada_por: Option<u64>,
    /// TODOS os textos da caixa, na ordem da tela, inclusive os dos botões.
    pub textos: Vec<String>,
    pub sim: Controle,
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Linha {
    pub id: u64,
    pub botao: Controle,
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Painel {
    pub id: u64,
    pub andar: Option<u32>,
    pub tipo: Option<TipoAndar>,
    pub segundos: Option<u64>,
    /// A pessoa já mexeu neste painel.
    pub tocado: bool,
    pub opcoes: Vec<Opcao>,
    pub ok: Controle,
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Opcao {
    pub op: String,
    pub alvo: Option<u64>,
    pub selecionada: bool,
    pub botao: Controle,
}

fn sem_repetir<T: Ord>(itens: impl Iterator<Item = T>) -> bool {
    let mut v: Vec<T> = itens.collect();
    let total = v.len();
    v.sort();
    v.dedup();
    v.len() == total
}

pub(crate) fn hunt_valida(h: &str) -> bool {
    (1..=64).contains(&h.len())
        && h.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'_')
}

/// Mesmo jogador com maiúscula ou espaço diferente é o mesmo jogador.
pub fn normalizar_jogador(nome: &str) -> Option<String> {
    let n = nome.trim().to_lowercase();
    ((1..=64).contains(&n.chars().count()) && !n.chars().any(char::is_control)).then_some(n)
}

impl Retrato {
    pub fn ler(texto: &str) -> Result<Self, String> {
        let r: Self = serde_json::from_str(texto).map_err(|e| e.to_string())?;
        r.validar().map_err(str::to_owned)?;
        Ok(r)
    }

    /// Valores impossíveis. `None` não é erro: é dúvida, e cada máquina trata.
    pub fn validar(&self) -> Result<(), Motivo> {
        let id = |x: u64| x > 0 && x <= MAIOR_SEGURO;
        let numero = |x: Option<f64>| x.is_none_or(|v| v.is_finite() && v >= 0.0);
        let p = &self.preferencias;
        if p.hora > 23 || p.hora_lembrete > 23 || !ALVOS.contains(&p.alvo) {
            return Err("preferências inválidas");
        }
        if self.agora > RELOGIO_MAX {
            return Err("relógio impossível");
        }
        let horas = [
            Some(self.conectado_em),
            Some(self.ultimo_estado_em),
            self.local.as_ref().map(|x| x.em),
            self.ativo.as_ref().map(|x| x.em),
            self.escolha.as_ref().map(|x| x.em),
            self.pagina.as_ref().map(|x| x.em),
        ];
        if horas.into_iter().flatten().any(|em| em > self.agora) {
            return Err("leitura com hora no futuro");
        }
        if let Some(Lido { valor: Local::Hunt { hunt }, .. }) = &self.local {
            if !hunt_valida(hunt) {
                return Err("hunt ilegível");
            }
        }
        if self.ativo.as_ref().is_some_and(|a| !id(a.valor)) {
            return Err("pokémon em campo ilegível");
        }
        if let Some(e) = &self.equipe {
            let ok = |m: &Membro| {
                id(m.id)
                    && m.hp_em <= self.agora
                    && numero(m.hp)
                    && numero(m.poder)
                    && numero(m.nivel)
                    && m.hp_max.is_none_or(|x| x.is_finite() && x > 0.0)
                    && m.hp.zip(m.hp_max).is_none_or(|(hp, max)| hp <= max)
            };
            if !e.membros.iter().all(ok) || !sem_repetir(e.membros.iter().map(|m| m.id)) {
                return Err("equipe impossível");
            }
        }
        Ok(())
    }
}
