//! O modelo de `src/lives-view.js`: tudo que a janela decide, sem Electron.
//!
//! [`Janela`] recebe o que aconteceu (navegou, respondeu, venceu o prazo, fechou) e devolve, em
//! ordem, os [`Comando`]s que a casca deve executar. Cada chamada demorada tem um número (`op`).
//! `playerStatus` e `qualityPreference` são scripts da página e continuam em JavaScript.
use crate::lives_recompensas::{reward_script, ScriptRecompensa};
use crate::lives_runner::Fechamento;
use regras::lives_policy::{allowed_page, allowed_resource, watch_url};
use serde_json::{json, Value};

pub const PARTITION: &str = "persist:pokeidle-lives";
pub const PRAZO_CARGA_MS: u32 = 30_000;
pub const PRAZO_SCRIPT_MS: u32 = 10_000;

const DESTINO_INVALIDO: &str = "Destino inválido.";
const INDISPONIVEL: &str = "Live indisponível.";

/// Antes de rodar qualquer um deles, a página confere `location.href` com [`Janela::url`].
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Script {
    /// `qualityPreference(ligada)`: devolve `true` se mudou a preferência.
    Qualidade { ligada: bool },
    /// `playerStatus()`.
    Estado,
    /// Leitura do botão Seguir e da lista lateral (só lê o que a página já mostra; sem clique nem credencial).
    Seguir,
    Recompensa(ScriptRecompensa),
}

#[derive(Clone, Debug, PartialEq)]
pub enum Comando {
    Mostrar,
    Titulo(String),
    /// Sem prazo na janela de entrada.
    Carregar { op: u64, prazo_ms: Option<u32> },
    Executar { op: u64, script: Script, prazo_ms: u32 },
    InserirCss { op: u64, css: String },
    RemoverCss { op: u64, chave: u64 },
    Recarregar,
    Destruir,
    /// `onClosed(failed, { ready, stalled })`, uma única vez.
    Fechou(Fechamento),
    /// Fim de uma leitura ou recompensa: `Err` é promessa rejeitada, `Ok(None)` é `undefined`.
    Resposta { op: u64, valor: Result<Option<Value>, ()> },
}

/// O que `read()` devolve.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Leitura {
    /// Ainda carregando: `'desconhecido'`, sem consultar a página.
    Desconhecido,
    Pedida(u64),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Tipo {
    Carga,
    Qualidade,
    Recarga,
    Pedido,
    /// Sonda sem prazo de vida da janela: sem resposta, o canal fica "desconhecido" e a live continua.
    Sonda,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Estilo {
    Removendo,
    Inserindo,
    Limpando,
}

#[derive(Debug)]
pub struct Janela {
    alvo: Value,
    login: bool,
    url: String,
    url_atual: String,
    quality160: bool,
    save_data: bool,
    hide_chat: bool,
    css: Option<u64>,
    revisao: u64,
    fim: Fechamento,
    viva: bool,
    ops: u64,
    pendentes: Vec<(u64, Tipo)>,
    estilos: Vec<(u64, u64, Estilo)>,
}

/// `clearLives`: as três limpezas da sessão precisam dar certo.
pub fn clear_lives(resultados: &[bool]) -> Result<(), &'static str> {
    if resultados.iter().all(|r| *r) { Ok(()) } else { Err("Falha ao limpar Lives") }
}

/// `onBeforeRequest`: `true` cancela. `None` é um `webContentsId` sem janela aberta.
pub fn cancelar_requisicao(janela: Option<&Janela>, tipo: &str, url: &str) -> bool {
    let Some(j) = janela.filter(|j| j.viva) else { return true };
    if j.save_data && tipo == "image" {
        return true;
    }
    if tipo == "mainFrame" { !j.permitida(url) } else { !j.recurso(url) }
}

impl Janela {
    /// `open(target, quality160, onClosed, options)`: a janela nasce e já manda carregar.
    pub fn abrir(alvo: &Value, quality160: bool, opcoes: Option<&Value>) -> Result<(Janela, Vec<Comando>), String> {
        let login = !monitor::js::verdadeiro_opt(alvo.get("channel"));
        let url = if !login {
            watch_url(alvo)?
        } else if alvo["platform"] == "kick" {
            "https://kick.com/".into()
        } else {
            "https://www.twitch.tv/login".into()
        };
        let opcao = |k: &str| !login && opcoes.is_some_and(|o| o[k] == true);
        let mut j = Janela {
            alvo: alvo.clone(),
            login,
            url_atual: String::new(),
            quality160,
            save_data: opcao("saveData"),
            hide_chat: opcao("hideChat"),
            css: None,
            revisao: 0,
            fim: Fechamento::default(),
            viva: true,
            ops: 0,
            pendentes: Vec::new(),
            estilos: Vec::new(),
            url,
        };
        if !j.permitida(&j.url) {
            return Err(DESTINO_INVALIDO.into());
        }
        let mut saida = Vec::new();
        if login {
            saida.push(Comando::Mostrar);
        }
        j.carregar(Tipo::Carga, &mut saida);
        Ok((j, saida))
    }

    pub fn url(&self) -> &str {
        &self.url
    }

    pub fn is_ready(&self) -> bool {
        self.fim.ready && self.viva
    }

    /// Opções do `BrowserWindow`; a casca acrescenta o `parent` da janela de entrada.
    pub fn opcoes_da_janela(&self) -> Value {
        let mut web = json!({
            "partition": PARTITION, "sandbox": true, "nodeIntegration": false, "contextIsolation": true,
            "devTools": false, "navigateOnDragDrop": false, "backgroundThrottling": self.login,
        });
        if !self.login {
            web["autoplayPolicy"] = json!("no-user-gesture-required");
        }
        json!({
            "show": false, "skipTaskbar": !self.login, "title": self.titulo(&self.url),
            "autoHideMenuBar": true, "webPreferences": web,
        })
    }

    fn titulo(&self, url: &str) -> String {
        crate::endereco::ler(url).map(|e| e.hostname).unwrap_or_default()
    }

    fn permitida(&self, url: &str) -> bool {
        allowed_page(&self.alvo, &Value::from(url)).unwrap_or(false)
    }

    fn recurso(&self, url: &str) -> bool {
        allowed_resource(self.alvo["platform"].as_str().unwrap_or(""), &Value::from(url))
    }

    fn nova_op(&mut self) -> u64 {
        self.ops += 1;
        self.ops
    }

    fn carregar(&mut self, tipo: Tipo, saida: &mut Vec<Comando>) {
        let op = self.nova_op();
        self.pendentes.push((op, tipo));
        saida.push(Comando::Carregar { op, prazo_ms: (!self.login).then_some(PRAZO_CARGA_MS) });
    }

    /// `run`: revalida a página no processo principal; o script a revalida de novo.
    fn executar(&mut self, tipo: Tipo, script: Script, saida: &mut Vec<Comando>) -> Result<u64, &'static str> {
        if self.login || !self.viva || !self.permitida(&self.url_atual) {
            return Err(DESTINO_INVALIDO);
        }
        let op = self.nova_op();
        self.pendentes.push((op, tipo));
        saida.push(Comando::Executar { op, script, prazo_ms: PRAZO_SCRIPT_MS });
        Ok(op)
    }

    fn encerrar(&mut self, saida: &mut Vec<Comando>) {
        if !self.viva {
            return;
        }
        self.viva = false;
        saida.push(Comando::Fechou(self.fim));
        for (op, tipo) in std::mem::take(&mut self.pendentes) {
            if matches!(tipo, Tipo::Pedido | Tipo::Sonda) {
                saida.push(Comando::Resposta { op, valor: Err(()) });
            }
        }
    }

    /// `destroy()`, também usado quando a montagem da janela lança.
    pub fn destruir(&mut self) -> Vec<Comando> {
        let mut saida = Vec::new();
        if self.viva {
            saida.push(Comando::Destruir);
            self.encerrar(&mut saida);
        }
        saida
    }

    /// `fail`: `render-process-gone` e página fora do destino.
    pub fn falhar(&mut self) -> Vec<Comando> {
        self.fim.failed = true;
        self.destruir()
    }

    /// `stall`: `unresponsive` (só vale para lives) e prazo vencido.
    fn travar(&mut self) -> Vec<Comando> {
        if self.fim.failed || !self.viva {
            return Vec::new();
        }
        self.fim.stalled = true;
        self.falhar()
    }

    pub fn sem_resposta(&mut self) -> Vec<Comando> {
        if self.login { Vec::new() } else { self.travar() }
    }

    /// Evento `closed` que não veio de [`Comando::Destruir`] (a pessoa fechou a janela).
    pub fn fechou(&mut self) -> Vec<Comando> {
        let mut saida = Vec::new();
        self.encerrar(&mut saida);
        saida
    }

    /// O temporizador de uma `op` com prazo disparou. A sonda de seguir não derruba a live: só responde vazio.
    pub fn venceu(&mut self, op: u64) -> Vec<Comando> {
        let Some(i) = self.pendentes.iter().position(|p| p.0 == op) else { return Vec::new() };
        if self.pendentes[i].1 == Tipo::Sonda {
            self.pendentes.remove(i);
            return vec![Comando::Resposta { op, valor: Err(()) }];
        }
        self.travar()
    }

    /// Fim de [`Comando::Carregar`] ou [`Comando::Executar`]. Atrasada ou repetida, é ignorada.
    pub fn respondeu(&mut self, op: u64, valor: Result<Option<Value>, ()>) -> Vec<Comando> {
        let Some(i) = self.pendentes.iter().position(|p| p.0 == op) else { return Vec::new() };
        let (_, tipo) = self.pendentes.remove(i);
        let mut saida = Vec::new();
        match (tipo, valor) {
            (Tipo::Pedido | Tipo::Sonda, valor) => saida.push(Comando::Resposta { op, valor }),
            (_, Err(())) => return self.falhar(),
            (Tipo::Carga, Ok(_)) if self.login => {}
            (Tipo::Carga, Ok(_)) => {
                let script = Script::Qualidade { ligada: self.quality160 };
                if self.executar(Tipo::Qualidade, script, &mut saida).is_err() {
                    return self.falhar();
                }
            }
            // O player pode ter lido a preferência durante a carga: recarregar no máximo uma vez.
            (Tipo::Qualidade, Ok(Some(Value::Bool(true)))) => self.carregar(Tipo::Recarga, &mut saida),
            (Tipo::Qualidade | Tipo::Recarga, Ok(_)) => self.fim.ready = true,
        }
        saida
    }

    /// `mainFrame.url` mudou (sem conferir ainda).
    pub fn definir_url(&mut self, url: &str) {
        self.url_atual = url.into();
    }

    /// `did-navigate` e `did-navigate-in-page`.
    pub fn navegou(&mut self) -> Vec<Comando> {
        if !self.viva {
            Vec::new()
        } else if !self.permitida(&self.url_atual) {
            self.falhar()
        } else if self.login {
            vec![Comando::Titulo(self.titulo(&self.url_atual))]
        } else {
            Vec::new()
        }
    }

    /// `will-navigate`, `will-redirect` e `will-frame-navigate`: `true` impede.
    pub fn bloquear_navegacao(&self, url: &str, quadro_principal: Option<bool>) -> bool {
        if quadro_principal == Some(false) { !self.recurso(url) } else { !self.permitida(url) }
    }

    /// `did-finish-load`: a folha anterior pertencia ao outro documento.
    pub fn terminou_de_carregar(&mut self) -> Vec<Comando> {
        let mut saida = Vec::new();
        if !self.login {
            self.css = None;
            self.estilizar(&mut saida);
        }
        saida
    }

    pub fn set_options(&mut self, proximas: &Value) -> Vec<Comando> {
        let mut saida = Vec::new();
        if self.login {
            return saida;
        }
        self.save_data = proximas["saveData"] == true;
        // Comparação estrita do original: valor que não é booleano sempre refaz o estilo.
        if proximas["hideChat"] != self.hide_chat {
            self.hide_chat = proximas["hideChat"] == true;
            self.estilizar(&mut saida);
        }
        saida
    }

    fn estilizar(&mut self, saida: &mut Vec<Comando>) {
        self.revisao += 1;
        if !self.viva || !self.permitida(&self.url_atual) {
            return;
        }
        match self.css.take() {
            Some(chave) => self.remover_css(chave, Estilo::Removendo, self.revisao, saida),
            None => self.inserir_css(self.revisao, saida),
        }
    }

    fn remover_css(&mut self, chave: u64, etapa: Estilo, revisao: u64, saida: &mut Vec<Comando>) {
        let op = self.nova_op();
        self.estilos.push((op, revisao, etapa));
        saida.push(Comando::RemoverCss { op, chave });
    }

    fn inserir_css(&mut self, revisao: u64, saida: &mut Vec<Comando>) {
        if !self.hide_chat || revisao != self.revisao || !self.viva {
            return;
        }
        let seletores = if self.alvo["platform"] == "kick" {
            "#channel-chatroom, #chatroom, #chatroom-messages"
        } else {
            ".right-column, .stream-chat, [data-a-target=\"right-column-chat-bar\"]"
        };
        let op = self.nova_op();
        self.estilos.push((op, revisao, Estilo::Inserindo));
        saida.push(Comando::InserirCss { op, css: format!("{seletores} {{ display: none !important; }}") });
    }

    /// Fim de [`Comando::InserirCss`] (`Ok(chave)`) ou [`Comando::RemoverCss`] (chave ignorada).
    pub fn estilo_respondeu(&mut self, op: u64, resultado: Result<u64, ()>) -> Vec<Comando> {
        let mut saida = Vec::new();
        let Some(i) = self.estilos.iter().position(|e| e.0 == op) else { return saida };
        let (_, revisao, etapa) = self.estilos.remove(i);
        // Falha: a navegação invalidou a folha; tenta de novo no próximo documento.
        let Ok(chave) = resultado else { return saida };
        match etapa {
            Estilo::Removendo => self.inserir_css(revisao, &mut saida),
            Estilo::Inserindo if revisao == self.revisao => self.css = Some(chave),
            Estilo::Inserindo if self.viva => self.remover_css(chave, Estilo::Limpando, revisao, &mut saida),
            _ => {}
        }
        saida
    }

    /// `pid()`: o número do processo só vale com a live pronta.
    pub fn pid(&self, processo: f64) -> Option<f64> {
        (!self.login && self.is_ready()).then_some(processo)
    }

    /// `reload()`: `false` se não pôde.
    pub fn recarregar(&mut self, carregando: bool) -> (bool, Vec<Comando>) {
        let pode = !self.login && self.is_ready() && self.permitida(&self.url_atual) && !carregando;
        (pode, if pode { vec![Comando::Recarregar] } else { Vec::new() })
    }

    /// `reward(action, follow)`: devolve a `op` cuja [`Comando::Resposta`] traz o resultado.
    pub fn recompensa(&mut self, acao: &str, follow: bool, carregando: bool) -> Result<(u64, Vec<Comando>), &'static str> {
        if self.login || !self.is_ready() || carregando {
            return Err(INDISPONIVEL);
        }
        let script = reward_script(self.alvo["platform"].as_str().unwrap_or(""), acao, follow)?;
        let mut saida = Vec::new();
        let op = self.executar(Tipo::Pedido, Script::Recompensa(script), &mut saida)?;
        Ok((op, saida))
    }

    /// `read()`.
    pub fn ler(&mut self) -> Result<(Leitura, Vec<Comando>), &'static str> {
        if !self.fim.ready {
            return Ok((Leitura::Desconhecido, Vec::new()));
        }
        let mut saida = Vec::new();
        let op = self.executar(Tipo::Pedido, Script::Estado, &mut saida)?;
        Ok((Leitura::Pedida(op), saida))
    }

    /// Lê o botão Seguir e a lista lateral da página logada. Só leitura; sem resposta, nada muda.
    pub fn seguir(&mut self) -> Result<(u64, Vec<Comando>), &'static str> {
        if self.login || !self.fim.ready {
            return Err(INDISPONIVEL);
        }
        let mut saida = Vec::new();
        let op = self.executar(Tipo::Sonda, Script::Seguir, &mut saida)?;
        Ok((op, saida))
    }
}
