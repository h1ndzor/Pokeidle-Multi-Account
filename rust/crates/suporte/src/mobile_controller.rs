//! Porta de `src/mobile-controller.js`: a fachada local do acesso pelo celular. Nasce desligada; só
//! `mobile-start`, depois do consentimento no PC, cria a sessão.
//!
//! No JS as esperas são `await`. Aqui cada comando devolve um [`Passo`]: ou a resposta, ou algo que o
//! app precisa fazer (perguntar, esperar a porta, consultar o Tailscale) e devolver depois. Cada
//! devolução confere de novo revisão, época, bloqueio e quem pediu: resposta atrasada não vale.
//!
//! Servidor HTTP e fila de ações entram por trait; a autenticação e os eventos são os do `remoto`.
use crate::mobile_audit::MobileAudit;
use crate::mobile_policy::{valid_command, valid_origin};
use crate::mobile_serve::Diagnostico;
use crate::Log;
use remoto::js::out;
use remoto::mobile_auth::{Auditoria, Cripto, MobileAuth, ParLocal, Relogio};
use remoto::mobile_snapshot::{build_mobile_snapshot, AmbienteEventos, Entrada, Eventos, Fonte, MobileEvents, Silencio, TYPES};
use serde_json::{json, Map, Value};

const CANCELADA: &str = "Operação cancelada.";
const VENCIDO: &str = "Pedido vencido. Faça o pareamento novamente.";
const NAO_LIGOU: &str = "Não foi possível ligar o acesso pelo celular.";
const NAO_SALVOU_ACOES: &str = "Não foi possível salvar a opção de ações.";

/// Texto fixo para a tela (a mensagem do `Error` do JS). Nunca traz dado do pedido.
pub type Resultado<T> = Result<T, &'static str>;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Cancelamento {
    /// `cancel()`.
    Cancelada,
    /// `cancel('action-off')`: a pessoa desligou as ações.
    OpcaoDesligada,
}

/// A fila de `createMobileActions`, uma por sessão. Não foi portada; aqui só o que o controlador usa.
pub trait Acoes<L: Log> {
    /// Encerra o pedido pendente, com um único registro.
    fn cancelar(&mut self, motivo: Cancelamento, auditoria: &mut MobileAudit<L>);
    /// `cancelForDevice(id)`: só se o pendente for desse aparelho.
    fn cancelar_do_aparelho(&mut self, id: &str, auditoria: &mut MobileAudit<L>);
}

/// O servidor HTTP local, um por sessão.
pub trait Servidor {
    /// Fecha a porta e derruba as conexões antes de voltar. A autorização já foi desligada.
    fn fechar(&mut self);
}

/// Não foi possível gravar a configuração, ou criar o servidor.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Falha;

/// O que o controlador lê e pede ao app. O `Silencio` é o "Não incomodar" (`quiet-hours`).
pub trait App: Silencio + Sized {
    type Log: Log;
    type Relogio: Relogio;
    type Cripto: Cripto;
    type Acoes: Acoes<Self::Log>;
    type Servidor: Servidor;

    /// A configuração inteira do app; `mobileAccess` já passou por `preferences`.
    fn config(&self) -> &Value;
    fn config_mut(&mut self) -> &mut Value;
    /// `save()`.
    fn salvar(&mut self) -> Result<(), Falha>;
    /// `gate.locked`.
    fn bloqueado(&self) -> bool;
    /// `gate.state().enabled`: há senha no aplicativo.
    fn senha_ligada(&self) -> bool;
    /// `epoch()`: muda a cada bloqueio.
    fn epoca(&self) -> u64;
    fn fechando(&self) -> bool;
    /// `Date.now()`.
    fn agora(&self) -> f64;

    // Peças novas a cada sessão.
    fn log(&mut self) -> Self::Log;
    fn relogio(&mut self) -> Self::Relogio;
    fn cripto(&mut self) -> Self::Cripto;
    fn acoes(&mut self) -> Self::Acoes;
    /// `makeServer(...)` seguido de `start()`: começa a escutar em 127.0.0.1, em porta sorteada.
    /// O resultado chega depois, por [`MobileController::ligado`].
    fn servidor(&mut self, origem: &str) -> Result<Self::Servidor, Falha>;
}

/// Registro e fila de ações, avisados pela autenticação. A perda do aparelho encerra o pedido dele
/// antes de o registro esquecer o número.
pub struct Guarda<L: Log, X: Acoes<L>> {
    pub auditoria: MobileAudit<L>,
    pub acoes: X,
}

impl<L: Log, X: Acoes<L>> Guarda<L, X> {
    fn cancelar(&mut self, motivo: Cancelamento) {
        self.acoes.cancelar(motivo, &mut self.auditoria);
    }
}

impl<L: Log, X: Acoes<L>> Auditoria for Guarda<L, X> {
    fn registrar(&mut self, evento: &str, id: Option<&str>) {
        self.auditoria.record(evento, id, None);
    }
    fn aparelho_perdido(&mut self, id: &str) {
        self.acoes.cancelar_do_aparelho(id, &mut self.auditoria);
    }
}

pub type Auth<A> = MobileAuth<<A as App>::Relogio, <A as App>::Cripto, Guarda<<A as App>::Log, <A as App>::Acoes>>;

struct Sessao<A: App> {
    id: u64,
    origem: String,
    epoca: u64,
    /// Só existe depois de o servidor escutar.
    porta: Option<u16>,
    auth: Auth<A>,
    eventos: MobileEvents,
    servidor: A::Servidor,
    /// "Servidor ligado" já foi para o registro.
    anunciada: bool,
    fechada: bool,
}

impl<A: App> Sessao<A> {
    /// `server.close()`: a autorização cai antes das conexões. Uma vez só.
    fn fechar(&mut self) {
        if std::mem::replace(&mut self.fechada, true) {
            return;
        }
        self.auth.auditoria().cancelar(Cancelamento::Cancelada);
        self.auth.disable();
        if self.anunciada {
            self.auth.auditoria().registrar("off", None);
        }
        self.servidor.fechar();
    }
}

/// O instante em que o pedido foi feito; `current()` do JS.
#[derive(Clone, Copy, Debug)]
struct Ficha {
    revisao: u64,
    epoca: u64,
}

#[derive(Debug)]
enum Para {
    Ligar { origem: String },
    PermitirAcoes,
    AbrirPar,
    Aprovar { aparelho: String },
}

/// Diálogo nativo a mostrar no PC. Devolver em [`MobileController::responder`].
#[derive(Debug)]
pub struct Pergunta {
    pub mensagem: &'static str,
    pub detalhe: String,
    ficha: Ficha,
    para: Para,
}

/// Servidor subindo. Devolver em [`MobileController::ligado`].
#[derive(Debug)]
pub struct Inicio {
    ficha: Ficha,
    sessao: u64,
}

/// Consulta do Tailscale a rodar fora daqui (`mobile_serve::check_serve` com `origem` e `porta`).
/// Devolver sempre, mesmo na falha, em [`MobileController::conferido`]: até lá não há outra.
#[derive(Debug)]
pub struct Conferencia {
    pub origem: String,
    pub porta: Option<u16>,
    ficha: Ficha,
}

#[derive(Debug)]
pub enum Passo {
    /// O `status()` para a tela.
    Pronto(Value),
    Perguntar(Pergunta),
    Ligando(Inicio),
    ConferirServe(Conferencia),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Resumo {
    pub available: bool,
    pub enabled: bool,
}

struct Ambiente<'a, A: App>(&'a A);

impl<A: App> AmbienteEventos for Ambiente<'_, A> {
    fn config(&self) -> Option<Value> {
        Some(self.0.config().clone())
    }
    fn agora(&self) -> Option<f64> {
        Some(self.0.agora())
    }
}

/// `short(id)`: o que a tela conhece de um aparelho.
fn curto(id: &str) -> &str {
    id.get(..12).unwrap_or(id)
}

fn origem(app: &impl App) -> &str {
    app.config()["mobileAccess"]["origin"].as_str().unwrap_or("")
}

fn acesso(app: &mut impl App) -> Option<&mut Map<String, Value>> {
    app.config_mut().get_mut("mobileAccess")?.as_object_mut()
}

fn marcar(app: &mut impl App, ligado: bool) {
    if let Some(a) = acesso(app) {
        a.insert("enabled".into(), ligado.into());
    }
}

fn definir_origem(app: &mut impl App, origem: &str) {
    if let Some(a) = acesso(app) {
        a.insert("origin".into(), origem.into());
    }
}

fn acoes_ligadas(app: &impl App) -> bool {
    app.config()["mobileActionsEnabled"] == true
}

/// Troca a opção e grava; se não gravar, volta ao que era (inclusive ausente).
fn gravar_acoes(app: &mut impl App, ligar: bool) -> Resultado<()> {
    let Some(config) = app.config_mut().as_object_mut() else { return Err(NAO_SALVOU_ACOES) };
    let anterior = config.insert("mobileActionsEnabled".into(), ligar.into());
    if app.salvar().is_ok() {
        return Ok(());
    }
    if let Some(config) = app.config_mut().as_object_mut() {
        match anterior {
            Some(v) => config.insert("mobileActionsEnabled".into(), v),
            None => config.remove("mobileActionsEnabled"),
        };
    }
    Err(NAO_SALVOU_ACOES)
}

/// `createMobileController(...)`.
pub struct MobileController<A: App> {
    disponivel: bool,
    sessao: Option<Sessao<A>>,
    sessoes: u64,
    revisao: u64,
    conferindo: bool,
    /// `dialogSlot.busy`: um só diálogo de ação aberto, mesmo entre sessões. Quem cuida é a fila.
    pub dialogo_de_acao: bool,
}

impl<A: App> MobileController<A> {
    /// `empacotado` e `versao`: só na beta instalada o acesso existe.
    pub fn new(app: &mut A, versao: &str, empacotado: bool) -> Self {
        marcar(app, false);
        MobileController {
            disponivel: empacotado && util::update_channel::resolve(&Value::Null, &versao.into()) == "beta",
            sessao: None,
            sessoes: 0,
            revisao: 0,
            conferindo: false,
            dialogo_de_acao: false,
        }
    }

    /// `stop()`: chamar em bloqueio, troca de senha, restauração de backup e saída.
    pub fn stop(&mut self, app: &mut A) {
        self.revisao += 1;
        marcar(app, false);
        if let Some(mut s) = self.sessao.take() {
            s.eventos.stop();
            s.fechar();
        }
    }

    fn destravado(&self, app: &A) -> bool {
        self.disponivel && !app.fechando() && !app.bloqueado() && app.senha_ligada()
    }

    /// `live(session)`.
    fn viva(&self, app: &A) -> bool {
        self.sessao.as_ref().is_some_and(|s| {
            app.config()["mobileAccess"]["enabled"] == true && self.destravado(app) && s.epoca == app.epoca() && s.origem == origem(app)
        })
    }

    fn vigente(&self, app: &A, ficha: Ficha, confiavel: bool) -> bool {
        ficha.revisao == self.revisao && ficha.epoca == app.epoca() && confiavel && self.destravado(app)
    }

    /// `summary()`. Se a sessão deixou de valer, desliga na hora.
    pub fn summary(&mut self, app: &mut A) -> Resumo {
        if self.sessao.is_some() && self.auth(app).is_none() {
            self.stop(app);
        }
        Resumo { available: self.disponivel, enabled: self.porta().is_some() }
    }

    fn porta(&self) -> Option<u16> {
        self.sessao.as_ref().and_then(|s| s.porta)
    }

    fn status(&mut self, app: &mut A) -> Value {
        let resumo = self.summary(app);
        let (mut aparelhos, mut par) = (Vec::new(), Value::Null);
        if let Some(s) = self.sessao.as_mut().filter(|_| resumo.enabled) {
            aparelhos = s.auth.list().iter().map(|d| {
                json!({ "id": curto(&d.device_id), "issuedAt": out(d.issued_at), "lastUsedAt": out(d.last_used_at), "expiresAt": out(d.expires_at) })
            }).collect();
            par = match s.auth.local_pair() {
                Some(ParLocal::Codigo { code, expires_in }) => json!({ "code": code, "expiresIn": out(expires_in) }),
                Some(ParLocal::Aparelho { id, fingerprint, expires_in }) => json!({ "id": id, "fingerprint": fingerprint, "expiresIn": out(expires_in) }),
                None => Value::Null,
            };
        }
        json!({
            "available": resumo.available, "enabled": resumo.enabled, "origin": origem(app), "port": self.porta(),
            "devices": aparelhos, "pair": par, "actions": acoes_ligadas(app),
        })
    }

    /// `command(name, value, trusted)`. `valor` `None` é `undefined`; `confiavel`: o pedido veio da
    /// tela principal do app, conferida agora.
    pub fn command(&mut self, app: &mut A, nome: &str, valor: Option<&Value>, confiavel: bool) -> Resultado<Passo> {
        if !valid_command(nome, valor) || !confiavel || app.bloqueado() || app.fechando() {
            return Err("Comando inválido.");
        }
        let texto = valor.and_then(Value::as_str).unwrap_or("");
        match nome {
            "mobile-status" => return Ok(Passo::Pronto(self.status(app))),
            "mobile-stop" => {
                self.stop(app);
                return Ok(Passo::Pronto(self.status(app)));
            }
            _ if !self.disponivel => return Err("Disponível apenas na versão beta instalada."),
            "mobile-set-origin" => {
                if texto != origem(app) {
                    self.stop(app);
                    let anterior = origem(app).to_string();
                    definir_origem(app, texto);
                    if app.salvar().is_err() {
                        definir_origem(app, &anterior);
                        return Err("Não foi possível salvar a origem.");
                    }
                }
                return Ok(Passo::Pronto(self.status(app)));
            }
            _ => {}
        }
        if !self.destravado(app) {
            return Err("Configure e desbloqueie a senha do aplicativo.");
        }
        if nome == "mobile-serve-check" {
            if self.conferindo {
                return Err("Verificação em andamento.");
            }
            self.conferindo = true;
            let ficha = Ficha { revisao: self.revisao, epoca: app.epoca() };
            return Ok(Passo::ConferirServe(Conferencia { origem: origem(app).to_string(), porta: self.porta(), ficha }));
        }
        // Daqui em diante um pedido novo cancela a pergunta anterior.
        self.revisao += 1;
        let ficha = Ficha { revisao: self.revisao, epoca: app.epoca() };
        let com_acoes = acoes_ligadas(app);
        let perguntar = |mensagem, detalhe, para| Ok(Passo::Perguntar(Pergunta { mensagem, detalhe, ficha, para }));
        if nome == "mobile-start" {
            let origem = origem(app).to_string();
            if self.sessao.is_some() || !valid_origin(&origem) {
                return Err("Confira a origem HTTPS e se o acesso já está ligado.");
            }
            let detalhe = origem.clone() + if com_acoes {
                "\n\nO celular poderá consultar as contas e pedir ações permitidas (pausar ou retomar a hunt automática e silenciar avisos). Cada ação ainda pede sua confirmação aqui no PC."
            } else {
                "\n\nO celular só poderá consultar as contas; ações pelo celular estão desligadas."
            };
            return perguntar("Ligar o acesso pelo celular?", detalhe, Para::Ligar { origem });
        }
        if nome == "mobile-actions-opt-in" {
            let ligar = valor == Some(&Value::Bool(true));
            if ligar && !com_acoes {
                return perguntar(
                    "Permitir ações pelo celular?",
                    "O celular poderá pedir pausar ou retomar a hunt automática e silenciar avisos. Cada ação ainda pede sua confirmação aqui no PC. Nada é ligado sozinho.".into(),
                    Para::PermitirAcoes,
                );
            }
            if !ligar && com_acoes {
                gravar_acoes(app, false)?;
                if let Some(s) = &mut self.sessao {
                    s.auth.auditoria().cancelar(Cancelamento::OpcaoDesligada);
                }
            }
            return Ok(Passo::Pronto(self.status(app)));
        }
        let ligado = self.summary(app).enabled;
        let Some(s) = self.sessao.as_mut().filter(|_| ligado) else { return Err("Ligue o acesso pelo celular primeiro.") };
        match nome {
            "mobile-pair-open" => {
                let detalhe = format!("Digite o código só no seu celular em {}", s.origem);
                return perguntar("Gerar código para um celular?", detalhe, Para::AbrirPar);
            }
            "mobile-pair-approve" => {
                let campo = |k: &str| valor.and_then(|v| v.get(k)).and_then(Value::as_str);
                let (aparelho, impressao) = s
                    .auth
                    .approval()
                    .filter(|(id, impressao)| Some(curto(id)) == campo("id") && Some(impressao.as_str()) == campo("fingerprint"))
                    .ok_or(VENCIDO)?;
                if valor.is_some_and(|v| v["approve"] == true) {
                    let detalhe = format!("Confira se o celular mostra a mesma impressão: {impressao}") + if com_acoes {
                        ". O celular poderá consultar as contas e pedir ações permitidas (pausar ou retomar a hunt automática e silenciar avisos), sempre com confirmação aqui no PC."
                    } else {
                        ". O celular só poderá consultar as contas; ações pelo celular estão desligadas."
                    };
                    return perguntar("Autorizar este celular?", detalhe, Para::Aprovar { aparelho });
                }
                s.auth.decide(&aparelho, false);
            }
            "mobile-revoke" => {
                let achados: Vec<String> = s.auth.list().into_iter().map(|d| d.device_id).filter(|id| curto(id) == texto).collect();
                let [id] = achados.as_slice() else { return Err("Aparelho não encontrado.") };
                if !s.auth.revoke(id) {
                    return Err("Aparelho não encontrado.");
                }
            }
            "mobile-revoke-all" => s.auth.revoke_all(),
            _ => return Err("Comando inválido."),
        }
        Ok(Passo::Pronto(self.status(app)))
    }

    /// A pessoa respondeu ao diálogo. `sim` só para o botão de confirmar; fechar, cancelar ou falha
    /// ao abrir é `false`.
    pub fn responder(&mut self, app: &mut A, pergunta: Pergunta, sim: bool, confiavel: bool) -> Resultado<Passo> {
        if !sim || !self.vigente(app, pergunta.ficha, confiavel) {
            return Err(CANCELADA);
        }
        match pergunta.para {
            Para::Ligar { origem: pedida } => {
                if self.sessao.is_some() || pedida != origem(app) {
                    return Err(CANCELADA);
                }
                return self.abrir_sessao(app, pedida, pergunta.ficha).map(Passo::Ligando);
            }
            Para::PermitirAcoes => gravar_acoes(app, true)?,
            Para::AbrirPar => {
                let codigo = self.sessao.as_mut().and_then(|s| s.auth.open_pair());
                codigo.ok_or("Aguarde ou remova um aparelho antes de tentar novamente.")?;
            }
            Para::Aprovar { aparelho } => {
                if !self.sessao.as_mut().is_some_and(|s| s.auth.decide(&aparelho, true)) {
                    return Err(VENCIDO);
                }
            }
        }
        Ok(Passo::Pronto(self.status(app)))
    }

    fn abrir_sessao(&mut self, app: &mut A, origem: String, ficha: Ficha) -> Resultado<Inicio> {
        let guarda = Guarda { auditoria: MobileAudit::new(app.log()), acoes: app.acoes() };
        let (relogio, cripto) = (app.relogio(), app.cripto());
        let auth = MobileAuth::new(&origem, relogio, cripto, guarda).map_err(|_| NAO_LIGOU)?;
        let servidor = app.servidor(&origem).map_err(|_| NAO_LIGOU)?;
        self.sessoes += 1;
        let id = self.sessoes;
        let epoca = app.epoca();
        self.sessao = Some(Sessao { id, origem, epoca, porta: None, auth, eventos: MobileEvents::new(), servidor, anunciada: false, fechada: false });
        marcar(app, true);
        Ok(Inicio { ficha, sessao: id })
    }

    /// O servidor começou a escutar em `porta`, ou não conseguiu (`None`).
    pub fn ligado(&mut self, app: &mut A, inicio: Inicio, porta: Option<u16>, confiavel: bool) -> Resultado<Value> {
        // Outra sessão (ou nenhuma) no lugar: a deste pedido já foi fechada.
        let Some(s) = self.sessao.as_mut().filter(|s| s.id == inicio.sessao) else { return Err(NAO_LIGOU) };
        let porta = porta.filter(|p| *p > 0 && !s.fechada);
        if porta.is_some() {
            s.anunciada = true;
            s.auth.auditoria().registrar("on", None);
        }
        if porta.is_none() || !self.vigente(app, inicio.ficha, confiavel) || !self.viva(app) {
            self.stop(app);
            return Err(NAO_LIGOU);
        }
        if let Some(s) = &mut self.sessao {
            s.eventos.start(&Ambiente(app), Some(&json!(TYPES)));
            s.porta = porta;
        }
        Ok(self.status(app))
    }

    /// Fim da consulta do Tailscale. `None`: a consulta não terminou. Resultado de antes de um
    /// bloqueio, parada ou troca de sessão é descartado.
    pub fn conferido(&mut self, app: &mut A, pedido: Conferencia, resultado: Option<Diagnostico>, confiavel: bool) -> Resultado<Diagnostico> {
        self.conferindo = false;
        let vale = self.vigente(app, pedido.ficha, confiavel) && pedido.porta == self.porta() && (self.sessao.is_none() || self.viva(app));
        resultado.filter(|_| vale).ok_or(CANCELADA)
    }

    /// `server.sync()`: a autenticação da sessão, só enquanto ela vale. O servidor chama no começo de
    /// cada pedido e antes de cada resposta; se a sessão deixou de valer, ela é fechada aqui.
    pub fn auth(&mut self, app: &A) -> Option<&mut Auth<A>> {
        let viva = self.viva(app);
        let s = self.sessao.as_mut()?;
        if !viva {
            s.fechar();
        }
        (!s.fechada).then_some(&mut s.auth)
    }

    /// O servidor caiu sozinho (erro no soquete).
    pub fn servidor_caiu(&mut self) {
        if let Some(s) = &mut self.sessao {
            s.fechar();
        }
    }

    /// A cada minuto com o servidor ligado: vence aparelhos mesmo sem pedidos e grava as contagens.
    pub fn minuto(&mut self, app: &A) {
        if let Some(auth) = self.auth(app) {
            auth.list();
            auth.auditoria().auditoria.flush();
        }
    }

    /// `enabled` e `active` da fila de ações: opção ligada e sessão valendo.
    pub fn pode_agir(&self, app: &A) -> bool {
        self.viva(app) && acoes_ligadas(app)
    }

    /// O `snapshot` do servidor: o que o celular lê. `None` se a sessão não vale.
    pub fn snapshot(&self, app: &A, fonte: &dyn Fonte) -> Option<Value> {
        let s = self.sessao.as_ref().filter(|_| self.viva(app))?;
        build_mobile_snapshot(&Entrada {
            enabled: Some(&Value::Bool(true)),
            locked: Some(&Value::Bool(app.bloqueado())),
            config: Some(app.config()),
            fonte,
            events: Some(&Eventos { eventos: &s.eventos, amb: &Ambiente(app), silencio: app }),
            silencio: app,
        })
    }

    /// `forward({ account, type, at })`: um aviso do monitor, sem texto. `conta` de 0 a 3.
    pub fn forward(&mut self, app: &A, conta: u8, tipo: &str, at: f64) {
        if self.porta().is_none() || !self.viva(app) || app.config()["remote"]["types"][tipo] != true {
            return;
        }
        if let Some(s) = &mut self.sessao {
            s.eventos.push(&Ambiente(app), app, Some(&json!({ "account": conta, "type": tipo, "at": out(at) })));
        }
    }
}
