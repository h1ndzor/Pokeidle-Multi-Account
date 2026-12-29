//! As reproduções da revisão de 29/12/2026 (revisao-29-12-rust-hunt1.md), com o programa como ele é: o navegador das contas
//! só aceita extensões se a /hunt já estava importada e conferida ao abrir. Arquivos de verdade numa pasta temporária, um
//! Chrome de mentira e o WebView2 de mentira (ele confirma toda carga pedida).
//!
//! 1. Só entra o que a /hunt da loja declara: sem permissões, scripts só em https://pokeidle.io/*, endereço de atualização da
//!    Chrome Web Store, ID da loja; nada do Rotom Sniper. A pasta escolhida à mão não existe mais. Uma versão nova (mesmo só
//!    com um comentário diferente) volta desligada em todas as contas. Uma cópia antiga aprovada que a regra de hoje recusa
//!    não carrega.
//! 2. Sem uma escolha válida da pessoa, nada é pedido ao navegador: sem preferências, com elas estragadas, pela metade, de
//!    versões antigas, com a escolha de outra cópia ou depois de um backup antigo. E, da R2 (revisao-29-12-rust-hunt1-r2.md),
//!    com a impressão legítima mas `hunt.enabled` que não seja exatamente quatro booleanos.
mod apoio;
use apoio::{App, CONTAR};
use ponte::catalogo::PROIBIDO;
use ponte::extensoes::{self, Origem, Qual, ID_DA_HUNT, PASTA};
use ponte::nucleo::{Efeito, Escolha, Nucleo};
use ponte::telas::Tela;
use remoto::cripto::CriptoReal;
use remoto::mobile_auth::Cripto;
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};

const LOJA: &str = "https://clients2.google.com/service/update2/crx";
const NADA: [bool; 4] = [false; 4];

/// Como o manifesto da /hunt 1.0.36 da loja: sem permissões, scripts só no jogo.
fn da_loja(versao: &str) -> Value {
    json!({ "update_url": LOJA, "manifest_version": 3, "name": "/hunt for PokeIdle", "version": versao,
        "description": "Mostra, acima do seu pokémon em campo no PokeIdle, onde caçar.",
        "content_scripts": [{ "matches": ["https://pokeidle.io/*"], "js": ["src/hook.js"], "all_frames": true, "run_at": "document_start", "world": "MAIN" },
            { "matches": ["https://pokeidle.io/*"], "css": ["src/ui.css"], "all_frames": true, "run_at": "document_start" }] })
}

/// O Rotom Sniper com o nome trocado para o da /hunt, e as permissões dele (o modelo `sniper()` de tests/extensoes.rs).
fn sniper_renomeado(versao: &str) -> Value {
    json!({ "manifest_version": 3, "name": "/hunt for PokeIdle", "version": versao, "permissions": ["storage", "tabs"],
        "host_permissions": ["https://pokeidle.io/*"], "content_scripts": [{ "matches": ["https://pokeidle.io/*"], "js": ["src/hook.js"] }] })
}

fn escrever(pasta: &Path, manifesto: &Value, js: &str) {
    let _ = fs::remove_dir_all(pasta);
    fs::create_dir_all(pasta.join("src")).unwrap();
    fs::create_dir_all(pasta.join("_metadata")).unwrap();
    fs::write(pasta.join("manifest.json"), manifesto.to_string()).unwrap();
    fs::write(pasta.join("src/hook.js"), js).unwrap();
    fs::write(pasta.join("src/ui.css"), "/* nada */").unwrap();
    fs::write(pasta.join("_metadata/verified_contents.json"), "{}").unwrap();
}

struct Mesa {
    a: App,
    /// As contas a que o núcleo pediu para carregar a /hunt, desde a última abertura ou pedido.
    cargas: Vec<usize>,
    recarregadas: Vec<usize>,
    preparou: bool,
}

impl Mesa {
    fn nova(preferencias: Value) -> Mesa {
        let mut m = Mesa { a: App::novo(preferencias), cargas: vec![], recarregadas: vec![], preparou: false };
        m.abrir();
        m
    }

    fn fechar(&mut self) {
        self.a.n.encerrar();
        self.a.n = Nucleo::abrir(&self.a.pasta.join("fechado"), "0.1.0", Box::new(self.a.mundo.clone()));
    }

    fn abrir(&mut self) {
        self.fechar();
        self.a.n = Nucleo::abrir(&self.a.pasta, "0.1.0", Box::new(self.a.mundo.clone()));
        self.cargas.clear();
        for i in 0..4 {
            self.a.n.conta_pronta(i);
            self.aplicar();
        }
    }

    fn navegadores(&self) -> PathBuf {
        self.a.pasta.join("navegadores")
    }

    /// Instala no Chrome de mentira, na pasta do ID da /hunt, como a Web Store faz (só uma versão no perfil).
    fn no_chrome(&self, manifesto: &Value, js: &str) {
        let _ = fs::remove_dir_all(self.navegadores());
        let versao = format!("{}_0", manifesto["version"].as_str().unwrap());
        escrever(&self.navegadores().join("LOCALAPPDATA/Google/Chrome/User Data/Default/Extensions").join(ID_DA_HUNT).join(versao), manifesto, js);
    }

    fn aplicar(&mut self) {
        loop {
            let efeitos = self.a.n.tomar_efeitos();
            if efeitos.is_empty() {
                return;
            }
            for e in efeitos {
                match &e {
                    Efeito::PrepararExtensao { operacao, qual, .. } => {
                        self.preparou = true;
                        let navegadores = self.navegadores();
                        let env = |n: &str| Some(navegadores.join(n).to_string_lossy().into_owned());
                        let r = extensoes::preparar(&self.a.pasta, *qual, Origem::Navegador, &env, CONTAR).map(|p| Some(Box::new(p)));
                        self.a.n.extensao_preparada(*operacao, r);
                    }
                    Efeito::AcertarExtensoes { conta, pastas, recarregar } => {
                        if !pastas.is_empty() {
                            self.cargas.push(*conta);
                        }
                        let quais: Vec<Qual> = pastas.iter().map(|p| p.0).collect();
                        self.a.n.extensoes_acertadas(*conta, &quais, *recarregar, Ok(pastas.iter().map(|_| Ok(())).collect()));
                    }
                    Efeito::TrocarExtensao(q) => self.a.n.trocar_extensao(*q),
                    Efeito::ConcluirExtensao(q) => self.a.n.concluir_extensao(*q),
                    Efeito::ApagarExtensao(q) => self.a.n.apagar_extensao(*q),
                    Efeito::Recarregar { conta, .. } => self.recarregadas.push(*conta),
                    Efeito::Esconder(s) => self.a.n.escondeu(*s, Ok(())),
                    _ => {}
                }
                self.a.feitos.push(e);
            }
        }
    }

    fn pedir(&mut self, pedido: &str, valor: Option<Value>) -> Result<Value, String> {
        self.cargas.clear();
        self.recarregadas.clear();
        self.preparou = false;
        self.a.feitos.clear();
        let r = self.a.n.comando(Tela::Principal, pedido, valor.as_ref());
        let espera = self.a.n.tomar_espera();
        self.aplicar();
        match espera {
            Some(id) => self.a.respostas().into_iter().find(|(e, _)| *e == id).map_or(Err("SEM RESPOSTA".into()), |(_, r)| r),
            None => self.a.n.resposta_depois_dos_efeitos(r),
        }
    }

    fn importar(&mut self, manifesto: &Value, js: &str) -> Result<Value, String> {
        self.no_chrome(manifesto, js);
        self.pedir("hunt-import", None)
    }

    fn ligar(&mut self, i: usize) -> Result<Value, String> {
        self.pedir("hunt-enabled", Some(json!({ "id": i, "enabled": true })))
    }

    fn hunt(&self) -> Value {
        self.a.n.estado()["hunt"].clone()
    }

    /// A /hunt da loja importada e o programa reaberto, como na primeira vez de verdade.
    fn importada() -> Mesa {
        let mut m = Mesa::nova(json!({ "setupDone": true }));
        m.importar(&da_loja("1.0.36"), "// A").unwrap();
        m.abrir();
        assert!(m.a.n.extensoes_ligadas(), "a cópia conferida abre a porta das contas");
        m
    }

    fn preferencias(&self) -> PathBuf {
        self.a.pasta.join("preferences.json")
    }
}

/// Bloqueio 2: com a cópia aprovada e sem uma escolha válida, nenhuma conta recebe a /hunt.
#[test]
fn sem_escolha_valida_nenhuma_conta_recebe_a_hunt() {
    let casos: [(&str, Option<&str>); 9] = [
        ("sem preferences.json", None),
        ("só setupDone", Some(r#"{"setupDone":true}"#)),
        ("preferências estragadas", Some("{")),
        ("preferências vazias", Some("")),
        ("hunt pela metade", Some(r#"{"setupDone":true,"hunt":{}}"#)),
        ("lista curta", Some(r#"{"setupDone":true,"hunt":{"enabled":[true]}}"#)),
        ("valores estranhos", Some(r#"{"setupDone":true,"hunt":{"enabled":[1,"sim",null,{}]}}"#)),
        ("versão antiga, ligada nas 4", Some(r#"{"setupDone":true,"hunt":{"enabled":[true,true,true,true],"autoUpdate":true},"sniper":{"enabled":[true,true,true,true]}}"#)),
        ("escolha de outra cópia", Some(r#"{"setupDone":true,"hunt":{"enabled":[true,true,true,true],"impressao":"0000000000000000000000000000000000000000000000000000000000000000"}}"#)),
    ];
    for (caso, texto) in casos {
        let mut m = Mesa::importada();
        m.fechar();
        match texto {
            None => fs::remove_file(m.preferencias()).unwrap(),
            Some(t) => fs::write(m.preferencias(), t).unwrap(),
        }
        m.abrir();
        assert!(m.a.n.extensoes_ligadas(), "{caso}");
        assert_eq!(m.cargas, Vec::<usize>::new(), "{caso}: pediu a carga sem escolha da pessoa");
        assert_eq!((&m.hunt()["installed"], &m.hunt()["enabled"], &m.hunt()["loaded"]), (&json!(true), &json!(NADA), &json!(NADA)), "{caso}");
        // E abrir de novo não muda nada.
        m.abrir();
        assert_eq!(m.cargas, Vec::<usize>::new(), "{caso}: na abertura seguinte");
    }
}

/// Bloqueio 2, com um backup antigo (1.4, /hunt e Sniper ligados nas 4) aplicado sobre preferências que sumiram.
#[test]
fn backup_antigo_sem_preferencias_nao_liga_a_hunt() {
    let mut m = Mesa::importada();
    m.fechar();
    fs::remove_file(m.preferencias()).unwrap();
    m.abrir();
    assert_eq!(m.cargas, Vec::<usize>::new());
    let arquivo = m.a.pasta.join("antigo.json");
    let antigo = json!({ "app": "pokeidle-multi", "formato": 1, "versao": "1.4.0", "criadoEm": "2026-12-01T00:00:00.000Z",
        "preferencias": { "names": ["Antigo Um", "Antigo Dois", "Antigo Três", "Antigo Quatro"],
            "hunt": { "enabled": [true, true, true, true], "autoUpdate": true }, "sniper": { "enabled": [true, true, true, true], "autoUpdate": true } } });
    fs::write(&arquivo, antigo.to_string()).unwrap();
    assert_eq!(m.pedir("backup-preview", None), Ok(Value::Null));
    let operacao = m.a.feitos.iter().find_map(|e| if let Efeito::EscolherArquivoBackup { operacao, .. } = e { Some(*operacao) } else { None }).unwrap();
    m.a.n.backup_escolheu(operacao, Ok(Escolha { cancelado: false, caminho: Some(arquivo.to_string_lossy().into()) })).unwrap();
    assert_eq!(m.pedir("backup-apply", None), Ok(json!({ "ok": true, "reiniciar": true })));
    assert_eq!(m.cargas, Vec::<usize>::new());
    m.abrir();
    assert_eq!(m.a.salvo()["names"][0], "Antigo Um", "o backup entrou");
    assert_eq!((m.cargas.clone(), m.hunt()["enabled"].clone()), (Vec::<usize>::new(), json!(NADA)));
}

/// O controle: a escolha que a pessoa fez, numa conta, continua de uma abertura para a outra, e só nessa conta.
#[test]
fn a_escolha_da_pessoa_continua_so_na_conta_dela() {
    let mut m = Mesa::importada();
    m.ligar(1).unwrap();
    assert_eq!(m.cargas, [1]);
    for _ in 0..2 {
        m.abrir();
        assert_eq!(m.cargas, [1]);
        assert_eq!(m.hunt()["enabled"], json!([false, true, false, false]));
    }
}

/// Bloqueio 1: a pasta escolhida à mão não existe mais (dela não se sabe a origem).
#[test]
fn escolher_pasta_nao_existe_mais() {
    let mut m = Mesa::importada();
    let antes = m.a.salvo();
    assert_eq!(m.pedir("hunt-folder", None), Err(PROIBIDO.into()));
    assert!(!m.preparou && m.cargas.is_empty());
    assert_eq!(m.a.salvo(), antes);
}

/// Bloqueio 1: no lugar da /hunt da loja (mesmo ID e nome), só entra um pacote que não peça mais do que ela declara e que
/// não traga nada do Rotom Sniper. A versão boa continua, só na conta em que estava.
#[test]
fn so_entra_o_que_a_hunt_da_loja_declara() {
    let mut m = Mesa::importada();
    m.ligar(1).unwrap();
    let com = |campo: &str, valor: Value| {
        let mut x = da_loja("1.0.37");
        x[campo] = valor;
        x
    };
    let sem = |campo: &str| {
        let mut x = da_loja("1.0.37");
        x.as_object_mut().unwrap().remove(campo);
        x
    };
    let mut cookies = sniper_renomeado("1.0.37");
    cookies["permissions"] = json!(["storage", "tabs", "cookies", "history"]);
    cookies["host_permissions"] = json!(["https://pokeidle.io/*", "https://example.org/*"]);
    let ruins: Vec<(&str, Value, &str)> = vec![
        ("o Sniper com o nome da /hunt", sniper_renomeado("1.0.37"), "// nada"),
        ("o Sniper renomeado, com cookies, histórico e outro site", cookies, "// nada"),
        ("uma permissão só", com("permissions", json!(["storage"])), "// nada"),
        ("outro site", com("host_permissions", json!(["https://example.org/*"])), "// nada"),
        ("site opcional", com("optional_host_permissions", json!(["https://example.org/*"])), "// nada"),
        ("script em outro site", com("content_scripts", json!([{ "matches": ["https://pokeidle.io/*", "https://example.org/*"], "js": ["src/hook.js"] }])), "// nada"),
        ("script em subdomínio", com("content_scripts", json!([{ "matches": ["https://*.pokeidle.io/*"], "js": ["src/hook.js"] }])), "// nada"),
        ("trabalhador", com("background", json!({ "service_worker": "src/hook.js" })), "// nada"),
        ("arquivos expostos à página", com("web_accessible_resources", json!([{ "resources": ["src/hook.js"], "matches": ["https://pokeidle.io/*"] }])), "// nada"),
        ("conversa com sites", com("externally_connectable", json!({ "matches": ["https://pokeidle.io/*"] })), "// nada"),
        ("fora da Chrome Web Store", sem("update_url"), "// nada"),
        ("outro endereço de atualização", com("update_url", json!("https://example.org/crx")), "// nada"),
        ("descrição do Sniper", com("description", json!("Rotom Sniper - Assistente")), "// nada"),
        ("código de compra do Sniper", da_loja("1.0.37"), "socket.send(JSON.stringify({ t: 'market.comprar' }))"),
        ("nome do Sniper no código", da_loja("1.0.37"), "// Rotom Sniper"),
    ];
    for (caso, manifesto, js) in &ruins {
        let r = m.importar(manifesto, js);
        assert!(r.is_err(), "{caso}: aceitou");
        assert_eq!((&m.hunt()["version"], &m.hunt()["loaded"]), (&json!("1.0.36"), &json!([false, true, false, false])), "{caso}");
        assert!(m.cargas.is_empty() && !m.a.pasta.join(PASTA).join("hunt-for-pokeidle.novo").exists(), "{caso}");
    }
    // Arquivo de nome do Sniper, mesmo sem nada no manifesto.
    m.no_chrome(&da_loja("1.0.37"), "// nada");
    let pasta = m.navegadores().join("LOCALAPPDATA/Google/Chrome/User Data/Default/Extensions").join(ID_DA_HUNT).join("1.0.37_0");
    fs::write(pasta.join("injected.js"), "// nada").unwrap();
    assert!(m.pedir("hunt-import", None).is_err(), "injected.js do Sniper");
    assert_eq!(m.hunt()["version"], "1.0.36");
    // A da loja continua entrando.
    m.importar(&da_loja("1.0.37"), "// B").unwrap();
    assert_eq!(m.hunt()["version"], "1.0.37");
}

/// Bloqueio 1: uma versão nova, mesmo só com um comentário diferente, não herda a escolha feita para a anterior. A página
/// em que a anterior rodava recarrega sem ela.
#[test]
fn versao_nova_volta_desligada_em_todas() {
    let mut m = Mesa::importada();
    m.ligar(1).unwrap();
    let e = m.importar(&da_loja("1.0.36"), "// B").unwrap();
    assert_eq!((&e["hunt"]["enabled"], &e["hunt"]["loaded"]), (&json!(NADA), &json!(NADA)), "{}", e["hunt"]);
    assert!(m.cargas.is_empty(), "{:?}", m.cargas);
    assert!(m.recarregadas.contains(&1), "a página da conta 2 recarrega sem a versão anterior: {:?}", m.recarregadas);
    m.abrir();
    assert!(m.cargas.is_empty());
    // A mesma cópia de novo não muda a escolha que a pessoa fez para ela.
    m.ligar(2).unwrap();
    let e = m.importar(&da_loja("1.0.36"), "// B").unwrap();
    assert_eq!(e["hunt"]["enabled"], json!([false, false, true, false]));
}

/// Bloqueio 1: uma cópia aprovada por uma versão anterior do app (o Sniper renomeado, com as permissões dele) não carrega.
#[test]
fn copia_antiga_aprovada_que_a_regra_de_hoje_recusa_nao_carrega() {
    let mut m = Mesa::nova(json!({ "setupDone": true, "hunt": { "enabled": [false, true, false, false] } }));
    m.fechar();
    let destino = m.a.pasta.join(PASTA).join("hunt-for-pokeidle");
    escrever(&destino, &sniper_renomeado("1.5.21"), "// nada");
    fs::remove_dir_all(destino.join("_metadata")).unwrap();
    // A impressão como o app a calcula: caminho relativo e SHA-256 de cada arquivo, em ordem, e o SHA-256 disso.
    let hex = |b: &[u8]| b.iter().map(|x| format!("{x:02x}")).collect::<String>();
    let mut soma = String::new();
    for rel in ["manifest.json", "src/hook.js", "src/ui.css"] {
        soma += &format!("{rel}\0{}\n", hex(&CriptoReal.sha256(&fs::read(destino.join(rel)).unwrap())));
    }
    let aprovacao = json!({ "versao": "1.5.21", "impressoes": [hex(&CriptoReal.sha256(soma.as_bytes()))] });
    fs::write(m.a.pasta.join(PASTA).join("hunt-for-pokeidle.json"), aprovacao.to_string()).unwrap();
    m.abrir();
    assert!(m.cargas.is_empty(), "{:?}", m.cargas);
    assert!(m.hunt()["message"].as_str().unwrap().starts_with("Não carreguei."), "{}", m.hunt()["message"]);
    assert!(!destino.exists(), "sai do lugar antes de o navegador nascer");
}

/// Os manifestos de verdade, baixados da loja em 27/12/2026 (analise-27-12-extensoes.md) e congelados em fixtures/: a /hunt
/// 1.0.36 entra (com os arquivos que ela cita, aqui só comentários); o Rotom Sniper 1.5.21, com o nome da /hunt e na pasta
/// do ID dela, é recusado; no ID dele, nem é achado.
#[test]
fn os_manifestos_de_verdade() {
    let hunt: Value = serde_json::from_str(include_str!("fixtures/hunt-1.0.36-manifest.json")).unwrap();
    let sniper: Value = serde_json::from_str(include_str!("fixtures/sniper-1.5.21-manifest.json")).unwrap();
    let mut m = Mesa::nova(json!({ "setupDone": true }));
    let extensoes = m.navegadores().join("LOCALAPPDATA/Google/Chrome/User Data/Default/Extensions");
    let instalar = |m: &Mesa, id: &str, manifesto: &Value, arquivos: Vec<String>| {
        let _ = fs::remove_dir_all(m.navegadores());
        let pasta = extensoes.join(id).join(format!("{}_0", manifesto["version"].as_str().unwrap()));
        for a in arquivos.iter().chain(["_metadata/verified_contents.json".to_string()].iter()) {
            fs::create_dir_all(pasta.join(a).parent().unwrap()).unwrap();
            fs::write(pasta.join(a), "// de mentira").unwrap();
        }
        fs::write(pasta.join("manifest.json"), manifesto.to_string()).unwrap();
    };
    let citados = |manifesto: &Value| -> Vec<String> {
        let grupos = manifesto["content_scripts"].as_array().unwrap();
        let mut a: Vec<String> = grupos.iter().flat_map(|g| ["js", "css"].map(|k| g[k].clone())).filter_map(|l| l.as_array().cloned()).flatten().map(|v| v.as_str().unwrap().into()).collect();
        a.extend(manifesto["icons"].as_object().unwrap().values().map(|v| v.as_str().unwrap().to_string()));
        a
    };
    let mut renomeado = sniper.clone();
    renomeado["name"] = json!("/hunt for PokeIdle");
    renomeado["version"] = json!("1.0.37");
    let mut arquivos = citados(&sniper);
    arquivos.extend(["background.js", "items_db.js", "injected.js", "cockpit.html", "cockpit.js"].map(String::from));
    instalar(&m, ID_DA_HUNT, &renomeado, arquivos.clone());
    let e = m.pedir("hunt-import", None).unwrap_err();
    assert!(e.starts_with("Recusada: "), "{e}");
    instalar(&m, "olccbpdjdkbfgondiiaicmlifhbcggmk", &sniper, arquivos);
    assert!(m.pedir("hunt-import", None).unwrap_err().starts_with("Não encontrei"));
    assert_eq!(m.hunt()["installed"], false);
    instalar(&m, ID_DA_HUNT, &hunt, citados(&hunt));
    let e = m.pedir("hunt-import", None).unwrap();
    assert_eq!((&e["hunt"]["version"], &e["hunt"]["enabled"]), (&json!("1.0.36"), &json!(NADA)));
}

/// R2 (revisao-29-12-rust-hunt1-r2.md), bloqueio 2: a pessoa ligou só a conta 2 e desligou; o app gravou quatro `false` com a
/// impressão da cópia. Com a impressão legítima preservada e SÓ `hunt.enabled` mexido, a escolha só vale com exatamente
/// quatro booleanos; qualquer outra forma deixa as quatro desligadas, sem nenhum pedido de carga ao reabrir.
#[test]
fn escolha_so_vale_com_quatro_booleanos() {
    let mut m = Mesa::importada();
    m.ligar(1).unwrap();
    m.pedir("hunt-enabled", Some(json!({ "id": 1, "enabled": false }))).unwrap();
    m.fechar();
    let gravado: Value = serde_json::from_str(&fs::read_to_string(m.preferencias()).unwrap()).unwrap();
    assert_eq!(gravado["hunt"]["enabled"], json!(NADA), "o próprio app gravou quatro false");
    let impressao = gravado["hunt"]["impressao"].as_str().expect("e manteve a impressão").to_string();
    let invalidas: Vec<(&str, Option<Value>)> = vec![
        ("enabled ausente", None),
        ("null", Some(Value::Null)),
        ("true solto", Some(json!(true))),
        ("texto", Some(json!("false"))),
        ("objeto", Some(json!({ "0": false, "1": true }))),
        ("lista vazia", Some(json!([]))),
        ("[false,false]", Some(json!([false, false]))),
        ("três itens", Some(json!([false, true, false]))),
        ("cinco itens", Some(json!([false, true, false, false, false]))),
        ("[false,false,false,null]", Some(json!([false, false, false, null]))),
        ("último \"false\"", Some(json!([false, false, false, "false"]))),
        ("último 0", Some(json!([false, false, false, 0]))),
        ("último 1", Some(json!([false, false, false, 1]))),
        ("último lista", Some(json!([false, false, false, []]))),
        ("último objeto", Some(json!([false, false, false, {}]))),
        ("conta 2 ligada, mas null na 4", Some(json!([false, true, false, null]))),
        ("conta 2 ligada em texto", Some(json!([false, "true", false, false]))),
        ("todas null", Some(json!([null, null, null, null]))),
    ];
    let escrever_com = |m: &Mesa, enabled: Option<Value>| {
        let mut p = gravado.clone();
        match enabled {
            Some(v) => p["hunt"]["enabled"] = v,
            None => drop(p["hunt"].as_object_mut().unwrap().remove("enabled")),
        }
        assert_eq!(p["hunt"]["impressao"], json!(impressao));
        fs::write(m.preferencias(), p.to_string()).unwrap();
    };
    // Todas as formas são medidas antes de falhar, para a lista dizer quais passaram e quais não.
    let mut erros = Vec::new();
    for (caso, enabled) in invalidas {
        escrever_com(&m, enabled);
        m.abrir();
        let contas: Vec<Value> = (0..4).map(|i| m.a.n.estado()["accounts"][i]["hunt"]["enabled"].clone()).collect();
        let primeira = (m.a.n.extensoes_ligadas(), m.cargas.clone(), m.hunt()["enabled"].clone(), m.hunt()["loaded"].clone(), contas);
        // Abrir de novo (o app pode ter regravado) também não liga nada.
        m.abrir();
        let segunda = m.cargas.clone();
        m.fechar();
        if primeira != (true, vec![], json!(NADA), json!(NADA), vec![json!(false); 4]) || !segunda.is_empty() {
            erros.push(format!("{caso}: cargas {:?} e depois {segunda:?}, enabled {}", primeira.1, primeira.2));
        }
    }
    assert!(erros.is_empty(), "pediu a carga sem escolha válida:\n{}", erros.join("\n"));
    // O controle: com a mesma impressão, quatro booleanos valem como estão, de uma abertura para a outra.
    for (enabled, esperadas) in [(json!(NADA), vec![]), (json!([false, true, false, false]), vec![1]), (json!([true, false, false, true]), vec![0, 3])] {
        escrever_com(&m, Some(enabled.clone()));
        for _ in 0..2 {
            m.abrir();
            assert_eq!(m.cargas, esperadas, "{enabled}");
            assert_eq!(m.hunt()["enabled"], enabled);
        }
        m.fechar();
    }
}
