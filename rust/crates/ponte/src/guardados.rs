//! O que a leitura do jogo acumula no disco: o histórico por dia (`period-stats.json`) e os contadores de raros
//! (`rare-tracker.json`), nos formatos do app atual e na pasta desta versão. Arquivo ilegível fica intocado.
use crate::disco::Disco;
use dados::history_command::{self, Ambiente, Dialogo, Escolha, OpcoesTela, Passo};
use dados::js::Js;
use dados::period_summary::{ConfigResumo, ContextoResumo, Despachante, Disco as DiscoDoHistorico, Rodada, Store};
use dados::tempo::{Dia, Fuso};
use preferencias::gravacao::write_restricted;
use regras::command_guard;
use regras::rare_tracker::{Arquivo, Leitor};
use serde_json::Value;
use std::io::ErrorKind;
use std::path::Path;

/// Diferença do horário do computador para UTC, igual para todo o cálculo.
struct Deslocamento(i64);
impl Fuso for Deslocamento {
    fn deslocamento_ms(&self, _: i64) -> i64 {
        self.0
    }
}
fn fuso(minutos: i32) -> Deslocamento {
    Deslocamento(i64::from(minutos) * 60_000)
}

pub struct Guardados {
    historico: Store,
    raros: Leitor,
    arquivo_raros: String,
    /// Texto que ainda não chegou ao disco.
    raros_pendentes: Option<String>,
    falhou: bool,
}

impl Guardados {
    pub fn abrir(pasta: &Path) -> Guardados {
        let caminho = |nome: &str| pasta.join(nome).to_string_lossy().into_owned();
        let arquivo_raros = caminho("rare-tracker.json");
        let raros = match std::fs::metadata(&arquivo_raros) {
            Err(e) if e.kind() == ErrorKind::NotFound => Arquivo::Ausente,
            Err(_) => Arquivo::Conteudo { tamanho: 0, conteudo: None },
            Ok(m) => Arquivo::Conteudo { tamanho: m.len(), conteudo: if m.len() <= 1024 { std::fs::read_to_string(&arquivo_raros).ok() } else { None } },
        };
        Guardados { historico: Store::open(&caminho("period-stats.json"), &mut Disco), raros: Leitor::abrir(raros), arquivo_raros, raros_pendentes: None, falhou: false }
    }

    /// Captura ou abate visto nas mensagens do jogo.
    pub fn registrar(&mut self, conta: usize, tipo: i64, agora: f64, minutos: i32) {
        self.raros.record(conta as i64, tipo);
        // O histórico não separa lendário; dia fora da retenção (relógio atrasado) não conta.
        let _ = self.historico.record(conta as i64, tipo, agora as i64, &fuso(minutos));
    }

    /// Resposta de uma consulta. `fonte` muda quando a conta é aberta de novo; `visivel`, se a pessoa está vendo o jogo.
    pub fn amostra(&mut self, conta: usize, resposta: &str, visivel: bool, agora: f64, fonte: u64, minutos: i32) {
        let r = Js::parse(resposta).ok();
        let _ = self.historico.sample(conta as i64, r.as_ref(), visivel, agora as i64, fonte, &fuso(minutos));
    }

    /// Grava o que mudou. Falhando, tenta de novo na próxima vez.
    pub fn descarregar(&mut self, sorteio: &str) -> Result<(), String> {
        let historico = self.historico.flush(&mut Disco).map_err(|e| e.to_string());
        if let Some(novo) = self.raros.flush_json() {
            self.raros_pendentes = Some(novo);
        }
        let raros = self.gravar_raros(sorteio);
        historico.and(raros)
    }

    fn gravar_raros(&mut self, sorteio: &str) -> Result<(), String> {
        let Some(texto) = &self.raros_pendentes else { return Ok(()) };
        let temporario = format!("{}.{sorteio}.tmp", self.arquivo_raros);
        let r = write_restricted(&mut Disco, &self.arquivo_raros, &temporario, texto.as_bytes());
        self.falhou = r.is_err();
        if r.is_ok() {
            self.raros_pendentes = None;
        }
        r.map_err(|_| "contadores de raros não gravados".into())
    }

    /// Só com a confirmação da pessoa na tela.
    pub fn zerar_raros(&mut self, sorteio: &str) -> Result<(), String> {
        self.raros_pendentes = Some(self.raros.reset());
        self.gravar_raros(sorteio)
    }

    pub fn linhas(&self) -> Vec<String> {
        let mut l = self.raros.lines();
        if self.falhou {
            l.push("Falha ao salvar; nova tentativa automática.".into());
        }
        l
    }

    /// `history-read`. Com avisos privados, só os totais.
    pub fn ler_historico(&self, valor: Option<&Value>, privado: bool, contas: usize, agora: f64, minutos: i32) -> Result<Value, String> {
        let mut a = self.pedido(valor, privado, contas, agora, minutos);
        match history_command::iniciar("history-read", None, &mut a)? {
            Passo::Visao(v) => serde_json::from_str(&v.para_js().stringify()).map_err(|_| "Histórico ilegível.".into()),
            Passo::Escolher { .. } => Err("Comando inválido".into()),
        }
    }

    /// O próximo resumo do celular a enviar nesta rodada, já reservado no disco (`src/period-summary.js`). None: acabou.
    pub fn proximo_resumo(&mut self, d: &mut Despachante, rodada: &mut Rodada, prefs: &Prefs) -> Result<Option<String>, String> {
        d.proxima(rodada, &mut self.historico, &mut Disco, &mut Momento(prefs)).map_err(|e| e.to_string())
    }

    fn pedido<'a>(&'a self, valor: Option<&'a Value>, privado: bool, contas: usize, agora: f64, minutos: i32) -> Pedido<'a> {
        Pedido { guardados: self, valor, tela: OpcoesTela { privado, contas: Some(contas as f64) }, hoje: fuso(minutos).agora(agora as i64).dia }
    }

    /// `history-export`, antes da janela de salvar. O segundo valor volta em [`Guardados::exportar`].
    pub fn comecar_exportacao(&self, valor: Option<&Value>, privado: bool, contas: usize, agora: f64, minutos: i32) -> Result<(Dialogo, bool), String> {
        match history_command::iniciar("history-export", None, &mut self.pedido(valor, privado, contas, agora, minutos))? {
            Passo::Escolher { dialogo, privado_antes } => Ok((dialogo, privado_antes)),
            Passo::Visao(_) => Err("Comando inválido".into()),
        }
    }

    /// Depois da janela de salvar: `false` se a pessoa desistiu. Se o modo privado valia antes ou vale agora, saem só os totais.
    pub fn exportar(&self, privado_antes: bool, escolha: &Escolha, privado: bool, contas: usize, agora: f64, minutos: i32) -> Result<bool, String> {
        history_command::concluir(privado_antes, escolha, &mut self.pedido(None, privado, contas, agora, minutos))
    }
}

/// O que os resumos do celular olham nas preferências, agora.
pub struct Prefs<'a> {
    pub resumo: &'a Value,
    pub privado: bool,
    pub contas: usize,
    pub silencio: bool,
    pub canal_pronto: bool,
    pub agora: f64,
    pub minutos: i32,
}
struct Momento<'a>(&'a Prefs<'a>);
impl ContextoResumo for Momento<'_> {
    fn pausado(&mut self) -> bool {
        !self.0.canal_pronto
    }
    fn configuracao(&mut self) -> ConfigResumo {
        let p = self.0;
        ConfigResumo {
            agora: fuso(p.minutos).agora(p.agora as i64),
            resumo: Js::parse(&p.resumo.to_string()).unwrap_or_default(),
            privado: p.privado,
            contas: Some(p.contas as f64),
            silencio: p.silencio,
        }
    }
}

struct Pedido<'a> {
    guardados: &'a Guardados,
    valor: Option<&'a Value>,
    tela: OpcoesTela,
    hoje: Dia,
}
impl Ambiente for Pedido<'_> {
    fn garantir_ativo(&mut self) -> Result<(), String> {
        Ok(()) // O bloqueio por senha é da etapa 4.
    }
    fn permitido(&mut self, comando: &str, _: Option<&Js>) -> bool {
        command_guard::allowed("ui", &comando.into(), self.valor, false)
    }
    fn opcoes(&mut self) -> OpcoesTela {
        self.tela
    }
    fn snapshot(&mut self) -> Result<Js, String> {
        self.guardados.historico.snapshot().map(|h| h.para_js()).map_err(|e| e.to_string())
    }
    fn hoje(&mut self) -> Option<Dia> {
        Some(self.hoje)
    }
    /// O arquivo é o que a pessoa escolheu, e o Windows já perguntou se podia substituir. O erro sai sem o caminho.
    fn gravar(&mut self, caminho: &str, csv: &str) -> Result<(), String> {
        std::fs::write(caminho, csv).map_err(|e| crate::disco::codigo(&e))
    }
}

impl DiscoDoHistorico for Disco {
    fn tamanho(&mut self, c: &str) -> Result<u64, dados::period_summary::ErroDisco> {
        std::fs::metadata(c).map(|m| m.len()).map_err(erro)
    }
    fn ler(&mut self, c: &str) -> Result<Vec<u8>, dados::period_summary::ErroDisco> {
        std::fs::read(c).map_err(erro)
    }
    /// O nome do temporário é fixo: um que sobrou de uma queda de energia é apagado antes, para a permissão nascer certa.
    fn gravar_restrito(&mut self, c: &str, texto: &str) -> Result<(), dados::period_summary::ErroDisco> {
        crate::disco::novo_restrito(c, texto.as_bytes()).map_err(erro)
    }
    fn renomear(&mut self, de: &str, para: &str) -> Result<(), dados::period_summary::ErroDisco> {
        std::fs::rename(de, para).map_err(erro)
    }
}
fn erro(e: std::io::Error) -> dados::period_summary::ErroDisco {
    dados::period_summary::ErroDisco { nao_existe: e.kind() == ErrorKind::NotFound, mensagem: crate::disco::codigo(&e) }
}
