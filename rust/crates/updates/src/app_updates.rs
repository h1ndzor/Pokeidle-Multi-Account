//! Porta das partes puras de `src/app-updates.js`: a máquina de estados do atualizador.
//! O updater, o agendador e as notificações entram por parâmetro, como no original.
//! A porta é sequencial e determinística: eventos emitidos durante uma chamada do updater
//! chegam antes da continuação dela (o emit síncrono do mock do JS); a concorrência real
//! de promessas (cancelamento no meio da chamada) não é modelada — ver README.
use crate::js::{self, Js};
use crate::update_channel;

pub const CHECK_EVERY_MS: f64 = 6.0 * 3_600_000.0;
pub const INSTALL_GRACE_MS: f64 = 15_000.0;

const INSTALL_FAILED_MESSAGE: &str = "A instalação não começou. Use Verificar para tentar de novo.";
const FALHA_GERAL: &str = "Não foi possível atualizar. Confira a conexão e tente verificar novamente.";
const CANAL_INDISPONIVEL: &str = "Canal indisponível.";

/// O token de cancelamento da oferta (cancellationToken).
#[derive(Clone, Debug, Default)]
pub struct Token {
    pub cancelado: bool,
}

/// Evento do auto-updater (updater.on(...)), com os valores como vêm.
#[derive(Clone, Debug)]
pub enum Evento {
    CheckingForUpdate,
    UpdateAvailable { versao: Option<Js> },
    UpdateNotAvailable,
    DownloadProgress { percento: Js },
    UpdateDownloaded { versao: Option<Js> },
    Erro { mensagem: String },
}

/// O pedaço do auto-updater que o original usa.
pub trait Updatador {
    /// Atribuição de propriedade (updater.autoDownload = ... etc.).
    fn definir_bandeira(&mut self, nome: &str, valor: bool);
    /// checkForUpdates(): devolve os eventos emitidos durante a chamada e o resultado
    /// da promessa (token de cancelamento, ou a mensagem do erro que rejeitou).
    fn verificar(&mut self) -> (Vec<Evento>, Result<Option<Token>, String>);
    /// downloadUpdate(token): eventos durante a chamada e resultado; o mock pode
    /// cancelar o token por dentro, como o token.cancelled = true do JS.
    fn baixar(&mut self, token: &mut Token) -> (Vec<Evento>, Result<(), String>);
    /// quitAndInstall(true, true).
    fn sair_e_instalar(&mut self) -> Result<(), String>;
    /// prepareInstall(): Err(None) é rejeição sem message (error?.message).
    fn preparar_instalacao(&mut self) -> Result<(), Option<String>>;
}

/// every e delay do original: quem agenda registra; a porta guarda o identificador
/// do prazo. O clearTimeout do original não alcança os mocks: o registro continua disparável.
pub trait Agendador {
    fn cada(&mut self, ms: f64);
    fn depois(&mut self, ms: f64) -> usize;
}

/// O estado que a tela vê (getState, na ordem das chaves do original).
#[derive(Clone, Debug, PartialEq)]
pub struct Estado {
    pub fase: String,
    pub versao: Js,
    pub canal: String,
    pub proxima_versao: Js,
    pub percento: f64,
    pub mensagem: String,
}

impl Estado {
    /// JSON do snapshot. Chave com valor undefined (nextVersion nulo) sai, como no
    /// JSON.stringify do registro do JS; NaN vira null.
    pub fn para_js(&self) -> Js {
        let mut campos: Vec<(String, Js)> = Vec::new();
        campos.push(("phase".into(), Js::Str(self.fase.clone())));
        campos.push(("version".into(), self.versao.clone()));
        campos.push(("channel".into(), Js::Str(self.canal.clone())));
        if self.proxima_versao != Js::Null {
            campos.push(("nextVersion".into(), self.proxima_versao.clone()));
        }
        campos.push(("percent".into(), Js::Num(self.percento)));
        campos.push(("message".into(), Js::Str(self.mensagem.clone())));
        Js::Obj(campos)
    }
}

/// Mudança parcial de estado (set(values)).
#[derive(Default)]
struct Mudanca {
    fase: Option<String>,
    canal: Option<String>,
    proxima_versao: Option<Js>,
    percento: Option<f64>,
    mensagem: Option<String>,
}

/// Number(valor) para os valores que um evento de JSON carrega.
fn js_numero(valor: &Js) -> f64 {
    match valor {
        Js::Null => 0.0,
        Js::Bool(b) => {
            if *b {
                1.0
            } else {
                0.0
            }
        }
        Js::Num(n) => *n,
        Js::Str(s) => texto_para_numero(s),
        Js::Arr(a) => match a.len() {
            0 => 0.0,
            1 => js_numero(&a[0]),
            _ => f64::NAN,
        },
        Js::Obj(_) => f64::NAN,
    }
}

fn texto_para_numero(s: &str) -> f64 {
    let t = js::trim(s);
    if t.is_empty() {
        return 0.0;
    }
    let b = t.as_bytes();
    if b.len() > 2 && b[0] == b'0' && (b[1] == b'x' || b[1] == b'X') && b[2..].iter().all(|c| c.is_ascii_hexdigit()) {
        return u64::from_str_radix(&t[2..], 16).map(|v| v as f64).unwrap_or(f64::NAN);
    }
    let (sem_sinal, negativo) = match b[0] {
        b'+' => (&t[1..], false),
        b'-' => (&t[1..], true),
        _ => (t, false),
    };
    let partes: Vec<&str> = sem_sinal.splitn(2, |c| c == 'e' || c == 'E').collect();
    let mantissa = partes[0];
    let expoente = partes.get(1);
    let (inteiro, fracao) = mantissa.split_once('.').unwrap_or((mantissa, ""));
    let tem_digito = inteiro.bytes().chain(fracao.bytes()).any(|c| c.is_ascii_digit());
    let mantissa_ok = inteiro.bytes().all(|c| c.is_ascii_digit())
        && fracao.bytes().all(|c| c.is_ascii_digit())
        && tem_digito
        && mantissa.matches('.').count() <= 1;
    let expoente_ok = expoente.is_none_or(|e| {
        let corpo = match e.as_bytes().first() {
            Some(b'+') | Some(b'-') => &e[1..],
            _ => *e,
        };
        !corpo.is_empty() && corpo.bytes().all(|c| c.is_ascii_digit())
    });
    if !mantissa_ok || !expoente_ok {
        return f64::NAN;
    }
    let valor: f64 = sem_sinal.parse().unwrap_or(f64::NAN);
    if negativo {
        -valor
    } else {
        valor
    }
}

/// Math.round: meio para cima (para +infinito).
fn js_arredondar(x: f64) -> f64 {
    (x + 0.5).floor()
}

/// Versão textual válida: um texto com algo além de espaços. Ausência, null, não-texto,
/// vazio e só-espaços são inválidos — na oferta e na conclusão, nos dois canais.
fn versao_textual(versao: &Option<Js>) -> Option<&str> {
    match versao {
        Some(Js::Str(s)) if !js::trim(s).is_empty() => Some(s),
        _ => None,
    }
}

/// O erro com que uma versão inválida recusa a oferta. Ausência, null e tipo errado imitam
/// a mensagem de TypeError do V8 para info.version.split (o estável do JS lança); texto
/// vazio o JS aceitaria, e a mensagem própria marca a divergência intencional.
fn mensagem_versao_invalida(versao: &Option<Js>) -> String {
    match versao {
        None => "Cannot read properties of undefined (reading 'split')".into(),
        Some(Js::Null) => "Cannot read properties of null (reading 'split')".into(),
        Some(Js::Str(_)) => "Manifesto do canal não trouxe uma versão textual válida.".into(),
        Some(_) => "info.version.split is not a function".into(),
    }
}

/// createUpdates({ updater, enabled, version, ... }).
pub struct Atualizacoes {
    habilitado: bool,
    motivo_desabilitado: String,
    estado: Estado,
    anunciada: Js,
    travado: bool,
    oferta: Option<Token>,
    transferencia: Option<Token>,
    desarmado: bool,
    saindo: bool,
    prazo_instalacao: Option<usize>,
    versao_falhada: String,
    anunciar: Box<dyn FnMut(Option<&Js>)>,
    ao_erro: Box<dyn FnMut(Option<&str>)>,
    notificar: Box<dyn FnMut()>,
    updatador: Box<dyn Updatador>,
    agendador: Box<dyn Agendador>,
}

impl Atualizacoes {
    #[allow(clippy::too_many_arguments)]
    pub fn criar(
        updatador: Box<dyn Updatador>,
        habilitado: bool,
        versao: Js,
        preferencia: Js,
        motivo_desabilitado: &str,
        anunciar: Box<dyn FnMut(Option<&Js>)>,
        ao_erro: Box<dyn FnMut(Option<&str>)>,
        notificar: Box<dyn FnMut()>,
        agendador: Box<dyn Agendador>,
    ) -> Atualizacoes {
        let mut esta = Atualizacoes {
            habilitado,
            motivo_desabilitado: motivo_desabilitado.to_string(),
            estado: Estado {
                fase: if habilitado { "idle".into() } else { "disabled".into() },
                versao: versao.clone(),
                canal: update_channel::resolve(&preferencia, &versao).to_string(),
                proxima_versao: Js::Str(String::new()),
                percento: 0.0,
                mensagem: if habilitado {
                    "Pronto para verificar atualizações.".into()
                } else {
                    motivo_desabilitado.to_string()
                },
            },
            anunciada: Js::Str(String::new()),
            travado: false,
            oferta: None,
            transferencia: None,
            desarmado: false,
            saindo: false,
            prazo_instalacao: None,
            versao_falhada: String::new(),
            anunciar,
            ao_erro,
            notificar,
            updatador,
            agendador,
        };
        // O original desliga tudo na criação, sem notificar.
        for (nome, valor) in [
            ("autoDownload", false),
            ("autoInstallOnAppQuit", false),
            ("allowPrerelease", false),
            ("allowDowngrade", false),
        ] {
            esta.updatador.definir_bandeira(nome, valor);
        }
        esta
    }

    /// set(values): aplica, recai a bandeira de instalar ao fechar e notifica.
    fn aplicar(&mut self, mudanca: Mudanca) {
        if let Some(fase) = mudanca.fase {
            self.estado.fase = fase;
        }
        if let Some(canal) = mudanca.canal {
            self.estado.canal = canal;
        }
        if let Some(proxima) = mudanca.proxima_versao {
            self.estado.proxima_versao = proxima;
        }
        if let Some(percento) = mudanca.percento {
            self.estado.percento = percento;
        }
        if let Some(mensagem) = mudanca.mensagem {
            self.estado.mensagem = mensagem;
        }
        let pronta = !self.travado && !self.desarmado && self.estado.fase == "ready";
        self.updatador.definir_bandeira("autoInstallOnAppQuit", pronta);
        (self.notificar)();
    }

    fn falha(&mut self) {
        self.aplicar(Mudanca {
            fase: Some("error".into()),
            mensagem: Some(FALHA_GERAL.into()),
            ..Mudanca::default()
        });
    }

    /// installFailed: libera "Verificar" sem repetir a instalação em laço; a versão que
    /// falhou fica lembrada.
    fn instalacao_falhou(&mut self) {
        if self.estado.fase != "installing" {
            return;
        }
        if let Js::Str(s) = &self.estado.proxima_versao {
            if !s.is_empty() {
                self.versao_falhada = s.clone();
            }
        }
        self.limpar_prazo();
        self.aplicar(Mudanca {
            fase: Some("error".into()),
            proxima_versao: Some(Js::Str(String::new())),
            percento: Some(0.0),
            mensagem: Some(INSTALL_FAILED_MESSAGE.into()),
            ..Mudanca::default()
        });
    }

    fn limpar_prazo(&mut self) {
        self.prazo_instalacao = None;
    }

    /// Processa os eventos que o updater emitiu durante a chamada; Err é a exceção que um
    /// tratador lançou (o emit propaga), e interrompe o resto da chamada.
    fn processar(&mut self, eventos: Vec<Evento>) -> Result<(), String> {
        for evento in eventos {
            self.ao_evento(evento)?;
        }
        Ok(())
    }

    /// Os tratadores de updater.on(...).
    pub fn ao_evento(&mut self, evento: Evento) -> Result<(), String> {
        match evento {
            Evento::CheckingForUpdate => {
                if self.estado.fase != "ready" {
                    self.aplicar(Mudanca {
                        fase: Some("checking".into()),
                        mensagem: Some("Verificando novas versões…".into()),
                        ..Mudanca::default()
                    });
                }
            }
            Evento::UpdateAvailable { versao } => {
                if self.estado.fase != "checking" {
                    return Ok(());
                }
                // A porta só aceita a oferta com versão textual válida, nos dois canais:
                // ausência, null, não-texto e vazio recusam antes de armar download (o
                // estável do JS lança com essas; o beta do JS aceita — divergência
                // intencional, ver README).
                let Some(texto_versao) = versao_textual(&versao) else {
                    return Err(mensagem_versao_invalida(&versao));
                };
                // O provedor compara SemVer; recuse também um manifesto pré-release em uma
                // tag final mal rotulada (só no estável, como no JS).
                if self.estado.canal == "stable" && texto_versao.split('+').next().unwrap_or("").contains('-') {
                    self.aplicar(Mudanca {
                        fase: Some("current".into()),
                        proxima_versao: Some(Js::Str(String::new())),
                        mensagem: Some("Nenhuma versão estável mais nova disponível.".into()),
                        ..Mudanca::default()
                    });
                    return Ok(());
                }
                self.aplicar(Mudanca {
                    fase: Some("available".into()),
                    proxima_versao: Some(Js::Str(texto_versao.to_string())),
                    percento: Some(0.0),
                    mensagem: Some(format!("Versão {texto_versao} disponível para baixar.")),
                    ..Mudanca::default()
                });
            }
            Evento::UpdateNotAvailable => {
                if self.estado.fase != "ready" {
                    self.aplicar(Mudanca {
                        fase: Some("current".into()),
                        proxima_versao: Some(Js::Str(String::new())),
                        mensagem: Some("Você está na versão mais recente.".into()),
                        ..Mudanca::default()
                    });
                }
            }
            Evento::DownloadProgress { percento } => {
                if self.estado.fase != "downloading" {
                    return Ok(());
                }
                let bruto = if percento.truthy() { js_numero(&percento) } else { 0.0 };
                let clampado = js_arredondar(bruto).clamp(0.0, 100.0);
                let versao = if self.estado.proxima_versao.truthy() {
                    js::texto(&self.estado.proxima_versao)
                } else {
                    "nova".into()
                };
                self.aplicar(Mudanca {
                    fase: Some("downloading".into()),
                    percento: Some(clampado),
                    mensagem: Some(format!("Baixando a versão {versao} em segundo plano…")),
                    ..Mudanca::default()
                });
            }
            Evento::UpdateDownloaded { versao } => {
                let cancelada = self.transferencia.as_ref().is_some_and(|t| t.cancelado);
                // A porta só confirma o download com versão textual válida, nos dois canais:
                // ausência, null, não-texto e vazio são descartados em silêncio, como a
                // conclusão de outra versão, sem armar a instalação ao fechar (o JS os
                // recusaria só por não casar com a oferta; a recusa aqui vem antes).
                let Some(texto_versao) = versao_textual(&versao) else {
                    return Ok(());
                };
                // info.version !== state.nextVersion: oferta e conclusão são textuais aqui;
                // só o valor igual confirma.
                let versao_js = Js::Str(texto_versao.to_string());
                if self.travado
                    || cancelada
                    || self.estado.fase != "downloading"
                    || versao_js != self.estado.proxima_versao
                {
                    return Ok(());
                }
                // A desarmação vale só para a saída em que aconteceu; a MESMA versão cuja
                // instalação já falhou não rearma a instalação ao fechar.
                self.desarmado = texto_versao == self.versao_falhada;
                let falhou = self.desarmado;
                let mensagem = if falhou {
                    format!("Versão {texto_versao} pronta, mas não instala ao fechar nesta sessão: a tentativa anterior falhou. Use \"⬆ Atualizar\" quando quiser instalar.")
                } else {
                    format!("Versão {texto_versao} pronta. Será instalada ao fechar o app desbloqueado.")
                };
                self.aplicar(Mudanca {
                    fase: Some("ready".into()),
                    proxima_versao: Some(versao_js.clone()),
                    percento: Some(100.0),
                    mensagem: Some(mensagem),
                    ..Mudanca::default()
                });
                if self.anunciada != versao_js {
                    (self.anunciar)(Some(&versao_js));
                    self.anunciada = versao_js;
                }
            }
            Evento::Erro { mensagem } => {
                let cancelada = self.transferencia.as_ref().is_some_and(|t| t.cancelado);
                if cancelada {
                    return Ok(());
                }
                if self.estado.fase == "installing" {
                    // Encerramento já começou: o app está saindo; a tela não precisa de estado novo.
                    if self.saindo {
                        return Ok(());
                    }
                    (self.ao_erro)(Some(&mensagem));
                    self.instalacao_falhou();
                    return Ok(());
                }
                (self.ao_erro)(Some(&mensagem));
                if self.estado.fase != "ready" {
                    self.falha();
                }
            }
        }
        Ok(())
    }

    /// action(name), na ordem do original. Err de dentro dos passos vira o catch externo:
    /// erro no registro e volta para "error".
    fn acao_passo(&mut self, nome: &str) -> Result<(), String> {
        if !self.habilitado || self.travado {
            return Ok(());
        }
        match nome {
            // Um download que falhou é retomado por "Verificar".
            "check" if ["idle", "current", "error"].contains(&self.estado.fase.as_str()) => {
                self.oferta = None;
                self.aplicar(Mudanca {
                    fase: Some("checking".into()),
                    percento: Some(0.0),
                    mensagem: Some("Verificando novas versões…".into()),
                    ..Mudanca::default()
                });
                // Object.assign(updater, channels.flags(state.channel))
                let bandeiras = update_channel::flags(&Js::Str(self.estado.canal.clone()));
                self.updatador
                    .definir_bandeira("allowPrerelease", bandeiras.get("allowPrerelease") == Some(&Js::Bool(true)));
                self.updatador.definir_bandeira("allowDowngrade", false);
                let (eventos, resultado) = self.updatador.verificar();
                // Um throw no meio dos eventos rejeita a promessa: o resultado morre com ele.
                self.processar(eventos)?;
                match resultado {
                    Ok(token) => {
                        if self.estado.fase == "available" {
                            self.oferta = token;
                            self.acao("download");
                        }
                        Ok(())
                    }
                    Err(mensagem) => Err(mensagem),
                }
            }
            "download"
                if self.estado.fase == "available"
                    && self.oferta.is_some()
                    && self.transferencia.is_none() =>
            {
                self.aplicar(Mudanca {
                    fase: Some("downloading".into()),
                    mensagem: Some("Baixando a atualização…".into()),
                    ..Mudanca::default()
                });
                let mut token = self.oferta.clone().unwrap();
                let (eventos, resultado) = self.updatador.baixar(&mut token);
                self.transferencia = Some(token);
                // try { await updater.downloadUpdate(transfer) } catch (e) { if (!transfer.cancelled) throw e }
                let cancelada = self.transferencia.as_ref().is_some_and(|t| t.cancelado);
                let rejeitado = self
                    .processar(eventos)
                    .err()
                    .or(resultado.err())
                    .filter(|_| !cancelada);
                // finally
                if cancelada {
                    self.transferencia = None;
                    self.oferta = None;
                    self.aplicar(Mudanca {
                        fase: Some("idle".into()),
                        proxima_versao: Some(Js::Str(String::new())),
                        percento: Some(0.0),
                        ..Mudanca::default()
                    });
                    if !self.travado {
                        self.acao("check");
                    }
                } else {
                    self.transferencia = None;
                }
                rejeitado.map_or(Ok(()), Err)
            }
            "install" if self.estado.fase == "ready" => {
                self.aplicar(Mudanca {
                    fase: Some("installing".into()),
                    mensagem: Some("Reiniciando para instalar…".into()),
                    ..Mudanca::default()
                });
                // Falha no preparo tem mensagem própria: não vira "problema de conexão".
                if let Err(erro) = self.updatador.preparar_instalacao() {
                    (self.ao_erro)(erro.as_deref());
                    let mensagem = erro
                        .filter(|m| !m.is_empty())
                        .unwrap_or_else(|| INSTALL_FAILED_MESSAGE.to_string());
                    self.aplicar(Mudanca {
                        fase: Some("error".into()),
                        proxima_versao: Some(Js::Str(String::new())),
                        percento: Some(0.0),
                        mensagem: Some(mensagem),
                        ..Mudanca::default()
                    });
                    return Ok(());
                }
                if self.travado || self.estado.fase != "installing" {
                    return Ok(());
                }
                // Exceção síncrona do instalador é falha desta tentativa.
                if let Err(mensagem) = self.updatador.sair_e_instalar() {
                    (self.ao_erro)(Some(&mensagem));
                    self.instalacao_falhou();
                    return Ok(());
                }
                self.limpar_prazo();
                // Se o fechamento não começar, o prazo devolve a tela.
                self.prazo_instalacao = Some(self.agendador.depois(INSTALL_GRACE_MS));
                Ok(())
            }
            _ => Ok(()),
        }
    }

    /// action(name): o catch externo do original.
    pub fn acao(&mut self, nome: &str) {
        if let Err(mensagem) = self.acao_passo(nome) {
            (self.ao_erro)(Some(&mensagem));
            self.falha();
        }
    }

    /// setLocked: o app em uso bloqueia o ciclo; ao desbloquear, retoma.
    pub fn definir_travado(&mut self, valor: bool) {
        self.travado = valor;
        let pronta = !self.travado && !self.desarmado && self.estado.fase == "ready";
        self.updatador.definir_bandeira("autoInstallOnAppQuit", pronta);
        if self.travado && self.transferencia.is_some() && self.estado.fase == "downloading" {
            if let Some(t) = &mut self.transferencia {
                t.cancelado = true;
            }
        }
        if self.travado && self.estado.fase == "installing" {
            self.limpar_prazo();
            self.aplicar(Mudanca { fase: Some("ready".into()), ..Mudanca::default() });
        }
        if !self.travado && self.estado.fase == "available" {
            self.acao("download");
        }
        if !self.travado && self.estado.fase == "idle" {
            self.acao("check");
        }
    }

    /// setChannel: persiste primeiro; se a gravação falha, nada do estado muda.
    /// Err devolve a mensagem do erro que o original lança.
    pub fn definir_canal(
        &mut self,
        valor: &Js,
        persistir: &mut dyn FnMut(&Js) -> Result<(), String>,
    ) -> Result<(), String> {
        if !update_channel::valid(valor)
            || ["checking", "downloading", "installing"].contains(&self.estado.fase.as_str())
        {
            return Err(CANAL_INDISPONIVEL.into());
        }
        persistir(valor)?;
        // Só canal realmente diferente recomeça o ciclo; o mesmo canal não esquece a falha.
        if *valor != Js::Str(self.estado.canal.clone()) {
            self.desarmado = false;
            self.versao_falhada = String::new();
            let canal = match valor {
                Js::Str(s) => s.clone(),
                _ => js::texto(valor),
            };
            let fase = if self.habilitado { "idle" } else { "disabled" };
            let mensagem = if self.habilitado {
                "Canal alterado. Verifique quando quiser.".to_string()
            } else {
                self.motivo_desabilitado.clone()
            };
            self.aplicar(Mudanca {
                fase: Some(fase.into()),
                canal: Some(canal),
                proxima_versao: Some(Js::Str(String::new())),
                percento: Some(0.0),
                mensagem: Some(mensagem),
            });
        }
        Ok(())
    }

    /// markQuitting: o fechamento para instalar começou.
    pub fn marcar_saindo(&mut self) {
        self.saindo = true;
        self.limpar_prazo();
    }

    /// disarmInstall: a versão continua "pronta" na tela, mas sair não instala.
    pub fn desarmar_instalacao(&mut self, mensagem: Option<&str>) {
        self.desarmado = true;
        self.updatador.definir_bandeira("autoInstallOnAppQuit", false);
        if self.estado.fase == "ready" {
            let mensagem = mensagem.map_or(self.estado.mensagem.clone(), String::from);
            self.aplicar(Mudanca { mensagem: Some(mensagem), ..Mudanca::default() });
        }
    }

    /// getState.
    pub fn estado(&self) -> Estado {
        self.estado.clone()
    }

    /// start: primeira verificação logo depois de abrir; depois, a cada 6 horas.
    pub fn iniciar(&mut self) {
        if self.habilitado {
            self.agendador.cada(CHECK_EVERY_MS);
        }
    }

    /// O corpo do tique periódico (void action('check')).
    pub fn tico_periodico(&mut self) {
        self.acao("check");
    }

    /// O corpo do prazo de segurança (installTimer).
    pub fn disparar_prazo(&mut self) {
        self.prazo_instalacao = None;
        if !self.saindo && self.estado.fase == "installing" {
            (self.ao_erro)(Some("O app não fechou para instalar."));
            self.instalacao_falhou();
        }
    }
}
