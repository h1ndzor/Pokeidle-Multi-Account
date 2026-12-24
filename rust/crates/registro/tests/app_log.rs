use registro::app_log::{describe, gone, local_stamp, DiscoRegistro, Falha, GuardaRajada, Opcoes, Registro};
use registro::js::Js;
use std::collections::{BTreeMap, HashSet};
use std::path::Path;

fn fixture() -> Js {
    Js::parse(include_str!("fixtures/app_log.json")).expect("fixture válida")
}
fn lista<'a>(v: &'a Js, k: &str) -> &'a [Js] {
    v.get(k).and_then(Js::as_arr).unwrap_or_else(|| panic!("sem {k}"))
}
fn texto<'a>(v: &'a Js, k: &str) -> &'a str {
    v.get(k).and_then(Js::as_str).unwrap_or_else(|| panic!("sem {k}"))
}
fn textos(v: &[Js]) -> Vec<String> {
    v.iter().map(|x| x.as_str().expect("texto").to_string()).collect()
}

#[derive(Default)]
struct Disco {
    arquivos: BTreeMap<String, String>,
    falhas: HashSet<String>,
}

fn nome(p: &Path) -> String {
    p.file_name().unwrap().to_string_lossy().into_owned()
}

impl Disco {
    fn exige(&self, metodo: &str, p: &Path) -> Result<String, Falha> {
        let n = nome(p);
        if self.falhas.contains(&format!("{metodo}:*")) || self.falhas.contains(&format!("{metodo}:{n}")) {
            return Err(Falha);
        }
        Ok(n)
    }
    fn retrato(&self) -> Js {
        Js::Obj(self.arquivos.iter().map(|(k, v)| (k.clone(), Js::Str(v.clone()))).collect())
    }
}

impl DiscoRegistro for Disco {
    fn tamanho(&mut self, p: &Path) -> Result<u64, Falha> {
        let n = self.exige("stat", p)?;
        self.arquivos.get(&n).map(|t| t.len() as u64).ok_or(Falha)
    }
    fn ler(&mut self, p: &Path) -> Result<String, Falha> {
        let n = self.exige("ler", p)?;
        self.arquivos.get(&n).cloned().ok_or(Falha)
    }
    fn acrescentar(&mut self, p: &Path, texto: &str) -> Result<(), Falha> {
        let n = self.exige("acrescentar", p)?;
        self.arquivos.entry(n).or_default().push_str(texto);
        Ok(())
    }
    fn criar_pasta(&mut self, p: &Path) -> Result<(), Falha> {
        self.exige("pasta", p).map(|_| ())
    }
    fn renomear(&mut self, de: &Path, para: &Path) -> Result<(), Falha> {
        let n = self.exige("renomear", de)?;
        let conteudo = self.arquivos.remove(&n).ok_or(Falha)?;
        self.arquivos.insert(nome(para), conteudo);
        Ok(())
    }
    fn remover(&mut self, p: &Path) -> Result<(), Falha> {
        let n = self.exige("remover", p)?;
        self.arquivos.remove(&n);
        Ok(())
    }
    fn esvaziar(&mut self, p: &Path) -> Result<(), Falha> {
        let n = self.exige("esvaziar", p)?;
        self.arquivos.get_mut(&n).map(String::clear).ok_or(Falha)
    }
}

#[test]
fn roteiros_iguais_ao_original() {
    let dados = fixture();
    let roteiros = lista(&dados, "roteiros");
    assert!(roteiros.len() >= 90);
    for (i, roteiro) in roteiros.iter().enumerate() {
        let mut disco = Disco::default();
        for (k, v) in roteiro.get("inicial").unwrap().entradas() {
            disco.arquivos.insert(k.clone(), v.as_str().unwrap().to_string());
        }
        disco.falhas = textos(lista(roteiro, "falhas")).into_iter().collect();
        let o = roteiro.get("opcoes").unwrap();
        let num = |k: &str| o.get(k).and_then(Js::as_num);
        let opcoes = Opcoes { max_bytes: num("maxBytes"), max_arquivos: num("maxFiles"), max_memoria: num("maxBuffer") };
        let mut log = Registro::abrir(Path::new("dados").join("logs"), disco, opcoes);
        for (j, passo) in lista(roteiro, "passos").iter().enumerate() {
            let onde = format!("roteiro {i}, passo {j}: {}", passo.stringify());
            let carimbo = passo.get("carimbo").and_then(Js::as_str);
            let origem = passo.get("origem").and_then(Js::as_str).unwrap_or("");
            match texto(passo, "op") {
                "abrir" => {}
                "info" => log.info(carimbo, origem, passo.get("mensagem").unwrap()),
                "warn" => log.warn(carimbo, origem, passo.get("mensagem").unwrap()),
                "error" => log.error(carimbo, origem, passo.get("mensagem").unwrap()),
                "ler" => {
                    let n = match passo.get("n").unwrap() {
                        Js::Str(_) => None,
                        // `read(null)` não é argumento omitido: não devolve nada.
                        v => Some(v.as_num().unwrap_or(0.0)),
                    };
                    assert_eq!(log.read(n).to_vec(), textos(lista(passo, "saida")), "{onde}");
                }
                "limpar" => assert_eq!(Some(log.clear()), passo.get("ok").and_then(Js::as_bool), "{onde}"),
                "falhas" => log.disco.falhas = textos(lista(passo, "falhas")).into_iter().collect(),
                outro => panic!("op {outro}"),
            }
            assert_eq!(log.read(None).to_vec(), textos(lista(passo, "linhas")), "{onde}");
            let mut esperado = passo.get("arquivos").unwrap().entradas().to_vec();
            esperado.sort_by(|a, b| a.0.cmp(&b.0));
            assert_eq!(log.disco.retrato(), Js::Obj(esperado), "{onde}");
        }
    }
}

#[test]
fn textos_de_erro_e_datas() {
    let dados = fixture();
    for c in lista(&dados, "erros") {
        assert_eq!(describe(c.get("e")), texto(c, "s"), "{}", c.stringify());
    }
    assert_eq!(describe(None), "sem detalhes");
    for c in lista(&dados, "motivos") {
        assert_eq!(gone(c.get("d")), texto(c, "s"), "{}", c.stringify());
    }
    let ms = |c: &Js| c.get("ms").and_then(Js::as_num).unwrap_or(f64::NAN);
    for c in lista(&dados, "carimbos") {
        let min = c.get("min").and_then(Js::as_num).unwrap() as i32;
        assert_eq!(local_stamp(ms(c), min), texto(c, "s"), "{}", c.stringify());
    }
    for c in lista(&dados, "isos") {
        assert_eq!(registro::tempo::iso(ms(c)).as_deref(), c.get("s").and_then(Js::as_str), "{}", c.stringify());
    }
}

#[test]
fn rajadas_iguais() {
    for r in lista(&fixture(), "rajadas") {
        let o = r.get("opcoes").unwrap();
        let mut guarda = GuardaRajada::new(o.get("limit").and_then(Js::as_num), o.get("windowMs").and_then(Js::as_num));
        for par in lista(r, "falhas") {
            let par = par.as_arr().unwrap();
            assert_eq!(Some(guarda.falha(par[0].as_num().unwrap())), par[1].as_bool(), "{}", r.stringify());
        }
    }
}
