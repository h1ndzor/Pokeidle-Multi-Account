mod comum;
use comum::*;
use dados::estoque::*;
use dados::js::{self, Js};

#[test]
fn semantica_de_js_igual() {
    let f = fixture(include_str!("fixtures/js.json"));
    for c in lista(&f, "numeros") {
        let c = itens(c);
        // O JSON grava -0 como 0; String(-0) também é "0".
        assert_eq!(js::numero(num(&c[0])), texto(&c[1]));
    }
    for c in lista(&f, "textos") {
        let c = itens(c);
        assert_eq!(Js::parse(texto(&c[0])).unwrap().stringify(), texto(&c[1]));
    }
    for c in lista(&f, "aparar") {
        let c = itens(c);
        assert_eq!(js::trim(texto(&c[0])), texto(&c[1]), "{:?}", c[0]);
    }
    for c in lista(&f, "ordem") {
        let c = itens(c);
        let mut ids: Vec<&str> = itens(&c[0]).iter().map(texto).collect();
        ids.sort_by(|a, b| comparar_ids(a, b));
        assert_eq!(ids, itens(&c[1]).iter().map(texto).collect::<Vec<_>>());
    }
}

fn ordenado(v: &Js) -> Js {
    match v {
        Js::Obj(c) => {
            let mut c: Vec<_> = c.iter().map(|(k, v)| (k.clone(), ordenado(v))).collect();
            c.sort_by(|a, b| a.0.cmp(&b.0));
            Js::Obj(c)
        }
        Js::Arr(a) => Js::Arr(a.iter().map(ordenado).collect()),
        v => v.clone(),
    }
}

#[test]
fn entradas_hostis_e_duracoes() {
    let f = fixture(include_str!("fixtures/estoque.json"));
    let entradas = lista(&f, "entradas");
    assert!(entradas.len() >= 230);
    for c in entradas {
        let c = itens(c);
        let [bolas, pocoes, revives] = ler_entrada(&c[0]);
        let obtido = Js::obj([("bolas", bolas.para_js()), ("pocoes", pocoes.para_js()), ("revives", revives.para_js())]);
        igual(&ordenado(&obtido), &ordenado(&c[1]), &c[0].stringify());
    }
    for c in lista(&f, "duracoes") {
        let c = itens(c);
        assert_eq!(formatar_duracao(c[0].as_num()), texto(&c[1]), "{:?}", c[0]);
    }
}

#[test]
fn estado_saneado_e_gravado_igual() {
    let f = fixture(include_str!("fixtures/estoque.json"));
    for c in lista(&f, "sanear") {
        let c = itens(c);
        assert_eq!(serializar(&c[0]), c[1].stringify(), "{}", c[0].stringify());
    }
    for c in lista(&f, "textos") {
        let c = itens(c);
        // O que o JS grava, o Rust lê e regrava byte a byte.
        let lido = desserializar(texto(&c[0]));
        assert_eq!(serializar(&lido.para_js()), texto(&c[1]), "{:.80}", texto(&c[0]));
        assert_eq!(desserializar(texto(&c[1])).para_js().stringify(), texto(&c[1]));
    }
}

fn leitores() -> Leitores {
    Leitores([
        Some(Box::new(|l: &Js, _: &Js| l.clone())),
        Some(Box::new(|l: &Js, _: &Js| l.get("p").cloned().unwrap_or_default())),
        Some(Box::new(|l: &Js, _: &Js| l.get("r").cloned().unwrap_or_default())),
    ])
}

#[test]
fn roteiros_em_sequencia() {
    let f = fixture(include_str!("fixtures/estoque.json"));
    let leitores = leitores();
    let mut total = 0;
    for (n, roteiro) in lista(&f, "roteiros").iter().enumerate() {
        let config = campo(roteiro, "config");
        let confirmado = campo(roteiro, "confirmado").truthy();
        // O estado segue do passo anterior: um desvio se acumula e aparece.
        let mut estado = campo(roteiro, "inicial").clone();
        for (i, passo) in lista(roteiro, "passos").iter().enumerate() {
            let entrada = campo(passo, "entrada");
            let agora = relogio(campo(passo, "agora"));
            let novo = if confirmado {
                registrar_confirmado(&estado, entrada, agora, &leitores)
            } else {
                registrar(&estado, entrada, agora, config)
            };
            estado = sanear(&novo.para_js()).para_js();
            let onde = format!("roteiro {n} passo {i}");
            igual(&estado, campo(passo, "estado"), &onde);
            let relatorio = calcular(&novo.para_js(), relogio(campo(passo, "consulta")), config);
            igual(&relatorio.para_js(), campo(passo, "relatorio"), &onde);
            total += 1;
        }
    }
    assert!(total >= 500);
}

#[test]
fn series_longas_cortam_igual() {
    let f = fixture(include_str!("fixtures/estoque.json"));
    for c in lista(&f, "longos") {
        let (n, intervalo, gasto) = (num(campo(c, "n")) as u32, num(campo(c, "intervalo")), num(campo(c, "gasto")));
        let mut estado = estado_inicial();
        let mut agora = 1_798_027_200_000.0; // Date.UTC(2026, 11, 23, 12)
        for i in 0..n {
            let entrada = Js::obj([
                ("balls", Js::obj([("1", (100_000.0 - f64::from(i) * gasto).into())])),
                ("automation", Js::obj([("ballIds", Js::Arr(vec![1.0.into()]))])),
            ]);
            estado = registrar(&estado.para_js(), &entrada, agora, &Js::Null);
            agora += intervalo;
        }
        let amostras = &estado.grupos[0].amostras;
        assert_eq!(amostras.len() as f64, num(campo(c, "amostras")));
        for (obtida, nome) in [(amostras.first(), "primeira"), (amostras.last(), "ultima")] {
            let a = obtida.unwrap();
            igual(&Js::obj([("at", a.at.into()), ("qtd", a.qtd.into())]), campo(c, nome), nome);
        }
        igual(&calcular(&estado.para_js(), agora, &Js::Null).para_js(), campo(c, "relatorio"), "relatório longo");
    }
}

#[test]
fn calculos_sobre_series_montadas() {
    let f = fixture(include_str!("fixtures/estoque.json"));
    let casos = lista(&f, "calculos");
    assert!(casos.len() >= 80);
    for (n, c) in casos.iter().enumerate() {
        let c = itens(c);
        igual(&calcular(&c[0], relogio(&c[1]), &c[2]).para_js(), &c[3], &format!("cálculo {n}"));
    }
}

#[test]
fn zero_nao_e_ausencia() {
    let leitores = leitores();
    let grupo = |qtd: f64| Js::parse(&format!(r#"{{"ativo":true,"itens":[{{"id":"1","qtd":{qtd}}}]}}"#)).unwrap();
    let entrada = Js::obj([("balls", grupo(0.0)), ("items", Js::obj([])), ("automation", Js::obj([]))]);
    let r = calcular(&registrar_confirmado(&Js::Null, &entrada, 1000.0, &leitores).para_js(), 1000.0, &Js::Null);
    assert_eq!(r.grupos[0].duracao_texto, "zerado");
    assert_eq!(r.grupos[0].aviso, Some(Aviso::Zerado));
    assert!(r.grupos[1].itens.is_empty() && r.grupos[1].aviso.is_none());
}
