mod comum;
use comum::*;
use registro::js::Js;
use std::collections::HashMap;
use suporte::process_usage::Metrica;
use suporte::windows_memory::{comando, parse, Amostrador, Erro};

fn fixture() -> Js {
    Js::parse(include_str!("fixtures/windows_memory.json")).unwrap()
}

fn inteiros(v: &Js) -> Vec<i64> {
    v.as_arr().unwrap().iter().map(|n| n.as_num().unwrap() as i64).collect()
}

#[test]
fn comando_fixo_so_com_numeros() {
    for c in casos(&fixture(), "comandos") {
        let pids: Vec<i64> = c.get("pids").unwrap().as_arr().unwrap().iter().map(|p| p.as_str().unwrap().parse().unwrap()).collect();
        match (comando(txt(c, "raiz"), &pids), c.get("chamada").unwrap()) {
            (Ok(r), js) => {
                assert_eq!(r.executavel, txt(js, "executavel"));
                assert_eq!(Js::Arr(r.argumentos.into_iter().map(Js::from).collect()), *js.get("argumentos").unwrap());
                let o = js.get("opcoes").unwrap();
                assert_eq!((num(o, "timeout"), num(o, "maxBuffer")), (suporte::windows_memory::PRAZO_MS as f64, suporte::windows_memory::MAX_SAIDA as f64));
            }
            (Err(e), js) => assert_eq!((e, js), (Erro::PidInvalido, &Js::Null)),
        }
    }
    // Sem %SystemRoot% confiável não há comando: o executável jamais sai da pasta atual.
    for raiz in ["", "Windows", "C:", "\\Windows", ".", "\\\\?\\C:\\Windows"] {
        assert!(comando(raiz, &[1]).is_err(), "{raiz}");
    }
}

#[test]
fn contador_estrito() {
    for c in casos(&fixture(), "parses") {
        let sai = match parse(txt(c, "t"), &inteiros(c.get("pids").unwrap())) {
            Ok(v) => {
                let mut v: Vec<_> = v.into_iter().collect();
                v.sort_by_key(|p| p.0);
                Js::Arr(v.into_iter().map(|(p, m)| Js::Arr(vec![(p as f64).into(), m.into()])).collect())
            }
            Err(e) => Js::obj([("erro", e.to_string().into())]),
        };
        assert_eq!(&sai, c.get("sai").unwrap(), "{c:?}");
    }
}

#[test]
fn amostra_vencida_trocada_ou_falha_nunca_e_reutilizada() {
    for (n, roteiro) in casos(&fixture(), "amostras").iter().enumerate() {
        let mut a = Amostrador::new();
        for (i, p) in roteiro.as_arr().unwrap().iter().enumerate() {
            let agora = num(p, "agora");
            match txt(p, "op") {
                "iniciar" => {
                    let m: Vec<Metrica> = p.get("metricas").unwrap().as_arr().unwrap().iter().map(metrica).collect();
                    let js = p.get("pids").filter(|v| **v != Js::Null).map(inteiros);
                    assert_eq!(a.iniciar(&m), js, "roteiro {n}, passo {i}");
                }
                "concluir" => {
                    let valores: HashMap<i64, f64> =
                        p.get("valores").unwrap().as_arr().unwrap().iter().map(|v| (inteiros(v)[0], inteiros(v)[1] as f64)).collect();
                    let valores = if p.get("ok") == Some(&Js::Bool(true)) { Ok(valores) } else { Err(Erro::LeituraIncompleta) };
                    assert_eq!(Some(&Js::Bool(!a.concluir(valores, agora))), p.get("falhou"), "roteiro {n}, passo {i}");
                }
                _ => assert_eq!(&opcional(a.get(&metrica(p.get("m").unwrap()), agora)), p.get("sai").unwrap(), "roteiro {n}, passo {i}"),
            }
        }
    }
}
