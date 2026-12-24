mod comum;
use comum::*;
use dados::history::*;
use dados::js::Js;
use dados::tempo::Dia;

fn resultado(r: Result<Historico, &str>) -> Js {
    r.map_or(Js::Null, |h| h.para_js())
}

#[test]
fn validacao_e_migracao_iguais() {
    let f = fixture(include_str!("fixtures/history.json"));
    for c in lista(&f, "chaves") {
        let c = itens(c);
        assert_eq!(valid_day(texto(&c[0])), c[1].truthy(), "{:?}", c[0]);
    }
    let (mut validos, mut invalidos) = (0, 0);
    for c in lista(&f, "migrar") {
        let c = itens(c);
        igual(&resultado(migrate(&c[0])), &c[1], &c[0].stringify());
        if c[1] == Js::Null {
            invalidos += 1;
        } else {
            validos += 1;
        }
    }
    assert!(invalidos >= 40 && validos >= 5);
    for c in lista(&f, "textos") {
        let c = itens(c);
        igual(&resultado(parse(texto(&c[0]))), &c[1], texto(&c[0]));
    }
    let base = migrate(&Js::parse(r#"{"version":2,"days":{},"daily":null,"weekly":null}"#).unwrap()).unwrap().para_js().stringify();
    for c in lista(&f, "tamanhos") {
        let c = itens(c);
        let n = num(&c[0]) as usize;
        let cheio = format!("{base}{}", " ".repeat(n - base.len()));
        assert_eq!(parse(&cheio).is_ok(), c[1].truthy(), "{n} bytes");
    }
}

#[test]
fn visoes_e_csv_identicos() {
    let f = fixture(include_str!("fixtures/history.json"));
    for (n, c) in lista(&f, "visoes").iter().enumerate() {
        let data: Vec<f64> = lista(c, "hoje").iter().map(num).collect();
        let opcoes = Opcoes {
            hoje: Some(Dia::de(data[0] as i64, data[1] as u32, data[2] as i64)),
            contas: campo(c, "contas").as_num(),
            privado: campo(c, "privado").truthy(),
        };
        let entrada = campo(c, "entrada");
        let visao = build(entrada, opcoes).unwrap();
        igual(&visao.para_js(), campo(c, "visao"), &format!("visão {n}"));
        assert_eq!(csv(entrada, opcoes).unwrap(), texto(campo(c, "csv")), "csv {n}");
        let periodos: Vec<Js> = visao.daily[12..].iter().chain(&visao.weekly[6..]).map(|p| period_text(p).into()).collect();
        igual(&Js::Arr(periodos), campo(c, "periodos"), "texto do período");
        assert_eq!(file_name(opcoes.hoje), texto(campo(c, "arquivo")));
    }
    assert_eq!(file_name(None), texto(campo(&f, "semData")));
}

#[test]
fn celulas_e_numeros_iguais() {
    let f = fixture(include_str!("fixtures/history.json"));
    for c in lista(&f, "celulas") {
        let c = itens(c);
        assert_eq!(csv_cell(&c[0]), texto(&c[1]), "{:?}", c[0]);
    }
    for c in lista(&f, "metricas") {
        let c = itens(c);
        // O JSON não distingue -0 de 0 (o original escreve "-0"); coberto à parte.
        if c[0] == Js::Num(0.0) {
            continue;
        }
        assert_eq!(metric_text(&c[0], texto(&c[1])), texto(&c[2]), "{:?} {:?}", c[0], c[1]);
    }
    assert_eq!(metric_text(&Js::Num(-0.0), "xp"), "-0");
    assert_eq!(metric_text(&Js::Num(0.0), "xp"), "0");
}

#[test]
fn zero_nao_e_ausencia() {
    let dia = |a: &str, b: &str| format!(r#"{{"version":2,"days":{{"2026-12-11":[{a},{b},{b},{b}]}},"daily":null,"weekly":null}}"#);
    let opcoes = Opcoes { hoje: Dia::de_chave("2026-12-11"), contas: Some(2.0), privado: false };
    let e = Js::parse(&dia("[0,null,0,0,0]", "[5,null,0,0,0]")).unwrap();
    let total = build(&e, opcoes).unwrap().daily[13].total;
    assert_eq!((total.xp, total.gold, total.kills, total.xp_h), (Some(5.0), None, Some(0.0), None));
}
