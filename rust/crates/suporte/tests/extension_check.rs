mod comum;
#[path = "comum/disco.rs"]
mod disco;
use comum::*;
use disco::DiscoFalso;
use registro::js::Js;
use suporte::caminho::Estilo::{Posix, Windows};
use suporte::extension_check::*;

fn fixture() -> Js {
    Js::parse(include_str!("fixtures/extension_check.json")).unwrap()
}

fn sim(c: &Js) -> bool {
    c.get("sai") == Some(&Js::Bool(true))
}

#[test]
fn caminhos_e_pastas_como_no_js() {
    let f = fixture();
    for c in casos(&f, "locais") {
        assert_eq!(c.get("v").unwrap().as_str().is_some_and(local), sim(c), "{c:?}");
    }
    for c in casos(&f, "pastas") {
        let mut d = DiscoFalso::novo(Posix, &casos(&f, "base")[0], None);
        assert_eq!(directory(txt(c, "p"), Posix, &mut d).is_ok(), sim(c), "{c:?}");
    }
    let mut d = DiscoFalso::novo(Windows, &Js::Arr(vec![]), None);
    for p in ["relativo", "C:x", "\\x", "\\\\?\\C:\\x", "C:\\a\\..\\b", ""] {
        assert_eq!(directory(p, Windows, &mut d), Err(Erro::Invalida), "{p}");
    }
}

#[test]
fn arvore_sem_links_e_dentro_dos_limites() {
    for c in casos(&fixture(), "arvores") {
        let mut a = c.get("a").unwrap().clone();
        if let (Js::Arr(itens), Some(n)) = (&mut a, c.get("muitos").and_then(Js::as_num)) {
            itens.extend((0..n as u32).map(|i| Js::Arr(vec![format!("/r/f{i}").into(), Js::obj([("t", "f".into())])])));
        }
        let mut d = DiscoFalso::novo(Posix, &a, c.get("falhas"));
        assert_eq!(inspect_tree("/r", Posix, &mut d).is_ok(), sim(c), "{}", txt(c, "nome"));
    }
}

#[test]
fn manifesto_igual_ao_do_js() {
    for c in casos(&fixture(), "manifestos") {
        let mut d = DiscoFalso::novo(Posix, &Js::parse(r#"[["/",{"t":"d"}],["/r",{"t":"d"}]]"#).map(|mut a| {
            if let Js::Arr(i) = &mut a {
                i.push(Js::Arr(vec!["/r/manifest.json".into(), c.get("no").unwrap().clone()]));
            }
            a
        }).unwrap(), None);
        let sai = read("/r", Posix, &mut d);
        assert_eq!(sai.as_ref().ok().map(Js::stringify).as_deref(), c.get("sai").and_then(Js::as_str), "{c:?}");
        if let Err(e) = sai {
            assert!(!e.to_string().contains('/'), "erro com caminho");
        }
    }
}

#[test]
fn identidade_nunca_aceita_o_que_o_node_recusa() {
    let mut a_mais = Vec::new();
    for c in casos(&fixture(), "identidades") {
        let t = |k: &str| c.get(k).and_then(Js::as_str);
        let sai = identity(c.get("m").unwrap(), t("esperado"), t("navegador")).is_ok();
        if sai != sim(c) {
            assert!(!sai, "aceitou {}", txt(c, "nome"));
            a_mais.push(txt(c, "nome").split(" com").next().unwrap().to_string());
        }
    }
    a_mais.dedup();
    println!("{a_mais:?}");
    // Tipos e formas de chave que a Web Store não gera: recusados de propósito (README).
    for nome in &a_mais {
        assert!(["p384", "ed25519", "pss", "n_par", "n_negativo", "n_zero", "n_pequeno", "e_um", "e_par", "e_negativo", "e_zero", "e_grande", "n_zeros", "sem_nulo", "sobra_dentro", "bits_1", "sobra_fora", "byte_a_mais", "parametro_trocado"].contains(&nome.as_str()), "{nome}");
    }
}

/// O `JSON.parse` lê estes três; aqui são recusados, nunca lidos diferente (README).
#[test]
fn manifesto_que_so_o_js_le_e_recusado() {
    let ler = |extra: &str| {
        let texto = format!(r#"{{"manifest_version":3,"name":"Rotom Sniper","version":"1.0","x":{extra}}}"#);
        let arvore = Js::Arr(vec![
            Js::Arr(vec!["/".into(), Js::obj([("t", "d".into())])]),
            Js::Arr(vec!["/r".into(), Js::obj([("t", "d".into())])]),
            Js::Arr(vec!["/r/manifest.json".into(), Js::obj([("t", "f".into()), ("c", texto.as_str().into())])]),
        ]);
        read("/r", Posix, &mut DiscoFalso::novo(Posix, &arvore, None))
    };
    assert!(ler("1").is_ok());
    let fundo = "[".repeat(200) + &"]".repeat(200);
    for extra in ["1e400", r#""\ud800""#, &fundo] {
        assert_eq!(ler(extra), Err(Erro::Invalida), "{extra}");
    }
}

fn ler_manifesto_com_chave_repetida(extra: &str) -> Result<Js, Erro> {
    let texto = format!(r#"{{"manifest_version":3,"name":"Rotom Sniper","version":"1.0","x":{extra},"x":1}}"#);
    let arvore = Js::Arr(vec![
        Js::Arr(vec!["/".into(), Js::obj([("t", "d".into())])]),
        Js::Arr(vec!["/r".into(), Js::obj([("t", "d".into())])]),
        Js::Arr(vec!["/r/manifest.json".into(), Js::obj([("t", "f".into()), ("c", texto.as_str().into())])]),
    ]);
    read("/r", Posix, &mut DiscoFalso::novo(Posix, &arvore, None))
}

/// O valor inválido de uma chave repetida não pode desaparecer antes do corte estrito:
/// a versão aprovada (leitor `serde_json`) recusa o texto inteiro, mesmo que o último
/// valor da chave repetida seja válido. O `Js::parse` atual guarda só o último valor.
#[test]
fn numero_nao_finito_sob_chave_repetida_e_recusado() {
    assert!(ler_manifesto_com_chave_repetida("1").is_ok());
    assert_eq!(ler_manifesto_com_chave_repetida("1e400"), Err(Erro::Invalida));
}

#[test]
fn surrogate_solto_sob_chave_repetida_e_recusado() {
    assert_eq!(ler_manifesto_com_chave_repetida(r#""\ud800""#), Err(Erro::Invalida));
}

#[test]
fn fundo_alem_do_limite_sob_chave_repetida_e_recusado() {
    let fundo = "[".repeat(200) + &"]".repeat(200);
    assert_eq!(ler_manifesto_com_chave_repetida(&fundo), Err(Erro::Invalida));
}

/// A borda do corte estrito é a do leitor antigo (recusa no 128º contêiner):
/// objeto raiz + 126 arranjos passam; um arranjo a mais recusa. O `JSON.parse` do
/// JS lê os dois; aqui é recusa, nunca leitura diferente.
#[test]
fn fundura_na_borda_do_leitor_antigo() {
    let ler = |niveis: usize| {
        let extra = format!("{}1{}", "[".repeat(niveis), "]".repeat(niveis));
        let texto = format!(r#"{{"manifest_version":3,"name":"Rotom Sniper","version":"1.0","x":{extra}}}"#);
        let arvore = Js::Arr(vec![
            Js::Arr(vec!["/".into(), Js::obj([("t", "d".into())])]),
            Js::Arr(vec!["/r".into(), Js::obj([("t", "d".into())])]),
            Js::Arr(vec!["/r/manifest.json".into(), Js::obj([("t", "f".into()), ("c", texto.as_str().into())])]),
        ]);
        read("/r", Posix, &mut DiscoFalso::novo(Posix, &arvore, None))
    };
    assert!(ler(1).is_ok());
    assert!(ler(126).is_ok());
    assert_eq!(ler(127), Err(Erro::Invalida));
    let fundo = "[".repeat(4000) + &"]".repeat(4000);
    let texto = format!(r#"{{"manifest_version":3,"name":"Rotom Sniper","version":"1.0","x":{fundo}}}"#);
    let arvore = Js::Arr(vec![
        Js::Arr(vec!["/".into(), Js::obj([("t", "d".into())])]),
        Js::Arr(vec!["/r".into(), Js::obj([("t", "d".into())])]),
        Js::Arr(vec!["/r/manifest.json".into(), Js::obj([("t", "f".into()), ("c", texto.as_str().into())])]),
    ]);
    assert_eq!(read("/r", Posix, &mut DiscoFalso::novo(Posix, &arvore, None)), Err(Erro::Invalida));
}

/// Um disco que devolve um nome com separador no meio não pode levar a conferência para outra pasta.
#[test]
fn nome_com_barra_vindo_do_disco_e_recusado() {
    struct Mentiroso(DiscoFalso);
    impl Disco for Mentiroso {
        fn estado(&mut self, p: &str) -> Result<Estado, FalhaDisco> {
            self.0.estado(p)
        }
        fn listar(&mut self, p: &str) -> Result<Vec<String>, FalhaDisco> {
            Ok(if p == "/r" { vec!["s/a.js".into()] } else { self.0.listar(p)? })
        }
        fn ler(&mut self, p: &str, m: u64) -> Result<Vec<u8>, FalhaDisco> {
            self.0.ler(p, m)
        }
    }
    let arvore = Js::parse(r#"[["/",{"t":"d"}],["/r",{"t":"d"}],["/r/s",{"t":"d"}],["/r/s/a.js",{"t":"f"}]]"#).unwrap();
    assert!(inspect_tree("/r", Posix, &mut DiscoFalso::novo(Posix, &arvore, None)).is_ok());
    assert_eq!(inspect_tree("/r", Posix, &mut Mentiroso(DiscoFalso::novo(Posix, &arvore, None))), Err(Erro::Invalida));
}

/// O `lstat` disse 10 bytes; na leitura vieram mais de 1 MiB.
#[test]
fn manifesto_que_cresceu_depois_de_medido_e_recusado() {
    let ler = |enchimento: usize| {
        let texto = format!(r#"{{"manifest_version":3,"name":"Rotom Sniper","version":"1.0"}}{}"#, " ".repeat(enchimento));
        let pasta = || Js::obj([("t", "d".into())]);
        let arquivo = Js::obj([("t", "f".into()), ("c", texto.as_str().into()), ("z", 10.0.into())]);
        let itens = [("/", pasta()), ("/r", pasta()), ("/r/manifest.json", arquivo)].map(|(p, n)| Js::Arr(vec![p.into(), n]));
        read("/r", Posix, &mut DiscoFalso::novo(Posix, &Js::Arr(itens.into()), None))
    };
    assert!(ler(0).is_ok());
    assert_eq!(ler(1024 * 1024), Err(Erro::Invalida));
}
