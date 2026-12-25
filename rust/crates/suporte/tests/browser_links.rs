mod comum;
use comum::*;
use registro::js::Js;
use suporte::browser_links::*;
use suporte::caminho::Estilo;

fn fixture() -> Js {
    Js::parse(include_str!("fixtures/browser_links.json")).unwrap()
}

/// Host internacionalizado: `regras` recusa de propósito o que o Node aceitaria.
fn recusa_conhecida(u: &str) -> bool {
    u.contains("bücher")
}

#[test]
fn endereco_igual_ao_do_node_ou_recusado() {
    let f = fixture();
    let mut recusados = 0;
    for c in casos(&f, "casos") {
        let u = txt(c, "u");
        let js = c.get("href").and_then(Js::as_str);
        let sai = web_url(u).ok();
        if sai.is_none() && js.is_some() {
            assert!(recusa_conhecida(u), "recusou {u:?}");
            recusados += 1;
            continue;
        }
        assert_eq!(sai.as_deref(), js, "{u:?}");
        assert_eq!(Some(&Js::Bool(is_twitch_url(u))), c.get("twitch"), "{u:?}");
        // Um argumento só, sem nada que feche aspas ou separe comando.
        assert!(sai.is_none_or(|h| !h.contains(['"', ' ', '\n', '<', '>'])));
    }
    assert_eq!(recusados, 1);
    assert_eq!(Js::Arr(BROWSER_IDS.iter().map(|s| Js::from(*s)).collect()), *f.get("ids").unwrap());
}

#[test]
fn so_executaveis_conhecidos_em_pastas_absolutas() {
    for c in casos(&fixture(), "deteccoes") {
        let existem = c.get("existem").unwrap().as_arr().unwrap();
        let env = |k: &str| c.get("env").unwrap().get(k).and_then(Js::as_str).map(String::from);
        let sai = detect_browsers(&env, &|p| existem.contains(&Js::from(p)), Estilo::Windows);
        let sai = sai.into_iter().map(|b| Js::Arr(vec![b.id.into(), b.nome.into(), b.executavel.map_or(Js::Null, Js::from)])).collect();
        assert_eq!(&Js::Arr(sai), c.get("sai").unwrap());
    }
    let relativa = detect_browsers(&|_| Some("pasta".into()), &|_| true, Estilo::Windows);
    assert!(relativa.iter().all(|b| b.executavel.is_none()));
}

struct Falso {
    falha: bool,
    chamadas: Vec<Vec<String>>,
}

impl Sistema for Falso {
    fn abrir_no_padrao(&mut self, url: &str) -> Result<(), ()> {
        self.chamadas.push(vec!["padrao".into(), url.into()]);
        if self.falha { Err(()) } else { Ok(()) }
    }
    fn iniciar(&mut self, executavel: &str, argumentos: &[&str]) -> Result<(), ()> {
        self.chamadas.push(std::iter::once(executavel).chain(argumentos.iter().copied()).map(String::from).collect());
        if self.falha { Err(()) } else { Ok(()) }
    }
}

#[test]
fn abre_com_argumentos_separados_e_erro_sem_endereco() {
    let navegadores = [("chrome", Some("C:\\x y\\chrome.exe")), ("edge", None), ("firefox", Some("C:\\ff.exe"))]
        .map(|(id, e)| Navegador { id, nome: "", executavel: e.map(String::from) });
    for c in casos(&fixture(), "aberturas") {
        let u = txt(c, "u");
        if recusa_conhecida(u) {
            continue;
        }
        let mut s = Falso { falha: c.get("falha") == Some(&Js::Bool(true)), chamadas: Vec::new() };
        let sai = open_browser_link(u, txt(c, "b"), &navegadores, &mut s);
        let js: Vec<Vec<String>> = c.get("chamadas").unwrap().as_arr().unwrap().iter()
            .map(|l| l.as_arr().unwrap().iter().filter_map(Js::as_str).map(String::from).collect()).collect();
        assert_eq!(s.chamadas, js, "{c:?}");
        match (sai, c.get("erro").and_then(Js::as_str)) {
            (Ok(()), None) => {}
            // O JS repassa o erro do `new URL` e o do `openExternal`; aqui o texto é fixo.
            (Err(Erro::EnderecoInvalido), Some(m)) => assert!(m == "Invalid URL" || m == Erro::EnderecoInvalido.to_string(), "{m}"),
            (Err(Erro::PadraoFalhou), Some("PadraoFalhou")) => {}
            (Err(e), Some(m)) => assert_eq!(e.to_string(), m),
            (a, b) => panic!("{u}: {a:?} e {b:?}"),
        }
    }
}

/// O Node aceita; `regras` recusa as duas escritas (README).
#[test]
fn host_internacionalizado_e_recusado_nas_duas_escritas() {
    for u in ["https://b\u{fc}cher.example/x", "https://xn--bcher-kva.example/x"] {
        assert_eq!(web_url(u), Err(Erro::EnderecoInvalido), "{u}");
    }
}
