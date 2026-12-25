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
    let (mut original_vaza, mut vazou) = (0, Vec::new());
    for c in casos(&f, "hostis") {
        let sai = build_problem_report(c.get("d").unwrap(), Some(0.0), 0);
        let segredos = c.get("segredos").unwrap().as_arr().unwrap();
        if segredos.iter().any(|s| sai.contains(s.as_str().unwrap())) {
            vazou.push(txt(c, "nome"));
        }
        original_vaza += usize::from(segredos.iter().any(|s| txt(c, "js").contains(s.as_str().unwrap())));
    }
    assert!(vazou.is_empty(), "vazou em {}: {vazou:#?}", vazou.len());
    assert!(original_vaza > 0, "a lista precisa conter os casos em que o original deixa passar");
}

/// Letra ou número colado é outra pasta. Com espaço não dá para saber ("João da Silva Junior\x" ou o
/// começo de uma frase): na dúvida, apaga.
#[test]
fn so_letra_colada_diz_que_e_outra_pasta() {
    let d = |linha: &str| {
        let mut d = Js::obj([("home", "D:\\Perfis\\João da Silva".into())]);
        d.set("log", Js::Arr(vec![linha.into()]));
        build_problem_report(&d, Some(0.0), 0)
    };
    assert!(d("em D:\\Perfis\\João da Silva Junior\\x").contains("em %USERPROFILE% Junior\\x"));
    assert!(d("em D:\\Perfis\\João da Silva2").contains("Silva2"));
    assert!(d("em E:\\Perfis\\João da Silva\\x").contains("em E:\\Perfis\\João da Silva\\x"));
}

/// Nome × jeito de escrever as barras × o que vem antes × o que vem depois.
#[test]
fn pasta_do_perfil_some_em_qualquer_contexto() {
    let mut depois: Vec<String> = (' '..='~').filter(|c| !c.is_alphanumeric() && *c != '_').map(|c| format!("{c}x/y z")).collect();
    depois.extend(["", "\\", ".", "\\x", "\\\\x\\\\y", "…", "\u{200b}\\x", "\u{a0}fim", "\n    at x", " ao ler C:\\a\\b", " e/ou"].map(String::from));
    let mut vazou = Vec::new();
    let mut casos = 0;
    for (home, pedacos) in [
        ("D:\\Perfis\\Zacarias", vec!["zacarias"]),
        ("D:\\Perfis\\Zaca  Rias", vec!["zaca", "rias"]),
        ("D:\\Zacárias Ções", vec!["zac", "rias", "ções", "%c3%a7"]),
        ("C:\\Users\\Zaca Rias", vec!["zaca", "rias"]),
        ("/home/zacarias", vec!["zacarias"]),
        ("\\\\srv\\perfis\\Zaca.Rias", vec!["zaca", "rias"]),
    ] {
        let junto = home.split_whitespace().collect::<Vec<_>>().join(" ");
        let url = junto.replace('\\', "/").replace(' ', "%20").replace('á', "%C3%A1").replace('Ç', "%C3%87").replace('õ', "%C3%B5");
        let formas = [home.to_string(), junto.clone(), home.to_uppercase(), junto.replace('\\', "/"), home.replace('\\', "\\\\"), junto.replace('\\', "\\\\\\\\"), url];
        for forma in &formas {
            for antes in ["", "em ", "(", "file:///", "\\\\?\\"] {
                for fim in &depois {
                    casos += 1;
                    let linha = format!("2026 [erro] [app] {antes}{forma}{fim}");
                    let d = Js::obj([("home", home.into()), ("log", Js::Arr(vec![linha.as_str().into()]))]);
                    let sai = build_problem_report(&d, Some(0.0), 0);
                    let sai = sai.lines().find(|l| l.contains("[erro]")).unwrap_or("").to_lowercase();
                    if pedacos.iter().any(|p| sai.contains(p)) {
                        vazou.push(format!("{linha:?} => {sai}"));
                    }
                }
            }
        }
    }
    assert!(vazou.is_empty(), "{} de {casos}: {:#?}", vazou.len(), &vazou.iter().step_by(vazou.len() / 25 + 1).collect::<Vec<_>>());
}
