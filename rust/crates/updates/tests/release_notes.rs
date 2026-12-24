mod comum;

use comum::*;
use updates::js::Js;
use updates::release_notes::{self, Notas};

fn linha_js(l: &release_notes::Linha) -> Js {
    Js::obj([("bullet", Js::Bool(l.bullet)), ("text", Js::Str(l.text.clone()))])
}

fn linhas_js(l: &[release_notes::Linha]) -> Js {
    Js::Arr(l.iter().map(linha_js).collect())
}

fn secoes_js(secoes: Vec<(String, Vec<release_notes::Linha>)>) -> Js {
    Js::Obj(secoes.into_iter().map(|(k, l)| (k, linhas_js(&l))).collect())
}

fn visao_js(v: Option<(String, Vec<release_notes::Linha>)>) -> Js {
    match v {
        None => Js::Null,
        Some((versao, linhas)) => Js::obj([("version", Js::Str(versao)), ("lines", linhas_js(&linhas))]),
    }
}

#[test]
fn constantes_do_original() {
    let f = fixture(include_str!("fixtures/release-notes.json"));
    let constantes = campo(&f, "constantes");
    assert_eq!(release_notes::MAX_LINES, num(&campo(&constantes, "MAX_LINES")) as usize);
    assert_eq!(release_notes::MAX_LINE, num(&campo(&constantes, "MAX_LINE")) as usize);
}

#[test]
fn versoes_aceitas_e_recusadas_iguais() {
    let f = fixture(include_str!("fixtures/release-notes.json"));
    let (mut aceitas, mut recusadas) = (0, 0);
    for caso in lista(&f, "versoes") {
        let caso = itens(caso);
        let tido = release_notes::e_versao(&caso[0]);
        assert_eq!(tido, caso[1].truthy(), "{:?}", texto(&caso[0]));
        if tido {
            aceitas += 1;
        } else {
            recusadas += 1;
        }
    }
    assert!(aceitas >= 10 && recusadas >= 25, "aceitas {aceitas} recusadas {recusadas}");
}

#[test]
fn texto_puro_igual_ao_original() {
    let f = fixture(include_str!("fixtures/release-notes.json"));
    let casos = lista(&f, "textos");
    assert!(casos.len() >= 50, "casos: {}", casos.len());
    for caso in casos {
        let caso = itens(caso);
        let entrada = texto(&caso[0]);
        assert_eq!(release_notes::texto_puro(&entrada), texto(&caso[1]), "{entrada:?}");
    }
}

#[test]
fn secoes_iguais_ao_original() {
    let f = fixture(include_str!("fixtures/release-notes.json"));
    let casos = lista(&f, "analises");
    assert!(casos.len() >= 40, "casos: {}", casos.len());
    for (n, caso) in casos.iter().enumerate() {
        let caso = itens(caso);
        let inicio = texto(&caso[0]).chars().take(40).collect::<String>();
        igual(
            &secoes_js(release_notes::analisar(&caso[0])),
            &caso[1],
            &format!("análise {n}: {inicio:?}"),
        );
    }
}

#[test]
fn consultas_por_versao_iguais() {
    let f = fixture(include_str!("fixtures/release-notes.json"));
    for (n, caso) in lista(&f, "consultas").iter().enumerate() {
        let caso = itens(caso);
        let tido = linhas_js(&release_notes::linhas_para(&caso[0], &caso[1]));
        igual(&tido, &caso[2], &format!("consulta {n}"));
    }
}

#[test]
fn versao_vista_igual() {
    let f = fixture(include_str!("fixtures/release-notes.json"));
    for caso in lista(&f, "vistas") {
        let caso = itens(caso);
        assert_eq!(release_notes::versao_vista_de(&caso[0]), texto(&caso[1]), "{:?}", texto(&caso[0]));
    }
}

type Gravadas = std::rc::Rc<std::cell::RefCell<Vec<Js>>>;

/// createReleaseNotes com o arquivo e a gravação do cenário; devolve o registro das gravações.
fn criar_notas(cenario: &Js) -> (Notas, Gravadas) {
    let leitura = campo(cenario, "leitura");
    let arquivo = Js::Str(texto(&campo(&fixture(include_str!("fixtures/release-notes.json")), "arquivo")));
    let ler: Box<dyn FnMut() -> Result<Js, String>> = match campo(&leitura, "tipo") {
        Js::Str(t) if t == "texto" => {
            let conteudo = arquivo.clone();
            Box::new(move || Ok(conteudo.clone()))
        }
        Js::Str(t) if t == "erro" => Box::new(|| Err("ENOENT".into())),
        Js::Str(t) if t == "valor" => {
            let valor = campo(&leitura, "valor");
            Box::new(move || Ok(valor.clone()))
        }
        outro => panic!("leitura desconhecida: {:?}", outro),
    };
    let versao = campo(cenario, "versao");
    let falha = campo(cenario, "gravarFalha").truthy();
    let gravadas: Gravadas = Default::default();
    let registro = gravadas.clone();
    let gravar: Box<dyn FnMut(&Js) -> Result<(), String>> = Box::new(move |v| {
        if falha {
            return Err("disco cheio".into());
        }
        registro.borrow_mut().push(v.clone());
        Ok(())
    });
    let notas = Notas::criar(versao, campo(cenario, "vista"), ler, gravar);
    (notas, gravadas)
}

#[test]
fn cenarios_da_fabrica_iguais() {
    let f = fixture(include_str!("fixtures/release-notes.json"));
    let cenarios = lista(&f, "cenarios");
    assert!(cenarios.len() >= 14, "cenários: {}", cenarios.len());
    for cenario in cenarios {
        let nome = texto(&campo(cenario, "nome"));
        let (mut notas, gravadas) = criar_notas(cenario);
        let mut visoes: Vec<Js> = Vec::new();
        let mut erros: Vec<Js> = Vec::new();
        for op in lista(cenario, "ops") {
            match texto(op).as_str() {
                "ver" => visoes.push(visao_js(notas.ver())),
                "iniciar" => {
                    notas.iniciar();
                    erros.push(Js::Null);
                }
                "dispensar" => match notas.dispensar() {
                    Ok(v) => {
                        visoes.push(visao_js(v));
                        erros.push(Js::Null);
                    }
                    Err(mensagem) => {
                        visoes.push(Js::Null);
                        erros.push(Js::Str(mensagem));
                    }
                },
                outra => panic!("operação desconhecida: {outra}"),
            }
        }
        let esperado = campo(cenario, "saida");
        igual(&Js::Arr(visoes), &campo(&esperado, "visoes"), &format!("{nome}: visões"));
        igual(&Js::Arr(erros), &campo(&esperado, "erros"), &format!("{nome}: erros"));
        igual(&Js::Arr(gravadas.borrow().clone()), &campo(&esperado, "gravadas"), &format!("{nome}: gravadas"));
    }
}
