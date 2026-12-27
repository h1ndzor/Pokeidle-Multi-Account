//! Uma janela de live aberta, do lado de quem a executa. Quem decide é o modelo de `src/lives-view.js` já portado
//! ([`lives::lives_view::Janela`]); aqui ele recebe os fatos do navegador e devolve [`Passo`]s para o Windows.
//! Sem janela, sem rede e sem relógio próprio: `rust/app` conta o que aconteceu e que horas são.
use lives::lives_recompensas::{Acao, ScriptRecompensa};
use lives::lives_runner::Fechamento;
use lives::lives_view::{Comando, Janela, Leitura, Script};
use serde_json::Value;
use std::sync::{Mutex, MutexGuard};

/// Os mesmos textos de `src/lives-view.js` (há um teste que compara).
const ESTADO_DO_PLAYER: &str = "function playerStatus() {
  const video = document.querySelector('video');
  if (!video || video.error || video.ended) return 'desconhecido';
  if (video.paused) return 'pausado';
  if (video.readyState < 2) return 'desconhecido';
  return video.muted || video.volume === 0 ? 'mudo-no-player' : 'tocando';
}";
const QUALIDADE: &str = r#"function qualityPreference(enabled) {
  const twitch = location.hostname === 'www.twitch.tv';
  const key = twitch ? 'video-quality' : 'stream_quality';
  const value = twitch ? '{"default":"160p30"}' : '160';
  let changed = false;
  for (const storage of twitch ? [localStorage] : [localStorage, sessionStorage]) {
    if (enabled && storage.getItem(key) !== value) {
      storage.setItem(key, value);
      changed = true;
    } else if (!enabled && storage.getItem(key) === value) {
      storage.removeItem(key);
      changed = true;
    }
  }
  return changed;
}"#;

/// Saldo, baú e Daily. As funções que leem e clicam são as do app atual (há um teste que compara).
const RECOMPENSAS: &str = include_str!("recompensas.js");
/// Depois do clique, quanto esperar para olhar se o botão saiu: a primeira vez e, se ele ainda está lá, a segunda.
const CONFERIR_MS: [f64; 2] = [3_000.0, 7_000.0];

/// Como acabou a navegação atual da página principal.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Carga {
    /// Chegou uma resposta, com o código HTTP dela.
    Abriu { http: i32 },
    Falhou,
    /// Uma trava barrou no meio (redirecionamento para fora), ou a própria página desistiu.
    Cancelada,
}

/// O que o app precisa fazer, na ordem.
#[derive(Clone, Debug, PartialEq)]
pub enum Passo {
    Mostrar,
    Titulo(String),
    Navegar(String),
    Recarregar,
    /// Rodar num mundo separado do da página. A resposta volta por [`Aberta::respondeu`].
    Executar { op: u64, script: String },
    /// A live está pronta: página certa aberta e qualidade conferida.
    Pronta,
    /// Fim de uma leitura do player; None: a página não respondeu.
    Leu { pedido: u64, resposta: Option<String> },
    /// Fim de uma recompensa, com a resposta que o núcleo espera. Um clique só vira "clicked" depois de conferido; None: a
    /// página não respondeu, ou não dá para saber se o clique valeu.
    Premiou { pedido: u64, resposta: Option<Value> },
    Destruir,
    /// Depois disto nada mais acontece com esta janela.
    Fechou(Fechamento),
}

/// Uma recompensa em andamento, pelo número do pedido do núcleo.
struct Premio {
    pedido: u64,
    acao: Acao,
    etapa: Etapa,
}

#[derive(Clone, Copy, PartialEq)]
enum Etapa {
    /// `ate`: a hora (ms desde 1970) em que o script, se só então começar a rodar, desiste sem ler nem clicar.
    Pedida { op: u64, ate: f64 },
    /// Clicou. Olhar em `quando` se o botão saiu; `vez` conta as olhadas já feitas.
    Esperando { quando: f64, vez: usize },
    Conferindo { op: u64, vez: usize },
}

impl Premio {
    fn op(&self) -> Option<u64> {
        match self.etapa {
            Etapa::Pedida { op, .. } | Etapa::Conferindo { op, .. } => Some(op),
            Etapa::Esperando { .. } => None,
        }
    }
}

pub struct Aberta {
    janela: Janela,
    /// Carga pedida pelo app que ainda não terminou.
    carga: Option<u64>,
    /// Há uma página abrindo, pedida ou não.
    carregando: bool,
    /// Operações com prazo, e quando ele vence.
    prazos: Vec<(u64, f64)>,
    /// Scripts de estilo em andamento: seguem outro caminho no modelo, sem prazo.
    estilos: Vec<u64>,
    /// Leituras do player: a operação e o número do pedido do núcleo.
    leituras: Vec<(u64, u64)>,
    premios: Vec<Premio>,
    avisou_pronta: bool,
}

impl Aberta {
    /// O destino é conferido aqui: canal ou plataforma que não valem não viram janela.
    pub fn nova(alvo: &Value, quality160: bool, opcoes: Option<&Value>, agora: f64) -> Result<(Aberta, Vec<Passo>), String> {
        let (janela, comandos) = Janela::abrir(alvo, quality160, opcoes)?;
        let mut a = Aberta { janela, carga: None, carregando: false, prazos: Vec::new(), estilos: Vec::new(), leituras: Vec::new(), premios: Vec::new(), avisou_pronta: false };
        let passos = a.traduzir(comandos, agora);
        Ok((a, passos))
    }

    pub fn pronta(&self) -> bool {
        self.janela.is_ready()
    }

    fn guardado(&self, script: &str) -> String {
        format!("if (location.href !== {}) throw Error(); {script}", Value::from(self.janela.url()))
    }

    fn traduzir(&mut self, comandos: Vec<Comando>, agora: f64) -> Vec<Passo> {
        let mut passos = Vec::new();
        for c in comandos {
            passos.push(match c {
                Comando::Mostrar => Passo::Mostrar,
                Comando::Titulo(t) => Passo::Titulo(t),
                Comando::Carregar { op, prazo_ms } => {
                    self.carga = Some(op);
                    self.carregando = true;
                    self.prazos.extend(prazo_ms.map(|ms| (op, agora + f64::from(ms))));
                    Passo::Navegar(self.janela.url().into())
                }
                Comando::Executar { op, script, prazo_ms } => {
                    self.prazos.push((op, agora + f64::from(prazo_ms)));
                    let script = match script {
                        Script::Qualidade { ligada } => format!("({QUALIDADE})({ligada})"),
                        Script::Estado => format!("({ESTADO_DO_PLAYER})()"),
                        Script::Recompensa(s) | Script::Conferencia(s) => {
                            // Sem pedido conhecido não há o que rodar: a operação vence e a janela fecha.
                            let Some(p) = self.premios.iter().find(|p| p.op() == Some(op)) else { continue };
                            script_da_recompensa(s, p)
                        }
                    };
                    Passo::Executar { op, script: self.guardado(&script) }
                }
                // Folha construída: não passa pelo HTML da página, e fica guardada no mundo separado para sair depois.
                Comando::InserirCss { op, css } => {
                    self.estilos.push(op);
                    let script = format!(
                        "(() => {{ const f = new CSSStyleSheet(); f.replaceSync({}); document.adoptedStyleSheets = [...document.adoptedStyleSheets, f]; (globalThis.pokeFolhas ??= new Map()).set({op}, f); return true; }})()",
                        Value::from(css)
                    );
                    Passo::Executar { op, script: self.guardado(&script) }
                }
                Comando::RemoverCss { op, chave } => {
                    self.estilos.push(op);
                    let script = format!(
                        "(() => {{ const f = globalThis.pokeFolhas?.get({chave}); if (!f) throw Error(); document.adoptedStyleSheets = [...document.adoptedStyleSheets].filter(x => x !== f); globalThis.pokeFolhas.delete({chave}); return true; }})()"
                    );
                    Passo::Executar { op, script: self.guardado(&script) }
                }
                Comando::Recarregar => Passo::Recarregar,
                Comando::Destruir => Passo::Destruir,
                Comando::Fechou(f) => Passo::Fechou(f),
                Comando::Resposta { op, valor } => {
                    if let Some(i) = self.premios.iter().position(|p| p.op() == Some(op)) {
                        let Some(premiou) = self.premio_respondeu(i, valor.ok().flatten(), agora) else { continue };
                        passos.push(premiou);
                        continue;
                    }
                    let Some(i) = self.leituras.iter().position(|l| l.0 == op) else { continue };
                    let resposta = valor.ok().flatten().and_then(|v| v.as_str().map(String::from));
                    Passo::Leu { pedido: self.leituras.remove(i).1, resposta }
                }
            });
        }
        passos
    }

    /// A resposta da página a uma recompensa. None: falta conferir o clique.
    fn premio_respondeu(&mut self, i: usize, valor: Option<Value>, agora: f64) -> Option<Passo> {
        let aberta = self.janela.is_ready();
        let p = &mut self.premios[i];
        let texto = valor.as_ref().and_then(Value::as_str);
        let (vez, resposta) = match p.etapa {
            _ if !aberta => (CONFERIR_MS.len(), None), // Fechou com o pedido no meio.
            Etapa::Pedida { .. } if p.acao != Acao::MostrarPontos && texto == Some("clicked") => (0, None),
            Etapa::Conferindo { vez, .. } if texto != Some("confirmado") => (vez, None),
            Etapa::Conferindo { .. } => (CONFERIR_MS.len(), Some(Value::from("clicked"))),
            _ => (CONFERIR_MS.len(), valor),
        };
        if let Some(ms) = CONFERIR_MS.get(vez) {
            p.etapa = Etapa::Esperando { quando: agora + ms, vez: vez + 1 };
            return None;
        }
        Some(Passo::Premiou { pedido: self.premios.remove(i).pedido, resposta })
    }

    /// Ler o saldo, ou procurar o botão da recompensa e clicar nele. `ate`: ver [`Etapa::Pedida`].
    pub fn premiar(&mut self, pedido: u64, acao: Acao, follow: bool, ate: f64, agora: f64) -> Vec<Passo> {
        match self.janela.recompensa(acao.nome(), follow, self.carregando) {
            Ok((op, c)) => {
                self.premios.push(Premio { pedido, acao, etapa: Etapa::Pedida { op, ate } });
                self.traduzir(c, agora)
            }
            Err(_) => vec![Passo::Premiou { pedido, resposta: None }],
        }
    }

    /// Uma navegação da página principal começou, com a licença das travas.
    pub fn comecou(&mut self) {
        self.carregando = true;
    }

    /// O endereço da página mudou, com ou sem documento novo. Fora do que a janela pode mostrar, ela fecha.
    pub fn mudou(&mut self, endereco: &str, agora: f64) -> Vec<Passo> {
        self.janela.definir_url(endereco);
        let c = self.janela.navegou();
        self.traduzir(c, agora)
    }

    /// A navegação ATUAL terminou (a de uma já substituída não chega aqui).
    pub fn terminou(&mut self, carga: Carga, endereco: &str, agora: f64) -> Vec<Passo> {
        self.carregando = false;
        // Barrada no meio, a página de antes continua: só importa para quem esperava esta carga.
        let pedida = self.carga.take();
        self.prazos.retain(|(op, _)| Some(*op) != pedida);
        if carga == Carga::Cancelada && pedida.is_none() {
            return Vec::new();
        }
        let mut c = Vec::new();
        if carga != Carga::Cancelada {
            self.janela.definir_url(endereco);
            c.extend(self.janela.navegou());
        }
        // Uma página de erro não é a live. Na entrada, a pessoa está vendo a página e decide.
        let entrada = self.janela.opcoes_da_janela()["skipTaskbar"] == false;
        let certa = matches!(carga, Carga::Abriu { http } if entrada || http < 400);
        if certa {
            c.extend(self.janela.terminou_de_carregar());
        }
        match pedida {
            Some(op) => c.extend(self.janela.respondeu(op, if certa { Ok(None) } else { Err(()) })),
            None if !certa && !entrada => c.extend(self.janela.falhar()),
            None => {}
        }
        self.prosseguir(c, agora)
    }

    /// Resposta de um [`Passo::Executar`]: o texto que o navegador devolveu, ou None se não rodou.
    pub fn respondeu(&mut self, op: u64, resposta: Option<&str>, agora: f64) -> Vec<Passo> {
        self.prazos.retain(|(o, _)| *o != op);
        let valor = resposta.ok_or(()).and_then(ler_resposta);
        let c = match self.estilos.iter().position(|e| *e == op) {
            Some(i) => {
                self.estilos.remove(i);
                self.janela.estilo_respondeu(op, if valor == Ok(Some(Value::Bool(true))) { Ok(op) } else { Err(()) })
            }
            // Qualidade sem um sim ou não claro não é resposta.
            None if !self.e_pedido(op) && !matches!(valor, Ok(Some(Value::Bool(_)))) => self.janela.respondeu(op, Err(())),
            None => self.janela.respondeu(op, valor),
        };
        self.prosseguir(c, agora)
    }

    /// Leitura ou recompensa: a resposta não é a da qualidade.
    fn e_pedido(&self, op: u64) -> bool {
        self.leituras.iter().any(|l| l.0 == op) || self.premios.iter().any(|p| p.op() == Some(op))
    }

    /// Traduz e avisa se a live ficou pronta agora.
    fn prosseguir(&mut self, c: Vec<Comando>, agora: f64) -> Vec<Passo> {
        let mut passos = self.traduzir(c, agora);
        if self.janela.is_ready() && !std::mem::replace(&mut self.avisou_pronta, true) {
            passos.push(Passo::Pronta);
        }
        passos
    }

    /// Prazos vencidos: a página não respondeu, e a janela fecha. É também a hora de conferir os cliques.
    pub fn venceu(&mut self, agora: f64) -> Vec<Passo> {
        let vencidas: Vec<u64> = self.prazos.iter().filter(|(_, t)| agora >= *t).map(|(op, _)| *op).collect();
        self.prazos.retain(|(op, _)| !vencidas.contains(op));
        let c = vencidas.into_iter().flat_map(|op| self.janela.venceu(op)).collect();
        let mut passos = self.traduzir(c, agora);
        for i in (0..self.premios.len()).rev() {
            let Premio { pedido, acao, etapa: Etapa::Esperando { quando, vez } } = self.premios[i] else { continue };
            if agora < quando {
                continue;
            }
            match self.janela.conferir_recompensa(acao.nome(), self.carregando) {
                Ok((op, c)) => {
                    self.premios[i].etapa = Etapa::Conferindo { op, vez };
                    passos.extend(self.traduzir(c, agora));
                }
                // A página está abrindo de novo ou já fechou: não dá mais para saber.
                Err(_) => {
                    self.premios.remove(i);
                    passos.push(Passo::Premiou { pedido, resposta: None });
                }
            }
        }
        passos
    }

    pub fn opcoes(&mut self, config: &Value, agora: f64) -> Vec<Passo> {
        // Desligada no meio: nem conferir o clique ela confere mais. O núcleo já cancelou o pedido.
        self.premios.retain(|p| config[p.acao.nome()] == true);
        let c = self.janela.set_options(config);
        self.traduzir(c, agora)
    }

    pub fn ler(&mut self, pedido: u64, agora: f64) -> Vec<Passo> {
        match self.janela.ler() {
            Ok((Leitura::Desconhecido, _)) => vec![Passo::Leu { pedido, resposta: Some("desconhecido".into()) }],
            Ok((Leitura::Pedida(op), c)) => {
                self.leituras.push((op, pedido));
                self.traduzir(c, agora)
            }
            Err(_) => vec![Passo::Leu { pedido, resposta: None }],
        }
    }

    pub fn recarregar(&mut self, agora: f64) -> Vec<Passo> {
        let (_, c) = self.janela.recarregar(self.carregando);
        self.traduzir(c, agora)
    }

    /// O processo da página caiu.
    pub fn caiu(&mut self, agora: f64) -> Vec<Passo> {
        let c = self.janela.falhar();
        self.traduzir(c, agora)
    }

    /// O navegador avisou que a página parou de responder.
    pub fn sem_resposta(&mut self, agora: f64) -> Vec<Passo> {
        let c = self.janela.sem_resposta();
        self.traduzir(c, agora)
    }

    /// A janela sumiu sem o app pedir: a pessoa a fechou.
    pub fn fechou(&mut self, agora: f64) -> Vec<Passo> {
        let c = self.janela.fechou();
        self.traduzir(c, agora)
    }
}

fn script_da_recompensa(s: ScriptRecompensa, p: &Premio) -> String {
    let (nome, kick, follow) = match s {
        ScriptRecompensa::Saldo { kick } => ("saldo", kick, false),
        ScriptRecompensa::Bau { kick } => ("bau", kick, false),
        ScriptRecompensa::Daily { follow } => ("daily", true, follow),
    };
    let (antes, modo) = match p.etapa {
        Etapa::Pedida { ate, .. } => (format!("if (Date.now() > {ate}) throw Error(); "), nome.to_string()),
        _ => (String::new(), format!("conferir {nome}")),
    };
    format!("{antes}({})('{modo}', {kick}, {follow}, {})", RECOMPENSAS.trim_end(), p.pedido)
}

/// O valor do `Runtime.evaluate`. Script que deu erro, ou resposta que não se lê, é falha, e nunca "não mudou nada".
fn ler_resposta(json: &str) -> Result<Option<Value>, ()> {
    let r: Value = serde_json::from_str(json).map_err(drop)?;
    if r.get("exceptionDetails").is_some() || !r["result"].is_object() {
        return Err(());
    }
    Ok(r["result"].get("value").cloned())
}

/// Uma janela do Windows com a marca que o app pôs nela. O Windows reaproveita os números das janelas: sem a marca, um
/// número antigo poderia ser hoje a janela de outra pessoa.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Quadro {
    pub janela: isize,
    pub ficha: u64,
}

/// O que dá para fazer com um quadro. `existe` e `esconder` só dizem sim com a confirmação do Windows.
pub trait Quadros {
    fn existe(&self, q: Quadro) -> bool;
    fn destruir(&self, q: Quadro);
    fn esconder(&self, q: Quadro) -> bool;
}

/// Janelas de live mandadas fechar que o Windows ainda não confirmou.
#[derive(Default)]
pub struct Saindo(Mutex<Vec<Quadro>>);

impl Saindo {
    fn lista(&self) -> MutexGuard<'_, Vec<Quadro>> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn entrou(&self, q: Quadro) {
        let mut l = self.lista();
        if !l.contains(&q) {
            l.push(q);
        }
    }

    /// Tira da lista as que não existem mais. As outras somem da tela e recebem o pedido de novo. Devolve quantas sobraram.
    pub fn conferir(&self, w: &impl Quadros) -> usize {
        // A lista fica livre durante as chamadas ao Windows: travar o app precisa dela na hora.
        let antes = self.lista().clone();
        let mut foram = Vec::new();
        for q in antes {
            if w.existe(q) {
                w.esconder(q);
                w.destruir(q);
            }
            if !w.existe(q) {
                foram.push(q);
            }
        }
        let mut l = self.lista();
        l.retain(|q| !foram.contains(q));
        l.len()
    }

    pub fn quais(&self) -> Vec<Quadro> {
        self.lista().clone()
    }
}

/// Sair da Twitch e da Kick: primeiro todas as janelas somem do Windows, depois os dados são apagados. `faltam` conta as que
/// ainda existem. Só é sucesso se as duas partes forem confirmadas.
pub fn sair(mut faltam: impl FnMut() -> usize, mut esperar: impl FnMut() -> bool, limpar: impl FnOnce() -> Result<(), String>) -> Result<(), String> {
    while faltam() > 0 {
        if !esperar() {
            return Err("uma janela das Lives não fechou, e nada foi apagado".into());
        }
    }
    limpar()
}
