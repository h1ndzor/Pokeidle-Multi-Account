mod comum;
use comum::*;
use registro::js::Js;
use suporte::mobile_audit::MobileAudit;

#[test]
fn mesmas_linhas_do_js_e_sem_identificador() {
    let f = Js::parse(include_str!("fixtures/mobile_audit.json")).unwrap();
    for (n, roteiro) in casos(&f, "roteiros").iter().enumerate() {
        let mut a = MobileAudit::new(Anotado::default());
        for (i, p) in roteiro.as_arr().unwrap().iter().enumerate() {
            let t = |k: &str| p.get(k).and_then(Js::as_str);
            match txt(p, "evento") {
                "FLUSH" => a.flush(),
                evento => a.record(evento, t("id"), t("detalhe")),
            }
            let sai = a.log().tirar();
            assert_eq!(&sai, p.get("sai").unwrap(), "roteiro {n}, passo {i}: {p:?}");
            assert!(!sai.stringify().contains("SECRETO"));
        }
    }
}
