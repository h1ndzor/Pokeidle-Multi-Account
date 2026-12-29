//! O que as telas recebem: mesmo formato do `state()` de `src/main.js` e das publicações das telas auxiliares.
//!
//! Regra desta versão: o que ainda não existe aparece DESLIGADO, mesmo que o arquivo de preferências diga "ligado".
//! O valor guardado no arquivo não muda. A exceção é a agenda, que já se grava pela tela: ela aparece como está guardada.
use crate::avisador::TIPOS_QUE_FALTAM;
use crate::catalogo::NAO_DISPONIVEL;
use crate::extensoes::Qual;
use crate::js::{numero, sim};
use crate::nucleo::{Conta, Nucleo, CONTAS};
use crate::relatorio;
use crate::telas::Tela;
use lives::kick_watch::{Ajustes, Contexto, KickWatch};
use lives::twitch_farm::TwitchFarm;
use regras::{objectives, pulse};
use serde_json::{json, Value};
use updates::release_notes::Linha;
use util::{format, light_mode, performance_profiles};

const KICK_PORTA: u16 = 38617;

/// As novidades pendentes (`releaseNotes.view()`), ou nula.
fn novidades_na_tela(versao: &str, linhas: &[Linha]) -> Value {
    if linhas.is_empty() {
        return Value::Null;
    }
    json!({ "version": versao, "lines": linhas.iter().map(|l| json!({ "bullet": l.bullet, "text": l.text })).collect::<Vec<_>>() })
}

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

fn pulso(c: &Conta, jogo: &Value) -> &'static str {
    if c.saude.estado().problem { "problem" } else { pulse::pulse_of(Some(jogo)) }
}

/// Os atalhos sem o do ULTRA, que saiu das telas e da lista fechada.
fn sem_ultra(v: &Value) -> Value {
    let mut v = v.clone();
    if let Some(o) = v.as_object_mut() {
        o.remove("ultra");
    }
    v
}

impl Nucleo {
    fn kick(&self) -> Value {
        let k = &self.config["kick"];
        let ajustes = Ajustes { enabled: false, auto_switch: false, auto_reload: false, priority_enabled: false, priority: json!([]), daily_reward: false };
        let vigia = KickWatch::novo("").state(&Contexto { agora: self.mundo.agora(), ajustes: &ajustes, oficiais: None, vinculado: None });
        json!({ "priorityEnabled": false, "priority": k["priority"], "enabled": false, "account": k["account"], "autoSwitch": k["autoSwitch"],
            "autoReload": k["autoReload"], "dailyReward": k["dailyReward"], "bridge": { "listening": false, "error": "", "port": KICK_PORTA },
            "watch": vigia, "bonus": null, "firefox": false })
    }

    /// O que se lê do jogo na conta; nulo com a conta desligada ou antes da primeira leitura.
    pub(crate) fn jogo(&self, i: usize) -> Value {
        let c = &self.contas[i];
        if !c.aberta {
            return Value::Null;
        }
        let mut v = c.leitura.na_tela(self.vigiando[i], self.mundo.agora());
        if v.is_object() {
            v["memory"] = c.memoria.map_or(Value::Null, numero);
            v["memoryLimit"] = monitor::monitor::memory_limit(Some(&self.config["memory"]["limitMb"]), c.memoria_base.map(numero).as_ref());
        }
        v
    }

    /// Voto do dia: 24 h desde o último.
    fn voto(&self, i: usize) -> &'static str {
        let c = &self.contas[i];
        let passou = self.mundo.agora() - self.config["votedAt"][i].as_f64().filter(|t| *t > 0.0).unwrap_or(f64::NEG_INFINITY);
        match () {
            _ if c.aberta && c.leitura.voto_disponivel() => "pendente",
            _ if passou < 24.0 * 3_600_000.0 => "feito",
            _ => "desconhecido",
        }
    }

    /// Torre de hoje, como o `torreDia.dayState`: andamento (vista agora), feita (dia guardado) ou desconhecida.
    fn torre_do_dia(&self, i: usize, agora: f64) -> &'static str {
        let c = &self.contas[i];
        if c.aberta && c.leitura.na_torre(agora) {
            return "andamento";
        }
        let hoje = util::game_clock::torre_day_key(agora as i64).ok();
        let feito = self.config["torreAuto"]["done"][i].as_str() == hoje.as_deref() && hoje.is_some();
        if feito { "feita" } else { "desconhecida" }
    }

    /// Selo do Passe na tela: o mesmo `dailyOf` do app atual.
    fn passe_do_dia(&self, i: usize) -> &'static str {
        match self.contas[i].leitura.passe() {
            Some("pronto") => "pendente",
            Some("nada") => "feito",
            Some("fora") => "fora",
            _ => "desconhecido",
        }
    }

    fn conta_na_tela(&self, i: usize) -> Value {
        let (c, f) = (&self.contas[i], &self.config);
        let agora = self.mundo.agora();
        let mut v = json!({
            "id": i, "manualEnabled": f["enabled"][i], "name": f["names"][i], "color": f["colors"][i],
            "recovery": self.caidas[i].as_ref().map(|(motivo, desde)| json!({ "reason": motivo, "since": numero(*desde) })),
            "health": saude(c), "enabled": c.aberta, "muted": f["muted"][i], "zoom": numero(self.zoom_de(i)),
            "zoomMode": if self.selecionada.is_none() { "grid" } else { "ampliada" }, "status": c.situacao, "linkStatus": c.aviso, "browser": "default",
            "hunt": self.extensoes.na_conta(Qual::Hunt, i, f), "passe": c.leitura.passe().unwrap_or("unknown"), "passeRemind": sim(&f["passeRemind"][i]),
            "daily": { "vote": self.voto(i), "votedAt": f["votedAt"][i], "passe": self.passe_do_dia(i), "torre": self.torre_do_dia(i, agora) }, "game": self.jogo(i),
            "torreLembrete": { "remind": sim(&f["torreAuto"]["remind"][i]), "remindHour": f["torreAuto"]["remindHour"][i] },
            "alerts": { "windows": f["accountAlerts"]["windows"][i], "remote": f["accountAlerts"]["remote"][i] },
        });
        v["position"] = f["order"].as_array().and_then(|o| o.iter().position(|x| *x == i)).into();
        v
    }

    pub fn estado(&self) -> Value {
        if self.bloqueado() {
            return json!({ "locked": true });
        }
        let (c, agora) = (&self.config, self.mundo.agora());
        let versao = self.versao.as_str();
        // Com o Windows ainda segurando a suspensão, os perfis também precisam contar com ela ligada.
        let vigente = json!({ "lightMode": c["lightMode"], "economy": c["economy"], "keepAwake": self.acordado(), "memory": c["memory"], "performanceProfile": c["performanceProfile"] });
        let mut silencio = c["quietHours"].clone();
        silencio["active"] = self.em_silencio("").into();
        // Sniper, Kick e Torre automática são de outras etapas: nada avisa por eles ainda.
        let avisos = |v: &Value| {
            let mut v = v.clone();
            TIPOS_QUE_FALTAM.iter().filter(|k| v.get(**k).is_some()).collect::<Vec<_>>().into_iter().for_each(|k| v[*k] = false.into());
            if let Some(o) = v.as_object_mut() { o.remove("sniper"); }
            v
        };
        let diarias: Vec<Value> = (0..CONTAS)
            .map(|i| json!({ "enabled": self.contas[i].aberta, "inMode": i < self.quantas(),
                "daily": { "vote": self.voto(i), "passe": self.passe_do_dia(i), "torre": self.torre_do_dia(i, agora) } }))
            .collect();
        json!({
            "mobileAccess": { "available": false, "enabled": false }, "estritoSites": true, "setupOpen": self.assistente, "shortcuts": sem_ultra(&c["shortcuts"]),
            "shortcutWarning": "", "passwordLock": self.estado_do_bloqueio(),
            // Prévias e perfil ativo sem a recarga por memória: a opção não existe neste app, então nenhuma prévia
            // promete ligá-la e o perfil vale quando o que age de verdade bate com o preset.
            "performanceProfiles": performance_profiles::describe_sem_memoria(&vigente).unwrap_or_default(),
            "profile": performance_profiles::active_sem_memoria(&vigente).ok().flatten().map_or(Value::Null, Value::String),
            "canUndoProfile": self.perfil_desfazer.is_some(),
            "focusColumn": c["focusColumn"], "accountMenu": self.menu, "activeAccount": self.selecionada.unwrap_or(self.ultima), "appearance": c["appearance"],
            "rail": c["rail"], "sectionRequest": self.pedido_secao.as_ref().map(|p| json!({ "section": p.secao, "serial": p.serie })),
            "about": { "appVersion": versao, "electron": "não usado", "chrome": versao_limpa(&self.motor), "node": "não usado" }, "appVersion": versao,
            // As lives no app têm estado próprio nesta versão: o que aparece é o que está rodando.
            "releaseNotes": novidades_na_tela(versao, &self.novidades), "twitch": TwitchFarm::novo().state().valor(), "livesApp": self.lives_estado(), "kick": self.kick(),
            "reportOpen": self.relatorio.is_some(), "miniReport": c["miniReport"], "order": self.ordem(), "viewMode": c["viewMode"], "accountCount": self.quantas(), "alerts": c["alerts"],
            "economy": c["economy"], "trayMode": c["trayMode"], "startWithWindows": c["startWithWindows"], "startWithWindowsSupported": self.mundo.inicio_windows_suportado(),
            "lightMode": c["lightMode"], "lightPinned": c["lightPinned"], "keepAwake": self.acordado(), "hunt": self.extensoes.estado(Qual::Hunt, c),
            "notify": avisos(&c["notify"]), "quietHours": silencio, "privateAlerts": c["privateAlerts"], "hiddenEconomy": c["hiddenEconomy"],
            "objectives": objectives::view_of(&c["objectives"]["tasks"], &objectives::autos_of(&diarias.into()).into(), agora),
            "alertRules": c["alertRules"], "periodSummary": c["periodSummary"],
            "remote": { "channel": c["remote"]["channel"], "hasSecret": self.celular.tem_segredo(), "chat": c["remote"]["chat"], "types": avisos(&c["remote"]["types"]), "status": self.celular.situacao() },
            "rareLines": self.guardados.linhas(), "memory": c["memory"],
            "game": { "lives": [], "livesKnown": false, "recent": self.recentes, "recentKick": [], "nextDaily": numero(monitor::monitor::next_daily(18.0, agora)) },
            "usage": self.uso, "update": { "phase": "disabled", "version": versao, "channel": "stable", "nextVersion": "", "percent": 0, "message": NAO_DISPONIVEL, "waiting": false },
            "url": c["url"], "selected": self.selecionada, "page": self.pagina, "addressOpen": self.pagina != "contas", "headerHidden": self.barra_oculta,
            "browsers": [], "accounts": (0..CONTAS).map(|i| self.conta_na_tela(i)).collect::<Vec<_>>(),
        })
    }

    fn cartao(&self, i: usize) -> Value {
        let aparencia = &self.config["appearance"];
        let nome = |i: usize| self.config["names"][i].clone();
        if let (None, Some((motivo, desde))) = (self.selecionada, &self.caidas[i]) {
            return json!({ "appearance": aparencia, "issue": { "reason": motivo, "since": numero(*desde), "name": nome(i), "id": i } });
        }
        if self.selecionada == Some(i) && !self.barra_oculta {
            let recolhida = sim(&self.config["focusColumn"]["collapsed"]);
            let outras: Vec<Value> = self
                .ordem()
                .into_iter()
                .filter(|&x| !recolhida && x != i && self.contas[x].aberta)
                .map(|x| {
                    let jogo = self.jogo(x);
                    json!({ "id": x, "name": nome(x), "pulse": pulso(&self.contas[x], &jogo), "xpH": jogo["summary"]["xpH"] })
                })
                .collect();
            return json!({ "appearance": aparencia, "column": { "collapsed": recolhida, "rows": outras, "shortcut": self.config["shortcuts"]["collapse"] } });
        }
        let mostra = self.selecionada.is_none() && self.plano_leve().1.contains(&i);
        let cartoes: Vec<Value> = mostra
            .then(|| light_mode::card_of(&json!({ "id": i, "name": nome(i), "color": self.config["colors"][i], "state": self.jogo(i) })))
            .into_iter()
            .collect();
        json!({ "appearance": aparencia, "cards": cartoes })
    }

    /// O estado que cada tela recebe quando algo muda. Nulo: esta tela não recebe nada agora. Travado o app, as que mostram
    /// dados das contas ficam sem notícia, e a principal só sabe que está travado.
    pub fn publicacao(&self, tela: Tela) -> Value {
        if self.bloqueado() && tela != Tela::Principal {
            return Value::Null;
        }
        let aparencia = &self.config["appearance"];
        match tela {
            Tela::Principal => self.estado(),
            Tela::Trilho => {
                let vista = objectives::view_of(&self.config["objectives"]["tasks"], &json!([]), self.mundo.agora());
                let contas: Vec<Value> = self
                    .ordem()
                    .into_iter()
                    .filter(|&i| self.contas[i].aberta)
                    .map(|i| {
                        let jogo = self.jogo(i);
                        let xp = &jogo["summary"]["xpH"];
                        json!({ "id": i, "name": self.config["names"][i], "pulse": pulso(&self.contas[i], &jogo), "xpText": if xp.is_null() { "—".into() } else { format::compact(xp) } })
                    })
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
            Tela::Rodape => json!({ "appearance": aparencia, "total": self.uso["total"], "count": self.contas.iter().filter(|c| c.aberta).count(),
                "version": env!("CARGO_PKG_VERSION"), "reportOpen": self.relatorio.is_some() }),
            Tela::Controles => json!({ "appearance": aparencia, "headerHidden": self.barra_oculta }),
            Tela::VoltarAoGrid => json!({ "appearance": aparencia }),
            Tela::Bloqueio => Value::Null,
            Tela::Cartao(i) => self.cartao(i),
            // `publishReport`: as contas ligadas, na ordem da grade.
            Tela::Relatorio => {
                let cartao = |i: usize| light_mode::card_of(&json!({ "id": i, "name": self.config["names"][i], "color": self.config["colors"][i], "state": self.jogo(i) }));
                let contas: Vec<Value> = self.ordem().into_iter().filter(|&i| self.contas[i].aberta).map(cartao).collect();
                json!({ "appearance": aparencia, "mini": self.config["miniReport"], "privateAlerts": self.config["privateAlerts"], "accounts": contas,
                    "totalMb": relatorio::total_mb(&self.uso) })
            }
        }
    }
}
