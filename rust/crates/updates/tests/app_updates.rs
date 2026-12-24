mod comum;

use comum::*;
use std::cell::RefCell;
use std::rc::Rc;
use updates::app_updates::{Agendador, Atualizacoes, Evento, Token, Updatador, CHECK_EVERY_MS, INSTALL_GRACE_MS};
use updates::js::Js;

/// O que o driver do JS registra, na ordem em que acontece.
#[derive(Default)]
struct Registro {
    flags: Vec<Js>,
    chamadas: Vec<Js>,
    anuncios: Vec<Js>,
    erros: Vec<Js>,
    estados: Vec<Js>,
    timers: Vec<f64>,
    salvos: Vec<Js>,
    canal_erros: Vec<Js>,
    notificacoes: u32,
}

impl Registro {
    fn flag(&mut self, nome: &str, valor: bool) {
        self.flags.push(Js::Arr(vec![Js::Str(nome.into()), Js::Bool(valor)]));
    }

    fn para_js(&self) -> Js {
        Js::obj([
            ("flags", Js::Arr(self.flags.clone())),
            ("chamadas", Js::Arr(self.chamadas.clone())),
            ("anuncios", Js::Arr(self.anuncios.clone())),
            ("erros", Js::Arr(self.erros.clone())),
            ("estados", Js::Arr(self.estados.clone())),
            ("timers", Js::Arr(self.timers.iter().map(|t| Js::Num(*t)).collect())),
            ("salvos", Js::Arr(self.salvos.clone())),
            ("canalErros", Js::Arr(self.canal_erros.clone())),
            ("notificacoes", Js::Num(f64::from(self.notificacoes))),
        ])
    }
}

type Reg = Rc<RefCell<Registro>>;

/// O atualizador de mentira: comportamento vem do passo corrente, como no driver do JS.
struct MockUpdatador {
    config: Rc<RefCell<Js>>,
    reg: Reg,
}

fn eventos_do(config: &Js, da_fase: impl Fn(&str) -> bool) -> Vec<Evento> {
    let mut eventos = Vec::new();
    if let Some(Js::Arr(emite)) = config.get("emite") {
        for ev in emite {
            let Some(tipo) = ev.get("tipo").and_then(|t| t.as_str()) else { continue };
            if !da_fase(tipo) {
                continue;
            }
            match tipo {
                "checking-for-update" => eventos.push(Evento::CheckingForUpdate),
                "update-available" => eventos.push(Evento::UpdateAvailable { versao: ev.get("versao").cloned() }),
                "update-not-available" => eventos.push(Evento::UpdateNotAvailable),
                "download-progress" => {
                    eventos.push(Evento::DownloadProgress { percento: ev.get("percento").cloned().unwrap_or(Js::Null) })
                }
                "update-downloaded" => {
                    eventos.push(Evento::UpdateDownloaded { versao: ev.get("versao").cloned() })
                }
                "error" => {
                    if let Some(m) = ev.get("mensagem").and_then(|m| m.as_str()) {
                        eventos.push(Evento::Erro { mensagem: m.to_string() });
                    }
                }
                _ => {}
            }
        }
    }
    eventos
}

fn mensagem_de(config: &Js, chave: &str) -> Option<String> {
    config.get(chave).and_then(|v| v.as_str()).map(String::from)
}

impl Updatador for MockUpdatador {
    fn definir_bandeira(&mut self, nome: &str, valor: bool) {
        self.reg.borrow_mut().flag(nome, valor);
    }

    fn verificar(&mut self) -> (Vec<Evento>, Result<Option<Token>, String>) {
        self.reg.borrow_mut().chamadas.push(Js::Str("check".into()));
        let config = self.config.borrow().clone();
        let eventos = eventos_do(&config, |t| {
            matches!(t, "checking-for-update" | "update-available" | "update-not-available" | "error")
        });
        if let Some(m) = mensagem_de(&config, "erro") {
            return (eventos, Err(m));
        }
        let token = if config.get("semToken").is_some_and(Js::truthy) { None } else { Some(Token::default()) };
        (eventos, Ok(token))
    }

    fn baixar(&mut self, token: &mut Token) -> (Vec<Evento>, Result<(), String>) {
        self.reg.borrow_mut().chamadas.push(Js::Str("download".into()));
        let config = self.config.borrow().clone();
        let eventos = eventos_do(&config, |t| matches!(t, "download-progress" | "update-downloaded" | "error"));
        if config.get("cancelaToken").is_some_and(Js::truthy) {
            token.cancelado = true;
        }
        let resultado = mensagem_de(&config, "erro").map_or(Ok(()), Err);
        (eventos, resultado)
    }

    fn sair_e_instalar(&mut self) -> Result<(), String> {
        let config = self.config.borrow().clone();
        if let Some(m) = mensagem_de(&config, "quitErro") {
            return Err(m);
        }
        self.reg
            .borrow_mut()
            .chamadas
            .push(Js::Str("install silent=true runAfter=true".into()));
        Ok(())
    }

    fn preparar_instalacao(&mut self) -> Result<(), Option<String>> {
        let config = self.config.borrow().clone();
        match config.get("prepareErro") {
            // Rejeição sem message (error?.message || mensagem padrão).
            Some(Js::Null) => Err(None),
            Some(v @ Js::Str(_)) => Err(Some(texto(v))),
            _ => {
                self.reg.borrow_mut().chamadas.push(Js::Str("flush".into()));
                Ok(())
            }
        }
    }
}

struct MockAgendador {
    reg: Reg,
}

impl Agendador for MockAgendador {
    fn cada(&mut self, ms: f64) {
        self.reg.borrow_mut().timers.push(ms);
    }

    fn depois(&mut self, ms: f64) -> usize {
        let mut reg = self.reg.borrow_mut();
        reg.timers.push(ms);
        reg.timers.len() - 1
    }
}

fn rodar(cenario: &Js) -> Js {
    let reg: Reg = Default::default();
    let config: Rc<RefCell<Js>> = Rc::new(RefCell::new(Js::Obj(Vec::new())));
    let habilitado = match campo(cenario, "habilitado") {
        Js::Null => true,
        v => v.truthy(),
    };
    let versao = match campo(cenario, "versao") {
        Js::Null => Js::Str("0.4.0".into()),
        v => v,
    };
    let motivo = match campo(cenario, "motivo") {
        Js::Null => "modo de desenvolvimento".to_string(),
        v => texto(&v),
    };
    let anunciar = {
        let reg = reg.clone();
        Box::new(move |v: Option<&Js>| {
            reg.borrow_mut().anuncios.push(v.cloned().unwrap_or(Js::Null));
        })
    };
    let ao_erro = {
        let reg = reg.clone();
        Box::new(move |m: Option<&str>| {
            reg.borrow_mut()
                .erros
                .push(m.map_or(Js::Null, |m| Js::Str(m.to_string())));
        })
    };
    let notificar = {
        let reg = reg.clone();
        Box::new(move || reg.borrow_mut().notificacoes += 1)
    };
    let mut maquina = Atualizacoes::criar(
        Box::new(MockUpdatador { config: config.clone(), reg: reg.clone() }),
        habilitado,
        versao,
        campo(cenario, "preferencia"),
        &motivo,
        anunciar,
        ao_erro,
        notificar,
        Box::new(MockAgendador { reg: reg.clone() }),
    );

    for passo in lista(cenario, "passos") {
        if let Some(c) = passo.get("config") {
            *config.borrow_mut() = c.clone();
        }
        if let Some(nome) = passo.get("acao").and_then(|a| a.as_str()) {
            maquina.acao(nome);
        }
        if let Some(ev) = passo.get("evento") {
            if let Some(evento) = evento_do(ev) {
                // Evento direto (emit de fora do updater): nenhum cenário lança aqui.
                let _ = maquina.ao_evento(evento);
            }
        }
        if let Some(v) = passo.get("travar") {
            maquina.definir_travado(v.truthy());
        }
        if let Some(canal) = passo.get("canal") {
            let persist_erro = passo.get("persistErro").and_then(|v| v.as_str()).map(String::from);
            let salvos = reg.clone();
            let mut persistir = move |v: &Js| -> Result<(), String> {
                if let Some(m) = &persist_erro {
                    return Err(m.clone());
                }
                salvos.borrow_mut().salvos.push(v.clone());
                Ok(())
            };
            if let Err(mensagem) = maquina.definir_canal(canal, &mut persistir) {
                reg.borrow_mut().canal_erros.push(Js::Str(mensagem));
            }
        }
        if passo.get("saindo").is_some_and(Js::truthy) {
            maquina.marcar_saindo();
        }
        if let Some(desarmar) = passo.get("desarmar") {
            let mensagem = match desarmar {
                Js::Null => None,
                v => Some(texto(v)),
            };
            maquina.desarmar_instalacao(mensagem.as_deref());
        }
        if passo.get("iniciar").is_some_and(Js::truthy) {
            maquina.iniciar();
        }
        if passo.get("tico").is_some() {
            maquina.tico_periodico();
        }
        if passo.get("prazo").is_some() {
            maquina.disparar_prazo();
        }
        if passo.get("estado").is_some_and(Js::truthy) {
            reg.borrow_mut().estados.push(maquina.estado().para_js());
        }
    }

    let saida = reg.borrow().para_js();
    saida
}

fn evento_do(ev: &Js) -> Option<Evento> {
    let tipo = ev.get("tipo").and_then(|t| t.as_str())?;
    match tipo {
        "checking-for-update" => Some(Evento::CheckingForUpdate),
        "update-available" => Some(Evento::UpdateAvailable { versao: ev.get("versao").cloned() }),
        "update-not-available" => Some(Evento::UpdateNotAvailable),
        "download-progress" => {
            Some(Evento::DownloadProgress { percento: ev.get("percento").cloned().unwrap_or(Js::Null) })
        }
        "update-downloaded" => Some(Evento::UpdateDownloaded { versao: ev.get("versao").cloned() }),
        "error" => ev.get("mensagem").and_then(|m| m.as_str()).map(|m| Evento::Erro { mensagem: m.to_string() }),
        _ => None,
    }
}

#[test]
fn constantes_do_original() {
    let f = fixture(include_str!("fixtures/app-updates.json"));
    let constantes = campo(&f, "constantes");
    assert_eq!(CHECK_EVERY_MS, num(&campo(&constantes, "CHECK_EVERY_MS")));
    assert_eq!(INSTALL_GRACE_MS, num(&campo(&constantes, "INSTALL_GRACE_MS")));
}

#[test]
fn cenarios_iguais_ao_original() {
    let f = fixture(include_str!("fixtures/app-updates.json"));
    let cenarios = lista(&f, "cenarios");
    assert!(cenarios.len() >= 40, "cenários: {}", cenarios.len());
    for cenario in cenarios {
        let nome = texto(&campo(cenario, "nome"));
        let tido = rodar(cenario);
        igual(&tido, &campo(cenario, "saida"), &nome);
    }
}
