//! Porta de `src/history-command.js`. O diálogo pode atravessar um bloqueio ou uma mudança de
//! privacidade, por isso o comando tem duas fases: [`iniciar`] (antes do diálogo) e
//! [`concluir`] (depois), com as mesmas reconferências do original.
use crate::history::{self, Opcoes, Visao};
use crate::js::Js;
use crate::tempo::Dia;

const COMANDO_INVALIDO: &str = "Comando inválido";

#[derive(Clone, Copy, Debug, Default)]
pub struct OpcoesTela {
    pub privado: bool,
    pub contas: Option<f64>,
}

/// O que o processo principal entrega. A autorização é do guarda de comandos (outro módulo).
pub trait Ambiente {
    fn garantir_ativo(&mut self) -> Result<(), String>;
    /// `allowed('ui', comando, valor)`; `None` é `undefined`.
    fn permitido(&mut self, comando: &str, valor: Option<&Js>) -> bool;
    fn opcoes(&mut self) -> OpcoesTela;
    fn snapshot(&mut self) -> Result<Js, String>;
    fn hoje(&mut self) -> Option<Dia>;
    fn gravar(&mut self, caminho: &str, csv: &str) -> Result<(), String>;
}

/// O diálogo de salvar a ser aberto.
#[derive(Clone, Debug, PartialEq)]
pub struct Dialogo {
    pub titulo: &'static str,
    pub caminho_padrao: String,
    pub filtro_nome: &'static str,
    pub extensoes: [&'static str; 1],
}

#[derive(Clone, Debug, PartialEq)]
pub enum Passo {
    Visao(Visao),
    /// Abrir o diálogo e chamar [`concluir`] com `privado_antes`.
    Escolher { dialogo: Dialogo, privado_antes: bool },
}

/// Resposta do diálogo.
#[derive(Clone, Debug, Default)]
pub struct Escolha {
    pub cancelado: bool,
    pub caminho: Option<String>,
}

fn opcoes_de(tela: OpcoesTela, hoje: Option<Dia>) -> Opcoes {
    Opcoes { hoje, contas: tela.contas, privado: tela.privado }
}

pub fn iniciar(comando: &str, valor: Option<&Js>, ambiente: &mut dyn Ambiente) -> Result<Passo, String> {
    ambiente.garantir_ativo()?;
    if !ambiente.permitido(comando, valor) {
        return Err(COMANDO_INVALIDO.into());
    }
    let inicial = ambiente.opcoes();
    if comando == "history-read" {
        let entrada = ambiente.snapshot()?;
        return Ok(Passo::Visao(history::build(&entrada, opcoes_de(inicial, ambiente.hoje()))?));
    }
    if comando != "history-export" {
        return Err(COMANDO_INVALIDO.into());
    }
    let dialogo = Dialogo {
        titulo: "Exportar histórico",
        caminho_padrao: history::file_name(ambiente.hoje()),
        filtro_nome: "CSV",
        extensoes: ["csv"],
    };
    Ok(Passo::Escolher { dialogo, privado_antes: inicial.privado })
}

/// `Ok(false)` = cancelado; `Ok(true)` = gravado.
pub fn concluir(privado_antes: bool, escolha: &Escolha, ambiente: &mut dyn Ambiente) -> Result<bool, String> {
    ambiente.garantir_ativo()?;
    let caminho = escolha.caminho.as_deref().filter(|c| !c.is_empty() && !escolha.cancelado);
    let Some(caminho) = caminho else { return Ok(false) };
    let fim = caminho.len().checked_sub(4).and_then(|i| caminho.get(i..));
    if !fim.is_some_and(|f| f.eq_ignore_ascii_case(".csv")) {
        return Err("Extensão inválida".into());
    }
    let mut atual = ambiente.opcoes();
    atual.privado |= privado_antes;
    let entrada = ambiente.snapshot()?;
    let csv = history::csv(&entrada, opcoes_de(atual, ambiente.hoje()))?;
    ambiente.gravar(caminho, &csv)?;
    Ok(true)
}
