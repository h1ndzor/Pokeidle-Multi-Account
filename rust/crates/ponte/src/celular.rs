//! Avisos no celular (Discord, Telegram ou ntfy): a cola entre `remoto::remote_alerts`, as preferências e a janela. O
//! envio em si é de `rust/app`, com a internet do próprio Windows. O link ou token fica cifrado no arquivo; aberto, só
//! existe aqui dentro e no pedido que sai. Nunca vai para tela, registro nem mensagem de erro.
use crate::avisador::{copiar, so_chaves};
use crate::bloqueio::BLOQUEADO;
use crate::js::numero;
use crate::nucleo::{Efeito, Mundo, Nucleo, CONTAS};
use registro::js::trim;
use remoto::mobile_auth::{base64url, decode};
pub use remoto::remote_alerts::{Despacho, Pedido, RespostaLeitura, TIMEOUT_MS};
use remoto::remote_alerts::{ready, valid_chat, valid_secret, Ambiente, Aviso, Passo, RemoteAlerts, Resposta, CHANNELS, DEFAULT_TYPES};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use util::quiet_hours;

const APP: &str = "PokeIdle Multi";
const CIFRADO: &str = "enc:";
/// O maior valor que a abertura das preferências aceita (`config.rs`): um maior sumiria na próxima vez.
const MAX_GUARDADO: usize = 4000;
const INVALIDAS: &str = "Opções inválidas.";
const NAO_CIFROU: &str = "O Windows não conseguiu cifrar o link ou token dos avisos. O novo valor não foi salvo. Tente novamente mais tarde.";

/// Envio fora da fila: quem espera por ele.
enum Direto {
    /// `remote-test`, com o pedido da tela que aguarda.
    Teste(u64),
    /// Resumo por dia ou por semana: depois dele a rodada continua.
    Resumo,
    /// `remote-discover`, com o destino e o bloqueio (`crate::trava`) de quando a busca começou.
    Descoberta { espera: u64, destino: u64, geracao: u64 },
}

pub(crate) struct Celular {
    envios: RemoteAlerts,
    /// Muda quando canal, link ou chat mudam: um aviso feito para o destino antigo não sai no novo. Não é segredo.
    destino: u64,
    /// O que está no arquivo e o que ele abre; None se não abriu.
    guardado: String,
    aberto: Option<String>,
    diretos: BTreeMap<u64, Direto>,
    /// Quando mandar o próximo da fila.
    proximo: Option<f64>,
}

impl Celular {
    pub fn novo() -> Celular {
        Celular { envios: RemoteAlerts::new(), destino: 0, guardado: String::new(), aberto: None, diretos: BTreeMap::new(), proximo: None }
    }

    pub fn tem_segredo(&self) -> bool {
        self.aberto.is_some()
    }

    /// `remote.status()`, para a tela.
    pub fn situacao(&self) -> Value {
        let s = self.envios.status();
        json!({ "ok": s.ok, "text": s.text, "at": numero(s.at) })
    }
}

/// As preferências e o relógio como estavam no começo da operação, e o que ela pediu de volta.
struct Momento {
    ajustes: Value,
    contas: [bool; CONTAS],
    agora: f64,
    mudou: bool,
    /// Avisos que pediram para saber o resultado.
    confirmados: Vec<(u64, bool)>,
}

impl Ambiente for Momento {
    fn ajustes(&mut self) -> Option<Value> {
        Some(self.ajustes.clone())
    }
    fn permitido(&mut self, _: Option<&str>, conta: Option<&Value>) -> Result<bool, ()> {
        Ok(conta.and_then(crate::js::conta).is_none_or(|i| self.contas[i]))
    }
    fn agora(&mut self) -> Option<f64> {
        Some(self.agora)
    }
    fn mudou(&mut self) {
        self.mudou = true;
    }
    fn confirmar(&mut self, ficha: u64, ok: bool) {
        self.confirmados.push((ficha, ok));
    }
}

/// `openSecret`: valor sem a marca é de uma versão antiga, em claro.
fn abrir(guardado: &str, mundo: &dyn Mundo) -> Option<String> {
    let Some(cifrado) = guardado.strip_prefix(CIFRADO) else { return Some(guardado.to_string()).filter(|s| !s.is_empty()) };
    mundo.decifrar(&decode(cifrado, cifrado.len() * 3 / 4)?).filter(|s| !s.is_empty())
}

/// `sealSecret`. Só vale o que abre de volta igual.
fn cifrar(claro: &str, mundo: &dyn Mundo) -> Result<String, String> {
    if claro.is_empty() {
        return Ok(String::new());
    }
    let guardado = mundo.cifrar(claro).map(|b| format!("{CIFRADO}{}", base64url(&b)));
    guardado.filter(|g| g.len() <= MAX_GUARDADO && abrir(g, mundo).as_deref() == Some(claro)).ok_or_else(|| NAO_CIFROU.into())
}

impl Nucleo {
    fn conta_avisa_no_celular(&self, i: usize) -> bool {
        self.config["accountAlerts"]["remote"][i] != Value::Bool(false)
    }

    /// O tipo está ligado nos avisos do celular (com ou sem canal)?
    pub(crate) fn celular_quer(&self, tipo: &str) -> bool {
        self.config["remote"]["types"][tipo] == true
    }

    /// `alertChannels`: este aviso sairia no celular com as opções da pessoa?
    pub(crate) fn sai_no_celular(&self, conta: Option<usize>, tipo: &str) -> bool {
        let r = &self.config["remote"];
        !self.bloqueado() && conta.is_none_or(|i| self.conta_avisa_no_celular(i)) && r["channel"] != "off" && r["secret"].as_str().is_some_and(|s| !s.is_empty()) && self.celular_quer(tipo)
    }

    /// Ao abrir o app e depois de cada mudança: abre o que está guardado uma vez só.
    pub(crate) fn reler_segredo(&mut self) {
        let guardado = self.config["remote"]["secret"].as_str().unwrap_or_default().to_string();
        if guardado != self.celular.guardado {
            self.celular.aberto = abrir(&guardado, self.mundo.as_ref());
            self.celular.guardado = guardado;
        }
    }

    /// Na abertura. Um valor em claro, de um arquivo antigo, passa a cifrado na próxima gravação. Se o Windows não cifrar,
    /// ele continua valendo e continua em claro no arquivo, como no app atual: apagá-lo calaria os avisos sem a pessoa saber.
    pub(crate) fn preparar_celular(&mut self) {
        self.reler_segredo();
        match self.celular.aberto.clone() {
            Some(claro) if !self.celular.guardado.starts_with(CIFRADO) => {
                match cifrar(&claro, self.mundo.as_ref()) {
                    Ok(novo) => {
                        self.config["remote"]["secret"] = novo.into();
                        self.reler_segredo();
                    }
                    Err(_) => self.anotar("aviso", "avisos", "O link ou token dos avisos no celular continua sem cifra no arquivo de preferências: o Windows não conseguiu cifrar. Nova tentativa na próxima abertura."),
                }
            }
            None if !self.celular.guardado.is_empty() => {
                self.anotar("aviso", "avisos", "O link ou token dos avisos no celular não abriu neste Windows. Cole de novo em Alertas.");
            }
            _ => {}
        }
    }

    fn com_envios<T>(&mut self, f: impl FnOnce(&mut RemoteAlerts, &mut Momento) -> T) -> T {
        let r = &self.config["remote"];
        let livre = !self.bloqueado(); // Travado, é como se não houvesse canal.
        let canal = if livre { r["channel"].clone() } else { "off".into() };
        let mut m = Momento {
            ajustes: json!({ "channel": canal, "secret": self.celular.aberto, "chat": r["chat"], "types": r["types"], "destination": self.celular.destino }),
            contas: std::array::from_fn(|i| livre && self.conta_avisa_no_celular(i)),
            agora: self.mundo.agora(),
            mudou: false,
            confirmados: Vec::new(),
        };
        let saida = f(&mut self.celular.envios, &mut m);
        if m.mudou {
            self.pedir(Efeito::Publicar);
        }
        for (tentativa, ok) in m.confirmados {
            self.resumo_do_estoque_respondido(tentativa, ok);
        }
        saida
    }

    /// `remote.configured()`.
    pub(crate) fn canal_pronto(&self) -> bool {
        let r = &self.config["remote"];
        !self.bloqueado() && ready(Some(&json!({ "channel": r["channel"], "secret": self.celular.aberto, "chat": r["chat"] })))
    }

    /// Resumo por dia ou por semana, fora da fila. Devolve se saiu.
    pub(crate) fn mandar_resumo(&mut self, texto: &str) -> bool {
        let Ok(d) = self.com_envios(|e, m| e.resumo(m, texto)) else { return false };
        self.celular.diretos.insert(d.ficha, Direto::Resumo);
        self.pedir(Efeito::Enviar(d));
        true
    }

    /// O que foi para a Atividade segue para o celular, se a pessoa quis. Com avisos privados, sem detalhe nenhum.
    pub(crate) fn encaminhar(&mut self, conta: Option<usize>, tipo: &str, texto: &str, titulo_fixo: bool, confirmar: Option<u64>) {
        if self.bloqueado() {
            return confirmar.into_iter().for_each(|t| self.resumo_do_estoque_respondido(t, false));
        }
        let titulo = match conta.filter(|_| !titulo_fixo) {
            Some(i) => format!("PokeIdle · {}", self.config["names"][i].as_str().unwrap_or_default()),
            None => APP.into(),
        };
        let saida = quiet_hours::outing(&self.config["privateAlerts"], &titulo.into(), &texto.into());
        let campo = |k: &str| saida[k].as_str().map(String::from);
        let aviso = Aviso { tipo: Some(tipo.into()), titulo: campo("title"), texto: campo("text"), conta: conta.map(Value::from), confirmar };
        let passo = self.com_envios(|e, m| if e.encaminhar(m, aviso) { e.despachar(m) } else { Passo::Ocupado });
        self.seguir_fila(passo);
    }

    fn seguir_fila(&mut self, passo: Passo) {
        match passo {
            Passo::Enviar(d) => self.pedir(Efeito::Enviar(d)),
            Passo::Esperar(ms) => self.celular.proximo = Some(self.mundo.mono() + ms as f64),
            Passo::Parado | Passo::Ocupado => {}
        }
    }

    pub(crate) fn bater_celular(&mut self) {
        let mono = self.mundo.mono();
        if self.celular.proximo.take_if(|t| mono >= *t).is_some() {
            let passo = self.com_envios(|e, m| e.fim_do_intervalo(m));
            self.seguir_fila(passo);
        }
    }

    /// Esvazia a fila e desiste do que está saindo: o texto ou o destino de antes não vale mais.
    pub(crate) fn parar_envios(&mut self) {
        let fichas = self.com_envios(|e, m| e.pausar(m));
        if !fichas.is_empty() {
            self.pedir(Efeito::CancelarEnvios(fichas));
        }
    }

    pub(crate) fn mudou_o_destino(&mut self) {
        self.reler_segredo();
        self.celular.destino += 1;
        self.parar_envios();
    }

    pub(crate) fn descartar_revogados(&mut self) {
        self.com_envios(|e, m| e.descartar_revogados(m));
    }

    /// Resposta de [`Efeito::Enviar`].
    pub fn envio_respondido(&mut self, ficha: u64, r: RespostaLeitura) {
        let direto = self.celular.diretos.remove(&ficha);
        if let Some(Direto::Descoberta { espera, destino, geracao }) = direto {
            return self.chat_descoberto(ficha, r, espera, (destino, geracao));
        }
        let simples = match r {
            RespostaLeitura::Http { status, .. } => Resposta::Http(status),
            RespostaLeitura::Abortado => Resposta::Abortado,
            RespostaLeitura::SemConexao => Resposta::SemConexao,
        };
        let antes = self.celular.envios.status().ok;
        let Some((resultado, passo)) = self.com_envios(|e, m| e.concluir(m, ficha, simples)) else { return };
        if !resultado.ok && antes != Some(false) {
            self.anotar("aviso", "avisos", &format!("Um aviso no celular não foi entregue ({})", resultado.text));
        }
        match direto {
            Some(Direto::Teste(espera)) => self.responder(espera, Ok(())), // A tela mostra o resultado do envio.
            Some(Direto::Resumo) => self.seguir_resumos(),
            _ => self.seguir_fila(passo),
        }
    }

    fn chat_descoberto(&mut self, ficha: u64, r: RespostaLeitura, espera: u64, (destino, geracao): (u64, u64)) {
        let achado = self.celular.envios.chat_descoberto(ficha, r).and_then(|chat| match () {
            _ if !self.trava.vale(geracao) => Err(BLOQUEADO.into()), // Também se já destravou.
            _ if destino != self.celular.destino => Err("As opções mudaram durante a busca. Clique de novo.".into()),
            _ if !valid_chat(Some(&chat.id.clone().into())) => Err("O Telegram mandou um chat que o app não reconhece.".to_string()),
            _ => Ok(chat.id),
        });
        let salvo = achado.and_then(|id| {
            let mudou = self.config["remote"]["chat"] != *id;
            self.mudar(|c| c["remote"]["chat"] = id.into())?;
            Ok(mudou)
        });
        match salvo {
            Ok(mudou) => {
                if mudou {
                    self.mudou_o_destino();
                }
                self.testar_celular(espera);
            }
            Err(e) => self.responder(espera, Err(e)),
        }
        self.pedir(Efeito::Publicar);
    }

    fn testar_celular(&mut self, espera: u64) {
        match self.com_envios(|e, m| e.teste(m)) {
            Ok(d) => {
                self.celular.diretos.insert(d.ficha, Direto::Teste(espera));
                self.pedir(Efeito::Enviar(d));
            }
            Err(_) => self.responder(espera, Ok(())), // "Canal não configurado" já está na situação.
        }
    }

    /// `remote-options`, `remote-test` e `remote-discover`.
    pub(crate) fn do_celular(&mut self, nome: &str, valor: Option<&Value>) -> Result<(), String> {
        match nome {
            "remote-options" => self.opcoes_do_celular(valor.unwrap_or(&Value::Null)),
            "remote-test" if valor.is_none() => {
                let espera = self.adiar();
                self.testar_celular(espera);
                Ok(())
            }
            "remote-discover" if valor.is_none() => {
                let d = self.com_envios(|e, m| e.descobrir_chat(m))?;
                let (espera, destino, geracao) = (self.adiar(), self.celular.destino, self.trava.geracao());
                self.celular.diretos.insert(d.ficha, Direto::Descoberta { espera, destino, geracao });
                self.pedir(Efeito::Enviar(d));
                Ok(())
            }
            _ => Err("Comando inválido".into()),
        }
    }

    fn opcoes_do_celular(&mut self, v: &Value) -> Result<(), String> {
        if !v.is_object() {
            return Err(INVALIDAS.into());
        }
        let antes = self.config["remote"].clone();
        let mut novo = antes.clone();
        if let Some(canal) = v.get("channel") {
            if !canal.as_str().is_some_and(|c| CHANNELS.contains(&c)) {
                return Err("Canal inválido.".into());
            }
            if novo["channel"] != *canal {
                copiar(&mut novo, &json!({ "channel": canal, "secret": "", "chat": "" }));
            }
        }
        if let Some(s) = v.get("secret") {
            let claro = trim(s.as_str().ok_or(INVALIDAS)?);
            if !claro.is_empty() && !valid_secret(novo.get("channel"), Some(&claro.into())) {
                return Err(match novo["channel"].as_str() {
                    Some("discord") => "Cole o link do webhook do Discord (https://discord.com/api/webhooks/…).",
                    Some("telegram") => "Cole o token do bot do Telegram (números:letras).",
                    Some("ntfy") => "Cole o link do tópico do ntfy (https://ntfy.sh/seu-topico).",
                    _ => "Escolha o canal primeiro.",
                }
                .into());
            }
            novo["secret"] = cifrar(claro, self.mundo.as_ref())?.into();
        }
        if let Some(chat) = v.get("chat") {
            let chat = trim(chat.as_str().ok_or(INVALIDAS)?);
            if !chat.is_empty() && !valid_chat(Some(&chat.into())) {
                return Err("ID do chat inválido (só números, ou @canal).".into());
            }
            novo["chat"] = chat.into();
        }
        if let Some(tipos) = v.get("types") {
            if !so_chaves(tipos, |k| DEFAULT_TYPES.iter().any(|(t, _)| *t == k)) {
                return Err(INVALIDAS.into());
            }
            copiar(&mut novo["types"], tipos);
        }
        let depois = novo.clone();
        self.mudar(|c| c["remote"] = novo)?;
        if ["channel", "secret", "chat"].iter().any(|k| antes[k] != depois[k]) {
            self.mudou_o_destino();
        } else if antes["types"] != depois["types"] {
            self.descartar_revogados(); // Um tipo desligado sai da fila, mesmo que volte a ser ligado depois.
        }
        Ok(())
    }
}
