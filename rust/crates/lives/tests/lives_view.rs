//! Paridade com `src/lives-view.js`: repete os roteiros e compara comandos e estado por passo.
mod comum;
use comum::*;
use lives::lives_recompensas::ScriptRecompensa;
use lives::lives_view::*;
use serde_json::{json, Value};

fn script(s: Script) -> Value {
    match s {
        Script::Qualidade { ligada } => json!(["qualidade", ligada]),
        Script::Estado => json!(["estado"]),
        Script::Recompensa(ScriptRecompensa::Saldo { .. }) => json!(["recompensa", "mostrarPontos", null]),
        Script::Recompensa(ScriptRecompensa::Bau { .. }) => json!(["recompensa", "autoBau", null]),
        Script::Recompensa(ScriptRecompensa::Daily { follow }) => json!(["recompensa", "dailyKick", follow]),
        Script::Conferencia(_) => unreachable!("o app atual não confere o clique"),
    }
}

/// O comando no formato do gerador.
fn efeito(c: &Comando) -> Value {
    match c {
        Comando::Mostrar => json!(["mostrar"]),
        Comando::Titulo(t) => json!(["titulo", t]),
        Comando::Carregar { op, prazo_ms: Some(ms) } => json!(["carregar", op, ms]),
        Comando::Carregar { op, prazo_ms: None } => json!(["carregar", op]),
        Comando::Executar { op, script: s, prazo_ms } => json!(["executar", op, script(*s), prazo_ms]),
        Comando::InserirCss { op, css } => json!(["inserirCss", op, css]),
        Comando::RemoverCss { op, chave } => json!(["removerCss", op, format!("css{chave}")]),
        Comando::Recarregar => json!(["recarregar"]),
        Comando::Destruir => json!(["destruir"]),
        Comando::Fechou(f) => json!(["fechou", f.failed, { "ready": f.ready, "stalled": f.stalled }]),
        Comando::Resposta { op, valor: Ok(Some(v)) } => json!(["resposta", op, { "ok": v }]),
        Comando::Resposta { op, valor: Ok(None) } => json!(["resposta", op, {}]),
        Comando::Resposta { op, valor: Err(()) } => json!(["resposta", op, { "falhou": true }]),
    }
}

fn efeitos(c: &[Comando]) -> Value {
    Value::Array(c.iter().map(efeito).collect())
}

/// Executa um passo; o segundo valor é o que a chamada devolveu (`valor`, `pedido` ou `erro`).
fn passo(j: &mut Janela, p: &Value, estilos: &[u64]) -> (Vec<Comando>, Value) {
    let carregando = p["carregando"] == true;
    let n = p["n"].as_u64().unwrap_or(0);
    let pedido = |r: Result<(u64, Vec<Comando>), &str>| match r {
        Ok((op, c)) => (c, json!({ "pedido": op })),
        Err(e) => (vec![], json!({ "erro": e })),
    };
    let comandos = match texto(&p["op"]) {
        "url" => {
            j.definir_url(texto(&p["url"]));
            vec![]
        }
        "navegou" => {
            j.definir_url(texto(&p["url"]));
            j.navegou()
        }
        "terminou" => j.terminou_de_carregar(),
        "caiu" => j.falhar(),
        "travou" => j.sem_resposta(),
        "fechada" => j.fechou(),
        "destruir" => j.destruir(),
        "opcoes" => j.set_options(&p["v"]),
        "ler" => {
            return match j.ler() {
                Ok((Leitura::Desconhecido, c)) => (c, json!({ "valor": "desconhecido" })),
                Ok((Leitura::Pedida(op), c)) => (c, json!({ "pedido": op })),
                Err(e) => (vec![], json!({ "erro": e })),
            }
        }
        "recompensa" => return pedido(j.recompensa(texto(&p["acao"]), p["follow"] == true, carregando)),
        "recarregar" => {
            let (pode, c) = j.recarregar(carregando);
            return (c, json!({ "valor": pode }));
        }
        "vencer" => j.venceu(n),
        "responder" if estilos.contains(&n) => j.estilo_respondeu(n, if p["falha"] == true { Err(()) } else { Ok(n) }),
        "responder" => j.respondeu(n, if p["falha"] == true { Err(()) } else { Ok(p.get("v").cloned()) }),
        op => panic!("{op}"),
    };
    (comandos, json!({}))
}

#[test]
fn roteiros() {
    let f = fixture(include_str!("fixtures/lives_view.json"));
    let (mut css, mut travadas) = (0, 0);
    for (n, r) in lista(&f, "roteiros").iter().enumerate() {
        let i = &r["inicio"];
        let aberta = Janela::abrir(&i["alvo"], i["qualidade"] == true, i.get("opcoes"));
        let (mut j, comandos) = match aberta {
            Ok(ok) => ok,
            Err(e) => {
                assert_eq!(i["erro"], e, "roteiro {n}: {i}");
                continue;
            }
        };
        assert!(i.get("erro").is_none(), "roteiro {n}: {i}");
        igual(&efeitos(&comandos), &i["efeitos"], &format!("roteiro {n}: abertura"));
        assert_eq!(i["url"], j.url());
        let login = i["janela"]["skipTaskbar"] == false;
        let mut opcoes = j.opcoes_da_janela();
        opcoes["parent"] = if login { json!("mae") } else { Value::Null };
        igual(&opcoes, &i["janela"], &format!("roteiro {n}: opções"));
        let mut estilos = vec![];
        for (k, p) in lista(r, "passos").iter().enumerate() {
            let onde = format!("roteiro {n} passo {k}: {p}");
            let (comandos, saida) = passo(&mut j, p, &estilos);
            for c in &comandos {
                match c {
                    Comando::InserirCss { op, .. } | Comando::RemoverCss { op, .. } => estilos.push(*op),
                    Comando::Fechou(f) if f.stalled => travadas += 1,
                    _ => {}
                }
            }
            igual(&efeitos(&comandos), &p["efeitos"], &onde);
            for campo in ["valor", "erro", "pedido"] {
                igual(&saida[campo], &p[campo], &onde);
            }
            assert_eq!(p["pronta"], j.is_ready(), "{onde}");
            assert_eq!(p["pid"].as_f64(), j.pid(4321.0), "{onde}");
            let url = lista(r, "passos")[..=k].iter().rev().find_map(|p| p["url"].as_str()).unwrap_or("");
            for (tipo, url) in [("mainFrame", url), ("image", "https://a.jtvnw.net/x.png"), ("media", "https://a.ttvnw.net/x"), ("xhr", "https://web.kick.com/a")] {
                assert_eq!(p["cancela"][tipo], cancelar_requisicao(Some(&j), tipo, url), "{tipo} {onde}");
            }
        }
        css += estilos.len();
    }
    assert!(css > 200 && travadas > 10, "{css} {travadas}");
    assert!(cancelar_requisicao(None, "image", "https://kick.com/"));
}

#[test]
fn navegacao_e_limpeza() {
    let f = fixture(include_str!("fixtures/lives_view.json"));
    for c in lista(&f, "nav") {
        let (j, _) = Janela::abrir(&c["alvo"], false, None).unwrap();
        assert_eq!(c["saida"], j.bloquear_navegacao(texto(&c["url"]), c["principal"].as_bool()), "{c}");
    }
    for c in lista(&f, "limpezas") {
        let r: Vec<bool> = lista(c, "r").iter().map(|b| *b == true).collect();
        assert_eq!(c["erro"].as_str(), clear_lives(&r).err(), "{c}");
    }
}
