mod comum;
use comum::*;
use registro::js::Js;
use suporte::diagnostics::{support_lines, Diagnostico};

fn fixture() -> Js {
    Js::parse(include_str!("fixtures/diagnostics.json")).unwrap()
}

#[test]
fn avisos_no_mesmo_ritmo_do_js() {
    let f = fixture();
    for (n, roteiro) in casos(&f, "roteiros").iter().enumerate() {
        let (mut d, mut log) = (Diagnostico::new(), Anotado::default());
        for (i, p) in roteiro.as_arr().unwrap().iter().enumerate() {
            let (agora, id, a, b) = (num(p, "agora"), num(p, "id") as i64, p.get("a"), p.get("b"));
            match txt(p, "op") {
                "frames" => d.frames(&mut log, agora, id, a, b == Some(&Js::Bool(true))),
                "pause" => d.pause(&mut log, agora, id, a),
                _ => d.hunt(&mut log, agora, id, a.unwrap().as_str().unwrap(), b),
            }
            assert_eq!(&log.tirar(), p.get("sai").unwrap(), "roteiro {n}, passo {i}");
        }
    }
}

#[test]
fn linhas_iguais_e_sem_nome_de_chave_nem_texto_livre() {
    let f = fixture();
    let canario = txt(&f, "canario");
    for (n, c) in casos(&f, "linhas").iter().enumerate() {
        let sai = support_lines(c.get("dados").unwrap());
        let js = sai.map_or(Js::Null, |l| Js::Arr(l.into_iter().map(Js::from).collect()));
        assert_eq!(&js, c.get("sai").unwrap(), "caso {n}");
        assert!(!js.stringify().contains(canario), "caso {n} vazou");
    }
}
