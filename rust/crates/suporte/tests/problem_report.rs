mod comum;
use comum::*;
use registro::js::Js;
use suporte::problem_report::{build_problem_report, pulse_label};

fn fixture() -> Js {
    Js::parse(include_str!("fixtures/problem_report.json")).unwrap()
}

#[test]
fn relatorio_igual_ao_do_js() {
    let f = fixture();
    let fuso = num(&f, "fuso") as i32;
    for (n, c) in casos(&f, "casos").iter().enumerate() {
        let sai = build_problem_report(c.get("d").unwrap(), c.get("agora").and_then(Js::as_num), fuso);
        assert_eq!(sai, txt(c, "js"), "caso {n}");
        assert!(!sai.contains("NAO-SAI"), "caso {n}: campo fora do contrato");
    }
    for c in casos(&f, "rotulos") {
        assert_eq!(pulse_label(c.get("c").unwrap()), txt(c, "js"));
    }
}

#[test]
fn nenhum_dado_sensivel_sai() {
    let f = fixture();
    let mut original_vaza = 0;
    for c in casos(&f, "hostis") {
        let sai = build_problem_report(c.get("d").unwrap(), Some(0.0), 0);
        let segredos = c.get("segredos").unwrap().as_arr().unwrap();
        for s in segredos {
            assert!(!sai.contains(s.as_str().unwrap()), "{}: vazou {s:?}\n{sai}", txt(c, "nome"));
        }
        original_vaza += usize::from(segredos.iter().any(|s| txt(c, "js").contains(s.as_str().unwrap())));
    }
    assert!(original_vaza > 0, "a lista precisa conter os casos em que o original deixa passar");
}

#[test]
fn nao_corta_outra_pasta_parecida() {
    let d = |linha: &str| {
        let mut d = Js::obj([("home", "D:\\Perfis\\João da Silva".into())]);
        d.set("log", Js::Arr(vec![linha.into()]));
        build_problem_report(&d, Some(0.0), 0)
    };
    assert!(d("em D:\\Perfis\\João da Silva Junior\\x").contains("em D:\\Perfis\\João da Silva Junior\\x"));
    assert!(d("em D:\\Perfis\\João da Silva2").contains("Silva2"));
    assert!(d("em E:\\Perfis\\João da Silva\\x").contains("em E:\\Perfis\\João da Silva\\x"));
}
