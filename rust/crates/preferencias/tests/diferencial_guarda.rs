//! Diferencial aleatório da guarda de preferências: semente fixa (20261225),
//! fixture gerada por `gerar-diferencial-guarda.cjs` rodando o JS original.
mod comum;

use comum::*;
use preferencias::guarda::{classify_start, start_read, unique_copy_name, Abertura, Guarda};
use registro::js::Js;
use std::cell::Cell;

fn dados() -> Js {
    fixture(include_str!("fixtures/diferencial_guarda.json"))
}

/// Mesma forma do objeto devolvido pelo original.
fn como_js(a: &Abertura) -> String {
    let mut o = Js::obj([
        ("outcome", a.decisao.outcome.into()),
        ("reason", a.decisao.reason.into()),
        ("preserve", a.decisao.preserve.into()),
        ("exists", a.exists.into()),
    ]);
    if let Some(s) = &a.saved {
        o.set("saved", s.clone());
    }
    o.stringify()
}

#[test]
fn aberturas_iguais_ao_original() {
    let d = dados();
    for c in lista(&d, "aberturasLista") {
        let cru = texto(c, "cru");
        let saida = start_read(Ok(cru.as_bytes()));
        assert_eq!(como_js(&saida), texto(c, "saida"), "cru: {cru}");
    }
    for c in lista(&d, "errosLista") {
        let codigo = c.get("codigo").and_then(Js::as_str);
        let saida = start_read(Err(codigo));
        assert_eq!(como_js(&saida), texto(c, "saida"), "{}", c.stringify());
    }
}

#[test]
fn partes_iguais_ao_original() {
    for c in lista(&dados(), "partesLista") {
        let x = classify_start(booleano(c, "exists"), booleano(c, "readable"), booleano(c, "valid"));
        let o = Js::obj([
            ("outcome", x.outcome.into()),
            ("reason", x.reason.into()),
            ("preserve", x.preserve.into()),
        ]);
        assert_eq!(o.stringify(), texto(c, "saida"), "{}", c.stringify());
    }
}

#[test]
fn nomes_iguais_ao_original() {
    for c in lista(&dados(), "nomesLista") {
        let ocupados = num(c, "ocupados") as u32;
        let n = Cell::new(0u32);
        let existe = |_: &str| {
            let v = n.get();
            n.set(v + 1);
            v < ocupados
        };
        let saida = unique_copy_name(texto(c, "base"), texto(c, "carimbo"), existe);
        assert_eq!(saida.as_deref(), campo(c, "saida").as_str(), "{}", c.stringify());
    }
}

#[test]
fn sequencias_iguais_ao_original() {
    for (s, seq) in lista(&dados(), "sequenciasLista").iter().enumerate() {
        let mut g = Guarda::new(texto(seq, "carimbo"));
        let ocupados = num(seq, "ocupados") as u32;
        let n = Cell::new(0u32);
        let mut copia = 0usize;
        for (k, op) in lista(seq, "ops").iter().enumerate() {
            match texto(op, "op") {
                "suspend" => {
                    let motivo = campo(op, "motivo").as_str().unwrap_or("").to_string();
                    g.suspend(motivo.as_str());
                }
                "resume" => g.resume(),
                "canSave" => {}
                "copyName" => {
                    let existe = |_: &str| {
                        let v = n.get();
                        n.set(v + 1);
                        v < ocupados
                    };
                    let tido = g.copy_name(existe);
                    let esperado = lista(seq, "copias")[copia].as_str();
                    copia += 1;
                    assert_eq!(tido.as_deref(), esperado, "seq {s} passo {k}: cópia");
                }
                outro => panic!("op desconhecida: {outro}"),
            }
            let estado = Js::Arr(vec![
                g.suspended().into(),
                g.reason().into(),
                g.can_save().into(),
            ]);
            let esperado = lista(seq, "estados")[k].stringify();
            assert_eq!(estado.stringify(), esperado, "seq {s} passo {k}");
        }
    }
}

/// O original lê 1e999 como Infinity: um preferences.json assim NÃO suspende
/// as gravações (prova do caso que o diferencial achou).
#[test]
fn numero_fora_da_faixa_nao_suspende() {
    let saida = start_read(Ok(br#"{"a":1e999}"#));
    assert_eq!((saida.decisao.outcome, saida.decisao.preserve), ("normal", false));
    assert_eq!(
        como_js(&saida),
        "{\"outcome\":\"normal\",\"reason\":\"\",\"preserve\":false,\"exists\":true,\"saved\":{\"a\":null}}"
    );
}

/// Nomes herdados de `Object.prototype` viram motivo, como `REASONS[next]` no
/// JS (o diferencial achou isso nas sequências suspend/resume).
#[test]
fn suspende_com_nome_herdado_do_prototipo() {
    let mut g = Guarda::new("s");
    g.suspend("hasOwnProperty");
    assert_eq!((g.suspended(), g.reason(), g.can_save()), (true, "hasOwnProperty", false));
    g.resume();
    g.suspend("toString");
    assert_eq!(g.reason(), "toString");
    g.resume();
    g.suspend("reason");
    assert_eq!(g.reason(), "");
    g.resume();
    g.suspend("unreadable");
    assert_eq!(g.reason(), "unreadable");
}

/// Os três casos adversários da pré-revisão, agora na decisão de gravação:
/// JSON inválido continua suspendendo (e preservando o original), o texto da
/// pessoa não vira `null` e chave repetida fica com o último valor.
#[test]
fn casos_adversarios_da_prerevisao() {
    let marcador = "\\u00070:0\\u0007"; // texto escapado no JSON, como no JS
    let cru_invalido = format!("{{1e999:\"{marcador}\"}}");
    let invalido = start_read(Ok(cru_invalido.as_bytes()));
    assert_eq!(invalido.decisao.outcome, "suspended", "{}", como_js(&invalido));
    assert!(invalido.decisao.preserve);

    let cru_normal = format!("{{\"a\":1e999,\"a\":1,\"b\":\"{marcador}\"}}");
    let normal = start_read(Ok(cru_normal.as_bytes()));
    assert_eq!(normal.decisao.outcome, "normal", "{}", como_js(&normal));
    assert_eq!(
        como_js(&normal),
        "{\"outcome\":\"normal\",\"reason\":\"\",\"preserve\":false,\"exists\":true,\"saved\":{\"a\":1,\"b\":\"\\u00070:0\\u0007\"}}"
    );

    let repetida = start_read(Ok(br#"{"a":1e999,"a":1}"#));
    assert_eq!(repetida.decisao.outcome, "normal");
    assert_eq!(
        como_js(&repetida),
        "{\"outcome\":\"normal\",\"reason\":\"\",\"preserve\":false,\"exists\":true,\"saved\":{\"a\":1}}"
    );
}

/// Preferências locais muito fundas não viram valores salvos na abertura: a
/// guarda suspende e preserva (recusa segura antes dos consumidores recursivos;
/// o original aceita — divergência consciente de profundidade, LIMITE_NIVEIS).
#[test]
fn local_muito_fundo_suspende_e_preserva() {
    let cru = format!("{{\"x\":{}0{}}}", "[".repeat(20_000), "]".repeat(20_000));
    let saida = start_read(Ok(cru.as_bytes()));
    assert_eq!((saida.decisao.outcome, saida.decisao.preserve), ("suspended", true));
    assert_eq!(saida.saved, None);
    assert_eq!(saida.exists, true);
}
