//! Paridade com `src/kick-watch.js`.
mod comum;
use comum::*;
use lives::kick_watch::*;
use monitor::js::numero_json_opt;
use serde_json::{json, Value};

fn relatorio(r: &Relatorio) -> Value {
    json!({ "tab": r.tab, "slug": r.slug, "login": r.login, "loggedIn": r.logged_in, "points": numero_json_opt(r.points), "url": r.url,
        "live": r.live, "playing": r.playing, "hasVideo": r.has_video, "muted": r.muted, "hidden": r.hidden, "approx": r.approx,
        "pointsSource": r.points_source, "version": r.version, "mode": r.mode, "daily": r.daily })
}

#[test]
fn relatorio_limpo() {
    let f = fixture(include_str!("fixtures/kick_watch.json"));
    for c in lista(&f, "brutos") {
        match clean_report(c.get("v").unwrap_or(&Value::Null)) {
            Ok(r) => igual(&relatorio(&r), &c["saida"], &c.to_string()),
            Err(e) => assert_eq!(c["erro"], e, "{c}"),
        }
    }
}

#[test]
fn versoes_e_tipos_que_notificam() {
    let f = fixture(include_str!("fixtures/kick_watch.json"));
    for c in lista(&f, "versoes") {
        let mut w = KickWatch::novo(texto(&c["a"]));
        let ajustes = ajustes(&json!({}));
        let ctx = Contexto { agora: 0.0, ajustes: &ajustes, oficiais: None, vinculado: None };
        w.report(&json!({ "v": c["b"] }), &ctx).unwrap();
        assert_eq!(c["saida"], w.state(&ctx)["outdated"], "{c}");
    }
    let todos = [Tipo::Silent, Tipo::Logout, Tipo::OtherLogin, Tipo::Stopped, Tipo::NoPoints, Tipo::SameLive, Tipo::OffLive, Tipo::TooMany];
    let nomes: Vec<&str> = todos.into_iter().filter(|t| t.notifica()).map(Tipo::nome).collect();
    igual(&json!(nomes), &f["notificam"], "NOTIFY_KINDS");
}

fn ajustes(v: &Value) -> Ajustes {
    Ajustes {
        enabled: v["enabled"] == true,
        auto_switch: v["autoSwitch"] == true,
        auto_reload: v["autoReload"] == true,
        priority_enabled: v["priorityEnabled"] == true,
        priority: v["priority"].clone(),
        daily_reward: v["dailyReward"] != false,
    }
}

#[test]
fn roteiros() {
    let f = fixture(include_str!("fixtures/kick_watch.json"));
    let (mut avisos, mut trocas, mut recargas) = (0, 0, 0);
    for (n, r) in lista(&f, "roteiros").iter().enumerate() {
        let mut w = KickWatch::novo(texto(&r["scriptVersion"]));
        let mut c = json!({});
        for (k, p) in lista(r, "passos").iter().enumerate() {
            // O passo só traz do ambiente o que mudou.
            for (campo, valor) in p["ctx"].as_object().unwrap() {
                c[campo] = valor.clone();
            }
            let onde = format!("roteiro {n} passo {k}: {} {c} {}", p["op"], p["raw"]);
            let ajustes = ajustes(&c["ajustes"]);
            let oficiais: Option<Vec<String>> = c["oficiais"].as_array().map(|l| l.iter().map(|n| texto(n).into()).collect());
            let ctx = Contexto { agora: num(&c["t"]), ajustes: &ajustes, oficiais: oficiais.as_deref(), vinculado: c["vinculado"].as_str() };
            let eventos = if p["op"] == "tick" {
                w.tick(&ctx)
            } else {
                match w.report(&p["raw"], &ctx) {
                    Ok((resposta, eventos)) => {
                        igual(&resposta.valor(), &p["saida"], &onde);
                        trocas += usize::from(resposta.go.is_some());
                        recargas += usize::from(resposta.reload);
                        eventos
                    }
                    Err(e) => {
                        assert_eq!(p["erro"], e, "{onde}");
                        vec![]
                    }
                }
            };
            let eventos: Vec<Value> = eventos.iter().map(|e| match e {
                Evento::Aviso { texto, notificar } => json!([texto, notificar]),
                Evento::Mudou => json!(["mudou"]),
            }).collect();
            avisos += eventos.iter().filter(|e| e[1] == true).count();
            igual(&json!(eventos), &p["eventos"], &onde);
            igual(&json!(w.problem().map(Problema::valor)), &p["problema"], &onde);
            if let Some(estado) = p.get("estado") {
                igual(&w.state(&ctx), estado, &onde);
            }
        }
    }
    assert!(avisos > 200 && trocas > 100 && recargas > 50, "{avisos} {trocas} {recargas}");
}
