mod comum;
use comum::*;
use registro::js::Js;
use suporte::google_login_log::LoginGoogle;

#[test]
fn mesma_contagem_do_js_e_sem_endereco_no_registro() {
    let f = Js::parse(include_str!("fixtures/google_login_log.json")).unwrap();
    for (n, roteiro) in casos(&f, "roteiros").iter().enumerate() {
        let (mut g, mut log, mut paginas) = (LoginGoogle::new(), Anotado::default(), Vec::new());
        for (i, p) in roteiro.as_arr().unwrap().iter().enumerate() {
            if txt(p, "op") == "abrir" {
                paginas.push(g.vigiar(num(p, "id") as i64));
                continue;
            }
            let (pagina, agora, url) = (&mut paginas[num(p, "p") as usize], num(p, "agora"), txt(p, "url"));
            match txt(p, "op") {
                "nav" => g.navegou(&mut log, agora, pagina, url, num(p, "status") as i64),
                _ => g.titulo(&mut log, agora, pagina, txt(p, "titulo"), url),
            }
            let sai = log.tirar();
            assert_eq!(&sai, p.get("sai").unwrap(), "roteiro {n}, passo {i}: {p:?}");
            assert!(!sai.stringify().contains("SEGREDO"));
        }
    }
}
