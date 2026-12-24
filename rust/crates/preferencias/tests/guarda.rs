mod comum;
use comum::*;
use preferencias::gravacao::temporary_path;
use preferencias::guarda::{classify_start, start_read, unique_copy_name, Abertura, Guarda};
use registro::js::Js;

fn dados() -> Js {
    fixture(include_str!("fixtures/guarda.json"))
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
fn abertura_igual_ao_original() {
    for c in lista(&dados(), "aberturas") {
        let leitura = match c.get("cru") {
            Some(cru) => Ok(cru.as_str().unwrap().as_bytes()),
            None => Err(c.get("codigo").and_then(Js::as_str)),
        };
        assert_eq!(como_js(&start_read(leitura)), texto(c, "saida"), "{}", c.stringify());
    }
}

/// O Node trocaria o byte inválido por U+FFFD e seguiria; aqui o original fica preservado.
#[test]
fn utf8_invalido_suspende() {
    let a = start_read(Ok(b"{\"a\":\"\xff\"}"));
    assert_eq!((a.decisao.outcome, a.decisao.preserve, a.saved), ("suspended", true, None));
}

#[test]
fn partes_nomes_e_motivos() {
    let d = dados();
    for c in lista(&d, "partes") {
        let x = classify_start(booleano(c, "exists"), booleano(c, "readable"), booleano(c, "valid"));
        let o = Js::obj([("outcome", x.outcome.into()), ("reason", x.reason.into()), ("preserve", x.preserve.into())]);
        assert_eq!(o.stringify(), texto(c, "saida"));
    }
    for c in lista(&d, "nomes") {
        let ocupados = num(c, "ocupados") as u32;
        let n = std::cell::Cell::new(0u32);
        let existe = |_: &str| {
            let v = n.get();
            n.set(v + 1);
            v < ocupados
        };
        let saida = unique_copy_name(texto(c, "base"), texto(c, "carimbo"), existe);
        assert_eq!(saida.as_deref(), campo(c, "saida").as_str(), "{}", c.stringify());
    }
    for c in lista(&d, "motivos") {
        let mut g = Guarda::new("s");
        g.suspend(c.get("m").and_then(Js::as_str).unwrap_or(""));
        g.suspend("invalid");
        let estado = |g: &Guarda| Js::Arr(vec![g.suspended().into(), g.reason().into(), g.can_save().into()]).stringify();
        assert_eq!(estado(&g), campo(c, "antes").stringify(), "{}", c.stringify());
        g.resume();
        assert_eq!(estado(&g), campo(c, "depois").stringify());
        assert_eq!(g.copy_name(|_| false).as_deref(), campo(c, "copia").as_str());
    }
    assert_eq!(temporary_path("/d/p.json", 7, "00ff00ff00ff"), "/d/p.json.7.00ff00ff00ff.tmp");
}
