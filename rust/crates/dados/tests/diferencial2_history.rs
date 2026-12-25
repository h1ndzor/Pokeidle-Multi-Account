mod comum;
use comum::*;
use dados::history::*;
use dados::js::Js;
use dados::tempo::Dia;

fn resultado(r: Result<Historico, &str>) -> Js {
    r.map_or(Js::Null, |h| h.para_js())
}

#[test]
fn diferencial2_igual_ao_original() {
    let f = fixture(include_str!("fixtures/diferencial2_history.json"));
    assert_eq!(num(&f.get("seed").expect("seed")), 20261225.0);

    let chaves = lista(&f, "chaves");
    for (i, c) in chaves.iter().enumerate() {
        let c = itens(c);
        assert_eq!(valid_day(texto(&c[0])), c[1].truthy(), "chave {i}: {:?}", c[0]);
    }
    assert!(chaves.len() >= 400, "chaves: {}", chaves.len());

    let mut validos = 0;
    let mut com_dias = 0;
    for (i, c) in lista(&f, "migrar").iter().enumerate() {
        let c = itens(c);
        let tido = migrate(&c[0]);
        igual(&resultado(tido.clone()), &c[1], &format!("migrar {i}: {}", c[0].stringify()));
        if let Ok(hst) = &tido {
            validos += 1;
            if !hst.dias.is_empty() {
                com_dias += 1;
            }
        }
    }
    // Caminho feliz também nos 112 visões (bom() válido agregando) e nos casos de texto.
    assert!(validos >= 40, "migrar validos: {validos}");
    assert!(com_dias >= 30, "migrar com dias gravados: {com_dias}");

    let mut textos_validos = 0;
    for (i, c) in lista(&f, "textos").iter().enumerate() {
        let c = itens(c);
        igual(&resultado(parse(texto(&c[0]))), &c[1], &format!("texto {i}: {:?}", texto(&c[0])));
        if c[1] != Js::Null {
            textos_validos += 1;
        }
    }
    assert!(textos_validos >= 60, "textos aceitos: {textos_validos}");

    let mut visoes_validas = 0;
    let mut visoes_privadas = 0;
    for (i, c) in lista(&f, "visoes").iter().enumerate() {
        let data: Vec<f64> = lista(c, "hoje").iter().map(num).collect();
        let hoje = Dia::de(data[0] as i64, data[1] as u32, data[2] as i64);
        let opcoes = Opcoes {
            hoje: Some(hoje),
            contas: campo(c, "contas").as_num(),
            privado: campo(c, "privado").truthy(),
        };
        let entrada = campo(c, "entrada");
        let tido = build(entrada, opcoes);
        if tido.is_ok() {
            visoes_validas += 1;
            if opcoes.privado {
                visoes_privadas += 1;
            }
        }
        igual(&tido.clone().map_or(Js::Null, |v| v.para_js()), campo(c, "visao"), &format!("visao {i}"));
        assert_eq!(csv(entrada, opcoes).ok().as_deref(), campo(c, "csv").as_str(), "csv {i}");
        assert_eq!(
            Some(file_name(Some(hoje)).as_str()),
            campo(c, "arquivo").as_str(),
            "arquivo {i}"
        );
        match (&tido, campo(c, "periodos")) {
            (Ok(v), Js::Arr(esp)) => {
                // Ordem do original (slice(-2)): [penúltimo, último] no daily e no weekly.
                let d = v.daily.len();
                let s = v.weekly.len();
                let periodos: Vec<Js> = [&v.daily[d - 2], &v.daily[d - 1], &v.weekly[s - 2], &v.weekly[s - 1]]
                    .iter().map(|p| period_text(p).into()).collect();
                igual(&Js::Arr(periodos), &Js::Arr(esp.to_vec()), &format!("periodos {i}"));
            }
            (Err(_), Js::Null) => {}
            outro => panic!("periodos {i}: caso estranho {:?}", outro.1),
        }
    }
    assert!(lista(&f, "visoes").len() >= 80, "visoes: {}", lista(&f, "visoes").len());
    assert!(visoes_validas >= 60, "visões aceitas: {visoes_validas}");
    assert!(visoes_privadas >= 10, "visões privadas aceitas: {visoes_privadas}");

    for (i, c) in lista(&f, "celulas").iter().enumerate() {
        let c = itens(c);
        assert_eq!(csv_cell(&c[0]), texto(&c[1]), "celula {i}: {}", c[0].stringify());
    }

    for (i, c) in lista(&f, "metricas").iter().enumerate() {
        let c = itens(c);
        assert_eq!(metric_text(&c[0], texto(&c[1])), texto(&c[2]), "metrica {i}: {} / {}", c[0].stringify(), texto(&c[1]));
    }
}