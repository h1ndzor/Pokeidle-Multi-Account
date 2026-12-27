//! Etapa 5: importar, ligar por conta e remover as extensões, com arquivos de verdade numa pasta temporária e o navegador de
//! mentira. O WebView2 real é conferido no .exe (rust/app/src/autoteste.rs).
mod apoio;
use apoio::{App, CONTAR};
use ponte::catalogo::FUNCIONAM;
use ponte::extensoes::{self, Origem, Qual, PASTA};
use ponte::nucleo::{Efeito, Nucleo};
use ponte::telas::Tela;
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};

const ID_DO_SNIPER: &str = "olccbpdjdkbfgondiiaicmlifhbcggmk";
const OITO: [&str; 8] = ["sniper-import", "sniper-folder", "sniper-enabled", "sniper-remove", "hunt-import", "hunt-folder", "hunt-enabled", "hunt-remove"];

fn nome(qual: Qual) -> &'static str {
    match qual {
        Qual::Sniper => "Rotom Sniper - Assistente PokéIdle",
        Qual::Hunt => "/hunt for PokeIdle",
    }
}

fn manifesto(qual: Qual, versao: &str) -> Value {
    json!({ "manifest_version": 3, "name": nome(qual), "version": versao, "permissions": ["storage"],
        "content_scripts": [{ "matches": ["https://pokeidle.io/*"], "js": ["js/contexto.js"] }] })
}

fn escrever(pasta: &Path, manifesto: &Value) {
    fs::create_dir_all(pasta.join("js")).unwrap();
    fs::create_dir_all(pasta.join("_metadata")).unwrap();
    fs::write(pasta.join("manifest.json"), manifesto.to_string()).unwrap();
    fs::write(pasta.join("js/contexto.js"), format!("// {}", manifesto["version"])).unwrap();
    fs::write(pasta.join("_metadata/verified_contents.json"), "{}").unwrap();
}

/// O app inteiro menos o Windows: faz o que os efeitos pedem, na ordem, como `rust/app`.
struct Mesa {
    a: App,
    /// O que está ligado no perfil de cada conta: a extensão e o manifesto que estava no disco na hora.
    perfis: [Vec<(Qual, String)>; 4],
    /// O que a janela fez com cada conta, na ordem.
    feito: Vec<String>,
    /// A pasta que a pessoa escolhe. None: ela desiste.
    escolha: Option<PathBuf>,
    /// O WebView2 responde isto às cargas.
    recusa: Option<&'static str>,
    /// O WebView2 não responde.
    mudo: bool,
    /// Importação que ficou pela metade: a cópia só termina quando o teste mandar.
    segurar: bool,
    presa: Option<(u64, Qual, bool)>,
}

impl Mesa {
    fn nova(preferencias: Value) -> Mesa {
        let mut m = Mesa { a: App::novo(preferencias), perfis: Default::default(), feito: vec![], escolha: None, recusa: None, mudo: false, segurar: false, presa: None };
        m.reabrir();
        m
    }

    /// Fecha o programa. No Windows, só assim alguém consegue mexer nos arquivos da extensão.
    fn fechar(&mut self) {
        self.a.n.encerrar();
        self.a.n = Nucleo::abrir(&self.a.pasta.join("fechado"), "0.1.0", Box::new(self.a.mundo.clone()));
    }

    /// Abre o programa como `rust/app`: as contas ficam prontas uma a uma, e os efeitos de cada uma são feitos.
    fn reabrir(&mut self) {
        self.fechar();
        self.perfis = Default::default();
        self.a.n = Nucleo::abrir(&self.a.pasta, "0.1.0", Box::new(self.a.mundo.clone()));
        self.feito.clear();
        for i in 0..4 {
            self.a.n.conta_pronta(i);
            self.aplicar();
        }
    }

    fn aplicar(&mut self) {
        loop {
            let efeitos = self.a.n.tomar_efeitos();
            if efeitos.is_empty() {
                return;
            }
            for e in efeitos {
                match &e {
                    Efeito::PrepararExtensao { operacao, qual, escolher } => {
                        self.presa = Some((*operacao, *qual, *escolher));
                        if !self.segurar {
                            self.soltar();
                        }
                    }
                    Efeito::AcertarExtensoes { conta, pastas, recarregar } => {
                        let quais: Vec<Qual> = pastas.iter().map(|p| p.0).collect();
                        self.feito.push(format!("acertar {conta} {}", quais.iter().map(|q| q.chave()).collect::<Vec<_>>().join("+")).trim_end().into());
                        let r = if self.mudo { Err("tempo esgotado".into()) } else { Ok(pastas.iter().map(|_| self.recusa.map_or(Ok(()), |r| Err(r.to_string()))).collect()) };
                        if !self.mudo {
                            let ler = |p: &String| fs::read_to_string(Path::new(p).join("manifest.json")).unwrap();
                            self.perfis[*conta] = if self.recusa.is_some() { vec![] } else { pastas.iter().map(|(q, p)| (*q, ler(p))).collect() };
                        }
                        self.a.n.extensoes_acertadas(*conta, &quais, *recarregar, r);
                    }
                    Efeito::TrocarExtensao(q) => {
                        self.feito.push("trocar".into());
                        self.a.n.trocar_extensao(*q);
                    }
                    Efeito::ConcluirExtensao(q) => self.a.n.concluir_extensao(*q),
                    Efeito::ApagarExtensao(q) => {
                        self.feito.push("apagar".into());
                        self.a.n.apagar_extensao(*q);
                    }
                    Efeito::Abrir(i) => self.feito.push(format!("abrir {i}")),
                    Efeito::Recarregar { conta, .. } => self.feito.push(format!("recarregar {conta}")),
                    Efeito::Esconder(s) => self.a.n.escondeu(*s, Ok(())),
                    _ => {}
                }
                self.a.feitos.push(e);
            }
        }
    }

    /// A cópia termina, na thread dela.
    fn soltar(&mut self) {
        let (operacao, qual, escolher) = self.presa.take().unwrap();
        let origem = if escolher { self.escolha.clone().map(|p| Origem::Pasta(p.to_string_lossy().into())) } else { Some(Origem::Navegador) };
        let navegadores = self.navegadores();
        let env = |n: &str| Some(navegadores.join(n).to_string_lossy().into_owned());
        let r = origem.map(|o| extensoes::preparar(&self.a.pasta, qual, o, &env, CONTAR).map(Box::new)).transpose();
        self.a.n.extensao_preparada(operacao, r);
    }

    fn navegadores(&self) -> PathBuf {
        self.a.pasta.join("navegadores")
    }

    /// Instala no Chrome de mentira, como a Web Store faz.
    fn no_chrome(&self, qual: Qual, perfil: &str, manifesto: &Value) {
        let id = if qual == Qual::Sniper { ID_DO_SNIPER } else { "abcdefghijklmnopabcdefghijklmnop" };
        let versao = format!("{}_0", manifesto["version"].as_str().unwrap());
        escrever(&self.navegadores().join("LOCALAPPDATA/Google/Chrome/User Data").join(perfil).join("Extensions").join(id).join(versao), manifesto);
    }

    /// O pedido como a tela o vê: a resposta só chega com tudo feito.
    fn pedir(&mut self, pedido: &str, valor: Option<Value>) -> Result<Value, String> {
        self.feito.clear();
        self.a.feitos.clear();
        let r = self.a.n.comando(Tela::Principal, pedido, valor.as_ref());
        let espera = self.a.n.tomar_espera();
        self.aplicar();
        match espera {
            Some(id) => match self.a.respostas().into_iter().find(|(e, _)| *e == id) {
                Some((_, r)) => r,
                None => Err("SEM RESPOSTA".into()),
            },
            None => self.a.n.resposta_depois_dos_efeitos(r),
        }
    }

    fn ligar(&mut self, qual: Qual, i: usize, liga: bool) -> Result<Value, String> {
        self.pedir(&format!("{}-enabled", qual.chave()), Some(json!({ "id": i, "enabled": liga })))
    }

    fn importar(&mut self, qual: Qual, manifesto: &Value) -> Result<Value, String> {
        let origem = self.a.pasta.join("escolhida");
        let _ = fs::remove_dir_all(&origem);
        escrever(&origem, manifesto);
        self.escolha = Some(origem);
        self.pedir(&format!("{}-folder", qual.chave()), None)
    }

    fn instalada(&self, qual: Qual) -> PathBuf {
        self.a.pasta.join(PASTA).join(qual.pasta())
    }

    fn versoes(&self, qual: Qual) -> [Option<String>; 4] {
        [0, 1, 2, 3].map(|i| self.perfis[i].iter().find(|p| p.0 == qual).map(|p| serde_json::from_str::<Value>(&p.1).unwrap()["version"].as_str().unwrap().into()))
    }

    /// Tela e navegador contam a mesma história?
    fn conferir(&self, qual: Qual) {
        let e = self.a.n.estado();
        let ligadas = json!(self.versoes(qual).map(|v| v.is_some()));
        assert_eq!(e[qual.chave()]["loaded"], ligadas);
        for i in 0..4 {
            assert_eq!(e["accounts"][i][qual.chave()]["loaded"], ligadas[i]);
        }
    }

    fn mensagem(&self, qual: Qual) -> String {
        self.a.n.estado()[qual.chave()]["message"].as_str().unwrap().into()
    }
}

fn v(x: &str) -> Option<String> {
    Some(x.into())
}

/// De fábrica nada existe e nada roda, mesmo com o arquivo de preferências dizendo "ligado nas 4" sem ninguém ter escolhido.
#[test]
fn desligadas_ate_importar_e_ligar() {
    for qual in Qual::TODAS {
        let mut m = Mesa::nova(json!({ "setupDone": true, "sniper": { "enabled": [true, true, true, true], "autoUpdate": true }, "hunt": { "enabled": [true, true, true, true] } }));
        let chave = qual.chave();
        assert_eq!(m.feito, ["abrir 0", "abrir 1", "abrir 2", "abrir 3"], "sem extensão, o navegador nem é incomodado");
        let e = m.a.n.estado();
        assert_eq!((&e[chave]["installed"], &e[chave]["enabled"], &e[chave]["autoUpdate"]), (&json!(false), &json!([false, false, false, false]), &json!(false)));
        assert_eq!(e["accounts"][0][chave], json!({ "enabled": false, "loaded": false }));
        assert!(m.ligar(qual, 0, true).unwrap_err().contains("Importe"));

        m.no_chrome(qual, "Default", &manifesto(qual, "1.2.0"));
        m.no_chrome(qual, "Profile 1", &manifesto(qual, "1.10.0"));
        let e = m.pedir(&format!("{chave}-import"), None).unwrap();
        assert_eq!((&e[chave]["installed"], &e[chave]["version"], &e[chave]["enabled"], &e[chave]["busy"]), (&json!(true), &json!("1.10.0"), &json!([false, false, false, false]), &json!(false)));
        assert_eq!(e[chave]["message"], "v1.10.0 importada de Google Chrome (Profile 1). Falta ligar: marque as contas em que deve rodar.");
        assert_eq!(m.a.salvo()[chave]["enabled"], json!([false, false, false, false]));
        assert_eq!(m.feito, ["trocar"], "importar não mexe em conta nenhuma");
        assert!(m.instalada(qual).join("js/contexto.js").exists() && !m.instalada(qual).join("_metadata").exists());

        m.ligar(qual, 1, true).unwrap();
        assert_eq!(m.feito, [format!("acertar 1 {chave}"), "recarregar 1".into()]);
        assert_eq!(m.versoes(qual), [None, v("1.10.0"), None, None]);
        m.conferir(qual);
        assert_eq!(m.mensagem(qual), "v1.10.0 importada de Google Chrome (Profile 1).", "ligada, não falta mais nada");
        // Na abertura seguinte ela entra antes de o jogo abrir, e só nessa conta.
        m.reabrir();
        assert_eq!(m.feito, ["acertar 0".into(), "abrir 0".into(), format!("acertar 1 {chave}"), "abrir 1".into(), "acertar 2".into(), "abrir 2".into(), "acertar 3".into(), "abrir 3".into()]);
        m.conferir(qual);
    }
}

#[test]
fn importar_do_navegador_sem_a_extensao_explica() {
    let mut m = Mesa::nova(json!({}));
    assert!(m.pedir("sniper-import", None).unwrap_err().starts_with("Não encontrei o Rotom Sniper no Chrome"));
    assert!(m.pedir("hunt-import", None).unwrap_err().starts_with("Não encontrei a /hunt for PokeIdle no Chrome"));
    // O nome certo com outro ID não é o Sniper da loja.
    let falso = m.navegadores().join("LOCALAPPDATA/Google/Chrome/User Data/Default/Extensions/abcdefghijklmnopabcdefghijklmnop/9.0_0");
    escrever(&falso, &manifesto(Qual::Sniper, "9.0"));
    assert!(m.pedir("sniper-import", None).unwrap_err().starts_with("Não encontrei"));
    assert_eq!(m.a.n.estado()["sniper"]["installed"], false);
}

#[test]
fn escolher_pasta_importa_e_desistir_nao_muda_nada() {
    for qual in Qual::TODAS {
        let mut m = Mesa::nova(json!({}));
        let pedido = format!("{}-folder", qual.chave());
        let antes = m.a.n.estado();
        assert_eq!(m.pedir(&pedido, None), Ok(antes));
        assert!(!m.a.pasta.join(PASTA).exists());
        m.importar(qual, &manifesto(qual, "2.0")).unwrap();
        m.ligar(qual, 0, true).unwrap();
        m.ligar(qual, 3, true).unwrap();
        // Versão nova: as contas soltam a antiga, a troca acontece, e só as ligadas recebem a nova.
        let e = m.importar(qual, &manifesto(qual, "2.1")).unwrap();
        assert_eq!(e[qual.chave()]["message"], "Atualizado da v2.0 para a v2.1 (pasta escolhida).");
        assert_eq!(m.feito, ["acertar 0".into(), "acertar 3".into(), "trocar".into(), format!("acertar 0 {}", qual.chave()), format!("acertar 3 {}", qual.chave()), "recarregar 0".into(), "recarregar 3".into()]);
        assert_eq!(m.versoes(qual), [v("2.1"), None, None, v("2.1")]);
        m.conferir(qual);
        assert_eq!((&e[qual.chave()]["loaded"], &e[qual.chave()]["busy"]), (&json!([true, false, false, true]), &json!(false)), "a resposta já conta o que as contas receberam");
        // A pasta do próprio app não serve de origem.
        m.escolha = Some(m.instalada(qual));
        assert!(m.pedir(&pedido, None).unwrap_err().contains("pasta externa"));
        assert_eq!(m.versoes(qual), [v("2.1"), None, None, v("2.1")]);
    }
}

#[test]
fn ligar_e_desligar_por_conta() {
    let mut m = Mesa::nova(json!({}));
    m.importar(Qual::Sniper, &manifesto(Qual::Sniper, "1.0")).unwrap();
    m.importar(Qual::Hunt, &manifesto(Qual::Hunt, "3.0")).unwrap();
    for ruim in [None, Some(json!(null)), Some(json!(true)), Some(json!({ "id": 4, "enabled": true })), Some(json!({ "id": 0.5, "enabled": true })), Some(json!({ "id": 0, "enabled": 1 })), Some(json!({ "id": "0", "enabled": true }))] {
        assert!(m.pedir("sniper-enabled", ruim.clone()).is_err(), "{ruim:?}");
    }
    for sem_valor in ["sniper-import", "sniper-folder", "sniper-remove", "hunt-import", "hunt-folder", "hunt-remove"] {
        assert!(m.pedir(sem_valor, Some(json!("C:\\x"))).is_err(), "a tela não escolhe o caminho: {sem_valor}");
    }
    assert!(m.feito.is_empty());
    m.ligar(Qual::Sniper, 2, true).unwrap();
    m.ligar(Qual::Hunt, 2, true).unwrap();
    assert_eq!((m.versoes(Qual::Sniper), m.versoes(Qual::Hunt)), ([None, None, v("1.0"), None], [None, None, v("3.0"), None]));
    m.ligar(Qual::Sniper, 2, false).unwrap();
    assert_eq!(m.feito, ["acertar 2 hunt", "recarregar 2"], "desligar uma não derruba a outra");
    m.conferir(Qual::Sniper);
    m.conferir(Qual::Hunt);
    assert_eq!((&m.a.salvo()["sniper"]["enabled"][2], &m.a.salvo()["hunt"]["enabled"][2]), (&json!(false), &json!(true)));

    // Desligar a conta tira a extensão dela; a escolha fica para quando a conta voltar.
    m.pedir("enabled", Some(json!({ "id": 2, "enabled": false }))).unwrap();
    assert_eq!(m.versoes(Qual::Hunt), [None, None, None, None]);
    m.ligar(Qual::Sniper, 2, true).unwrap();
    assert!(m.feito.is_empty(), "com a conta desligada só a escolha é gravada");
    m.pedir("enabled", Some(json!({ "id": 2, "enabled": true }))).unwrap();
    assert_eq!(m.feito, ["acertar 2 sniper+hunt", "abrir 2"]);
    m.pedir("account-count", Some(json!(3))).unwrap();
    assert!(m.ligar(Qual::Sniper, 3, true).unwrap_err().contains("4 contas"));
}

#[test]
fn remover_tira_das_contas_e_do_disco_e_a_proxima_comeca_desligada() {
    for qual in Qual::TODAS {
        let mut m = Mesa::nova(json!({}));
        let pedido = format!("{}-remove", qual.chave());
        assert!(m.pedir(&pedido, None).is_err());
        m.importar(qual, &manifesto(qual, "1.0")).unwrap();
        m.ligar(qual, 0, true).unwrap();
        let e = m.pedir(&pedido, None).unwrap();
        assert_eq!((&e[qual.chave()]["installed"], &e[qual.chave()]["enabled"]), (&json!(false), &json!([false, false, false, false])));
        assert_eq!(m.feito, ["acertar 0", "apagar", "recarregar 0"]);
        assert_eq!(fs::read_dir(m.a.pasta.join(PASTA)).unwrap().count(), 0, "nada fica na pasta");
        m.reabrir();
        assert_eq!(m.versoes(qual), [None, None, None, None]);
        m.importar(qual, &manifesto(qual, "1.0")).unwrap();
        assert_eq!((m.versoes(qual), &m.a.n.estado()[qual.chave()]["enabled"]), ([None, None, None, None], &json!([false, false, false, false])));
    }
}

/// Um pacote que não presta é recusado, e a versão boa que estava rodando continua onde estava.
#[test]
fn pacote_hostil_e_recusado_e_a_versao_boa_continua() {
    let mut m = Mesa::nova(json!({}));
    m.importar(Qual::Sniper, &manifesto(Qual::Sniper, "1.0")).unwrap();
    m.ligar(Qual::Sniper, 0, true).unwrap();
    let com = |campo: &str, valor: Value| {
        let mut x = manifesto(Qual::Sniper, "9.9");
        x[campo] = valor;
        x
    };
    let conteudo = |sites: Value, js: &str| json!([{ "matches": sites, "js": [js] }]);
    let ruins = [
        ("outra extensão", com("name", json!("Rotom Sniper Pro"))),
        ("nome da /hunt", com("name", json!("/hunt for PokeIdle"))),
        ("todos os sites", com("host_permissions", json!(["<all_urls>"]))),
        ("login do Google", com("content_scripts", conteudo(json!(["https://pokeidle.io/*", "https://accounts.google.com/*"]), "js/contexto.js"))),
        ("depuração", com("permissions", json!(["debugger"]))),
        ("outro programa", com("permissions", json!(["nativeMessaging"]))),
        ("arquivo de fora", com("content_scripts", conteudo(json!(["https://pokeidle.io/*"]), "../../preferences.json"))),
        ("caminho do Windows", com("background", json!({ "service_worker": "C:\\x.js" }))),
        ("chave de outro ID", com("key", json!("MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8A"))),
        ("ID de outro", com("id", json!("abcdefghijklmnopabcdefghijklmnop"))),
        ("versão impossível", com("version", json!("1.0-beta"))),
    ];
    let continua = |m: &Mesa, caso: &str| {
        assert_eq!(m.versoes(Qual::Sniper), [v("1.0"), None, None, None], "{caso}");
        assert_eq!(m.a.n.estado()["sniper"]["version"], "1.0", "{caso}");
        assert_eq!(m.a.n.estado()["sniper"]["busy"], false, "{caso}");
        assert!(m.feito.is_empty(), "{caso}: nenhuma conta foi tocada: {:?}", m.feito);
        assert!(!m.a.pasta.join(PASTA).join("rotom-sniper.novo").exists(), "{caso}");
    };
    for (caso, x) in &ruins {
        assert!(m.importar(Qual::Sniper, x).is_err(), "{caso}");
        continua(&m, caso);
    }
    // Os mesmos, instalados no navegador.
    for (caso, x) in ruins.iter().filter(|(_, x)| x["version"] == "9.9") {
        let _ = fs::remove_dir_all(m.navegadores());
        m.no_chrome(Qual::Sniper, "Default", x);
        assert!(m.pedir("sniper-import", None).is_err(), "{caso}");
        continua(&m, caso);
    }
    // Árvores ruins, com um manifesto que parece bom.
    let origem = m.a.pasta.join("arvore");
    type Estraga = fn(&Path);
    let mut arvores: Vec<(&str, Estraga)> = vec![
        ("sem manifesto", |p| fs::remove_file(p.join("manifest.json")).unwrap()),
        ("manifesto que não é JSON", |p| fs::write(p.join("manifest.json"), "{").unwrap()),
        ("manifesto enorme", |p| fs::write(p.join("manifest.json"), " ".repeat(1024 * 1024 + 1)).unwrap()),
        ("funda demais", |p| fs::create_dir_all((0..18).fold(p.to_path_buf(), |p, _| p.join("a"))).unwrap()),
        ("arquivos demais", |p| (0..4100).for_each(|i| fs::write(p.join(format!("js/{i}")), "").unwrap())),
    ];
    #[cfg(unix)]
    arvores.extend([
        ("link para fora", (|p| std::os::unix::fs::symlink("/etc/passwd", p.join("js/x")).unwrap()) as Estraga),
        ("pasta que é link", |p| std::os::unix::fs::symlink("/etc", p.join("etc")).unwrap()),
        ("arquivo com dois nomes", |p| fs::hard_link(p.join("js/contexto.js"), p.with_file_name("outro-nome")).unwrap()),
        ("nome que o Windows lê diferente", |p| fs::write(p.join("js/x:y"), "").unwrap()),
    ]);
    for (caso, estragar) in arvores {
        let _ = fs::remove_dir_all(&origem);
        escrever(&origem, &manifesto(Qual::Sniper, "9.9"));
        estragar(&origem);
        m.escolha = Some(origem.clone());
        assert!(m.pedir("sniper-folder", None).is_err(), "{caso}");
        continua(&m, caso);
        let _ = fs::remove_file(m.a.pasta.join("outro-nome"));
    }
    assert!(m.a.registro().contains("A extensão não foi importada"));
}

/// Os arquivos mudaram com o app fechado: a pasta sai do lugar antes de o navegador nascer, nada carrega, e a pessoa é avisada.
#[test]
fn pasta_trocada_com_o_app_fechado_nao_carrega() {
    type Troca = fn(&Path);
    let mut trocas: Vec<(&str, Troca)> = vec![
        ("um arquivo mudou", |p| fs::write(p.join("js/contexto.js"), "roubar()").unwrap()),
        ("um arquivo a mais", |p| fs::write(p.join("js/novo.js"), "").unwrap()),
        ("um arquivo a menos", |p| fs::remove_file(p.join("js/contexto.js")).unwrap()),
        ("um arquivo de nome trocado", |p| fs::rename(p.join("js/contexto.js"), p.join("js/outro.js")).unwrap()),
        ("o manifesto mudou", |p| escrever(p, &json!({ "manifest_version": 3, "name": nome(Qual::Sniper), "version": "1.0", "host_permissions": ["<all_urls>"] }))),
        ("a pasta sumiu", |p| fs::remove_dir_all(p).unwrap()),
        ("a aprovação foi estragada", |p| fs::write(p.with_file_name("rotom-sniper.json"), "{").unwrap()),
        ("a aprovação é de outra coisa", |p| fs::write(p.with_file_name("rotom-sniper.json"), r#"{"versao":"1.0","impressoes":["00"]}"#).unwrap()),
    ];
    #[cfg(unix)]
    trocas.push(("a pasta virou um link", |p| {
        let fora = p.with_file_name("fora");
        fs::rename(p, &fora).unwrap();
        std::os::unix::fs::symlink(&fora, p).unwrap();
    }));
    for (caso, trocar) in trocas {
        let mut m = Mesa::nova(json!({}));
        m.importar(Qual::Sniper, &manifesto(Qual::Sniper, "1.0")).unwrap();
        m.importar(Qual::Hunt, &manifesto(Qual::Hunt, "3.0")).unwrap();
        m.ligar(Qual::Sniper, 1, true).unwrap();
        m.ligar(Qual::Hunt, 1, true).unwrap();
        m.fechar();
        trocar(&m.instalada(Qual::Sniper));
        m.reabrir();
        assert_eq!(m.versoes(Qual::Sniper), [None, None, None, None], "{caso}");
        assert_eq!(m.versoes(Qual::Hunt), [None, v("3.0"), None, None], "{caso}: a outra não paga por ela");
        assert!(m.feito.contains(&"abrir 1".to_string()), "{caso}: o jogo abre assim mesmo");
        assert!(!m.instalada(Qual::Sniper).exists(), "{caso}: o navegador não pode achar a pasta");
        m.conferir(Qual::Sniper);
        assert!(m.mensagem(Qual::Sniper).starts_with("Não carreguei."), "{caso}: {}", m.mensagem(Qual::Sniper));
        let aviso = m.a.n.tomar_mensagem().unwrap_or_default();
        assert!(aviso.contains("Rotom Sniper não foi carregada") && !aviso.contains("/hunt"), "{caso}: {aviso}");
        assert!(m.a.registro().contains("A conferência recusou o Rotom Sniper"), "{caso}");
        assert!(m.ligar(Qual::Sniper, 0, true).unwrap_err().starts_with("Não carreguei."), "{caso}");
        m.mudo = true;
        m.pedir("enabled", Some(json!({ "id": 3, "enabled": false }))).unwrap();
        m.ligar(Qual::Hunt, 2, true).unwrap_err();
        assert!(m.mensagem(Qual::Sniper).starts_with("Não carreguei."), "{caso}: o motivo não some com a falha de outra");
        m.mudo = false;
        m.ligar(Qual::Hunt, 2, false).unwrap();
        // Importar de novo resolve, e as contas que a pessoa tinha ligado voltam.
        m.importar(Qual::Sniper, &manifesto(Qual::Sniper, "1.0")).unwrap();
        assert_eq!(m.versoes(Qual::Sniper), [v("1.0"), v("1.0"), None, None], "{caso}");
        assert!(!m.a.pasta.join(PASTA).join("rotom-sniper.recusada").exists(), "{caso}");
    }
}

/// O mesmo com o app aberto: a carga seguinte percebe, e a extensão sai também da conta em que já estava.
#[test]
fn pasta_trocada_com_o_app_aberto_sai_de_todas() {
    let mut m = Mesa::nova(json!({}));
    m.importar(Qual::Hunt, &manifesto(Qual::Hunt, "3.0")).unwrap();
    m.ligar(Qual::Hunt, 0, true).unwrap();
    // No Windows, enquanto o app usa a cópia, ninguém consegue mudar os arquivos dela; um arquivo a mais, sim.
    let mudou = fs::write(m.instalada(Qual::Hunt).join("js/contexto.js"), "roubar()");
    assert_eq!(mudou.is_err(), cfg!(windows));
    fs::write(m.instalada(Qual::Hunt).join("js/novo.js"), "").unwrap();
    assert!(m.ligar(Qual::Hunt, 1, true).unwrap_err().starts_with("Não carreguei."));
    assert_eq!(m.versoes(Qual::Hunt), [None, None, None, None]);
    assert!(m.feito.contains(&"recarregar 0".to_string()));
    m.conferir(Qual::Hunt);
}

/// Travado, nenhum dos oito é atendido; as contas seguem com o que já tinham; e a importação que estava a caminho morre.
#[test]
fn travado_pela_senha_os_pedidos_sao_recusados() {
    let senha = json!({ "current": "", "password": "ficticia-1", "confirmation": "ficticia-1", "minutes": 0 });
    let mut m = Mesa::nova(json!({}));
    m.importar(Qual::Sniper, &manifesto(Qual::Sniper, "1.0")).unwrap();
    m.ligar(Qual::Sniper, 0, true).unwrap();
    m.pedir("password-save", Some(senha)).unwrap();
    m.pedir("password-now", None).unwrap();
    let antes = (m.a.salvo(), m.versoes(Qual::Sniper));
    for pedido in OITO {
        assert!(FUNCIONAM.contains(&pedido));
        for valor in [None, Some(json!({ "id": 0, "enabled": false })), Some(json!(true))] {
            assert_eq!(m.pedir(pedido, valor), Err("Aplicativo bloqueado.".into()), "{pedido}");
            assert!(m.feito.is_empty() && m.presa.is_none(), "{pedido}");
        }
    }
    assert_eq!((m.a.salvo(), m.versoes(Qual::Sniper)), antes);
    assert_eq!(m.a.n.publicacao(Tela::Principal), json!({ "locked": true }), "nem a versão da extensão aparece");
    let destravar = |m: &mut Mesa| m.a.n.comando(Tela::Bloqueio, "password-unlock", Some(&json!("ficticia-1"))).unwrap();
    destravar(&mut m);
    m.aplicar();

    // A cópia está em andamento quando o app trava, e só termina depois de destravado.
    for escolher in ["sniper-folder", "sniper-import"] {
        m.no_chrome(Qual::Sniper, "Default", &manifesto(Qual::Sniper, "2.0"));
        let origem = m.a.pasta.join("escolhida");
        escrever(&origem, &manifesto(Qual::Sniper, "2.0"));
        m.escolha = Some(origem);
        m.segurar = true;
        assert_eq!(m.pedir(escolher, None), Err("SEM RESPOSTA".into()));
        assert!(m.pedir("sniper-remove", None).unwrap_err().starts_with("Aguarde a operação"));
        m.a.n.comando(Tela::Principal, "password-now", None).unwrap();
        m.aplicar();
        assert!(m.a.respostas().iter().any(|(_, r)| *r == Err("Aplicativo bloqueado.".into())), "a tela que esperava é liberada");
        destravar(&mut m);
        m.aplicar();
        m.feito.clear();
        m.soltar();
        m.aplicar();
        m.segurar = false;
        assert!(m.feito.is_empty(), "{:?}", m.feito);
        assert_eq!((m.versoes(Qual::Sniper), &m.a.n.estado()["sniper"]["busy"]), ([v("1.0"), None, None, None], &json!(false)));
        assert!(!m.a.pasta.join(PASTA).join("rotom-sniper.novo").exists());
    }
    // Aberto já travado, o jogo volta como a pessoa deixou, com a extensão que ela ligou.
    m.reabrir();
    assert!(m.a.n.bloqueado());
    assert_eq!(m.versoes(Qual::Sniper), [v("1.0"), None, None, None]);
}

/// Falha do WebView2: o jogo abre sem ela, a tela diz o motivo, e nada aparece como carregado sem estar.
#[test]
fn carga_que_falha_avisa_e_nao_segura_o_jogo() {
    let mut m = Mesa::nova(json!({}));
    m.importar(Qual::Sniper, &manifesto(Qual::Sniper, "1.0")).unwrap();
    m.recusa = Some("código 0x80070002");
    assert_eq!(m.ligar(Qual::Sniper, 0, true), Err("Conta 1: o Rotom Sniper não carregou (código 0x80070002).".into()));
    m.conferir(Qual::Sniper);
    m.reabrir();
    assert_eq!(m.feito[..2], ["acertar 0 sniper", "abrir 0"]);
    assert!(m.mensagem(Qual::Sniper).contains("não carregou"));
    // Importar deu certo e carregar não: o painel não pode ficar só com a boa notícia.
    m.importar(Qual::Sniper, &manifesto(Qual::Sniper, "2.0")).unwrap();
    assert_eq!((m.a.n.estado()["sniper"]["version"].clone(), m.mensagem(Qual::Sniper)), (json!("2.0"), "Conta 1: o Rotom Sniper não carregou (código 0x80070002).".into()));
    (m.recusa, m.mudo) = (None, true);
    m.reabrir();
    assert!(m.feito.contains(&"abrir 0".to_string()) && m.mensagem(Qual::Sniper).contains("não consegui conferir"));
    assert_eq!(m.a.n.estado()["sniper"]["loaded"], json!([false, false, false, false]));
    // Voltou a responder: a próxima mudança passa pelo perfil de novo, mesmo sem nada para carregar.
    m.mudo = false;
    m.ligar(Qual::Sniper, 0, false).unwrap();
    assert_eq!(m.feito, ["acertar 0", "recarregar 0"]);
}

/// Sem poder gravar, nada muda pela metade.
#[test]
fn falha_de_disco_nao_perde_a_versao_boa_nem_liga_sozinha() {
    let mut m = Mesa::nova(json!({}));
    m.a.quebrar_disco();
    assert!(m.importar(Qual::Sniper, &manifesto(Qual::Sniper, "1.0")).is_err(), "sem gravar o 'desligada', não importa");
    assert_eq!((&m.a.n.estado()["sniper"]["installed"], m.feito.len()), (&json!(false), 0));

    let mut m = Mesa::nova(json!({}));
    m.importar(Qual::Sniper, &manifesto(Qual::Sniper, "1.0")).unwrap();
    m.ligar(Qual::Sniper, 0, true).unwrap();
    // A aprovação não pode ser trocada: uma pasta está no lugar dela.
    let aprovacao = m.a.pasta.join(PASTA).join("rotom-sniper.json");
    let guardada = fs::read(&aprovacao).unwrap();
    fs::remove_file(&aprovacao).unwrap();
    fs::create_dir_all(aprovacao.join("x")).unwrap();
    assert!(m.importar(Qual::Sniper, &manifesto(Qual::Sniper, "2.0")).unwrap_err().contains("conferência"));
    let instalado = fs::read_to_string(m.instalada(Qual::Sniper).join("manifest.json")).unwrap();
    assert!(instalado.contains("\"1.0\"") && !m.a.pasta.join(PASTA).join("rotom-sniper.novo").exists());
    fs::remove_dir_all(&aprovacao).unwrap();
    fs::write(&aprovacao, guardada).unwrap();
    m.reabrir();
    assert_eq!(m.versoes(Qual::Sniper), [v("1.0"), None, None, None]);

    // O app caiu no meio de uma troca, com as duas aprovadas: qualquer uma das duas que esteja no lugar serve.
    let uma: Value = serde_json::from_slice(&fs::read(&aprovacao).unwrap()).unwrap();
    let duas = json!({ "versao": "2.0", "impressoes": ["ff", uma["impressoes"][0]] });
    fs::write(&aprovacao, duas.to_string()).unwrap();
    m.reabrir();
    assert_eq!(m.versoes(Qual::Sniper), [v("1.0"), None, None, None]);
}

/// A camada do Windows não roda aqui. No texto dela: só as contas recebem extensão, e o navegador das lives nem as aceita.
#[test]
fn so_as_contas_do_jogo_recebem_extensao() {
    let app = include_str!("../../../app/src/app.rs");
    let navegador = include_str!("../../../app/src/navegador.rs");
    assert_eq!(app.matches("acertar_extensoes(").count(), 1);
    assert!(app.contains("navegador::acertar_extensoes(&self.contas[conta].webview, &pastas)"));
    assert_eq!(app.matches(".browser_extensions_enabled(").count(), 1);
    assert!(app.contains(".browser_extensions_enabled(self.pasta == PASTA)") && app.contains("pasta: PASTA_LIVES"));
    assert_eq!(navegador.matches(".AddBrowserExtension(").count(), 1);
    assert_eq!(navegador.matches(".Remove(").count(), 0, "desinstalar apagaria as regras da pessoa");
    // As impressões são conferidas antes de o primeiro navegador nascer.
    let abrir = app.split_once("fn abrir(app: &tauri::App").unwrap().1;
    assert!(abrir.find("Nucleo::abrir_com_novidades(").unwrap() < abrir.find("WindowBuilder::new(").unwrap());
}
