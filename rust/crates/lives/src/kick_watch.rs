//! Porta de `src/kick-watch.js`: vigia de cada aba da Kick a partir dos relatórios do userscript.
//!
//! O original já é puro: relógio, preferências e lives oficiais entram por [`Contexto`] e os
//! avisos saem como [`Evento`]s, na ordem em que o JS chamaria `alert` e `changed`.
use crate::endereco;
use crate::js::texto_ou_vazio;
use kick::priority::choose_live;
use monitor::js::{aparar_js, arredondar, cortar_utf16, numero_json, numero_json_opt, para_numero};
use regras::jsval;
use serde_json::{json, Value};

const MINUTO: f64 = 60_000.0;
/// Aba sem notícia.
pub const SILENT_MS: f64 = 3.0 * MINUTO;
/// Aba que mandou notícia agora há pouco (o script manda a cada 30 s).
const FRESH_MS: f64 = 75_000.0;
/// Nome da aba do script 1.0.0, que não mandava nenhum.
const LEGACY_TAB: &str = "aba";
const FORGET_MS: f64 = 15.0 * MINUTO;
pub const STOPPED_MS: f64 = 2.0 * MINUTO;
pub const NO_POINTS_MS: f64 = 12.0 * MINUTO;
const SWITCH_GAP_MS: f64 = MINUTO;
const RELOAD_AFTER_MS: f64 = 3.0 * MINUTO;
const RELOAD_GAP_MS: f64 = 5.0 * MINUTO;
const KEEP_MS: f64 = 70.0 * MINUTO;
const GAP_MS: f64 = 15.0 * MINUTO;
pub const MAX_LIVES: usize = 2;
const DAILY_MISSING_MS: f64 = 30.0 * MINUTO;

/// Tipos de problema, do mais para o menos importante (`ORDER`).
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Tipo {
    Silent,
    Logout,
    OtherLogin,
    Stopped,
    NoPoints,
    SameLive,
    OffLive,
    TooMany,
}

impl Tipo {
    pub fn nome(self) -> &'static str {
        match self {
            Tipo::Silent => "silent",
            Tipo::Logout => "logout",
            Tipo::OtherLogin => "other-login",
            Tipo::Stopped => "stopped",
            Tipo::NoPoints => "no-points",
            Tipo::SameLive => "same-live",
            Tipo::OffLive => "off-live",
            Tipo::TooMany => "too-many",
        }
    }

    /// `NOTIFY_KINDS`: viram notificação; os outros só aparecem na tela.
    pub fn notifica(self) -> bool {
        self <= Tipo::NoPoints
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Problema {
    pub kind: Tipo,
    pub text: String,
}

impl Problema {
    pub fn valor(&self) -> Value {
        json!({ "kind": self.kind.nome(), "text": self.text })
    }
}

fn problema(kind: Tipo, text: impl Into<String>) -> Option<Problema> {
    Some(Problema { kind, text: text.into() })
}

/// Relatório saneado.
#[derive(Clone, Debug, PartialEq)]
pub struct Relatorio {
    pub tab: String,
    pub slug: Option<String>,
    pub login: Option<String>,
    pub logged_in: Option<bool>,
    pub points: Option<f64>,
    pub url: String,
    pub live: Option<bool>,
    pub playing: bool,
    pub has_video: bool,
    pub muted: Option<bool>,
    pub hidden: bool,
    pub approx: bool,
    pub points_source: String,
    pub version: String,
    pub mode: String,
    pub daily: Option<&'static str>,
}

/// `/^[\w-]{1,40}$/` (ou com mais um caractere aceito), em minúsculas.
fn nome_curto(v: Option<&Value>, extra: Option<char>) -> Option<String> {
    let s = v?.as_str()?;
    let ok = (1..=40).contains(&s.len())
        && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-' || Some(c) == extra);
    ok.then(|| s.to_ascii_lowercase())
}

fn texto(v: Option<&Value>, max: usize) -> Result<String, String> {
    let s: String = texto_ou_vazio(v)?.chars().map(|c| if c <= '\u{1f}' { ' ' } else { c }).collect();
    Ok(cortar_utf16(aparar_js(&s), max))
}

/// `cleanReport`: o que chega do script é dado de fora; só passa o que tem formato conhecido.
/// `Err` traz a mensagem do erro que o JS lançaria.
pub fn clean_report(raw: &Value) -> Result<Relatorio, String> {
    if !raw.is_object() {
        return Err("Relatório inválido.".into());
    }
    let campo = |k: &str| raw.get(k);
    let sim = |k: &str| campo(k).and_then(Value::as_bool);
    let login = nome_curto(campo("login"), Some('.'));
    let points = campo("points").filter(|p| jsval::safe_integer(p)).and_then(jsval::as_f64).filter(|p| *p >= 0.0);
    // Um valor que não vira texto cai no `catch` do original: sem endereço.
    let url = texto_ou_vazio(campo("url"))
        .ok()
        .and_then(|u| endereco::ler(&u))
        .filter(|u| u.protocol == "https:" && (u.hostname == "kick.com" || u.hostname.ends_with(".kick.com")))
        .map(|u| cortar_utf16(&u.href, 200))
        .unwrap_or_default();
    let tab = campo("tab")
        .and_then(Value::as_str)
        .filter(|t| (6..=24).contains(&t.len()) && t.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit()));
    Ok(Relatorio {
        tab: tab.unwrap_or(LEGACY_TAB).into(),
        slug: nome_curto(campo("slug"), None),
        // Script 1.0.0 não mandava "logada": vale como logada se o login ou o saldo aparece.
        logged_in: sim("loggedIn").or_else(|| (login.is_some() || points.is_some()).then_some(true)),
        login,
        points,
        url,
        live: sim("live"),
        playing: sim("playing") == Some(true),
        has_video: sim("hasVideo") == Some(true),
        muted: sim("muted"),
        hidden: sim("hidden") == Some(true),
        approx: sim("approx") == Some(true),
        points_source: texto(campo("pointsSource"), 80)?,
        version: texto(campo("v"), 12)?,
        mode: texto(campo("mode"), 10)?,
        daily: ["claimed", "waiting", "missing"].into_iter().find(|d| campo("daily").and_then(Value::as_str) == Some(d)),
    })
}

/// `Number(parte) || 0`. O `Number` do JS não aceita sinal antes de `0x`, `0b` e `0o`.
fn parte_da_versao(p: &str) -> f64 {
    let sem_sinal = aparar_js(p).strip_prefix(['+', '-']).unwrap_or("").to_ascii_lowercase();
    let n = para_numero(&Value::from(p));
    if n.is_nan() || ["0x", "0b", "0o"].iter().any(|b| sem_sinal.starts_with(b)) { 0.0 } else { n }
}

/// `newer`: compara até três partes; parte que não é número vale 0.
pub fn newer(a: &str, b: &str) -> bool {
    let partes = |s: &str| -> Vec<f64> { s.split('.').map(parte_da_versao).collect() };
    let (pa, pb) = (partes(a), partes(b));
    (0..3).map(|k| (pa.get(k).unwrap_or(&0.0), pb.get(k).unwrap_or(&0.0))).find(|(x, y)| x != y).is_some_and(|(x, y)| x > y)
}

/// `settings()`: as preferências da Kick, já com o tipo certo.
#[derive(Clone, Debug, PartialEq)]
pub struct Ajustes {
    pub enabled: bool,
    pub auto_switch: bool,
    pub auto_reload: bool,
    pub priority_enabled: bool,
    pub priority: Value,
    pub daily_reward: bool,
}

/// O que o original pergunta de fora em cada chamada.
#[derive(Clone, Debug)]
pub struct Contexto<'a> {
    pub agora: f64,
    pub ajustes: &'a Ajustes,
    /// Nomes das lives oficiais da Kick no ar, mais vistas primeiro; `None` se o jogo não contou.
    pub oficiais: Option<&'a [String]>,
    /// Login da Kick vinculado ao treinador.
    pub vinculado: Option<&'a str>,
}

impl Contexto<'_> {
    fn no_ar(&self) -> Option<Vec<String>> {
        self.oficiais.map(|l| l.iter().map(|n| n.to_lowercase()).collect())
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Evento {
    /// `alert(text, notify)`.
    Aviso { texto: String, notificar: bool },
    /// `changed()`.
    Mudou,
}

fn aviso(texto: String, notificar: bool) -> Evento {
    Evento::Aviso { texto, notificar }
}

/// A resposta ao userscript.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Resposta {
    pub go: Option<String>,
    pub reload: bool,
    pub enabled: bool,
    /// Ausente com a vigia desligada.
    pub daily: Option<bool>,
}

impl Resposta {
    pub fn valor(&self) -> Value {
        let mut v = json!({ "ok": true, "go": self.go, "reload": self.reload, "enabled": self.enabled });
        if let Some(d) = self.daily {
            v["daily"] = json!(d);
        }
        v
    }
}

#[derive(Clone, Debug)]
struct Aba {
    id: String,
    last: Relatorio,
    last_at: f64,
    first_at: f64,
    stopped_since: Option<f64>,
    last_official: Option<String>,
    last_switch_at: f64,
    last_reload_at: f64,
    problem: Option<Problema>,
}

#[derive(Clone, Debug)]
struct Canal {
    slug: String,
    /// `(at, value)`.
    saldos: Vec<(f64, f64)>,
    ultimo_ganho: f64,
}

#[derive(Clone, Debug, Default)]
struct Diaria {
    status: Option<&'static str>,
    checked_at: f64,
    claimed_at: f64,
    missing_since: Option<f64>,
    missing_warned: bool,
}

/// `createKickWatch`.
#[derive(Clone, Debug, Default)]
pub struct KickWatch {
    /// Versão do script que o app instala hoje.
    versao_do_app: String,
    abas: Vec<Aba>,
    canais: Vec<Canal>,
    login: Option<String>,
    logged_in: Option<bool>,
    version: String,
    mode: String,
    global: Option<Problema>,
    diaria: Diaria,
}

fn minutos(ms: f64) -> String {
    monitor::js::numero_para_texto(arredondar(ms / MINUTO).max(1.0))
}

/// `${slug}` num texto: ausente vira "null", como no original.
fn mostrar(slug: &Option<String>) -> &str {
    slug.as_deref().unwrap_or("null")
}

impl KickWatch {
    pub fn novo(versao_do_app: &str) -> Self {
        KickWatch { versao_do_app: versao_do_app.into(), ..Default::default() }
    }

    fn ativas(&self, t: f64) -> impl Iterator<Item = &Aba> {
        self.abas.iter().filter(move |a| t - a.last_at <= SILENT_MS)
    }

    /// Para dizer que duas abas estão na mesma live, as duas precisam ter mandado notícia agora.
    fn gemea(&self, t: f64, aba: &Aba) -> bool {
        aba.last.slug.is_some()
            && self.abas.iter().any(|o| {
                t - o.last_at <= FRESH_MS && o.id != aba.id && o.last.slug == aba.last.slug && o.first_at < aba.first_at
            })
    }

    fn ordenadas(&self) -> Vec<&Aba> {
        let mut abas: Vec<&Aba> = self.abas.iter().collect();
        abas.sort_by(|a, b| a.first_at.total_cmp(&b.first_at));
        abas
    }

    /// `"Aba 2: "` com mais de uma aba; vazio com uma só.
    fn rotulo(&self, id: &str) -> String {
        if self.abas.len() < 2 {
            return String::new();
        }
        let i = self.ordenadas().iter().position(|a| a.id == id).map_or(0, |i| i + 1);
        format!("Aba {i}: ")
    }

    fn frase(&self, id: &str, texto: &str) -> String {
        let prefixo = self.rotulo(id);
        let mut letras = texto.chars();
        match letras.next() {
            Some(c) if prefixo.is_empty() => c.to_uppercase().chain(letras).collect(),
            _ => prefixo + texto,
        }
    }

    fn canal(&self, slug: &str) -> Option<&Canal> {
        self.canais.iter().find(|c| c.slug == slug)
    }

    fn anotar_saldo(&mut self, slug: &str, valor: f64, t: f64) {
        let i = self.canais.iter().position(|c| c.slug == slug).unwrap_or_else(|| {
            self.canais.push(Canal { slug: slug.into(), saldos: Vec::new(), ultimo_ganho: t });
            self.canais.len() - 1
        });
        let canal = &mut self.canais[i];
        // A aba voltou depois de muito tempo: o saldo antigo não serve de base.
        if canal.saldos.last().is_some_and(|p| t - p.0 > GAP_MS) {
            canal.saldos.clear();
        }
        let anterior = canal.saldos.last().copied();
        if anterior.is_none_or(|p| valor > p.1) {
            canal.ultimo_ganho = t;
        }
        if anterior.is_none_or(|p| p.1 != valor || t - p.0 >= 5.0 * MINUTO) {
            canal.saldos.push((t, valor));
        }
        canal.saldos.retain({
            let mut cortando = true;
            move |p| {
                cortando = cortando && t - p.0 > KEEP_MS;
                !cortando
            }
        });
    }

    /// Pontos ganhos na última hora (só as subidas: resgate não conta como perda).
    fn por_hora(&self, slug: &str, t: f64) -> Option<f64> {
        let lista: Vec<_> = self.canal(slug)?.saldos.iter().filter(|p| t - p.0 <= 60.0 * MINUTO).collect();
        let (primeiro, ultimo) = (lista.first()?, lista.last()?);
        let janela = ultimo.0 - primeiro.0;
        if lista.len() < 2 || janela < 10.0 * MINUTO {
            return None;
        }
        let ganhos: f64 = lista.windows(2).map(|p| (p[1].1 - p[0].1).max(0.0)).sum();
        Some(arredondar(ganhos / (janela / 3_600_000.0)))
    }

    fn diagnosticar(&self, a: &Aba, ctx: &Contexto, lives: Option<&[String]>) -> Option<Problema> {
        let t = ctx.agora;
        let lives = lives.unwrap_or(&[]);
        let alguma = !lives.is_empty();
        if t - a.last_at > SILENT_MS {
            let texto = format!("A aba da Kick parou de mandar notícia há {} min (aba fechada, descarregada ou Firefox fechado).", minutos(t - a.last_at));
            return if alguma { problema(Tipo::Silent, texto) } else { None };
        }
        let r = &a.last;
        let no_ar = r.live == Some(true);
        if r.slug.is_some() && no_ar && r.logged_in == Some(false) {
            return problema(Tipo::Logout, "A Kick está deslogada nessa aba: assim a conta não ganha pontos.");
        }
        if let (Some(login), Some(vinculado)) = (&r.login, ctx.vinculado.filter(|v| !v.is_empty())) {
            if login != vinculado {
                return problema(Tipo::OtherLogin, format!("A aba está logada na Kick como {login}, mas o treinador está vinculado a {vinculado}: os resgates não valem."));
            }
        }
        if let Some(desde) = a.stopped_since.filter(|d| t - d >= STOPPED_MS) {
            // O Firefox não dá play numa aba de fundo que ainda não foi aberta desde que carregou.
            let dica = if r.hidden { " A aba está em segundo plano: o Firefox só dá play depois que você abre a aba uma vez (recarregar não resolve). Para não travar mais: no Firefox, about:config → media.block-autoplay-until-in-foreground = false." } else { "" };
            return problema(Tipo::Stopped, format!("Player da Kick parado em {} há {} min.{dica}", mostrar(&r.slug), minutos(t - desde)));
        }
        let slug = r.slug.as_deref();
        if let Some(c) = slug.filter(|_| no_ar && r.playing && !r.approx).and_then(|s| self.canal(s)) {
            if t - c.ultimo_ganho >= NO_POINTS_MS {
                return problema(Tipo::NoPoints, format!("Os pontos da Kick não sobem há {} min em {} (a live está tocando).", minutos(t - c.ultimo_ganho), c.slug));
            }
        }
        if t - a.last_at <= FRESH_MS && self.gemea(t, a) {
            return problema(Tipo::SameLive, format!("Duas abas na mesma live ({}): a Kick só conta uma.", mostrar(&r.slug)));
        }
        match slug {
            _ if !alguma => None,
            None => problema(Tipo::OffLive, "A aba da Kick não está numa live."),
            Some(s) if !lives.iter().any(|l| l == s) => {
                problema(Tipo::OffLive, format!("A aba está em {s}, que não é live oficial do PokeIdle agora (sem bônus)."))
            }
            _ => None,
        }
    }

    /// Devolve `true` se algo visível mudou.
    fn avaliar(&mut self, ctx: &Contexto, saida: &mut Vec<Evento>) -> bool {
        let t = ctx.agora;
        let total = self.abas.len();
        self.abas.retain(|a| t - a.last_at <= FORGET_MS);
        let mut mudou = total != self.abas.len();
        let ligada = ctx.ajustes.enabled;
        let lives = if ligada { ctx.no_ar() } else { None };
        for i in 0..self.abas.len() {
            let aba = &self.abas[i];
            let proximo = if ligada { self.diagnosticar(aba, ctx, lives.as_deref()) } else { None };
            let antes = &aba.problem;
            if proximo.as_ref().map(|p| p.kind) != antes.as_ref().map(|p| p.kind) {
                let rotulo = self.rotulo(&aba.id);
                match (&proximo, antes) {
                    (Some(p), _) if p.kind.notifica() => saida.push(aviso(format!("📺 {rotulo}{}", p.text), true)),
                    (None, Some(p)) if p.kind.notifica() => saida.push(aviso(format!("📺 {rotulo}Kick: voltou ao normal."), false)),
                    _ => {}
                }
            }
            mudou |= proximo != *antes;
            self.abas[i].problem = proximo;
        }
        let oficiais = self.ativas(t).filter(|a| a.last.slug.as_ref().is_some_and(|s| lives.iter().flatten().any(|l| l == s))).count();
        let global = if ligada && oficiais > MAX_LIVES {
            problema(Tipo::TooMany, format!("{oficiais} abas em lives oficiais: a Kick só dá pontos em {MAX_LIVES} ao mesmo tempo."))
        } else {
            None
        };
        mudou |= global != self.global;
        self.global = global;
        mudou
    }

    /// A lista só reordena as oficiais elegíveis; nunca fornece o destino diretamente.
    fn escolher(&self, id: &str, ctx: &Contexto) -> Option<String> {
        let ocupadas: Vec<&String> = self
            .abas
            .iter()
            .filter(|a| a.id == id || ctx.agora - a.last_at <= SILENT_MS)
            .filter_map(|a| a.last.slug.as_ref())
            .collect();
        let elegiveis: Vec<&str> = ctx
            .oficiais?
            .iter()
            .filter(|n| nome_curto(Some(&json!(n)), None).is_some_and(|s| !ocupadas.contains(&&s)))
            .map(String::as_str)
            .collect();
        let vazia = json!([]);
        let prioridade = if ctx.ajustes.priority_enabled { &ctx.ajustes.priority } else { &vazia };
        choose_live(&elegiveis, prioridade).map(|i| elegiveis[i].to_string())
    }

    fn anotar_diaria(&mut self, status: &'static str, t: f64, saida: &mut Vec<Evento>) {
        let d = &mut self.diaria;
        d.status = Some(status);
        d.checked_at = t;
        if status == "claimed" {
            d.claimed_at = t;
            saida.push(aviso("📺 🎁 Daily Reward da Kick pego.".into(), false));
        }
        if status != "missing" {
            d.missing_since = None;
            d.missing_warned = false;
        } else if t - *d.missing_since.get_or_insert(t) >= DAILY_MISSING_MS && !d.missing_warned {
            d.missing_warned = true;
            saida.push(aviso("📺 Não achei o Daily Reward na página da Kick (a Kick pode ter mudado a tela). Confira se ele aparece na live.".into(), false));
        }
    }

    /// Relatório de uma aba. A resposta diz para onde ir e se é para recarregar. `Err` é a mensagem
    /// do erro que o JS lança para um relatório que não dá para ler (nada muda).
    pub fn report(&mut self, raw: &Value, ctx: &Contexto) -> Result<(Resposta, Vec<Evento>), String> {
        let r = clean_report(raw)?;
        let (t, s) = (ctx.agora, ctx.ajustes);
        let mut saida = Vec::new();
        // Chegou o script novo: a entrada do script 1.0.0 era esta mesma aba antes de recarregar.
        if r.tab != LEGACY_TAB {
            self.abas.retain(|a| a.id != LEGACY_TAB);
        }
        let i = match self.abas.iter().position(|a| a.id == r.tab) {
            Some(i) => {
                self.abas[i].last = r.clone();
                self.abas[i].last_at = t;
                i
            }
            None => {
                self.abas.push(Aba {
                    id: r.tab.clone(),
                    last: r.clone(),
                    last_at: t,
                    first_at: t,
                    stopped_since: None,
                    last_official: None,
                    last_switch_at: f64::NEG_INFINITY,
                    last_reload_at: f64::NEG_INFINITY,
                    problem: None,
                });
                self.abas.len() - 1
            }
        };
        if !r.version.is_empty() {
            self.version = r.version.clone();
        }
        if !r.mode.is_empty() {
            self.mode = r.mode.clone();
        }
        if r.login.is_some() {
            self.login = r.login.clone();
        }
        if r.logged_in.is_some() {
            self.logged_in = r.logged_in;
        }
        if !s.enabled {
            return Ok((Resposta::default(), vec![Evento::Mudou]));
        }
        if let Some(status) = r.daily {
            self.anotar_diaria(status, t, &mut saida);
        }
        if let (Some(slug), Some(pontos)) = (&r.slug, r.points) {
            self.anotar_saldo(slug, pontos, t);
        }
        let parado = r.live == Some(true) && !r.playing;
        self.abas[i].stopped_since = if parado { self.abas[i].stopped_since.or(Some(t)) } else { None };
        let nomes = ctx.no_ar().unwrap_or_default();
        let oficial = |slug: &Option<String>| slug.as_ref().is_some_and(|s| nomes.contains(s));
        let mut go = None;
        if s.auto_switch && !nomes.is_empty() && t - self.abas[i].last_switch_at >= SWITCH_GAP_MS && r.slug.is_some() {
            // A live acabou, a Kick levou a aba para outro canal (raid) depois que a oficial saiu do
            // ar, ou esta aba está na mesma live que uma aba mais antiga.
            let ultima = &self.abas[i].last_official;
            let acabou = r.live == Some(false);
            let raid = ultima.is_some() && r.slug != *ultima && !oficial(&r.slug) && !oficial(ultima);
            let gemea = oficial(&r.slug) && self.gemea(t, &self.abas[i]);
            if acabou || raid || gemea {
                go = self.escolher(&r.tab, ctx);
            }
            if let Some(alvo) = &go {
                let slug = mostrar(&r.slug);
                self.abas[i].last_switch_at = t;
                saida.push(aviso(
                    if gemea {
                        format!("📺 Duas abas estavam em {slug}: troquei uma para {alvo}.")
                    } else {
                        format!("📺 {}", self.frase(&r.tab, &format!("a live de {slug} acabou: troquei a aba da Kick para {alvo}.")))
                    },
                    false,
                ));
            }
        }
        if oficial(&r.slug) {
            self.abas[i].last_official = r.slug.clone();
        }
        // Aba de fundo não ganha recarga: o Firefox bloqueia o play de novo até a aba ser aberta.
        let reload = go.is_none()
            && s.auto_reload
            && !r.hidden
            && self.abas[i].stopped_since.is_some_and(|d| t - d >= RELOAD_AFTER_MS)
            && t - self.abas[i].last_reload_at >= RELOAD_GAP_MS;
        if reload {
            self.abas[i].last_reload_at = t;
            let frase = self.frase(&r.tab, &format!("player da Kick travado em {}: recarreguei a aba.", mostrar(&r.slug)));
            saida.push(aviso(format!("📺 {frase}"), false));
        }
        self.avaliar(ctx, &mut saida);
        saida.push(Evento::Mudou);
        // Só a aba mais antiga que está mandando notícia cuida do Daily Reward.
        let primeira = self.ordenadas().into_iter().find(|a| t - a.last_at <= SILENT_MS).is_some_and(|a| a.id == r.tab);
        Ok((Resposta { go, reload, enabled: true, daily: Some(s.daily_reward && primeira) }, saida))
    }

    pub fn tick(&mut self, ctx: &Contexto) -> Vec<Evento> {
        let mut saida = Vec::new();
        if self.avaliar(ctx, &mut saida) {
            saida.push(Evento::Mudou);
        }
        saida
    }

    /// Problema mais importante (para o selo e o resumo).
    pub fn problem(&self) -> Option<&Problema> {
        self.abas.iter().filter_map(|a| a.problem.as_ref()).chain(self.global.as_ref()).min_by_key(|p| p.kind)
    }

    pub fn state(&self, ctx: &Contexto) -> Value {
        let t = ctx.agora;
        let nomes = ctx.no_ar();
        let abas = self.ordenadas();
        let mut problemas: Vec<Problema> = Vec::new();
        let lista: Vec<Value> = abas
            .iter()
            .enumerate()
            .map(|(i, a)| {
                let r = &a.last;
                let canal = r.slug.as_deref().and_then(|s| self.canal(s));
                if let Some(p) = &a.problem {
                    let prefixo = if abas.len() > 1 { format!("Aba {}: ", i + 1) } else { String::new() };
                    problemas.push(Problema { kind: p.kind, text: prefixo + &p.text });
                }
                json!({
                    "id": a.id, "index": i + 1, "connected": t - a.last_at <= SILENT_MS, "lastAt": numero_json(a.last_at),
                    "slug": r.slug, "official": r.slug.as_ref().is_some_and(|s| nomes.iter().flatten().any(|n| n == s)),
                    "live": r.live, "playing": r.playing, "muted": r.muted, "hidden": r.hidden,
                    "points": numero_json_opt(r.points), "approx": r.approx, "pointsSource": r.points_source,
                    "perHour": numero_json_opt(r.slug.as_deref().and_then(|s| self.por_hora(s, t))),
                    "lastGainAt": numero_json(canal.map_or(0.0, |c| c.ultimo_ganho)),
                    "problem": a.problem.as_ref().map(Problema::valor),
                })
            })
            .collect();
        problemas.extend(self.global.clone());
        problemas.sort_by_key(|p| p.kind);
        json!({
            "connected": lista.iter().any(|a| a["connected"] == true),
            "lastAt": numero_json(abas.iter().map(|a| a.last_at).fold(0.0, f64::max)),
            "version": self.version, "mode": self.mode,
            "outdated": !self.version.is_empty() && !self.versao_do_app.is_empty() && newer(&self.versao_do_app, &self.version),
            "tabs": lista, "login": self.login, "loggedIn": self.logged_in, "linked": ctx.vinculado, "maxLives": MAX_LIVES,
            "daily": {
                "status": self.diaria.status, "checkedAt": numero_json(self.diaria.checked_at),
                "claimedAt": numero_json(self.diaria.claimed_at),
            },
            "problem": problemas.first().map(Problema::valor),
            "problems": problemas.iter().map(Problema::valor).collect::<Vec<_>>(),
            "lives": nomes.unwrap_or_default(),
        })
    }
}
