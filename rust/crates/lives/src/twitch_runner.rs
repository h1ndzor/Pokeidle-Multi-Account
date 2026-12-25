//! Porta de `src/twitch-runner.js`: uma janela por ciclo; respostas de ciclos antigos não mudam nada.
//!
//! O JS espera promessas; aqui cada espera é um pedido numerado. Quem hospeda chama
//! [`TwitchRunner::cookie`] ou [`TwitchRunner::lido`] com o número quando a resposta chegar.
use crate::endereco;
use crate::twitch_farm::{is_allowed_url, watch_url, Script, TwitchFarm};
use serde_json::Value;

pub const INTERVALO_MS: u32 = 15_000;
const ESPERA_RESGATE_MS: f64 = 30_000.0;

pub type Janela = u64;
/// A chamada lançou na hora, antes de virar promessa.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Lancou;

pub struct Abertura {
    /// O aviso de fechamento chegou antes de `openWindow` devolver.
    pub fechou: bool,
    pub janela: Result<Janela, Lancou>,
}

pub trait Ambiente {
    /// `performance.now()`.
    fn agora_mono(&mut self) -> f64;
    /// O `now` do `createTwitchFarm`.
    fn agora(&mut self) -> f64;
    fn pedir_cookie(&mut self, pedido: u64) -> Result<(), Lancou>;
    /// O fechamento posterior da janela vai para [`TwitchRunner::janela_fechou`] com o mesmo ciclo.
    fn abrir(&mut self, url: &str, ciclo: u64) -> Abertura;
    fn url(&mut self, janela: Janela) -> Result<Value, Lancou>;
    fn ler(&mut self, janela: Janela, script: Script, pedido: u64) -> Result<(), Lancou>;
    fn destruir(&mut self, janela: Janela);
    /// `setInterval` de [`INTERVALO_MS`]; cada disparo chama [`TwitchRunner::tique`] com o ciclo.
    fn ligar_relogio(&mut self, ciclo: u64);
    fn desligar_relogio(&mut self, ciclo: u64);
    fn registrar(&mut self, codigo: &'static str);
    /// `onChange` do `createTwitchFarm`.
    fn mudou(&mut self, farm: &TwitchFarm);
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Depois {
    Nada,
    Iniciar(u64),
    Tique(u64),
}

#[derive(Debug)]
struct Ciclo {
    id: u64,
    canal: String,
    ocupado: bool,
}

#[derive(Debug)]
pub struct TwitchRunner {
    epoca: u64,
    epoca_auth: u64,
    janela: Option<Janela>,
    relogio: Option<u64>,
    ciclo: Option<Ciclo>,
    resgate_pendente: bool,
    ultima_tentativa: f64,
    pedidos: u64,
    cookies: Vec<(u64, u64, Depois)>,
    leituras: Vec<(u64, u64, Script)>,
}

impl Default for TwitchRunner {
    fn default() -> Self {
        TwitchRunner {
            epoca: 0,
            epoca_auth: 0,
            janela: None,
            relogio: None,
            ciclo: None,
            resgate_pendente: false,
            ultima_tentativa: f64::NEG_INFINITY,
            pedidos: 0,
            cookies: Vec::new(),
            leituras: Vec::new(),
        }
    }
}

fn avisar(mudou: bool, farm: &TwitchFarm, amb: &mut dyn Ambiente) {
    if mudou {
        amb.mudou(farm);
    }
}

impl TwitchRunner {
    pub fn novo() -> Self {
        Self::default()
    }

    pub fn stop(&mut self, farm: &mut TwitchFarm, amb: &mut dyn Ambiente) {
        self.epoca += 1;
        self.epoca_auth += 1;
        if let Some(r) = self.relogio.take() {
            amb.desligar_relogio(r);
        }
        if let Some(j) = self.janela.take() {
            amb.destruir(j);
        }
        avisar(farm.stop_watching(), farm, amb);
    }

    pub fn refresh_auth(&mut self, farm: &mut TwitchFarm, amb: &mut dyn Ambiente) {
        self.conferir(Depois::Nada, farm, amb);
    }

    fn conferir(&mut self, depois: Depois, farm: &mut TwitchFarm, amb: &mut dyn Ambiente) {
        self.epoca_auth += 1;
        self.pedidos += 1;
        let pedido = self.pedidos;
        self.cookies.push((pedido, self.epoca_auth, depois));
        if amb.pedir_cookie(pedido).is_err() {
            self.cookie(pedido, None, farm, amb);
        }
    }

    /// Resposta de `hasAuthCookie`: `None` é falha; só `true` vale como conectado. Devolve o que o
    /// `refreshAuth` do JS devolveria: `None` se outra conferência ou uma parada passou na frente.
    pub fn cookie(&mut self, pedido: u64, resposta: Option<&Value>, farm: &mut TwitchFarm, amb: &mut dyn Ambiente) -> Option<bool> {
        let i = self.cookies.iter().position(|c| c.0 == pedido)?;
        let (_, epoca, depois) = self.cookies.remove(i);
        if resposta.is_none() {
            amb.registrar("twitch-auth-falhou");
        }
        let mut conectado = None;
        if epoca == self.epoca_auth {
            let sim = resposta.and_then(Value::as_bool) == Some(true);
            if !sim && self.janela.is_some() {
                self.stop(farm, amb);
            }
            avisar(farm.set_connected(sim), farm, amb);
            conectado = Some(sim);
        }
        match depois {
            Depois::Nada => {}
            Depois::Iniciar(id) if conectado.is_some() => self.abrir(id, farm, amb),
            Depois::Iniciar(_) => {}
            Depois::Tique(id) => {
                if conectado == Some(true) && self.ativo(id, farm) {
                    let feito = self.pedir_leitura(id, farm, amb);
                    self.encerrar_passo(id, feito, farm, amb);
                } else {
                    self.liberar(id);
                }
            }
        }
        conectado
    }

    pub fn start(&mut self, farm: &mut TwitchFarm, amb: &mut dyn Ambiente) {
        self.stop(farm, amb);
        let id = self.epoca;
        let config = &farm.state().config;
        if config.enabled && !config.channel.is_empty() {
            self.conferir(Depois::Iniciar(id), farm, amb);
        } else {
            self.abrir(id, farm, amb);
        }
    }

    fn abrir(&mut self, id: u64, farm: &mut TwitchFarm, amb: &mut dyn Ambiente) {
        if self.epoca != id {
            return;
        }
        avisar(farm.start_watching(), farm, amb);
        if !farm.state().watching {
            return;
        }
        let canal = farm.state().config.channel.clone();
        let Ok(url) = watch_url(&Value::String(canal.clone())) else {
            self.stop(farm, amb);
            amb.registrar("twitch-janela-falhou");
            return;
        };
        let abertura = amb.abrir(&url, id);
        if abertura.fechou {
            self.janela_fechou(id, farm, amb);
        }
        match abertura.janela {
            Ok(janela) => {
                self.janela = Some(janela);
                self.ciclo = Some(Ciclo { id, canal, ocupado: false });
                self.relogio = Some(id);
                amb.ligar_relogio(id);
            }
            Err(Lancou) => {
                self.stop(farm, amb);
                amb.registrar("twitch-janela-falhou");
            }
        }
    }

    pub fn janela_fechou(&mut self, ciclo: u64, farm: &mut TwitchFarm, amb: &mut dyn Ambiente) {
        if self.epoca == ciclo {
            self.stop(farm, amb);
        }
    }

    fn ativo(&self, id: u64, farm: &TwitchFarm) -> bool {
        let estado = farm.state();
        self.epoca == id
            && estado.watching
            && self.ciclo.as_ref().is_some_and(|c| c.id == id && c.canal == estado.config.channel)
    }

    fn liberar(&mut self, id: u64) {
        if let Some(c) = self.ciclo.as_mut().filter(|c| c.id == id) {
            c.ocupado = false;
        }
    }

    fn no_canal(&self, amb: &mut dyn Ambiente) -> Result<bool, Lancou> {
        let (Some(janela), Some(ciclo)) = (self.janela, self.ciclo.as_ref()) else { return Err(Lancou) };
        let url = amb.url(janela)?;
        if !is_allowed_url(&url, "watch") {
            return Ok(false);
        }
        let Some(e) = url.as_str().and_then(endereco::ler) else { return Err(Lancou) };
        Ok(e.hostname == "www.twitch.tv" && e.pathname.to_lowercase() == format!("/{}", ciclo.canal))
    }

    /// Disparo do relógio de um ciclo.
    pub fn tique(&mut self, ciclo: u64, farm: &mut TwitchFarm, amb: &mut dyn Ambiente) {
        if !self.ativo(ciclo, farm) {
            return;
        }
        match self.ciclo.as_mut() {
            Some(c) if !c.ocupado => c.ocupado = true,
            _ => return,
        }
        self.conferir(Depois::Tique(ciclo), farm, amb);
    }

    fn pedir(&mut self, id: u64, script: Script, amb: &mut dyn Ambiente) -> Result<(), Lancou> {
        let janela = self.janela.ok_or(Lancou)?;
        self.pedidos += 1;
        amb.ler(janela, script, self.pedidos)?;
        self.leituras.push((self.pedidos, id, script));
        Ok(())
    }

    /// `Ok(true)`: há leitura em curso; `Ok(false)`: a rodada acabou.
    fn pedir_leitura(&mut self, id: u64, farm: &mut TwitchFarm, amb: &mut dyn Ambiente) -> Result<bool, Lancou> {
        if !self.no_canal(amb)? {
            avisar(farm.reading_failed(), farm, amb);
            return Ok(false);
        }
        self.pedir(id, Script::Leitura, amb)?;
        Ok(true)
    }

    fn encerrar_passo(&mut self, id: u64, feito: Result<bool, Lancou>, farm: &mut TwitchFarm, amb: &mut dyn Ambiente) {
        if feito == Ok(true) {
            return;
        }
        if feito.is_err() && self.ativo(id, farm) {
            amb.registrar("twitch-leitura-falhou");
            avisar(farm.reading_failed(), farm, amb);
        }
        self.liberar(id);
    }

    /// Resposta de `window.read`: `Err` é promessa rejeitada; `Ok(None)` é `undefined`.
    pub fn lido(&mut self, pedido: u64, resposta: Result<Option<&Value>, Lancou>, farm: &mut TwitchFarm, amb: &mut dyn Ambiente) {
        let Some(i) = self.leituras.iter().position(|l| l.0 == pedido) else { return };
        let (_, id, script) = self.leituras.remove(i);
        let feito = match script {
            Script::Leitura => self.leitura_chegou(id, resposta, farm, amb),
            Script::Resgate => {
                let feito = self.resgate_chegou(id, resposta, farm, amb);
                self.fim_do_resgate(amb);
                feito
            }
        };
        self.encerrar_passo(id, feito, farm, amb);
    }

    fn fim_do_resgate(&mut self, amb: &mut dyn Ambiente) {
        self.ultima_tentativa = amb.agora_mono();
        self.resgate_pendente = false;
    }

    fn leitura_chegou(&mut self, id: u64, resposta: Result<Option<&Value>, Lancou>, farm: &mut TwitchFarm, amb: &mut dyn Ambiente) -> Result<bool, Lancou> {
        let valor = resposta?;
        if !self.ativo(id, farm) {
            return Ok(false);
        }
        if !self.no_canal(amb)? {
            avisar(farm.reading_failed(), farm, amb);
            return Ok(false);
        }
        let agora = amb.agora();
        avisar(farm.apply_reading(valor.unwrap_or(&Value::Null), agora), farm, amb);
        let estado = farm.state();
        if !estado.config.auto_claim
            || !estado.leitura.claimable
            || self.resgate_pendente
            || amb.agora_mono() - self.ultima_tentativa < ESPERA_RESGATE_MS
        {
            return Ok(false);
        }
        if !self.ativo(id, farm) || !self.no_canal(amb)? {
            return Ok(false);
        }
        self.resgate_pendente = true;
        if let Err(e) = self.pedir(id, Script::Resgate, amb) {
            self.fim_do_resgate(amb);
            return Err(e);
        }
        Ok(true)
    }

    fn resgate_chegou(&mut self, id: u64, resposta: Result<Option<&Value>, Lancou>, farm: &mut TwitchFarm, amb: &mut dyn Ambiente) -> Result<bool, Lancou> {
        let clicou = resposta?.and_then(Value::as_bool) == Some(true);
        if clicou && self.ativo(id, farm) && self.no_canal(amb)? {
            let agora = amb.agora();
            avisar(farm.claimed(agora), farm, amb);
        }
        Ok(false)
    }
}
