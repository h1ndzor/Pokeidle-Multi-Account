//! O que as telas recebem: mesmo formato do `state()` de `src/main.js` e das publicações das telas auxiliares.
//!
//! Regra desta versão: o que ainda não existe aparece DESLIGADO, mesmo que o arquivo de preferências diga "ligado".
//! O valor guardado no arquivo não muda.
use crate::catalogo::NAO_DISPONIVEL;
use crate::js::{numero, sim};
use crate::nucleo::{Conta, Nucleo, CONTAS};
use crate::telas::Tela;
use lives::kick_watch::{Ajustes, Contexto, KickWatch};
use lives::lives_runner::LivesRunner;
use lives::twitch_farm::TwitchFarm;
use regras::{objectives, pulse};
use serde_json::{json, Value};
use util::{light_mode, performance_profiles, schedule};

const KICK_PORTA: u16 = 38617;

/// `^\d+(\.\d+){2,3}$`: o que a tela Sobre aceita como versão.
fn versao_limpa(v: &str) -> &str {
    let partes: Vec<&str> = v.split('.').collect();
    let ok = v.len() <= 48 && (3..=4).contains(&partes.len()) && partes.iter().all(|p| !p.is_empty() && p.bytes().all(|b| b.is_ascii_digit()));
    if ok { v } else { "indisponível" }
}

fn saude(c: &Conta) -> Value {
    if !c.aberta {
        return Value::Null;
    }
    let e = c.saude.estado();
    json!({ "problem": e.problem, "message": e.message, "attempts": e.attempts, "nextRetry": e.next_retry })
}

fn pulso(c: &Conta) -> &'static str {
    // Sem leitura do jogo nesta etapa: a conta fica "aguardando", ou com problema se a página falhou.
    if c.saude.estado().problem { "problem" } else { pulse::pulse_of(None) }
}

impl Nucleo {
    fn extensao(&self, qual: &str) -> Value {
        json!({ "installed": false, "version": "", "cockpit": false, "busy": false, "message": NAO_DISPONIVEL,
            "autoUpdate": self.config[qual]["autoUpdate"], "enabled": self.config[qual]["enabled"], "loaded": [false, false, false, false] })
    }

    fn kick(&self) -> Value {
        let k = &self.config["kick"];
        let ajustes = Ajustes { enabled: false, auto_switch: false, auto_reload: false, priority_enabled: false, priority: json!([]), daily_reward: false };
        let vigia = KickWatch::novo("").state(&Contexto { agora: self.mundo.agora(), ajustes: &ajustes, oficiais: None, vinculado: None });
        json!({ "priorityEnabled": false, "priority": k["priority"], "enabled": false, "account": k["account"], "autoSwitch": k["autoSwitch"],
            "autoReload": k["autoReload"], "dailyReward": k["dailyReward"], "bridge": { "listening": false, "error": "", "port": KICK_PORTA },
            "watch": vigia, "bonus": null, "firefox": false })
    }

    fn conta_na_tela(&self, i: usize) -> Value {
        let (c, f) = (&self.contas[i], &self.config);
        let mut v = json!({
            "id": i, "manualEnabled": f["enabled"][i], "hibernated": false, "name": f["names"][i], "color": f["colors"][i], "recovery": null,
            "health": saude(c), "enabled": c.aberta, "muted": f["muted"][i], "zoom": numero(self.zoom_de(i)),
            "zoomMode": if self.selecionada.is_none() { "grid" } else { "ampliada" }, "status": c.situacao, "linkStatus": c.aviso, "browser": "default",
            "sniper": { "enabled": f["sniper"]["enabled"][i], "loaded": false }, "hunt": { "enabled": f["hunt"]["enabled"][i], "loaded": false },
            "autoHunt": { "enabled": false }, "autoHuntV2": null, "ultra": "unknown", "passe": "unknown", "passeAuto": false, "passeRemind": false,
            "daily": { "vote": "desconhecido", "votedAt": f["votedAt"][i], "passe": "desconhecido", "torre": "desconhecida" }, "game": null,
            "torreAuto": { "enabled": false, "alvo": f["torreAuto"]["alvo"][i], "hour": f["torreAuto"]["hour"][i], "remind": false,
                "remindHour": f["torreAuto"]["remindHour"][i], "status": NAO_DISPONIVEL },
            "alerts": { "windows": false, "remote": false }, "torreEscolha": { "enabled": false, "status": "" }, "torre": { "enabled": false, "status": "" },
        });
        v["position"] = f["order"].as_array().and_then(|o| o.iter().position(|x| *x == i)).into();
        v
    }

    pub fn estado(&self) -> Value {
        let (c, agora) = (&self.config, self.mundo.agora());
        let versao = env!("CARGO_PKG_VERSION");
        // O que cada opção faz de verdade agora, para os perfis não dizerem que algo está ligado.
        let efetivo = json!({ "lightMode": c["lightMode"], "economy": false, "keepAwake": false, "memory": { "enabled": false }, "performanceProfile": null });
        let mut memoria = c["memory"].clone();
        memoria["enabled"] = false.into();
        let mut silencio = c["quietHours"].clone();
        silencio["enabled"] = false.into();
        silencio["active"] = false.into();
        let desligados = |v: &Value| Value::Object(v.as_object().into_iter().flatten().map(|(k, _)| (k.clone(), false.into())).collect());
        let diarias: Vec<Value> = (0..CONTAS)
            .map(|i| json!({ "enabled": self.contas[i].aberta, "inMode": i < self.quantas(), "daily": { "vote": "desconhecido", "passe": "desconhecido", "torre": "desconhecida" } }))
            .collect();
        json!({
            "mobileAccess": { "available": false, "enabled": false }, "estritoSites": true, "setupOpen": self.assistente, "shortcuts": c["shortcuts"],
            "shortcutWarning": "", "schedules": schedule::normalize(&Value::Null), "passwordLock": { "enabled": false, "minutes": 0 },
            "performanceProfiles": performance_profiles::describe(&efetivo).unwrap_or_default(), "profile": null, "canUndoProfile": false,
            "focusColumn": c["focusColumn"], "accountMenu": self.menu, "activeAccount": self.selecionada.unwrap_or(self.ultima), "appearance": c["appearance"],
            "rail": c["rail"], "sectionRequest": self.pedido_secao.as_ref().map(|p| json!({ "section": p.secao, "serial": p.serie })),
            "about": { "appVersion": versao, "electron": "não usado", "chrome": versao_limpa(&self.motor), "node": "não usado" }, "appVersion": versao,
            "releaseNotes": null, "twitch": TwitchFarm::novo().state().valor(), "livesApp": LivesRunner::novo().state(), "kick": self.kick(),
            "reportOpen": false, "miniReport": false, "order": self.ordem(), "viewMode": c["viewMode"], "accountCount": self.quantas(), "alerts": false,
            "autoRecover": false, "economy": false, "trayMode": false, "startWithWindows": false, "startWithWindowsSupported": false,
            "lightMode": c["lightMode"], "lightPinned": c["lightPinned"], "keepAwake": false, "sniper": self.extensao("sniper"), "hunt": self.extensao("hunt"),
            "ultra": { "total": 0, "on": 0, "saved": 0, "busy": false }, "passe": { "total": 0, "ready": 0, "busy": false },
            "notify": desligados(&c["notify"]), "quietHours": silencio, "privateAlerts": false, "hiddenEconomy": false,
            "objectives": objectives::view_of(&c["objectives"]["tasks"], &objectives::autos_of(&diarias.into()).into(), agora),
            "alertRules": [], "periodSummary": { "daily": false, "weekly": false, "hour": c["periodSummary"]["hour"] },
            "remote": { "channel": "off", "hasSecret": false, "chat": "", "types": desligados(&c["remote"]["types"]), "status": { "ok": null, "text": "", "at": 0 } },
            "rareLines": [], "memory": memoria,
            "game": { "lives": [], "livesKnown": false, "recent": [], "recentKick": [], "nextDaily": numero(monitor::monitor::next_daily(18.0, agora)) },
            "usage": null, "update": { "phase": "disabled", "version": versao, "channel": "stable", "nextVersion": "", "percent": 0, "message": NAO_DISPONIVEL, "waiting": false },
            "url": c["url"], "selected": self.selecionada, "page": self.pagina, "addressOpen": self.pagina != "contas", "headerHidden": self.barra_oculta,
            "browsers": [], "accounts": (0..CONTAS).map(|i| self.conta_na_tela(i)).collect::<Vec<_>>(),
        })
    }

    fn cartao(&self, i: usize) -> Value {
        let aparencia = &self.config["appearance"];
        let nome = |i: usize| self.config["names"][i].clone();
        if self.selecionada == Some(i) && !self.barra_oculta {
            let recolhida = sim(&self.config["focusColumn"]["collapsed"]);
            let outras: Vec<Value> = self
                .ordem()
                .into_iter()
                .filter(|&x| !recolhida && x != i && self.contas[x].aberta)
                .map(|x| json!({ "id": x, "name": nome(x), "pulse": pulso(&self.contas[x]), "xpH": null }))
                .collect();
            return json!({ "appearance": aparencia, "column": { "collapsed": recolhida, "rows": outras, "shortcut": self.config["shortcuts"]["collapse"] } });
        }
        let mostra = self.selecionada.is_none() && self.plano_leve().1.contains(&i);
        let cartoes: Vec<Value> = mostra
            .then(|| light_mode::card_of(&json!({ "id": i, "name": nome(i), "color": self.config["colors"][i], "state": null })))
            .into_iter()
            .collect();
        json!({ "appearance": aparencia, "cards": cartoes })
    }

    /// O estado que cada tela recebe quando algo muda.
    pub fn publicacao(&self, tela: Tela) -> Value {
        let aparencia = &self.config["appearance"];
        match tela {
            Tela::Principal => self.estado(),
            Tela::Trilho => {
                let vista = objectives::view_of(&self.config["objectives"]["tasks"], &json!([]), self.mundo.agora());
                let contas: Vec<Value> = self
                    .ordem()
                    .into_iter()
                    .filter(|&i| self.contas[i].aberta)
                    .map(|i| json!({ "id": i, "name": self.config["names"][i], "pulse": pulso(&self.contas[i]), "xpText": "—" }))
                    .collect();
                let ativo = match self.pagina {
                    "contas" => "accounts",
                    "painel" => "summary",
                    "objetivos" => "objectives",
                    "atividade" => "activity",
                    "farming" => "twitch",
                    "automacao" => "dailies",
                    _ => "settings",
                };
                json!({ "appearance": aparencia, "collapsed": self.config["rail"]["collapsed"], "active": ativo, "activity": self.atividade,
                    "objectives": objectives::due_today(&vista), "accounts": contas, "compact": self.compacta() })
            }
            Tela::Rodape => json!({ "appearance": aparencia, "total": null, "count": self.contas.iter().filter(|c| c.aberta).count(),
                "version": env!("CARGO_PKG_VERSION"), "reportOpen": false }),
            Tela::Controles => json!({ "appearance": aparencia, "headerHidden": self.barra_oculta }),
            Tela::VoltarAoGrid => json!({ "appearance": aparencia }),
            Tela::Cartao(i) => self.cartao(i),
        }
    }
}
