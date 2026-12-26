//! Avisos no celular (`src/remote-alerts.js`): manda para o Discord, Telegram ou ntfy os avisos de
//! "Últimos avisos", um por vez, com intervalo.
//!
//! O JS é assíncrono (`fetch`, `setTimeout`). Aqui a fila é uma máquina de estados síncrona: a rede
//! e a espera ficam com quem integra. [`RemoteAlerts::despachar`] devolve o pedido a enviar; quem
//! integra envia (com prazo de [`TIMEOUT_MS`]) e devolve o resultado em [`RemoteAlerts::concluir`].
//! Preferências, consentimento, relógio, tela e confirmações entram pelo trait [`Ambiente`].
use std::collections::VecDeque;

use serde_json::Value;

use crate::js;
use crate::jsjson::{self, Js};
use crate::jsurl;

pub const CHANNELS: [&str; 4] = ["off", "discord", "telegram", "ntfy"];
pub const REMOTE_TYPES: [(&str, &str); 14] = [
    ("quedas", "Conta caída ou parada"),
    ("lenta", "Ritmo de abates caiu"),
    ("shiny", "Shiny e lendário"),
    ("p5", "P5"),
    ("drop", "Drops raros"),
    ("reminders", "Lembretes (voto, Passe, Torre)"),
    ("torre-dia", "Torre diária (entrou e terminou)"),
    ("sniper", "Compras do Rotom Sniper"),
    ("lives", "Live oficial começou"),
    ("liveEnded", "Live oficial terminou"),
    ("estoque", "Estoque de poções e revives"),
    ("objetivos", "Objetivos vencendo"),
    ("kick", "Vigia da Kick (live parada, pontos parados)"),
    ("estoqueResumo", "Resumo do estoque (a cada 6 h)"),
];
pub const DEFAULT_TYPES: [(&str, bool); 14] = [
    ("quedas", true),
    ("lenta", true),
    ("shiny", true),
    ("p5", true),
    ("drop", true),
    ("reminders", true),
    ("torre-dia", true),
    ("sniper", false),
    ("lives", false),
    ("liveEnded", false),
    ("estoque", false),
    ("kick", true),
    ("objetivos", true),
    ("estoqueResumo", false),
];
pub const MAX_QUEUE: usize = 20;
pub const GAP_MS: u64 = 1500;
pub const TIMEOUT_MS: u64 = 10_000;

/// `CHANNEL_NAMES[canal]`.
pub fn channel_name(channel: &str) -> Option<&'static str> {
    match channel {
        "discord" => Some("Discord"),
        "telegram" => Some("Telegram"),
        "ntfy" => Some("ntfy"),
        _ => None,
    }
}

fn word(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_'
}

fn discord(secret: &str) -> bool {
    let Some(rest) = secret.strip_prefix("https://") else { return false };
    let rest = rest.strip_prefix("ptb.").or_else(|| rest.strip_prefix("canary.")).unwrap_or(rest);
    let Some(rest) = rest.strip_prefix("discordapp.com").or_else(|| rest.strip_prefix("discord.com")) else { return false };
    let Some(rest) = rest.strip_prefix("/api/webhooks/") else { return false };
    let Some((id, token)) = rest.split_once('/') else { return false };
    !id.is_empty() && id.bytes().all(|b| b.is_ascii_digit()) && !token.is_empty() && token.bytes().all(|b| word(b) || b == b'-')
}

fn telegram(secret: &str) -> bool {
    let Some((id, token)) = secret.split_once(':') else { return false };
    id.len() >= 5 && id.bytes().all(|b| b.is_ascii_digit()) && token.len() >= 20 && token.bytes().all(|b| word(b) || b == b'-')
}

/// O tópico do ntfy já conferido: origem (como `URL.origin`) e caminho sem a barra.
fn ntfy(secret: &str) -> Option<(String, String)> {
    let lower = secret.get(..8)?;
    if !lower.eq_ignore_ascii_case("https://") {
        return None;
    }
    let rest = &secret[8..];
    let (authority, path) = rest.split_once('/')?;
    if path.is_empty() || path.len() > 64 || !path.bytes().all(|b| word(b) || b == b'-') {
        return None;
    }
    let (h, p) = match authority.split_once(':') {
        Some((h, p)) => (h, Some(p)),
        None => (authority, None),
    };
    let host = jsurl::host(h)?;
    let port = match p {
        None => None,
        Some(p) => jsurl::port(p)?,
    };
    // `new URL` troca o esquema para minúsculas; porta 0 existe na URL mas o JS recusa.
    if port == Some(0) {
        return None;
    }
    let origin = match port {
        None => format!("https://{host}"),
        Some(n) => format!("https://{host}:{n}"),
    };
    Some((origin, path.to_owned()))
}

/// `validSecret(canal, segredo)`.
pub fn valid_secret(channel: Option<&Value>, secret: Option<&Value>) -> bool {
    let Some(Value::String(secret)) = secret else { return false };
    match channel.and_then(Value::as_str) {
        Some("discord") => discord(secret),
        Some("telegram") => telegram(secret),
        Some("ntfy") => ntfy(secret).is_some(),
        _ => false,
    }
}

/// `validChat(chat)`.
pub fn valid_chat(chat: Option<&Value>) -> bool {
    let Some(Value::String(chat)) = chat else { return false };
    if let Some(name) = chat.strip_prefix('@') {
        return name.len() >= 4 && name.bytes().all(word);
    }
    let digits = chat.strip_prefix('-').unwrap_or(chat);
    digits.len() >= 3 && digits.bytes().all(|b| b.is_ascii_digit())
}

/// `ready(s)`: canal ligado, segredo válido e, no Telegram, chat válido.
pub fn ready(s: Option<&Value>) -> bool {
    if !js::truthy(s) {
        return false;
    }
    let channel = js::prop(s, "channel");
    if channel.and_then(Value::as_str) == Some("off") {
        return false;
    }
    valid_secret(channel, js::prop(s, "secret")) && (channel.and_then(Value::as_str) != Some("telegram") || valid_chat(js::prop(s, "chat")))
}

/// O pedido HTTP que o JS passaria ao `fetch`. O endereço leva o token do Discord e do Telegram.
#[derive(Clone, PartialEq, Eq)]
pub struct Pedido {
    pub url: String,
    pub method: &'static str,
    /// `Content-Type: application/json` nos envios; vazio na leitura do Telegram.
    pub json: bool,
    pub body: Option<String>,
}

/// Sem endereço e sem corpo: um `{:?}` esquecido num registro ou num teste não pode mostrar o token nem o chat.
impl std::fmt::Debug for Pedido {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        write!(f, "Pedido({}, oculto)", self.method)
    }
}

/// `buildRequest(s, título, corpo)`. Diferente do JS, só monta com preferências prontas
/// ([`ready`]); fora disso devolve `None` (o JS montaria qualquer coisa e quem chama já conferiu).
pub fn build_request(s: &Value, title: &str, body: &str) -> Option<Pedido> {
    if !ready(Some(s)) {
        return None;
    }
    let channel = s["channel"].as_str()?;
    let secret = s["secret"].as_str()?;
    let post = |url: String, body: String| Some(Pedido { url, method: "POST", json: true, body: Some(body) });
    match channel {
        "discord" => {
            let content = js::slice16(&format!("**{title}**\n{body}"), 1900);
            post(
                secret.to_owned(),
                format!("{{\"username\":\"PokeIdle Multi\",\"content\":{},\"allowed_mentions\":{{\"parse\":[]}}}}", js::stringify16(&content)),
            )
        }
        "telegram" => {
            let chat = s["chat"].as_str()?;
            let text = js::slice16(&format!("{title}\n{body}"), 1900);
            post(
                format!("https://api.telegram.org/bot{secret}/sendMessage"),
                format!("{{\"chat_id\":{},\"text\":{},\"disable_web_page_preview\":true}}", js::stringify(chat), js::stringify16(&text)),
            )
        }
        "ntfy" => {
            let (origin, topic) = ntfy(secret)?;
            post(
                format!("{origin}/"),
                format!(
                    "{{\"topic\":{},\"title\":{},\"message\":{}}}",
                    js::stringify(&topic),
                    js::stringify16(&js::slice16(title, 120)),
                    js::stringify16(&js::slice16(body, 1900))
                ),
            )
        }
        _ => None,
    }
}

/// O que vem de fora: o `settings`, `permitido`, `now`, `changed` e as funções `confirmar` do JS.
pub trait Ambiente {
    /// `settings()` com o segredo já aberto; `None` quando a leitura falha (no JS, lança).
    fn ajustes(&mut self) -> Option<Value>;
    /// `permitido({ type, account })`: `Ok(false)` só quando o JS devolveria `false` literal;
    /// `Err` quando lança.
    fn permitido(&mut self, _tipo: Option<&str>, _conta: Option<&Value>) -> Result<bool, ()> {
        Ok(true)
    }
    /// `now()`; `None` quando lança (o status fica com 0).
    fn agora(&mut self) -> Option<f64>;
    /// `changed()`: a tela atualiza. Falha aqui não muda nada.
    fn mudou(&mut self) {}
    /// O `confirmar(ok)` do aviso com essa ficha. Chamado no máximo uma vez por aviso.
    fn confirmar(&mut self, _ficha: u64, _ok: bool) {}
}

/// Um aviso de "Últimos avisos" (`forward({ type, title, text, confirmar, account })`).
#[derive(Clone, Debug, Default)]
pub struct Aviso {
    pub tipo: Option<String>,
    pub titulo: Option<String>,
    pub texto: Option<String>,
    pub conta: Option<Value>,
    /// Ficha que volta em [`Ambiente::confirmar`]; `None` é aviso sem `confirmar`.
    pub confirmar: Option<u64>,
}

/// O destino de quando o aviso entrou, sem segredo. Valor que o JS compararia por referência
/// (objeto, lista) nunca é igual: o Rust não envia na dúvida.
#[derive(Clone, Debug)]
enum Destino {
    Explicito(Value),
    Derivado(Value, Value),
    Nunca,
}

fn prim(v: Option<&Value>) -> Option<Value> {
    match v {
        None | Some(Value::Null) => Some(Value::String(String::new())),
        Some(v @ (Value::Bool(_) | Value::Number(_) | Value::String(_))) => Some(v.clone()),
        _ => None,
    }
}

fn same_prim(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(x), Value::Number(y)) => x.as_f64() == y.as_f64(),
        _ => a == b,
    }
}

impl PartialEq for Destino {
    fn eq(&self, other: &Destino) -> bool {
        match (self, other) {
            (Destino::Explicito(a), Destino::Explicito(b)) => same_prim(a, b),
            (Destino::Derivado(a, b), Destino::Derivado(c, d)) => same_prim(a, c) && same_prim(b, d),
            _ => false,
        }
    }
}

/// `s.destination ?? ((s.channel ?? '') + '|' + (s.chat ?? ''))`, sem juntar em texto: o Rust
/// distingue o que a concatenação do JS confundiria (só pode recusar a mais, nunca a menos).
fn destino_de(s: &Value) -> Destino {
    match js::prop(Some(s), "destination") {
        Some(Value::Null) | None => match (prim(js::prop(Some(s), "channel")), prim(js::prop(Some(s), "chat"))) {
            (Some(a), Some(b)) => Destino::Derivado(a, b),
            _ => Destino::Nunca,
        },
        Some(d @ (Value::Bool(_) | Value::Number(_) | Value::String(_))) => Destino::Explicito(d.clone()),
        Some(_) => Destino::Nunca,
    }
}

#[derive(Clone, Debug)]
struct Item {
    title: String,
    body: String,
    tipo: Option<String>,
    conta: Option<Value>,
    destino: Destino,
    confirmar: Option<u64>,
}

/// `status()`.
#[derive(Clone, Debug, PartialEq)]
pub struct Status {
    pub at: f64,
    /// `None` antes do primeiro envio (`ok: null`).
    pub ok: Option<bool>,
    pub text: String,
}

/// Resultado de um envio (`{ ok, text }`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Resultado {
    pub ok: bool,
    pub text: String,
}

impl Resultado {
    fn falha(text: &str) -> Resultado {
        Resultado { ok: false, text: text.into() }
    }
}

/// O que a rede respondeu a um pedido.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Resposta {
    /// Chegou resposta HTTP (`response.ok` é 200 a 299).
    Http(u16),
    /// Cancelado por [`RemoteAlerts::pausar`] ou pelo prazo de [`TIMEOUT_MS`] (`AbortError`).
    Abortado,
    /// Qualquer outra falha do `fetch`.
    SemConexao,
}

/// Um pedido para quem integra enviar. A ficha volta em [`RemoteAlerts::concluir`].
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Despacho {
    pub ficha: u64,
    pub pedido: Pedido,
}

/// O próximo passo da fila.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Passo {
    /// Enviar este pedido e chamar [`RemoteAlerts::concluir`] com a resposta.
    Enviar(Despacho),
    /// Esperar esse tempo e chamar [`RemoteAlerts::fim_do_intervalo`].
    Esperar(u64),
    /// Fila vazia: nada a fazer.
    Parado,
    /// Já há envio ou intervalo em andamento; o andamento segue sozinho.
    Ocupado,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Fase {
    Livre,
    EmVoo(u64),
    Intervalo,
}

#[derive(Clone, Debug)]
enum Origem {
    Fila(Option<u64>),
    Direto,
    Descoberta,
}

#[derive(Clone, Debug)]
struct EmCurso {
    ficha: u64,
    canal: &'static str,
    origem: Origem,
}

/// Um chat achado no Telegram (`discoverChat`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Chat {
    pub id: String,
    pub name: String,
}

/// Resposta da leitura de mensagens do bot.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum RespostaLeitura {
    Http { status: u16, corpo: Vec<u8> },
    Abortado,
    SemConexao,
}

pub const ERRO_SALVAR: &str = "Cole o token do bot e clique em Salvar primeiro.";
/// No JS a mensagem é a do `SyntaxError` do `JSON.parse`.
pub const ERRO_ILEGIVEL: &str = "O Telegram mandou uma resposta ilegível.";

/// `createRemoteAlerts(...)`.
#[derive(Debug)]
pub struct RemoteAlerts {
    fila: VecDeque<Item>,
    fase: Fase,
    em_voo: Vec<EmCurso>,
    status: Status,
    proxima_ficha: u64,
}

impl Default for RemoteAlerts {
    fn default() -> Self {
        Self::new()
    }
}

impl RemoteAlerts {
    pub fn new() -> RemoteAlerts {
        RemoteAlerts {
            fila: VecDeque::new(),
            fase: Fase::Livre,
            em_voo: Vec::new(),
            status: Status { at: 0.0, ok: None, text: String::new() },
            proxima_ficha: 0,
        }
    }

    /// `configured()`.
    pub fn configured(&self, amb: &mut dyn Ambiente) -> bool {
        ready(amb.ajustes().as_ref())
    }

    /// `status()`.
    pub fn status(&self) -> Status {
        self.status.clone()
    }

    /// Avisos esperando na fila (sem contar o que está em envio).
    pub fn na_fila(&self) -> usize {
        self.fila.len()
    }

    fn record(&mut self, amb: &mut dyn Ambiente, r: &Resultado) {
        let at = amb.agora().unwrap_or(0.0);
        self.status = Status { at, ok: Some(r.ok), text: r.text.clone() };
        amb.mudou();
    }

    fn ficha(&mut self) -> u64 {
        self.proxima_ficha += 1;
        self.proxima_ficha
    }

    /// A parte síncrona do `deliver` do JS: lê as preferências e monta o pedido.
    fn preparar(&mut self, amb: &mut dyn Ambiente, title: &str, body: &str, origem: Origem) -> Result<Despacho, Resultado> {
        let Some(s) = amb.ajustes() else { return Err(Resultado::falha("canal não configurado")) };
        if !ready(Some(&s)) {
            return Err(Resultado::falha("canal não configurado"));
        }
        let Some(pedido) = build_request(&s, title, body) else { return Err(Resultado::falha("endereço dos avisos inválido")) };
        let canal = channel_name(s["channel"].as_str().unwrap_or_default()).unwrap_or_default();
        let ficha = self.ficha();
        self.em_voo.push(EmCurso { ficha, canal, origem });
        Ok(Despacho { ficha, pedido })
    }

    /// `podeEnviar(item)`: canal pronto, tipo ligado, mesmo destino e conta ainda permitida.
    fn pode_enviar(amb: &mut dyn Ambiente, item: &Item) -> bool {
        let Some(s) = amb.ajustes() else { return false };
        if !ready(Some(&s)) {
            return false;
        }
        if let Some(t) = &item.tipo {
            if !js::is_true(js::prop(js::prop(Some(&s), "types"), t)) {
                return false;
            }
        }
        if item.destino != destino_de(&s) {
            return false;
        }
        !matches!(amb.permitido(item.tipo.as_deref(), item.conta.as_ref()), Ok(false) | Err(()))
    }

    /// Uma volta do `pump()` do JS, a partir da fila.
    fn bombear(&mut self, amb: &mut dyn Ambiente) -> Passo {
        while let Some(item) = self.fila.pop_front() {
            if !Self::pode_enviar(amb, &item) {
                if let Some(f) = item.confirmar {
                    amb.confirmar(f, false);
                }
                continue;
            }
            match self.preparar(amb, &item.title, &item.body, Origem::Fila(item.confirmar)) {
                Ok(d) => {
                    self.fase = Fase::EmVoo(d.ficha);
                    return Passo::Enviar(d);
                }
                Err(r) => {
                    self.record(amb, &r);
                    if let Some(f) = item.confirmar {
                        amb.confirmar(f, false);
                    }
                    if !self.fila.is_empty() {
                        self.fase = Fase::Intervalo;
                        return Passo::Esperar(GAP_MS);
                    }
                }
            }
        }
        self.fase = Fase::Livre;
        Passo::Parado
    }

    /// `forward(aviso)`: devolve se entrou na fila. Depois, chame [`RemoteAlerts::despachar`]
    /// (no JS o `pump()` roda dentro do `forward`).
    pub fn encaminhar(&mut self, amb: &mut dyn Ambiente, aviso: Aviso) -> bool {
        let s = amb.ajustes().filter(|s| !s.is_null());
        let destino = s.as_ref().map(destino_de).unwrap_or(Destino::Nunca);
        let consentido = !matches!(amb.permitido(aviso.tipo.as_deref(), aviso.conta.as_ref()), Ok(false) | Err(()));
        let tipo_ligado = js::is_true(js::prop(js::prop(s.as_ref(), "types"), aviso.tipo.as_deref().unwrap_or("undefined")));
        let texto = aviso.texto.filter(|t| !t.is_empty());
        let (true, true, true, Some(body)) = (ready(s.as_ref()), tipo_ligado, consentido, texto) else {
            if let Some(f) = aviso.confirmar {
                amb.confirmar(f, false);
            }
            return false;
        };
        if self.fila.len() >= MAX_QUEUE {
            if let Some(f) = self.fila.pop_front().and_then(|velho| velho.confirmar) {
                amb.confirmar(f, false);
            }
        }
        let title = aviso.titulo.filter(|t| !t.is_empty()).unwrap_or_else(|| "PokeIdle Multi".into());
        self.fila.push_back(Item { title, body, tipo: aviso.tipo, conta: aviso.conta, destino, confirmar: aviso.confirmar });
        true
    }

    /// O `pump()`: com a fila parada, tira o próximo aviso que ainda pode sair.
    pub fn despachar(&mut self, amb: &mut dyn Ambiente) -> Passo {
        match self.fase {
            Fase::Livre => self.bombear(amb),
            _ => Passo::Ocupado,
        }
    }

    /// Acabou a espera de [`GAP_MS`] (ou ela falhou): segue a fila.
    pub fn fim_do_intervalo(&mut self, amb: &mut dyn Ambiente) -> Passo {
        match self.fase {
            Fase::Intervalo => self.bombear(amb),
            _ => Passo::Ocupado,
        }
    }

    fn resultado(canal: &str, r: &Resposta) -> Resultado {
        match r {
            Resposta::Http(status) if (200..300).contains(status) => Resultado { ok: true, text: "enviado".into() },
            Resposta::Http(status) => Resultado::falha(&format!("o {canal} recusou ({status})")),
            Resposta::Abortado => Resultado::falha("sem resposta em 10 s"),
            Resposta::SemConexao => Resultado::falha("sem conexão"),
        }
    }

    /// A rede respondeu ao pedido dessa ficha. Devolve o resultado e o próximo passo da fila
    /// (`Passo::Ocupado` quando o pedido não era da fila). Ficha desconhecida: `None`.
    pub fn concluir(&mut self, amb: &mut dyn Ambiente, ficha: u64, resposta: Resposta) -> Option<(Resultado, Passo)> {
        let pos = self.em_voo.iter().position(|e| e.ficha == ficha && !matches!(e.origem, Origem::Descoberta))?;
        let em = self.em_voo.remove(pos);
        let r = Self::resultado(em.canal, &resposta);
        self.record(amb, &r);
        let Origem::Fila(confirmar) = em.origem else { return Some((r, Passo::Ocupado)) };
        if let Some(f) = confirmar {
            amb.confirmar(f, r.ok);
        }
        if self.fase != Fase::EmVoo(ficha) {
            return Some((r, Passo::Ocupado));
        }
        let passo = if self.fila.is_empty() {
            self.fase = Fase::Livre;
            Passo::Parado
        } else {
            self.fase = Fase::Intervalo;
            Passo::Esperar(GAP_MS)
        };
        Some((r, passo))
    }

    fn direto(&mut self, amb: &mut dyn Ambiente, title: &str, body: &str) -> Result<Despacho, Resultado> {
        let d = self.preparar(amb, title, body, Origem::Direto);
        if let Err(r) = &d {
            self.record(amb, r);
        }
        d
    }

    /// `summary(corpo)`: envio fora da fila. `Err` já foi gravado no status.
    pub fn resumo(&mut self, amb: &mut dyn Ambiente, body: &str) -> Result<Despacho, Resultado> {
        self.direto(amb, "Resumo no celular", body)
    }

    /// `test()`: envio fora da fila. `Err` já foi gravado no status.
    pub fn teste(&mut self, amb: &mut dyn Ambiente) -> Result<Despacho, Resultado> {
        self.direto(amb, "PokeIdle Multi", "✅ Teste: os avisos do app vão chegar aqui.")
    }

    /// `pause()`: esvazia a fila (cada aviso confirma `false`) e devolve as fichas em envio, que
    /// quem integra deve cancelar e concluir com o que a rede disser (no JS, `AbortError`).
    pub fn pausar(&mut self, amb: &mut dyn Ambiente) -> Vec<u64> {
        let fichas = self.em_voo.iter().map(|e| e.ficha).collect();
        for item in std::mem::take(&mut self.fila) {
            if let Some(f) = item.confirmar {
                amb.confirmar(f, false);
            }
        }
        fichas
    }

    /// `discardRevoked()`: tira da fila os avisos de tipo desligado ou conta sem permissão.
    pub fn descartar_revogados(&mut self, amb: &mut dyn Ambiente) {
        let s = amb.ajustes();
        let mut ficam = VecDeque::new();
        let mut saem = Vec::new();
        for item in std::mem::take(&mut self.fila) {
            let revogado = if !js::truthy(s.as_ref()) {
                true
            } else if item.tipo.as_ref().is_some_and(|t| !js::is_true(js::prop(js::prop(s.as_ref(), "types"), t))) {
                true
            } else {
                matches!(amb.permitido(item.tipo.as_deref(), item.conta.as_ref()), Ok(false) | Err(()))
            };
            if revogado {
                saem.push(item);
            } else {
                ficam.push_back(item);
            }
        }
        self.fila = ficam;
        for item in saem {
            if let Some(f) = item.confirmar {
                amb.confirmar(f, false);
            }
        }
    }

    /// Primeira metade do `discoverChat()`: o pedido de leitura das mensagens do bot.
    pub fn descobrir_chat(&mut self, amb: &mut dyn Ambiente) -> Result<Despacho, String> {
        let s = amb.ajustes().ok_or(ERRO_SALVAR)?;
        if js::prop(Some(&s), "channel").and_then(Value::as_str) != Some("telegram")
            || !valid_secret(Some(&Value::from("telegram")), js::prop(Some(&s), "secret"))
        {
            return Err(ERRO_SALVAR.into());
        }
        let secret = s["secret"].as_str().unwrap_or_default();
        let ficha = self.ficha();
        self.em_voo.push(EmCurso { ficha, canal: "Telegram", origem: Origem::Descoberta });
        let url = format!("https://api.telegram.org/bot{secret}/getUpdates?limit=100&timeout=0");
        Ok(Despacho { ficha, pedido: Pedido { url, method: "GET", json: false, body: None } })
    }

    /// Segunda metade do `discoverChat()`: o último chat entre as mensagens recebidas.
    pub fn chat_descoberto(&mut self, ficha: u64, resposta: RespostaLeitura) -> Result<Chat, String> {
        let pos = self
            .em_voo
            .iter()
            .position(|e| e.ficha == ficha && matches!(e.origem, Origem::Descoberta))
            .ok_or_else(|| "Leitura do Telegram desconhecida.".to_owned())?;
        self.em_voo.remove(pos);
        let corpo = match resposta {
            RespostaLeitura::Abortado => return Err("O Telegram não respondeu em 10 s.".into()),
            RespostaLeitura::SemConexao => return Err("Sem conexão com o Telegram.".into()),
            RespostaLeitura::Http { status, .. } if !(200..300).contains(&status) => {
                return Err(if status == 401 || status == 404 {
                    "O Telegram recusou o token: confira e salve de novo.".into()
                } else {
                    format!("O Telegram recusou ({status}).")
                })
            }
            RespostaLeitura::Http { corpo, .. } => corpo,
        };
        // `response.json()`: UTF-8 com substituição e sem BOM, depois `JSON.parse`.
        let texto = String::from_utf8_lossy(&corpo);
        let texto = texto.strip_prefix('\u{feff}').unwrap_or(&texto);
        let data = jsjson::parse(texto).ok_or(ERRO_ILEGIVEL)?;
        chat_de(&data)
    }
}

fn nullish(v: Option<&Js>) -> bool {
    matches!(v, None | Some(Js::Null))
}

/// A extração do `discoverChat` sobre o JSON já lido.
pub fn chat_de(data: &Js) -> Result<Chat, String> {
    let updates: &[Js] = match data.get("result") {
        Some(Js::Arr(items)) => items,
        _ => &[],
    };
    let mut last = None;
    for u in updates {
        let mut found = None;
        for key in ["message", "edited_message", "channel_post", "my_chat_member"] {
            let v = u.get(key);
            if !nullish(v) {
                found = v;
                break;
            }
        }
        let Some(c) = found.and_then(|m| m.get("chat")) else { continue };
        if c.truthy() && matches!(c.get("id"), Some(Js::Num(_) | Js::Str(_))) {
            last = Some(c);
        }
    }
    let Some(chat) = last else {
        return Err("Nenhuma mensagem nova para o bot: mande um \"oi\" para ele no Telegram e clique de novo.".into());
    };
    let id = js::lossy16(&chat.get("id").expect("conferido").to_js_string());
    let pick = |v: Option<&Js>| v.filter(|v| v.truthy()).map(Js::to_js_string);
    let name = pick(chat.get("title"))
        .or_else(|| {
            let parts: Vec<Vec<u16>> = ["first_name", "last_name"].iter().filter_map(|k| pick(chat.get(k))).collect();
            let joined = parts.join(&(b' ' as u16));
            (!joined.is_empty()).then_some(joined)
        })
        .or_else(|| pick(chat.get("username")))
        .unwrap_or_default();
    let name: Vec<u16> = name.into_iter().take(40).collect();
    Ok(Chat { id, name: js::lossy16(&name) })
}
