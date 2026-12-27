mod comum;
#[path = "comum/disco.rs"]
mod disco;
use comum::*;
use disco::{DiscoFalso, Vigiado};
use registro::js::Js;
use suporte::caminho::Estilo;
use suporte::extension_check::{read, Tipo};
use suporte::rotom_sniper::*;

fn fixture() -> Js {
    Js::parse(include_str!("fixtures/rotom_sniper.json")).unwrap()
}

fn estilo(c: &Js) -> Estilo {
    if txt(c, "estilo") == "win32" { Estilo::Windows } else { Estilo::Posix }
}

/// Itens de uma pasta (e de tudo dentro dela) numa árvore `[[caminho, conteúdo], ...]`.
fn parte(arvore: &Js, pasta: &str) -> Vec<(String, String)> {
    let itens = arvore.as_arr().unwrap().iter().map(|i| i.as_arr().unwrap());
    itens
        .filter_map(|i| {
            let resto = i[0].as_str().unwrap().strip_prefix(pasta)?;
            (resto.is_empty() || resto.starts_with(['/', '\\'])).then(|| (resto.to_string(), i[1].as_str().unwrap().to_string()))
        })
        .collect()
}

/// Uma cópia que estava inteira na fixture: manifesto 1.0 ou 0.9, com todos os arquivos.
fn inteira(p: &[(String, String)], versao: &str) -> bool {
    let tem = |fim: &str, c: &str| p.iter().any(|(k, v)| k.replace('\\', "/") == fim && v.contains(c));
    tem("/manifest.json", &format!("\"{versao}\"")) && tem("/cockpit.html", versao) && tem("/js/a.js", versao) && !p.iter().any(|(_, v)| v == "l")
}

#[test]
fn copia_igual_ao_js_ou_guarda_a_unica_copia_boa() {
    let f = fixture();
    let (mut guardou, mut js_apagou, mut iguais) = (0, 0, 0);
    for c in casos(&f, "copias") {
        let (e, nome, para) = (estilo(c), txt(c, "nome"), txt(c, "para"));
        let mut d = DiscoFalso::novo(e, c.get("a").unwrap(), c.get("falhas"));
        let antes = d.arvore();
        let alvo = if txt(c, "alvo") == "rotom" { ROTOM } else { HUNT };
        let sai = copy_extension(txt(c, "de"), para, alvo, e, &mut d);
        let depois = d.arvore();

        // Invariante, em toda falha: o que era cópia boa continua inteiro em algum lugar, ou a nova entrou.
        let antigo = format!("{para}.antigo");
        for (versao, onde) in [("1.0", para), ("0.9", &antigo)] {
            if inteira(&parte(&antes, onde), versao) && !nome.starts_with("origem") {
                let sobrou = [para, &antigo].iter().any(|p| ["1.0", "0.9", "2.0"].iter().any(|v| inteira(&parte(&depois, p), v)));
                assert!(sobrou, "{nome}: nenhuma cópia boa sobrou");
            }
        }
        if let Err(erro) = &sai {
            let t = erro.to_string();
            assert!(!t.contains("Zaca") && !t.contains(['\\', '/']), "{nome}: erro com caminho: {t}");
        }
        if sai == Err(Erro::CopiaGuardada) {
            guardou += 1;
            // A cópia guardada fica exatamente como estava, e não é recuperada.
            let guardada = parte(&depois, &antigo);
            assert!(["1.0", "0.9"].iter().any(|v| inteira(&guardada, v)), "{nome}");
            let js_ficou = parte(c.get("depois").unwrap(), &antigo) == guardada;
            js_apagou += usize::from(!js_ficou);
            continue;
        }
        iguais += 1;
        assert_eq!(sai.as_ref().ok().map(Js::stringify).as_deref(), c.get("sai").and_then(Js::as_str), "{nome}: {sai:?}");
        // Cópia interrompida: só o rascunho `.novo` pode ter ficado diferente.
        let copia_falhou = c.get("falhas").unwrap().as_arr().unwrap().iter().any(|f| f.get("op") == Some(&"copy".into()));
        if copia_falhou {
            for p in [para, &antigo] {
                assert_eq!(parte(&depois, p), parte(c.get("depois").unwrap(), p), "{nome}");
            }
        } else {
            assert_eq!(&depois, c.get("depois").unwrap(), "{nome}");
            assert_eq!(&Js::Arr(d.mudancas.clone()), c.get("mudancas").unwrap(), "{nome}");
        }
        if let (Err(erro), Some(js)) = (&sai, c.get("erro").and_then(Js::as_str)) {
            let do_js = ["Nome", "Versão", "Escolha", "Manifesto"].iter().any(|p| js.starts_with(p));
            assert!(!do_js || erro.to_string() == js, "{nome}: {erro} / {js}");
        }
    }
    println!("iguais {iguais}, guardou {guardou}, o JS teria apagado {js_apagou}");
    assert!(js_apagou > 0 && guardou >= js_apagou && iguais > guardou);
}

#[test]
fn copia_guardada_avisa_e_nao_mexe_em_nada() {
    let f = fixture();
    let c = casos(&f, "copias").iter().find(|c| txt(c, "nome") == "destino nada, antigo boa, falha 0").unwrap();
    let (e, para) = (estilo(c), txt(c, "para"));
    let mut d = DiscoFalso::novo(e, c.get("a").unwrap(), None);
    let antes = d.arvore();
    assert!(copia_guardada(para, e, &mut d));
    for _ in 0..3 {
        assert_eq!(copy_extension(txt(c, "de"), para, ROTOM, e, &mut d).unwrap_err(), Erro::CopiaGuardada);
    }
    assert_eq!(d.arvore(), antes, "nem apagou nem recuperou");
    assert!(d.mudancas.is_empty());
    // Depois que a pessoa resolve a pasta, a importação volta a funcionar.
    let antigo = format!("{para}.antigo");
    d.renomear(&antigo, &format!("{para} guardada")).unwrap();
    assert!(!copia_guardada(para, e, &mut d));
    copy_extension(txt(c, "de"), para, ROTOM, e, &mut d).unwrap();
}

/// Entre preparar e trocar, algo estraga a cópia nova (antivírus, por exemplo).
#[test]
fn copia_nova_estragada_no_meio_nao_troca_nada() {
    let f = fixture();
    let c = casos(&f, "copias").iter().find(|c| txt(c, "nome") == "destino boa, antigo nada, falha 0").unwrap();
    let (e, para) = (estilo(c), txt(c, "para"));
    let mut d = DiscoFalso::novo(e, c.get("a").unwrap(), None);
    let p = prepare_extension(txt(c, "de"), para, ROTOM, e, &mut d).unwrap();
    d.remover_tudo(&e.juntar(&format!("{para}.novo"), &["manifest.json"]).unwrap()).unwrap();
    assert_eq!(p.efetivar(e, &mut d).unwrap_err(), Erro::ManifestoMudou);
    assert!(inteira(&parte(&d.arvore(), para), "1.0"));
}

#[test]
fn busca_nos_navegadores() {
    for c in casos(&fixture(), "buscas") {
        let e = estilo(c);
        let mut d = DiscoFalso::novo(e, c.get("a").unwrap(), None);
        let env = |k: &str| c.get("env").unwrap().get(k).and_then(Js::as_str).map(String::from);
        let alvo = if c.get("hunt") == Some(&Js::Bool(true)) { HUNT } else { ROTOM };
        let sai = find_installed(&env, alvo, e, &mut d);
        let sai = sai.into_iter().map(|a| Js::Arr(vec![a.navegador.into(), a.perfil.into(), a.dir.into(), a.versao.into(), a.nome.into()]));
        assert_eq!(&Js::Arr(sai.collect()), c.get("sai").unwrap());
    }
}

#[test]
fn versoes_nomes_cockpit_e_regras() {
    let f = fixture();
    for c in casos(&f, "versoes") {
        let c = c.as_arr().unwrap();
        assert_eq!(f64::from(compare_versions(c[0].as_str().unwrap(), c[1].as_str().unwrap())), c[2].as_num().unwrap(), "{c:?}");
    }
    for c in casos(&f, "nomes") {
        assert_eq!((Some(&Js::Bool(is_rotom(c))), Some(&Js::Bool(is_hunt(c)))), (c.get("rotom"), c.get("hunt")), "{c:?}");
    }
    for c in casos(&f, "cockpits") {
        let mut d = DiscoFalso::novo(Estilo::Posix, c.get("a").unwrap(), None);
        assert_eq!(cockpit_page("/e", c.get("m").unwrap(), Estilo::Posix, &mut d).map_or(Js::Null, Js::from), *c.get("sai").unwrap(), "{c:?}");
    }
    for c in casos(&f, "regras") {
        assert_eq!(rules_for_copy(c.get("d").unwrap()).stringify(), txt(c, "sai"));
    }
}

const FORA: &str = "/fora/rotom";
const APP: &str = "/app/ext/rotom";
const NOVO: &str = "/app/ext/rotom.novo";
const ANTIGO: &str = "/app/ext/rotom.antigo";

/// Uma das árvores da fixture (caminhos do Linux): a 2.0 em [`FORA`] e o estado pedido no app.
fn cenario(nome: &str) -> DiscoFalso {
    let f = fixture();
    let c = casos(&f, "copias").iter().find(|c| txt(c, "nome") == nome && txt(c, "estilo") == "posix").unwrap();
    assert_eq!((txt(c, "de"), txt(c, "para")), (FORA, APP));
    DiscoFalso::novo(Estilo::Posix, c.get("a").unwrap(), None)
}

fn copiar(d: &mut dyn DiscoEscrita) -> Result<Js, Erro> {
    copy_extension(FORA, APP, ROTOM, Estilo::Posix, d)
}

/// O disco nunca deixa ler a cópia guardada: na dúvida ela conta como boa.
#[test]
fn copia_guardada_ilegivel_nao_e_apagada() {
    let d = cenario("destino nada, antigo boa, falha 0");
    let antes = d.arvore();
    let mut d = Vigiado { d, gancho: |_: &mut DiscoFalso, op: &str, p: &str, _| op == "read" && p.starts_with(ANTIGO) };
    assert!(copia_guardada(APP, Estilo::Posix, &mut d));
    assert_eq!(copiar(&mut d), Err(Erro::CopiaGuardada));
    assert_eq!(d.d.arvore(), antes);
}

/// A nova entrou no lugar e estragou logo depois: a anterior não pode ser apagada.
#[test]
fn nova_estragada_depois_da_troca_mantem_a_anterior() {
    let mut d = Vigiado { d: cenario("destino boa, antigo nada, falha 0"), gancho: |d: &mut DiscoFalso, op: &str, p: &str, depois| {
        if depois && op == "rename" && p == NOVO {
            d.remover_tudo(&format!("{APP}/manifest.json")).unwrap();
        }
        false
    } };
    assert_eq!(copiar(&mut d), Err(Erro::CopiaGuardada));
    assert!(inteira(&parte(&d.d.arvore(), ANTIGO), "1.0"));
}

/// Entre preparar e trocar, a instalada foi parar em `.antigo` (outra troca interrompida).
#[test]
fn copia_que_ficou_guardada_no_meio_nao_e_apagada() {
    let mut d = cenario("destino boa, antigo nada, falha 0");
    let p = prepare_extension(FORA, APP, ROTOM, Estilo::Posix, &mut d).unwrap();
    d.renomear(APP, ANTIGO).unwrap();
    assert_eq!(p.efetivar(Estilo::Posix, &mut d), Err(Erro::CopiaGuardada));
    assert!(inteira(&parte(&d.arvore(), ANTIGO), "1.0"));
}

/// A troca falha e a devolução também: a pessoa precisa saber onde ficou a versão dela.
#[test]
fn troca_e_devolucao_falhas_avisam() {
    let mut d = Vigiado { d: cenario("destino boa, antigo nada, falha 0"), gancho: |_: &mut DiscoFalso, op: &str, p: &str, _| op == "rename" && [NOVO, ANTIGO].contains(&p) };
    assert_eq!(copiar(&mut d), Err(Erro::CopiaGuardada));
    assert!(inteira(&parte(&d.d.arvore(), ANTIGO), "1.0"));
    // Só a troca falha: a anterior volta ao lugar e o erro é o do disco.
    let mut d = Vigiado { d: cenario("destino boa, antigo nada, falha 0"), gancho: |_: &mut DiscoFalso, op: &str, p: &str, _| op == "rename" && p == NOVO };
    assert!(matches!(copiar(&mut d), Err(Erro::Extensao(_))));
    assert!(inteira(&parte(&d.d.arvore(), APP), "1.0"));
}

/// Um arquivo da origem vira link depois de conferido, já durante a cópia.
#[test]
fn link_que_surge_durante_a_copia_e_recusado() {
    let mut d = Vigiado { d: cenario("destino boa, antigo nada, falha 0"), gancho: |d: &mut DiscoFalso, op: &str, p: &str, depois| {
        if depois && op == "mkdir" && p == NOVO {
            d.virar(&format!("{FORA}/js/a.js"), Tipo::Link);
        }
        false
    } };
    assert!(copiar(&mut d).is_err());
    assert!(inteira(&parte(&d.d.arvore(), APP), "1.0"));
}

/// Um link aparece dentro de `.novo` enquanto a cópia é montada: nem chega a ficar pronta.
#[test]
fn link_que_surge_na_copia_nova_e_recusado_ao_preparar() {
    let mut d = Vigiado { d: cenario("destino boa, antigo nada, falha 0"), gancho: |d: &mut DiscoFalso, op: &str, _: &str, depois| {
        if depois && op == "copy" {
            d.virar(&format!("{NOVO}/js/l"), Tipo::Link);
        }
        false
    } };
    assert!(prepare_extension(FORA, APP, ROTOM, Estilo::Posix, &mut d).is_err());
}

/// Depois de preparada, a cópia nova ganha um link; o manifesto continua igual.
#[test]
fn link_que_surge_antes_da_troca_nao_entra() {
    let mut d = cenario("destino boa, antigo nada, falha 0");
    let p = prepare_extension(FORA, APP, ROTOM, Estilo::Posix, &mut d).unwrap();
    d.virar(&format!("{NOVO}/js/l"), Tipo::Link);
    assert_eq!(p.efetivar(Estilo::Posix, &mut d), Err(Erro::ManifestoMudou));
    assert!(inteira(&parte(&d.arvore(), APP), "1.0"));
}

/// Entre preparar e trocar, `.novo` vira OUTRA extensão, também válida.
#[test]
fn so_entra_a_extensao_que_foi_preparada() {
    let mut d = cenario("destino boa, antigo nada, falha 0");
    let p = prepare_extension(FORA, APP, ROTOM, Estilo::Posix, &mut d).unwrap();
    d.remover_tudo(NOVO).unwrap();
    // A 1.0 instalada serve de "outra": válida, com manifesto diferente.
    prepare_extension(FORA, "/app/ext/x", ROTOM, Estilo::Posix, &mut d).unwrap();
    d.renomear(APP, NOVO).unwrap();
    d.renomear("/app/ext/x.novo", APP).unwrap();
    assert_eq!(p.efetivar(Estilo::Posix, &mut d), Err(Erro::ManifestoMudou));
    let m = read(APP, Estilo::Posix, &mut d).unwrap();
    assert_eq!(txt(&m, "version"), "2.0", "a instalada não foi tocada");
}

/// Disco de verdade, só para os testes: links simbólicos e hardlinks reais.
#[cfg(unix)]
mod real {
    use super::*;
    use std::fs;
    use std::os::unix::fs::{symlink, MetadataExt};
    use suporte::extension_check::{Disco, Estado, FalhaDisco, Tipo};

    struct DiscoReal;

    fn falha(e: std::io::Error) -> FalhaDisco {
        if e.kind() == std::io::ErrorKind::NotFound { FalhaDisco::NaoExiste } else { FalhaDisco::Outra }
    }

    impl Disco for DiscoReal {
        fn estado(&mut self, p: &str) -> Result<Estado, FalhaDisco> {
            let m = fs::symlink_metadata(p).map_err(falha)?;
            let t = m.file_type();
            let tipo = if t.is_symlink() { Tipo::Link } else if t.is_dir() { Tipo::Pasta } else if t.is_file() { Tipo::Arquivo } else { Tipo::Outro };
            Ok(Estado { tipo, links: m.nlink(), tamanho: m.len() })
        }
        fn listar(&mut self, p: &str) -> Result<Vec<String>, FalhaDisco> {
            fs::read_dir(p).map_err(falha)?.map(|e| e.map_err(falha)?.file_name().into_string().map_err(|_| FalhaDisco::Outra)).collect()
        }
        fn ler(&mut self, p: &str, _: u64) -> Result<Vec<u8>, FalhaDisco> {
            fs::read(p).map_err(falha)
        }
    }

    impl DiscoEscrita for DiscoReal {
        fn criar_pasta(&mut self, p: &str) -> Result<(), FalhaDisco> {
            fs::create_dir_all(p).map_err(falha)
        }
        fn remover_tudo(&mut self, p: &str) -> Result<(), FalhaDisco> {
            match self.estado(p) {
                Err(FalhaDisco::NaoExiste) => Ok(()),
                Err(e) => Err(e),
                Ok(e) if e.tipo == Tipo::Pasta => fs::remove_dir_all(p).map_err(falha),
                Ok(_) => fs::remove_file(p).map_err(falha),
            }
        }
        fn renomear(&mut self, de: &str, para: &str) -> Result<(), FalhaDisco> {
            fs::rename(de, para).map_err(falha)
        }
        fn copiar_arquivo(&mut self, de: &str, para: &str) -> Result<(), FalhaDisco> {
            fs::copy(de, para).map(|_| ()).map_err(falha)
        }
    }

    fn extensao(dir: &str, versao: &str) {
        fs::create_dir_all(format!("{dir}/js")).unwrap();
        fs::write(format!("{dir}/manifest.json"), format!(r#"{{"manifest_version":3,"name":"Rotom Sniper","version":"{versao}"}}"#)).unwrap();
        fs::write(format!("{dir}/js/a.js"), versao).unwrap();
    }

    #[test]
    fn links_de_verdade_sao_recusados_sem_tocar_na_instalada() {
        let raiz = std::env::temp_dir().canonicalize().unwrap().join(format!("suporte-rotom-{}", std::process::id()));
        let raiz = raiz.to_str().unwrap().to_string();
        let _ = fs::remove_dir_all(&raiz);
        let (origem, destino, alheio) = (format!("{raiz}/origem"), format!("{raiz}/app/rotom"), format!("{raiz}/alheio"));
        extensao(&origem, "2.0");
        extensao(&destino, "1.0");
        fs::create_dir_all(&alheio).unwrap();
        fs::write(format!("{alheio}/segredo.txt"), "não copiar").unwrap();
        let tentar = |de: &str| copy_extension(de, &destino, ROTOM, Estilo::Posix, &mut DiscoReal);
        let instalada = || fs::read_to_string(format!("{destino}/js/a.js")).unwrap();

        // Link para a pasta, no meio do caminho, para um arquivo de fora, para uma pasta de fora e hardlink.
        symlink(&origem, format!("{raiz}/atalho")).unwrap();
        assert!(tentar(&format!("{raiz}/atalho")).is_err());
        symlink(&raiz, format!("{raiz}/volta")).unwrap();
        assert!(tentar(&format!("{raiz}/volta/origem")).is_err());
        for alvo in [format!("{alheio}/segredo.txt"), alheio.clone(), "/etc/passwd".into(), "nao-existe".into()] {
            symlink(&alvo, format!("{origem}/js/l")).unwrap();
            assert!(tentar(&origem).is_err(), "{alvo}");
            fs::remove_file(format!("{origem}/js/l")).unwrap();
        }
        fs::hard_link(format!("{alheio}/segredo.txt"), format!("{origem}/js/h")).unwrap();
        assert!(tentar(&origem).is_err());
        fs::remove_file(format!("{origem}/js/h")).unwrap();
        assert_eq!(instalada(), "1.0");

        // Um `.novo` que é link: apaga o link, nunca o que ele aponta.
        symlink(&alheio, format!("{destino}.novo")).unwrap();
        tentar(&origem).unwrap();
        assert_eq!(instalada(), "2.0");
        assert!(fs::exists(format!("{alheio}/segredo.txt")).unwrap());
        assert!(!fs::exists(format!("{destino}.novo")).unwrap() && !fs::exists(format!("{destino}.antigo")).unwrap());

        // Troca interrompida: só `.antigo` tem a versão boa.
        fs::rename(&destino, format!("{destino}.antigo")).unwrap();
        assert_eq!(tentar(&origem).unwrap_err(), Erro::CopiaGuardada);
        assert_eq!(fs::read_to_string(format!("{destino}.antigo/js/a.js")).unwrap(), "2.0");
        assert!(!fs::exists(&destino).unwrap(), "não recupera sozinha");
        fs::remove_dir_all(&raiz).unwrap();
    }
}
