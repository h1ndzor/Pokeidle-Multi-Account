mod comum;
use comum::*;
use preferencias::backup::{ALLOWED, RESTAURAVEIS};
use preferencias::backup_session::{backup_file_name, Ambiente, DiscoBackup, Sessao};
use preferencias::gravacao::{DiscoGravacao, ErroDisco};
use registro::js::Js;
use std::cell::RefCell;
use std::collections::BTreeMap;
use std::rc::Rc;

#[derive(Default)]
struct Mundo {
    arquivos: BTreeMap<String, Vec<u8>>,
    falhas: BTreeMap<String, String>,
    logs: Vec<Js>,
    tempo: f64,
    temporarios: u32,
}

/// Nos retratos e nas falhas, o temporário aparece como `<destino>.tmp`.
fn limpo(nome: &str) -> String {
    match nome.strip_suffix(".tmp").and_then(|r| r.rsplit_once('.')).and_then(|(r, _)| r.rsplit_once('.')) {
        Some((destino, _)) => format!("{destino}.tmp"),
        None => nome.to_string(),
    }
}

#[derive(Clone)]
struct Falso(Rc<RefCell<Mundo>>);

impl Falso {
    fn exige(&self, metodo: &str, nome: &str) -> Result<(), ErroDisco> {
        let mundo = self.0.borrow();
        let codigo = mundo.falhas.get(&format!("{metodo}:*")).or_else(|| mundo.falhas.get(&format!("{metodo}:{}", limpo(nome))));
        match codigo {
            None => Ok(()),
            Some(c) => Err(ErroDisco { codigo: (c != "SEM").then(|| c.clone()) }),
        }
    }
    fn pegar(&self, nome: &str) -> Result<Vec<u8>, ErroDisco> {
        self.0.borrow().arquivos.get(nome).cloned().ok_or_else(|| ErroDisco::novo("ENOENT"))
    }
}

impl DiscoGravacao for Falso {
    type Arquivo = String;
    fn criar_exclusivo(&mut self, p: &str) -> Result<String, ErroDisco> {
        self.exige("criar", p)?;
        if self.0.borrow().arquivos.contains_key(p) {
            return Err(ErroDisco::novo("EEXIST"));
        }
        self.0.borrow_mut().arquivos.insert(p.into(), Vec::new());
        Ok(p.into())
    }
    fn escrever(&mut self, a: &mut String, dados: &[u8]) -> Result<(), ErroDisco> {
        self.exige("escrever", a)?;
        self.0.borrow_mut().arquivos.insert(a.clone(), dados.to_vec());
        Ok(())
    }
    fn fechar(&mut self, a: String) -> Result<(), ErroDisco> {
        self.exige("fechar", &a)
    }
    fn renomear(&mut self, de: &str, para: &str) -> Result<(), ErroDisco> {
        self.exige("renomear", para)?;
        let t = self.pegar(de)?;
        let mut m = self.0.borrow_mut();
        m.arquivos.remove(de);
        m.arquivos.insert(para.into(), t);
        Ok(())
    }
    fn remover(&mut self, p: &str) -> Result<(), ErroDisco> {
        self.exige("remover", p)?;
        self.0.borrow_mut().arquivos.remove(p);
        Ok(())
    }
}

impl DiscoBackup for Falso {
    fn existe(&mut self, p: &str) -> bool {
        self.exige("existe", p).is_ok() && self.0.borrow().arquivos.contains_key(p)
    }
    /// As falhas dos roteiros separam conferir o tamanho e ler, como no app atual.
    fn ler_ate(&mut self, p: &str, limite: u64) -> Result<Vec<u8>, ErroDisco> {
        self.exige("tamanho", p)?;
        let mut dados = self.pegar(p)?;
        if dados.len() as u64 > limite {
            dados.truncate(limite as usize + 1);
            return Ok(dados);
        }
        self.exige("ler", p)?;
        Ok(dados)
    }
    fn ler(&mut self, p: &str) -> Result<Vec<u8>, ErroDisco> {
        self.exige("ler", p)?;
        self.pegar(p)
    }
}

impl Ambiente for Falso {
    fn agora(&mut self) -> f64 {
        self.0.borrow().tempo
    }
    fn temporario(&mut self, destino: &str) -> String {
        let mut m = self.0.borrow_mut();
        m.temporarios += 1;
        format!("{destino}.1.{:012x}.tmp", m.temporarios)
    }
    fn info(&mut self, m: &str) {
        self.0.borrow_mut().logs.push(Js::Arr(vec!["info".into(), m.into()]));
    }
    fn error(&mut self, m: &str) {
        self.0.borrow_mut().logs.push(Js::Arr(vec!["error".into(), m.into()]));
    }
}

fn fnv(dados: &[u8]) -> u32 {
    dados.iter().fold(2_166_136_261u32, |h, b| (h ^ u32::from(*b)).wrapping_mul(16_777_619))
}

fn retrato(arquivos: &BTreeMap<String, Vec<u8>>) -> BTreeMap<String, String> {
    arquivos
        .iter()
        .map(|(k, v)| {
            let t = String::from_utf8(v.clone()).expect("utf-8");
            let curto = if registro::js::comprimento(&t) <= 160 { t } else { format!("#{}:{}", v.len(), fnv(v)) };
            (limpo(k), curto)
        })
        .collect()
}

fn conteudo(v: &Js) -> Vec<u8> {
    match v.as_str() {
        Some(s) => s.as_bytes().to_vec(),
        None => texto(v, "rep").repeat(num(v, "n") as usize).into_bytes(),
    }
}

fn erro_ou(r: Result<Js, String>, passo: &Js, onde: &str) {
    match r {
        Ok(v) => {
            assert!(passo.get("erro").is_none(), "esperava erro: {onde}");
            assert_eq!(v.stringify(), campo(passo, "ok").stringify(), "{onde}");
        }
        Err(e) => assert_eq!(Some(e.as_str()), passo.get("erro").and_then(Js::as_str), "{onde}"),
    }
}

#[test]
fn roteiros_iguais_ao_original() {
    conferir(&fixture(include_str!("fixtures/sessao.json")));
}

/// Conferência pesada com um arquivo gerado fora do repositório (`SESSAO_CASOS=<arquivo>`).
#[test]
fn arquivo_extra() {
    if let Ok(caminho) = std::env::var("SESSAO_CASOS") {
        conferir(&fixture(&std::fs::read_to_string(caminho).expect("arquivo")));
    }
}

fn conferir(dados: &Js) {
    let roteiros = lista(dados, "roteiros");
    assert!(roteiros.len() >= 150);
    let (mut aplicados, mut recusas) = (0, 0);
    for (i, roteiro) in roteiros.iter().enumerate() {
        let mundo = Falso(Rc::new(RefCell::new(Mundo { tempo: 1_796_000_000_000.0, ..Mundo::default() })));
        for (k, v) in campo(roteiro, "inicial").entradas() {
            mundo.0.borrow_mut().arquivos.insert(k.clone(), conteudo(v));
        }
        let mut sessao = Sessao::new("/dados/preferences.json", mundo.clone(), mundo.clone(), "1.4.0", num(roteiro, "ttl"), &ALLOWED);
        assert_eq!(sessao.before, texto(roteiro, "antes"));
        let mut esperados = retrato(&mundo.0.borrow().arquivos);
        let mut aplicado = "null".to_string();
        for (j, passo) in lista(roteiro, "passos").iter().enumerate() {
            let onde = format!("roteiro {i}, passo {j}: {}", passo.stringify());
            match texto(passo, "op") {
                "previa" => {
                    let p = sessao.preview_from(texto(passo, "origem"));
                    let v = Js::obj([
                        ("ok", p.ok.into()),
                        ("quantas", Js::Num(p.quantas as f64)),
                        ("descartadas", Js::Num(p.descartadas as f64)),
                        ("erro", p.erro.into()),
                    ]);
                    erro_ou(Ok(v), passo, &onde);
                }
                "aplicar" => {
                    let r = sessao.apply(passo.get("memoria")).map(|()| Js::obj([("ok", true.into()), ("reiniciar", true.into())]));
                    if r.is_ok() { aplicados += 1 } else { recusas += 1 }
                    erro_ou(r, passo, &onde);
                }
                "fixar" => assert_eq!(sessao.pin(campo(passo, "memoria")).stringify(), texto(passo, "saida"), "{onde}"),
                "exportar" => {
                    let r = sessao.export_to(texto(passo, "destino")).map(|n| Js::obj([("descartadas", Js::Num(n as f64))]));
                    erro_ou(r, passo, &onde);
                }
                "tempo" => mundo.0.borrow_mut().tempo += num(passo, "ms"),
                "falha" => {
                    mundo.0.borrow_mut().falhas.insert(texto(passo, "chave").into(), texto(passo, "codigo").into());
                }
                "sarar" => mundo.0.borrow_mut().falhas.clear(),
                "gravar" => {
                    mundo.0.borrow_mut().arquivos.insert(texto(passo, "caminho").into(), conteudo(campo(passo, "conteudo")));
                }
                outro => panic!("op {outro}"),
            }
            if let Some(a) = passo.get("arquivos") {
                esperados = a.entradas().iter().map(|(k, v)| (k.clone(), v.as_str().unwrap().to_string())).collect();
            }
            if let Some(a) = passo.get("aplicado") {
                aplicado = a.as_str().unwrap().to_string();
            }
            assert_eq!(retrato(&mundo.0.borrow().arquivos), esperados, "{onde}");
            let logs = Js::Arr(std::mem::take(&mut mundo.0.borrow_mut().logs));
            assert_eq!(logs.stringify(), passo.get("logs").map_or("[]".into(), Js::stringify), "{onde}");
            assert_eq!(sessao.applied().map_or("null".into(), Js::stringify), aplicado, "{onde}");
        }
    }
    // A fixture precisa exercitar os dois caminhos.
    assert!(aplicados >= 40 && recusas >= 40, "{aplicados} aplicados, {recusas} recusas");
}

#[test]
fn nome_do_arquivo() {
    for c in lista(&fixture(include_str!("fixtures/sessao.json")), "nomes") {
        assert_eq!(backup_file_name(relogio(c, "ms"), num(c, "min") as i32), texto(c, "s"));
    }
}

/// Bytes que não são UTF-8 são recusados (o Node trocaria por U+FFFD); nada é alterado.
#[test]
fn utf8_invalido_recusado() {
    let mundo = Falso(Rc::new(RefCell::new(Mundo::default())));
    let lixo = b"{\"names\":[\"\xff\"]}".to_vec();
    mundo.0.borrow_mut().arquivos.insert("/dados/preferences.json".into(), lixo.clone());
    mundo.0.borrow_mut().arquivos.insert("/x/b.json".into(), b"{\"app\":\"\xff\"}".to_vec());
    let mut sessao = Sessao::new("/dados/preferences.json", mundo.clone(), mundo.clone(), "", 1000.0, &ALLOWED);
    assert!(sessao.export_to("/x/saida.json").is_err());
    assert!(!sessao.preview_from("/x/b.json").ok);
    assert_eq!(mundo.0.borrow().arquivos["/dados/preferences.json"], lixo);
    assert!(!mundo.0.borrow().arquivos.contains_key("/x/saida.json"));
}

/// Preferências locais muito fundas (arquivo real anômalo, não é o backup que é
/// fundo): aplicar um backup válido recusa com erro controlado, não derruba o
/// processo, não grava nada e não altera nenhum arquivo — com e sem
/// `mobileAccess` no arquivo local (caminhos que clonam as preferências atuais).
/// Pré-revisão/revisão do diferencial: antes, clone e gravação indentada
/// recursivos abortavam o processo aqui.
#[test]
fn local_muito_fundo_recusa_sem_derrubar() {
    const ARQ: &str = "/dados/preferences.json";
    let fundo = format!("{{\"x\":{}0{}}}", "[".repeat(20_000), "]".repeat(20_000));
    for (nome, local) in [
        ("sem mobileAccess", fundo.clone()),
        ("com mobileAccess", format!("{{\"mobileAccess\":true,\"x\":{}0{}}}", "[".repeat(20_000), "]".repeat(20_000))),
    ] {
        let mundo = Falso(Rc::new(RefCell::new(Mundo { tempo: 1_796_000_000_000.0, ..Mundo::default() })));
        mundo.0.borrow_mut().arquivos.insert(ARQ.into(), local.clone().into_bytes());
        // Backup válido com uma chave restaurável: passa da validação estrita e DEIXA pendência —
        // assim a recusa vem da leitura das preferências locais, não da falta de prévia.
        mundo.0.borrow_mut().arquivos.insert(
            "/tmp/backup.json".into(),
            br#"{"app":"pokeidle-multi","formato":1,"preferencias":{"miniReport":true}}"#.to_vec(),
        );
        let mut sessao = Sessao::new(ARQ, mundo.clone(), mundo.clone(), "1.4.0", 1000.0, &ALLOWED);
        let antes = retrato(&mundo.0.borrow().arquivos);

        let previa = sessao.preview_from("/tmp/backup.json");
        assert!(previa.ok, "{nome}: {:?}", previa.erro);

        let falha = sessao.apply(None).expect_err("{nome}: aplicar devia recusar com erro controlado");
        assert!(falha.contains("não puderam ser lidas") && falha.contains("Nada foi alterado"), "{nome}: {falha}");

        let falha_export = sessao.export_to("/tmp/exportado.json").expect_err("{nome}: exportar devia recusar");
        assert!(falha_export.contains("não puderam ser lidas"), "{nome}: {falha_export}");

        // Nenhum arquivo mudou: o original continua lá, byte a byte, e nada novo apareceu.
        let depois = retrato(&mundo.0.borrow().arquivos);
        assert_eq!(depois, antes, "{nome}: arquivos alterados na recusa");
        let de_volta = String::from_utf8(mundo.0.borrow().arquivos.get(ARQ).cloned().unwrap_or_default()).unwrap();
        assert_eq!(de_volta, local, "{nome}: preferências locais foram alteradas");
        assert!(sessao.applied().is_none(), "{nome}: aplicado não devia ficar setado");
    }
}

/// Os roteiros acima usam a lista toda, para comparar com o app atual. Com a lista do app em Rust, o que está fora dela não
/// é guardado na prévia, não é gravado e não entra no `pin` das gravações seguintes.
#[test]
fn so_a_lista_do_app_passa_da_previa() {
    assert!(RESTAURAVEIS.iter().all(|k| ALLOWED.contains(k)));
    let mundo = Falso(Rc::new(RefCell::new(Mundo::default())));
    let atuais = br#"{"alerts":true,"trayMode":false,"zoom":[1,1,1,1]}"#.to_vec();
    mundo.0.borrow_mut().arquivos.insert("/dados/preferences.json".into(), atuais);
    let arquivo = br#"{"app":"pokeidle-multi","formato":1,"preferencias":{"alerts":false,"trayMode":true,"zoom":[2,1,1,1]}}"#.to_vec();
    mundo.0.borrow_mut().arquivos.insert("/x/b.json".into(), arquivo);
    let mut sessao = Sessao::new("/dados/preferences.json", mundo.clone(), mundo.clone(), "", 1000.0, &RESTAURAVEIS);
    let p = sessao.preview_from("/x/b.json");
    assert_eq!((p.ok, p.quantas, p.trazidas, p.mantidas), (true, 1, vec!["Zoom"], vec!["Alertas", "Bandeja"]));
    let memoria = Js::parse(r#"{"alerts":true,"trayMode":false,"zoom":[1,1,1,1]}"#).unwrap();
    sessao.apply(Some(&memoria)).unwrap();
    let salvo = Js::parse(&String::from_utf8(mundo.0.borrow().arquivos["/dados/preferences.json"].clone()).unwrap()).unwrap();
    assert_eq!(salvo.stringify(), r#"{"alerts":true,"trayMode":false,"zoom":[2,1,1,1]}"#);
    assert_eq!(sessao.applied().unwrap().stringify(), r#"{"zoom":[2,1,1,1]}"#);
    assert_eq!(sessao.pin(&memoria).stringify(), r#"{"alerts":true,"trayMode":false,"zoom":[2,1,1,1]}"#);
    assert!(mundo.0.borrow().logs.iter().any(|l| l.stringify().contains("1 preferência. Ficam como estão: 2.")));
}

/// Revisão 3 do backup: prévia sem nada restaurável (só chaves fora da lista do app) não deixa pendência.
/// Aplicar direto depois recusa com a falta de prévia, e nada é gravado — nem cópia, nem preferências.
#[test]
fn previa_sem_nada_restauravel_nao_deixa_pendente() {
    let mundo = Falso(Rc::new(RefCell::new(Mundo::default())));
    mundo.0.borrow_mut().arquivos.insert("/dados/preferences.json".into(), br#"{"setupDone":true}"#.to_vec());
    // `accountCount` e `enabled` são conhecidos (ALLOWED) mas não restauráveis: a prévia os nomeia e não fica pendente.
    mundo.0.borrow_mut().arquivos.insert(
        "/x/b.json".into(),
        br#"{"app":"pokeidle-multi","formato":1,"preferencias":{"accountCount":4,"enabled":[true,true,true,true]}}"#.to_vec(),
    );
    let mut sessao = Sessao::new("/dados/preferences.json", mundo.clone(), mundo.clone(), "", 1000.0, &RESTAURAVEIS);
    let antes = retrato(&mundo.0.borrow().arquivos);

    let p = sessao.preview_from("/x/b.json");
    assert_eq!((p.ok, p.quantas, p.trazidas.len()), (true, 0, 0), "{:?}", p);
    assert_eq!(p.mantidas, vec!["Número de contas", "Contas ligadas"]);

    let falha = sessao.apply(None).expect_err("sem nada restaurável, aplicar devia recusar");
    assert!(falha.contains("prévia"), "{falha}");

    // Nenhum arquivo mudou: nem as preferências, nem cópia de segurança nova; nada foi "aplicado".
    assert_eq!(retrato(&mundo.0.borrow().arquivos), antes, "arquivos alterados na recusa");
    assert!(!mundo.0.borrow().arquivos.contains_key("/dados/preferences.antes-do-backup.json"));
    assert!(sessao.applied().is_none());
    // E o pin segue devolvendo a memória como veio: não há backup aplicado.
    let memoria = Js::parse(r#"{"alerts":true}"#).unwrap();
    assert_eq!(sessao.pin(&memoria).stringify(), r#"{"alerts":true}"#);
}

/// Revisão de 28/12: a prévia aceita o backup da versão limpa (atalhos sem ULTRA) e o antigo (com ULTRA).
#[test]
fn previa_aceita_backup_da_versao_limpa_sem_ultra_e_o_antigo() {
    let sem = br#"{"app":"pokeidle-multi","formato":1,"preferencias":{"names":["Ana","Bia","Caio","Davi"],"shortcuts":{"palette":"Ctrl+K","grid":"Ctrl+Alt+G","columns":"Ctrl+Alt+C","focus":"Ctrl+Alt+F","collapse":"Ctrl+Alt+J","painel":"Ctrl+Alt+H","contas":"Ctrl+Alt+N","atividade":"Ctrl+Alt+A","ajustes":"Ctrl+Alt+T","global":"Ctrl+Alt+M","enabled":false},"torreDia":{"done":["","","",""],"remind":[true,true,true,true],"remindHour":[16,16,16,16]},"passeRemind":[true,true,true,true]}}"#.to_vec();
    let com = br#"{"app":"pokeidle-multi","formato":1,"preferencias":{"names":["Ana","Bia","Caio","Davi"],"shortcuts":{"palette":"Ctrl+K","grid":"Ctrl+Alt+G","columns":"Ctrl+Alt+C","focus":"Ctrl+Alt+F","collapse":"Ctrl+Alt+J","painel":"Ctrl+Alt+H","contas":"Ctrl+Alt+N","atividade":"Ctrl+Alt+A","ajustes":"Ctrl+Alt+T","ultra":"Ctrl+Alt+U","global":"Ctrl+Alt+M","enabled":false}}}"#.to_vec();
    for (nome, arquivo) in [("limpo sem ultra", sem), ("antigo com ultra", com)] {
        let mundo = Falso(Rc::new(RefCell::new(Mundo::default())));
        mundo.0.borrow_mut().arquivos.insert("/dados/preferences.json".into(), br#"{"setupDone":true}"#.to_vec());
        mundo.0.borrow_mut().arquivos.insert("/x/b.json".into(), arquivo);
        let mut sessao = Sessao::new("/dados/preferences.json", mundo.clone(), mundo.clone(), "", 1000.0, &RESTAURAVEIS);
        let p = sessao.preview_from("/x/b.json");
        assert!(p.ok && p.erro.is_empty(), "{nome}: {}", p.erro);
        assert_eq!(p.trazidas, vec!["Nomes das contas"], "{nome}");
    }
}
