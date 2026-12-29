//! A /hunt for PokeIdle nas contas (só consulta): importar, ligar por conta, desligar e remover, com arquivos de verdade numa
//! pasta temporária e o navegador de mentira. O WebView2 real é conferido no .exe (rust/app/src/autoteste.rs).
//!
//! No programa o navegador das contas só aceita extensões se a /hunt já estava importada e conferida ao abrir
//! (`regra_real_*`). Os outros testes abrem essa porta desde o início (`Mundo::extensoes_desde_o_inicio`), para provar o
//! caminho inteiro numa abertura só. O Rotom Sniper é recusado em todos os caminhos (`sniper_*`). A /hunt só vem do navegador
//! (do Chrome de mentira, na pasta do ID da loja). As reproduções da revisão de 29/12 estão em `hunt_revisao.rs`.
mod apoio;
use apoio::{App, CONTAR};
use ponte::catalogo::{FUNCIONAM, PROIBIDO, PROIBIDOS};
use ponte::extensoes::{self, Origem, Qual, ID_DA_HUNT, PASTA, REABRIR};
use ponte::nucleo::{Efeito, Escolha, Nucleo};
use ponte::telas::Tela;
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;

const HUNT: Qual = Qual::Hunt;
const ID_DO_SNIPER: &str = "olccbpdjdkbfgondiiaicmlifhbcggmk";
const TRES: [&str; 3] = ["hunt-import", "hunt-enabled", "hunt-remove"];
const LOJA: &str = "https://clients2.google.com/service/update2/crx";
const DO_SNIPER: [&str; 7] = ["sniper-import", "sniper-folder", "sniper-enabled", "sniper-remove", "sniper-auto-update", "sniper-cockpit", "sniper-copy"];
const NADA: [bool; 4] = [false; 4];

/// Do jeito que a loja publica a /hunt: o endereço de atualização dela, nenhuma permissão, scripts só no jogo.
fn manifesto(versao: &str) -> Value {
    json!({ "update_url": LOJA, "manifest_version": 3, "name": "/hunt for PokeIdle", "version": versao,
        "content_scripts": [{ "matches": ["https://pokeidle.io/*"], "js": ["js/contexto.js"] }] })
}

/// Como o manifesto da /hunt 1.0.36 da loja (analise-27-12-extensoes.md): sem permissões, scripts só no jogo, no mundo da página.
fn manifesto_da_loja() -> Value {
    json!({ "update_url": LOJA, "manifest_version": 3, "name": "/hunt for PokeIdle", "version": "1.0.36",
        "content_scripts": [{ "matches": ["https://pokeidle.io/*"], "js": ["js/contexto.js"], "world": "MAIN", "run_at": "document_start", "all_frames": true },
            { "matches": ["https://pokeidle.io/*"], "js": ["js/contexto.js"], "run_at": "document_idle" }] })
}

fn sniper(versao: &str) -> Value {
    json!({ "manifest_version": 3, "name": "Rotom Sniper - Assistente PokéIdle", "version": versao, "permissions": ["storage", "tabs"],
        "host_permissions": ["https://pokeidle.io/*"], "content_scripts": [{ "matches": ["https://pokeidle.io/*"], "js": ["js/contexto.js"] }] })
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
    /// O que está ligado no perfil de cada conta: o manifesto que estava no disco na hora. Fica de uma abertura para a outra,
    /// como no WebView2.
    perfis: [Option<String>; 4],
    /// O que a janela fez com cada conta, na ordem.
    feito: Vec<String>,
    /// O WebView2 responde isto às cargas.
    recusa: Option<&'static str>,
    /// O WebView2 não responde, e o que estava ligado continua.
    mudo: bool,
    /// As contas com o jogo na tela.
    jogo: [bool; 4],
    /// Importação que ficou pela metade: a cópia só termina quando o teste mandar.
    segurar: bool,
    presa: Option<(u64, Qual)>,
}

impl Mesa {
    /// Com o navegador das contas aceitando extensões desde o início.
    fn nova(preferencias: Value) -> Mesa {
        let mut m = Mesa::real(preferencias);
        m.a.mundo.extensoes.store(true, Ordering::SeqCst);
        m.reabrir();
        m
    }

    /// Como o programa: o navegador das contas só aceita extensões se a /hunt já estava importada e conferida ao abrir.
    fn real(preferencias: Value) -> Mesa {
        let mut m = Mesa { a: App::novo(preferencias), jogo: [false; 4], perfis: Default::default(), feito: vec![], recusa: None, mudo: false, segurar: false, presa: None };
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
        self.jogo = [false; 4];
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
                    Efeito::PrepararExtensao { operacao, qual } => {
                        self.presa = Some((*operacao, *qual));
                        if !self.segurar {
                            self.soltar();
                        }
                    }
                    Efeito::AcertarExtensoes { conta, pastas, recarregar } => {
                        assert!(self.a.n.extensoes_ligadas(), "só com o navegador das contas aceitando extensões");
                        let quais: Vec<Qual> = pastas.iter().map(|p| p.0).collect();
                        self.feito.push(format!("acertar {conta} {}", quais.iter().map(|q| q.chave()).collect::<Vec<_>>().join("+")).trim_end().into());
                        let r = if self.mudo { Err("tempo esgotado".into()) } else { Ok(pastas.iter().map(|_| self.recusa.map_or(Ok(()), |r| Err(r.to_string()))).collect()) };
                        if !self.mudo {
                            let ler = |p: &String| fs::read_to_string(Path::new(p).join("manifest.json")).unwrap();
                            self.perfis[*conta] = if self.recusa.is_some() { None } else { pastas.first().map(|(_, p)| ler(p)) };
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
                    Efeito::Abrir(i) => {
                        self.feito.push(format!("abrir {i}"));
                        self.jogo[*i] = true;
                        // Nenhum jogo abre com uma extensão de que o app não sabe. (Travado, o estado não conta nada.)
                        if !self.a.n.bloqueado() {
                            assert_eq!(self.rodando(*i).is_some(), self.a.n.estado()["hunt"]["loaded"][*i] == true, "conta {i}");
                        }
                    }
                    Efeito::Fechar(i) => self.jogo[*i] = false,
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
        let (operacao, qual) = self.presa.take().unwrap();
        let navegadores = self.navegadores();
        let env = |n: &str| Some(navegadores.join(n).to_string_lossy().into_owned());
        let r = extensoes::preparar(&self.a.pasta, qual, Origem::Navegador, &env, CONTAR).map(|p| Some(Box::new(p)));
        self.a.n.extensao_preparada(operacao, r);
    }

    fn navegadores(&self) -> PathBuf {
        self.a.pasta.join("navegadores")
    }

    /// Instala no Chrome de mentira, como a Web Store faz.
    fn no_chrome(&self, id: &str, perfil: &str, manifesto: &Value) {
        escrever(&self.pasta_no_chrome(id, perfil, manifesto), manifesto);
    }

    fn pasta_no_chrome(&self, id: &str, perfil: &str, manifesto: &Value) -> PathBuf {
        let versao = format!("{}_0", manifesto["version"].as_str().unwrap_or("x"));
        self.navegadores().join("LOCALAPPDATA/Google/Chrome/User Data").join(perfil).join("Extensions").join(id).join(versao)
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

    fn ligar(&mut self, i: usize, liga: bool) -> Result<Value, String> {
        self.pedir("hunt-enabled", Some(json!({ "id": i, "enabled": liga })))
    }

    /// A pessoa atualiza a /hunt no Chrome (só esta versão fica lá) e clica em "Importar do navegador".
    fn importar(&mut self, manifesto: &Value) -> Result<Value, String> {
        let _ = fs::remove_dir_all(self.navegadores());
        self.no_chrome(ID_DA_HUNT, "Default", manifesto);
        self.pedir("hunt-import", None)
    }

    fn instalada(&self) -> PathBuf {
        self.a.pasta.join(PASTA).join(HUNT.pasta())
    }

    /// O navegador roda o que está ligado no perfil, se nasceu com suporte a extensões e a pasta é a mesma.
    fn rodando(&self, i: usize) -> Option<String> {
        let manifesto = self.perfis[i].as_ref()?;
        let igual = fs::read_to_string(self.instalada().join("manifest.json")).is_ok_and(|m| m == *manifesto);
        (self.a.n.extensoes_ligadas() && igual).then(|| serde_json::from_str::<Value>(manifesto).unwrap()["version"].as_str().unwrap().into())
    }

    fn versoes(&self) -> [Option<String>; 4] {
        [0, 1, 2, 3].map(|i| self.rodando(i))
    }

    fn salvas(&self) -> Value {
        self.a.salvo()["hunt"]["enabled"].clone()
    }

    /// Tela e navegador contam a mesma história?
    fn conferir(&self) {
        let e = self.a.n.estado();
        let ligadas = json!(self.versoes().map(|v| v.is_some()));
        assert_eq!(e["hunt"]["loaded"], ligadas);
        for i in 0..4 {
            assert_eq!(e["accounts"][i]["hunt"]["loaded"], ligadas[i]);
        }
    }

    fn mensagem(&self) -> String {
        self.a.n.estado()["hunt"]["message"].as_str().unwrap().into()
    }
}

fn v(x: &str) -> Option<String> {
    Some(x.into())
}

/// De fábrica nada existe e nada roda, mesmo com o arquivo de preferências (de uma versão antiga) dizendo "ligada nas 4".
#[test]
fn desligada_ate_importar_e_ligar() {
    let mut m = Mesa::nova(json!({ "setupDone": true, "hunt": { "enabled": [true, true, true, true], "autoUpdate": true } }));
    assert_eq!(m.feito, ["abrir 0", "abrir 1", "abrir 2", "abrir 3"], "sem extensão, o navegador nem é incomodado");
    let e = m.a.n.estado();
    assert_eq!((&e["hunt"]["installed"], &e["hunt"]["enabled"], &e["hunt"]["autoUpdate"]), (&json!(false), &json!(NADA), &json!(false)));
    assert_eq!(e["accounts"][0]["hunt"], json!({ "enabled": false, "loaded": false }));
    assert!(e.get("sniper").is_none() && e["accounts"][0].get("sniper").is_none(), "o Sniper nem aparece no estado");
    assert!(m.ligar(0, true).unwrap_err().contains("Importe"));

    m.no_chrome(ID_DA_HUNT, "Default", &manifesto("1.2.0"));
    m.no_chrome(ID_DA_HUNT, "Profile 1", &manifesto("1.10.0"));
    let e = m.pedir("hunt-import", None).unwrap();
    assert_eq!((&e["hunt"]["installed"], &e["hunt"]["version"], &e["hunt"]["enabled"], &e["hunt"]["busy"]), (&json!(true), &json!("1.10.0"), &json!(NADA), &json!(false)));
    assert_eq!(e["hunt"]["message"], "v1.10.0 importada de Google Chrome (Profile 1). Falta ligar: marque as contas em que deve rodar.");
    assert_eq!(m.salvas(), json!(NADA));
    assert_eq!(m.feito, ["trocar"], "importar não mexe em conta nenhuma");
    assert!(m.instalada().join("js/contexto.js").exists() && !m.instalada().join("_metadata").exists());

    m.ligar(1, true).unwrap();
    assert_eq!(m.feito, ["acertar 1 hunt", "recarregar 1"]);
    assert_eq!(m.versoes(), [None, v("1.10.0"), None, None]);
    m.conferir();
    assert_eq!(m.mensagem(), "v1.10.0 importada de Google Chrome (Profile 1).", "ligada, não falta mais nada");
    // Na abertura seguinte ela entra antes de o jogo abrir, e só nessa conta.
    m.reabrir();
    assert_eq!(m.feito, ["acertar 0", "abrir 0", "acertar 1 hunt", "abrir 1", "acertar 2", "abrir 2", "acertar 3", "abrir 3"]);
    m.conferir();
}

/// A regra do programa: sem /hunt conferida ao abrir, o navegador das contas nasce sem extensões. Importar avisa que é preciso
/// fechar e abrir o app; na abertura seguinte, ligar funciona conta por conta, e ela entra antes de o jogo abrir.
#[test]
fn regra_real_so_liga_depois_de_reabrir_com_ela_importada() {
    let mut m = Mesa::real(json!({ "setupDone": true }));
    assert!(!m.a.n.extensoes_ligadas());
    assert_eq!(m.feito, ["abrir 0", "abrir 1", "abrir 2", "abrir 3"]);
    assert_eq!(m.a.n.estado()["hunt"]["message"], "", "sem nada importado, não fala de reabrir");
    assert!(m.ligar(0, true).unwrap_err().contains("Importe"));
    let e = m.importar(&manifesto_da_loja()).unwrap();
    assert_eq!((&e["hunt"]["installed"], &e["hunt"]["version"], &e["hunt"]["enabled"]), (&json!(true), &json!("1.0.36"), &json!(NADA)));
    assert_eq!(e["hunt"]["message"], format!("v1.0.36 importada de Google Chrome (Default). {REABRIR}"));
    for i in 0..4 {
        assert_eq!(m.ligar(i, true).unwrap_err(), REABRIR);
        assert!(m.feito.is_empty(), "{:?}", m.feito);
    }
    assert_eq!((m.salvas(), m.versoes()), (json!(NADA), [None, None, None, None]));
    // Desligar continua valendo, e não pede nada ao navegador.
    m.ligar(2, false).unwrap();
    assert!(m.feito.is_empty());

    m.reabrir();
    assert!(m.a.n.extensoes_ligadas());
    assert_eq!(m.feito, ["acertar 0", "abrir 0", "acertar 1", "abrir 1", "acertar 2", "abrir 2", "acertar 3", "abrir 3"], "os perfis são conferidos antes do jogo");
    assert_eq!(m.mensagem(), "Falta ligar: marque as contas em que deve rodar.", "o REABRIR sai depois de reabrir");
    m.ligar(2, true).unwrap();
    assert_eq!((m.versoes(), m.salvas()), ([None, None, v("1.0.36"), None], json!([false, false, true, false])));
    m.conferir();
    m.reabrir();
    assert_eq!(m.versoes(), [None, None, v("1.0.36"), None]);
    m.conferir();
    // Removida, a próxima abertura volta ao navegador sem extensões.
    m.pedir("hunt-remove", None).unwrap();
    m.reabrir();
    assert!(!m.a.n.extensoes_ligadas());
    assert_eq!(m.feito, ["abrir 0", "abrir 1", "abrir 2", "abrir 3"]);
}

/// O Rotom Sniper compra sozinho e continua recusado: os pedidos dele não existem, a pasta dele não vira /hunt, e a cópia que
/// uma versão antiga deixou na pasta do app sai antes de o navegador nascer.
#[test]
fn sniper_e_recusado_em_todos_os_caminhos() {
    let mut m = Mesa::nova(json!({ "sniper": { "enabled": [true, true, true, true], "autoUpdate": true } }));
    for pedido in DO_SNIPER.iter().chain(["hunt-auto-update", "hunt-folder"].iter()) {
        assert!(PROIBIDOS.contains(pedido) && !FUNCIONAM.contains(pedido), "{pedido}");
        let antes = m.a.salvo();
        for valor in [None, Some(json!(true)), Some(json!({ "id": 0, "enabled": true })), Some(json!({ "from": 0 }))] {
            assert_eq!(m.pedir(pedido, valor), Err(PROIBIDO.into()), "{pedido}");
            assert!(m.feito.is_empty() && m.presa.is_none(), "{pedido}");
        }
        assert_eq!(m.a.salvo(), antes, "{pedido}");
    }
    for pedido in TRES {
        assert!(FUNCIONAM.contains(&pedido) && !PROIBIDOS.contains(&pedido), "{pedido}");
    }
    // No navegador, o Sniper (no ID dele) não é a /hunt; nem com o nome da /hunt.
    m.no_chrome(ID_DO_SNIPER, "Default", &sniper("1.5.21"));
    assert!(m.pedir("hunt-import", None).unwrap_err().starts_with("Não encontrei a /hunt for PokeIdle"));
    let mut disfarce = sniper("1.5.22");
    disfarce["name"] = json!("/hunt for PokeIdle");
    m.no_chrome(ID_DO_SNIPER, "Default", &disfarce);
    assert!(m.pedir("hunt-import", None).unwrap_err().starts_with("Não encontrei a /hunt for PokeIdle"));
    // Na pasta do ID da /hunt: o nome do Sniper não é achado; com o nome da /hunt, as permissões dele recusam; e a chave/ID
    // de outro também.
    assert!(m.importar(&sniper("1.5.21")).unwrap_err().starts_with("Não encontrei a /hunt for PokeIdle"));
    assert!(m.importar(&disfarce).unwrap_err().starts_with("Recusada: "));
    let mut com_id = manifesto("1.0");
    com_id["id"] = json!(ID_DO_SNIPER);
    assert!(m.importar(&com_id).is_err());
    let e = m.a.n.estado();
    assert_eq!((&e["hunt"]["installed"], m.a.pasta.join(PASTA).join("hunt-for-pokeidle").exists()), (&json!(false), false));

    // A cópia que uma versão antiga deixou (com a aprovação, a meio da troca ou recusada) sai na abertura.
    m.fechar();
    let pasta = m.a.pasta.join(PASTA);
    for fim in ["rotom-sniper", "rotom-sniper.novo", "rotom-sniper.recusada"] {
        escrever(&pasta.join(fim), &sniper("1.0"));
    }
    fs::write(pasta.join("rotom-sniper.json"), r#"{"versao":"1.0","impressoes":["00"]}"#).unwrap();
    m.reabrir();
    let restou: Vec<String> = fs::read_dir(&pasta).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
    assert!(restou.iter().all(|n| !n.starts_with("rotom-sniper")), "{restou:?}");
    assert!(m.a.registro().contains("A cópia antiga do Rotom Sniper saiu da pasta do app"));
    assert!(m.a.n.estado().get("sniper").is_none());
}

/// A cópia antiga do Sniper não sai do lugar: o navegador das contas nasce sem nenhuma extensão.
#[cfg(unix)]
#[test]
fn sniper_preso_na_pasta_desliga_o_navegador_das_contas() {
    use std::os::unix::fs::PermissionsExt;
    let mut m = Mesa::nova(json!({}));
    m.importar(&manifesto("3.0")).unwrap();
    m.ligar(1, true).unwrap();
    m.fechar();
    let preso = m.a.pasta.join(PASTA).join("rotom-sniper/presa");
    fs::create_dir_all(&preso).unwrap();
    fs::write(preso.join("x"), "").unwrap();
    fs::set_permissions(&preso, fs::Permissions::from_mode(0o555)).unwrap();
    m.reabrir();
    let ficou = preso.join("x").exists();
    fs::set_permissions(&preso, fs::Permissions::from_mode(0o755)).unwrap();
    assert!(ficou, "o ensaio depende de a pasta ficar presa (não rodar como root)");
    assert_eq!((m.a.n.extensoes_ligadas(), m.versoes(), m.jogo), (false, [None, None, None, None], [true; 4]));
    assert!(m.ligar(1, true).unwrap_err().contains("fechar e abrir o app"));
    m.reabrir();
    assert!(m.a.n.extensoes_ligadas() && !m.a.pasta.join(PASTA).join("rotom-sniper").exists());
    assert_eq!(m.versoes(), [None, v("3.0"), None, None]);
}

#[test]
fn importar_do_navegador_sem_a_extensao_explica() {
    let mut m = Mesa::nova(json!({}));
    assert!(m.pedir("hunt-import", None).unwrap_err().starts_with("Não encontrei a /hunt for PokeIdle no Chrome"));
    // O nome certo com outro ID não é a /hunt da loja (nem "Auto Hunt for PokeIdle", que é outra extensão).
    m.no_chrome("abcdefghijklmnopabcdefghijklmnop", "Default", &manifesto("9.0"));
    let mut outra = manifesto("9.1");
    outra["name"] = json!("Auto Hunt for PokeIdle");
    m.no_chrome(ID_DA_HUNT, "Profile 2", &outra);
    assert!(m.pedir("hunt-import", None).unwrap_err().starts_with("Não encontrei"));
    assert_eq!(m.a.n.estado()["hunt"]["installed"], false);
    // A da loja, com o manifesto como ele é.
    m.no_chrome(ID_DA_HUNT, "Default", &manifesto_da_loja());
    assert_eq!(m.pedir("hunt-import", None).unwrap()["hunt"]["version"], "1.0.36");
}

/// Versão nova (só à mão, "Importar do navegador" de novo): as contas soltam a antiga, a troca acontece, e a nova volta
/// desligada em todas: a escolha era da anterior. As páginas em que a anterior rodava recarregam sem ela.
#[test]
fn importar_de_novo_troca_a_versao_e_ela_volta_desligada() {
    let mut m = Mesa::nova(json!({}));
    m.importar(&manifesto("2.0")).unwrap();
    m.ligar(0, true).unwrap();
    m.ligar(3, true).unwrap();
    let e = m.importar(&manifesto("2.1")).unwrap();
    assert_eq!(e["hunt"]["message"], "Atualizado da v2.0 para a v2.1 (Google Chrome (Default)). Falta ligar: marque as contas em que deve rodar.");
    assert_eq!(m.feito, ["acertar 0", "acertar 3", "trocar", "recarregar 0", "recarregar 3"]);
    assert_eq!((m.versoes(), m.salvas()), ([None, None, None, None], json!(NADA)));
    m.conferir();
    assert_eq!((&e["hunt"]["loaded"], &e["hunt"]["busy"]), (&json!(NADA), &json!(false)), "a resposta já conta o que as contas receberam");
    m.ligar(3, true).unwrap();
    assert_eq!(m.versoes(), [None, None, None, v("2.1")]);
    // A mesma cópia de novo: a escolha feita para ela continua.
    let e = m.importar(&manifesto("2.1")).unwrap();
    assert_eq!((m.versoes(), &e["hunt"]["enabled"]), ([None, None, None, v("2.1")], &json!([false, false, false, true])));
}

#[test]
fn ligar_e_desligar_por_conta() {
    let mut m = Mesa::nova(json!({}));
    m.importar(&manifesto("3.0")).unwrap();
    for ruim in [None, Some(json!(null)), Some(json!(true)), Some(json!({ "id": 4, "enabled": true })), Some(json!({ "id": 0.5, "enabled": true })), Some(json!({ "id": 0, "enabled": 1 })), Some(json!({ "id": "0", "enabled": true }))] {
        assert!(m.pedir("hunt-enabled", ruim.clone()).is_err(), "{ruim:?}");
    }
    for sem_valor in ["hunt-import", "hunt-remove"] {
        assert!(m.pedir(sem_valor, Some(json!("C:\\x"))).is_err(), "a tela não escolhe o caminho: {sem_valor}");
    }
    assert!(m.feito.is_empty());
    m.ligar(2, true).unwrap();
    m.ligar(0, true).unwrap();
    assert_eq!(m.versoes(), [v("3.0"), None, v("3.0"), None]);
    m.ligar(2, false).unwrap();
    assert_eq!(m.feito, ["acertar 2", "recarregar 2"], "desligar numa conta não mexe na outra");
    assert_eq!((m.versoes(), m.salvas()), ([v("3.0"), None, None, None], json!([true, false, false, false])));
    m.conferir();

    // Desligar a conta tira a extensão dela; a escolha fica para quando a conta voltar.
    m.pedir("enabled", Some(json!({ "id": 0, "enabled": false }))).unwrap();
    assert_eq!(m.versoes(), [None, None, None, None]);
    m.ligar(0, false).unwrap();
    m.ligar(0, true).unwrap();
    assert!(m.feito.is_empty(), "com a conta desligada só a escolha é gravada");
    m.pedir("enabled", Some(json!({ "id": 0, "enabled": true }))).unwrap();
    assert_eq!(m.feito, ["acertar 0 hunt", "abrir 0"]);
    m.pedir("account-count", Some(json!(3))).unwrap();
    assert!(m.ligar(3, true).unwrap_err().contains("4 contas"));
}

#[test]
fn remover_tira_das_contas_e_do_disco_e_a_proxima_comeca_desligada() {
    let mut m = Mesa::nova(json!({}));
    assert!(m.pedir("hunt-remove", None).is_err());
    m.importar(&manifesto("1.0")).unwrap();
    m.ligar(0, true).unwrap();
    let e = m.pedir("hunt-remove", None).unwrap();
    assert_eq!((&e["hunt"]["installed"], &e["hunt"]["enabled"]), (&json!(false), &json!(NADA)));
    assert_eq!(m.feito, ["acertar 0", "acertar 1", "acertar 2", "acertar 3", "apagar", "recarregar 0"], "todos os perfis confirmam antes");
    assert_eq!(fs::read_dir(m.a.pasta.join(PASTA)).unwrap().count(), 0, "nada fica na pasta");
    assert!(m.mensagem().contains("removida do app."));
    m.reabrir();
    assert_eq!(m.versoes(), [None, None, None, None]);
    m.importar(&manifesto("1.0")).unwrap();
    assert_eq!((m.versoes(), &m.a.n.estado()["hunt"]["enabled"]), ([None, None, None, None], &json!(NADA)));
}

/// Um pacote que pede mais do que a regra aceita é recusado, e a versão boa que estava rodando continua onde estava.
#[test]
fn pacote_hostil_e_recusado_e_a_versao_boa_continua() {
    let mut m = Mesa::nova(json!({}));
    m.importar(&manifesto("1.0")).unwrap();
    m.ligar(0, true).unwrap();
    let com = |campo: &str, valor: Value| {
        let mut x = manifesto("9.9");
        x[campo] = valor;
        x
    };
    let conteudo = |sites: Value, js: &str| json!([{ "matches": sites, "js": [js] }]);
    let ruins = [
        ("outra extensão", com("name", json!("/hunt for PokeIdle Pro"))),
        ("nome do Sniper", com("name", json!("Rotom Sniper"))),
        ("todos os sites", com("host_permissions", json!(["<all_urls>"]))),
        ("site de fora no opcional", com("optional_host_permissions", json!(["https://*/*"]))),
        ("login do Google", com("content_scripts", conteudo(json!(["https://pokeidle.io/*", "https://accounts.google.com/*"]), "js/contexto.js"))),
        ("login da Twitch", com("content_scripts", conteudo(json!(["https://*.twitch.tv/*"]), "js/contexto.js"))),
        ("depuração", com("permissions", json!(["debugger"]))),
        ("outro programa", com("permissions", json!(["nativeMessaging"]))),
        ("regras de rede", com("permissions", json!(["declarativeNetRequest"]))),
        ("arquivo de fora", com("content_scripts", conteudo(json!(["https://pokeidle.io/*"]), "../../preferences.json"))),
        ("caminho do Windows", com("background", json!({ "service_worker": "C:\\x.js" }))),
        ("chave de outro ID", com("key", json!("MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8A"))),
        ("ID de outro", com("id", json!("abcdefghijklmnopabcdefghijklmnop"))),
        ("versão impossível", com("version", json!("1.0-beta"))),
        ("uma permissão", com("permissions", json!(["storage"]))),
        ("trabalhador", com("background", json!({ "service_worker": "js/contexto.js" }))),
        ("fora da loja", com("update_url", json!("https://example.org/crx"))),
    ];
    let continua = |m: &Mesa, caso: &str| {
        assert_eq!(m.versoes(), [v("1.0"), None, None, None], "{caso}");
        assert_eq!(m.a.n.estado()["hunt"]["version"], "1.0", "{caso}");
        assert_eq!(m.a.n.estado()["hunt"]["busy"], false, "{caso}");
        assert!(m.feito.is_empty(), "{caso}: nenhuma conta foi tocada: {:?}", m.feito);
        assert!(!m.a.pasta.join(PASTA).join("hunt-for-pokeidle.novo").exists(), "{caso}");
    };
    for (caso, x) in &ruins {
        assert!(m.importar(x).is_err(), "{caso}");
        continua(&m, caso);
    }
    // Árvores ruins, com um manifesto que parece bom.
    let origem = m.pasta_no_chrome(ID_DA_HUNT, "Default", &manifesto("9.9"));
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
        let _ = fs::remove_dir_all(m.navegadores());
        escrever(&origem, &manifesto("9.9"));
        estragar(&origem);
        assert!(m.pedir("hunt-import", None).is_err(), "{caso}");
        continua(&m, caso);
        let _ = fs::remove_file(origem.with_file_name("outro-nome"));
    }
    assert!(m.a.registro().contains("A extensão não foi importada"));
}

/// Os arquivos mudaram com o app fechado: a pasta sai do lugar antes de o navegador nascer, nada carrega, a pessoa é avisada,
/// e ela fica desligada em todas: importar de novo não a religa sozinha.
#[test]
fn pasta_trocada_com_o_app_fechado_nao_carrega_e_volta_desligada() {
    type Troca = fn(&Path);
    let mut trocas: Vec<(&str, Troca)> = vec![
        ("um arquivo mudou", |p| fs::write(p.join("js/contexto.js"), "roubar()").unwrap()),
        ("um arquivo a mais", |p| fs::write(p.join("js/novo.js"), "").unwrap()),
        ("um arquivo a menos", |p| fs::remove_file(p.join("js/contexto.js")).unwrap()),
        ("um arquivo de nome trocado", |p| fs::rename(p.join("js/contexto.js"), p.join("js/outro.js")).unwrap()),
        ("o manifesto mudou", |p| escrever(p, &json!({ "manifest_version": 3, "name": "/hunt for PokeIdle", "version": "1.0", "host_permissions": ["<all_urls>"] }))),
        ("a pasta sumiu", |p| fs::remove_dir_all(p).unwrap()),
        ("a aprovação foi estragada", |p| fs::write(p.with_file_name("hunt-for-pokeidle.json"), "{").unwrap()),
        ("a aprovação é de outra coisa", |p| fs::write(p.with_file_name("hunt-for-pokeidle.json"), r#"{"versao":"1.0","impressoes":["00"]}"#).unwrap()),
    ];
    #[cfg(unix)]
    trocas.push(("a pasta virou um link", |p| {
        let fora = p.with_file_name("fora");
        fs::rename(p, &fora).unwrap();
        std::os::unix::fs::symlink(&fora, p).unwrap();
    }));
    for (caso, trocar) in trocas {
        let mut m = Mesa::nova(json!({}));
        m.importar(&manifesto("1.0")).unwrap();
        m.ligar(1, true).unwrap();
        m.fechar();
        trocar(&m.instalada());
        m.reabrir();
        assert_eq!(m.versoes(), [None, None, None, None], "{caso}");
        assert!(m.feito.contains(&"abrir 1".to_string()), "{caso}: o jogo abre assim mesmo");
        assert!(!m.instalada().exists(), "{caso}: o navegador não pode achar a pasta");
        m.conferir();
        assert!(m.mensagem().starts_with("Não carreguei."), "{caso}: {}", m.mensagem());
        assert_eq!(m.salvas(), json!(NADA), "{caso}: recusada, sai de todas as contas");
        let aviso = m.a.n.tomar_mensagem().unwrap_or_default();
        assert!(aviso.contains("/hunt for PokeIdle não foi carregada") && aviso.contains("desligada em todas"), "{caso}: {aviso}");
        assert!(m.a.registro().contains("A conferência recusou a /hunt for PokeIdle"), "{caso}");
        assert!(m.ligar(0, true).unwrap_err().starts_with("Não carreguei."), "{caso}");
        m.reabrir();
        assert!(m.mensagem().starts_with("Não carreguei."), "{caso}: nem na abertura seguinte");
        // Importar de novo resolve, mas ela volta desligada: a pessoa liga outra vez.
        m.importar(&manifesto("1.0")).unwrap();
        assert_eq!((m.versoes(), m.salvas()), ([None, None, None, None], json!(NADA)), "{caso}");
        assert!(!m.a.pasta.join(PASTA).join("hunt-for-pokeidle.recusada").exists(), "{caso}");
        m.ligar(1, true).unwrap();
        assert_eq!(m.versoes(), [None, v("1.0"), None, None], "{caso}");
    }
}

/// Com a regra do programa, a recusada na abertura deixa o navegador das contas sem extensões até importar e reabrir.
#[test]
fn regra_real_recusada_na_abertura_desliga_o_navegador_das_contas() {
    let mut m = Mesa::real(json!({}));
    m.importar(&manifesto("1.0")).unwrap();
    m.reabrir();
    m.ligar(1, true).unwrap();
    m.fechar();
    fs::write(m.instalada().join("js/novo.js"), "").unwrap();
    m.reabrir();
    assert_eq!((m.a.n.extensoes_ligadas(), m.versoes(), m.salvas()), (false, [None, None, None, None], json!(NADA)));
    assert_eq!(m.feito, ["abrir 0", "abrir 1", "abrir 2", "abrir 3"]);
    m.importar(&manifesto("1.0")).unwrap();
    assert_eq!(m.ligar(1, true).unwrap_err(), REABRIR);
    m.reabrir();
    m.ligar(1, true).unwrap();
    assert_eq!(m.versoes(), [None, v("1.0"), None, None]);
}

/// O mesmo com o app aberto: a carga seguinte percebe, e a extensão sai também da conta em que já estava.
#[test]
fn pasta_trocada_com_o_app_aberto_sai_de_todas() {
    let mut m = Mesa::nova(json!({}));
    m.importar(&manifesto("3.0")).unwrap();
    m.ligar(0, true).unwrap();
    // No Windows, enquanto o app usa a cópia, ninguém consegue mudar os arquivos dela; um arquivo a mais, sim.
    let mudou = fs::write(m.instalada().join("js/contexto.js"), "roubar()");
    assert_eq!(mudou.is_err(), cfg!(windows));
    fs::write(m.instalada().join("js/novo.js"), "").unwrap();
    assert!(m.ligar(1, true).unwrap_err().starts_with("Não carreguei."));
    assert_eq!((m.versoes(), m.salvas()), ([None, None, None, None], json!(NADA)));
    assert!(m.feito.contains(&"recarregar 0".to_string()));
    m.conferir();
}

/// Travado, nenhum dos três é atendido; as contas seguem com o que já tinham; e a importação que estava a caminho morre.
#[test]
fn travado_pela_senha_os_pedidos_sao_recusados() {
    let senha = json!({ "current": "", "password": "ficticia-1", "confirmation": "ficticia-1", "minutes": 0 });
    let mut m = Mesa::nova(json!({}));
    m.importar(&manifesto("1.0")).unwrap();
    m.ligar(0, true).unwrap();
    m.pedir("password-save", Some(senha)).unwrap();
    m.pedir("password-now", None).unwrap();
    let antes = (m.a.salvo(), m.versoes());
    for pedido in TRES {
        for valor in [None, Some(json!({ "id": 0, "enabled": false })), Some(json!(true))] {
            assert_eq!(m.pedir(pedido, valor), Err("Aplicativo bloqueado.".into()), "{pedido}");
            assert!(m.feito.is_empty() && m.presa.is_none(), "{pedido}");
        }
    }
    assert_eq!((m.a.salvo(), m.versoes()), antes);
    assert_eq!(m.a.n.publicacao(Tela::Principal), json!({ "locked": true }), "nem a versão da extensão aparece");
    let destravar = |m: &mut Mesa| m.a.n.comando(Tela::Bloqueio, "password-unlock", Some(&json!("ficticia-1"))).unwrap();
    destravar(&mut m);
    m.aplicar();

    // A cópia está em andamento quando o app trava, e só termina depois de destravado.
    for vez in 0..2 {
        m.no_chrome(ID_DA_HUNT, "Default", &manifesto(&format!("2.{vez}")));
        m.segurar = true;
        assert_eq!(m.pedir("hunt-import", None), Err("SEM RESPOSTA".into()));
        assert!(m.pedir("hunt-remove", None).unwrap_err().starts_with("Aguarde a operação"));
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
        assert_eq!((m.versoes(), &m.a.n.estado()["hunt"]["busy"]), ([v("1.0"), None, None, None], &json!(false)));
        assert!(!m.a.pasta.join(PASTA).join("hunt-for-pokeidle.novo").exists());
    }
    // Aberto já travado, o jogo volta como a pessoa deixou, com a extensão que ela ligou.
    m.reabrir();
    assert!(m.a.n.bloqueado());
    assert_eq!(m.versoes(), [v("1.0"), None, None, None]);
}

/// O WebView2 recusa a carga e confirma que nada ficou ligado: o jogo abre sem ela, e a tela diz o motivo.
#[test]
fn carga_recusada_avisa_e_nao_segura_o_jogo() {
    let mut m = Mesa::nova(json!({}));
    m.importar(&manifesto("1.0")).unwrap();
    m.ligar(0, true).unwrap();
    m.recusa = Some("código 0x80070002");
    m.reabrir();
    assert_eq!(m.feito[..2], ["acertar 0 hunt", "abrir 0"]);
    assert!(m.mensagem().contains("não carregou"));
    m.conferir();
    // Importar deu certo e carregar não: o painel não pode ficar só com a boa notícia. (A mesma cópia: uma versão nova
    // voltaria desligada, sem carga nenhuma.)
    m.importar(&manifesto("1.0")).unwrap();
    assert_eq!((m.a.n.estado()["hunt"]["version"].clone(), m.mensagem()), (json!("1.0"), "Conta 1: a /hunt for PokeIdle não carregou (código 0x80070002).".into()));
}

/// Sem a resposta do WebView2 não se sabe o que roda na conta, e o jogo não fica aberto nela.
#[test]
fn sem_confirmacao_o_jogo_nao_abre() {
    let mut m = Mesa::nova(json!({}));
    m.importar(&manifesto("1.0")).unwrap();
    m.ligar(0, true).unwrap();
    m.mudo = true;
    m.reabrir();
    assert_eq!(m.jogo, [false; 4]);
    assert!(m.a.n.estado()["accounts"][0]["status"].as_str().unwrap().starts_with("Não abri o jogo"), "{}", m.a.n.estado()["accounts"][0]);
    assert!(m.mensagem().contains("não consegui conferir"));
    assert!(m.a.registro().contains("as extensões não foram conferidas"));
    // O navegador avisa que a página vazia abriu, a pessoa muda o endereço: nada disso abre o jogo.
    m.a.n.pagina_abriu(0, 200);
    let _ = m.pedir("url", Some(json!("https://pokeidle.io/x")));
    assert_eq!(m.jogo, [false; 4]);
    // Voltou a responder. O pedido sem resposta ainda pode terminar depois: nem uma conferência boa abre o jogo nesta vez.
    m.mudo = false;
    let _ = m.pedir("enabled", Some(json!({ "id": 0, "enabled": false })));
    m.pedir("enabled", Some(json!({ "id": 0, "enabled": true }))).unwrap_err();
    assert_eq!(m.jogo, [false; 4]);

    // Fechar e abrir confere do zero. Com o jogo já aberto, a mesma dúvida o fecha.
    m.reabrir();
    m.conferir();
    assert_eq!(m.jogo, [true; 4]);
    m.mudo = true;
    assert!(m.ligar(0, false).unwrap_err().contains("não consegui conferir"));
    assert_eq!((m.jogo, m.salvas()), ([false, true, true, true], json!(NADA)));
}

/// O perfil de uma conta desligada também guarda extensão: ele é conferido na abertura, sem abrir o jogo.
#[test]
fn conta_desligada_tambem_e_conferida() {
    let mut m = Mesa::nova(json!({}));
    m.importar(&manifesto("3.0")).unwrap();
    m.ligar(2, true).unwrap();
    m.mudo = true;
    let _ = m.pedir("enabled", Some(json!({ "id": 2, "enabled": false })));
    assert!(m.rodando(2).is_some() && !m.jogo[2]);
    m.mudo = false;
    m.reabrir();
    assert_eq!((m.versoes(), m.jogo), ([None, None, None, None], [true, true, false, true]));
}

/// A aprovação sumiu e a pasta ficou. Ela sai do lugar, aparece como recusada e dá para remover.
#[test]
fn pasta_sem_aprovacao_e_recusada() {
    let mut m = Mesa::nova(json!({}));
    m.importar(&manifesto("1.0")).unwrap();
    m.ligar(0, true).unwrap();
    m.fechar();
    fs::remove_file(m.a.pasta.join(PASTA).join("hunt-for-pokeidle.json")).unwrap();
    m.reabrir();
    assert_eq!((m.versoes(), m.instalada().exists()), ([None, None, None, None], false));
    assert!(m.mensagem().starts_with("Não carreguei."), "{}", m.mensagem());
    assert_eq!(m.a.n.estado()["hunt"]["installed"], true);
    m.pedir("hunt-remove", None).unwrap();
    assert_eq!(fs::read_dir(m.a.pasta.join(PASTA)).unwrap().count(), 0);
}

/// A pasta recusada não sai do lugar. O navegador das contas nasce sem suporte a extensões, e o jogo abre sem nenhuma.
#[cfg(unix)]
#[test]
fn pasta_recusada_que_nao_sai_do_lugar_desliga_o_motor() {
    use std::os::unix::fs::PermissionsExt;
    let mut m = Mesa::nova(json!({}));
    m.importar(&manifesto("1.0")).unwrap();
    m.ligar(0, true).unwrap();
    m.fechar();
    let quarentena = m.a.pasta.join(PASTA).join("hunt-for-pokeidle.recusada");
    fs::create_dir_all(quarentena.join("presa")).unwrap();
    fs::write(quarentena.join("presa/x"), "").unwrap();
    let permitir = |modo| fs::set_permissions(quarentena.join("presa"), fs::Permissions::from_mode(modo)).unwrap();
    permitir(0o555);
    fs::write(m.instalada().join("js/novo.js"), "").unwrap();
    m.reabrir();
    assert!(m.instalada().exists(), "o ensaio depende de a pasta ficar presa (não rodar como root)");
    assert_eq!((m.versoes(), m.jogo, m.a.n.extensoes_ligadas()), ([None, None, None, None], [true; 4], false));
    assert!(m.ligar(1, true).unwrap_err().contains("fechar e abrir o app"));
    assert_eq!(m.salvas(), json!(NADA));
    // Remover não esconde que os arquivos ficaram, e continua disponível.
    let erro = m.pedir("hunt-remove", None).unwrap_err();
    permitir(0o755);
    assert!(erro.contains("parte dos arquivos ficou"), "{erro}");
    m.reabrir();
    assert!(m.a.n.extensoes_ligadas(), "a porta desde o início deste teste volta");
    assert_eq!(m.a.n.estado()["hunt"]["installed"], false);
}

/// Remover só diz "removida" com a resposta de todos os perfis.
#[test]
fn remover_sem_confirmacao_nao_anuncia_remocao() {
    let mut m = Mesa::nova(json!({}));
    m.importar(&manifesto("1.0")).unwrap();
    m.ligar(0, true).unwrap();
    m.mudo = true;
    assert!(m.pedir("hunt-remove", None).is_err());
    assert!(!m.mensagem().contains("removid") || m.mensagem().contains("não foi removid"), "{}", m.mensagem());
    assert!(m.instalada().exists() && m.a.pasta.join(PASTA).join("hunt-for-pokeidle.json").exists());
    assert_eq!((&m.a.n.estado()["hunt"]["installed"], m.jogo[0], m.salvas()), (&json!(true), false, json!(NADA)));
    m.mudo = false;
    assert!(m.pedir("hunt-remove", None).unwrap_err().contains("não"), "a conta 1 só volta a ser confiável depois de fechar o app");
    assert!(m.instalada().exists());
    m.reabrir();
    m.pedir("hunt-remove", None).unwrap();
    assert!(m.mensagem().contains("do app.") && !m.instalada().exists());

    // Depois de uma carga recusada, remover também passa por todos os perfis.
    let mut m = Mesa::nova(json!({}));
    m.importar(&manifesto("1.0")).unwrap();
    m.recusa = Some("código 0x1");
    m.ligar(0, true).unwrap_err();
    m.recusa = None;
    m.pedir("hunt-remove", None).unwrap();
    assert_eq!(m.feito[..5], ["acertar 0", "acertar 1", "acertar 2", "acertar 3", "apagar"]);
}

/// Trocar a versão com uma conta que não confirmou ter soltado a antiga: nada é trocado.
#[test]
fn trocar_sem_confirmacao_nao_troca() {
    let mut m = Mesa::nova(json!({}));
    m.importar(&manifesto("3.0")).unwrap();
    m.ligar(1, true).unwrap();
    m.mudo = true;
    assert!(m.importar(&manifesto("4.0")).is_err());
    assert_eq!((&m.a.n.estado()["hunt"]["version"], &m.a.n.estado()["hunt"]["busy"], m.jogo[1]), (&json!("3.0"), &json!(false), false));
    assert!(!m.a.pasta.join(PASTA).join("hunt-for-pokeidle.novo").exists());
    m.mudo = false;
    m.reabrir();
    assert_eq!(m.versoes(), [None, v("3.0"), None, None]);
}

/// Ligar que devolve erro não fica salvo, e nada liga sozinho depois.
#[test]
fn ligar_que_da_erro_nao_fica_salvo() {
    for mudo in [false, true] {
        let mut m = Mesa::nova(json!({}));
        m.importar(&manifesto("1.0")).unwrap();
        (m.mudo, m.recusa) = (mudo, Some("código 0x1"));
        assert!(m.ligar(0, true).is_err());
        assert_eq!((m.salvas(), &m.a.n.estado()["hunt"]["enabled"]), (json!(NADA), &json!(NADA)), "mudo={mudo}");
        (m.mudo, m.recusa) = (false, None);
        m.reabrir();
        m.importar(&manifesto("1.1")).unwrap();
        assert_eq!((m.versoes(), m.jogo), ([None, None, None, None], [true; 4]), "mudo={mudo}");
    }
    // Carregou, mas a escolha não pôde ser gravada: sai da conta.
    let mut m = Mesa::nova(json!({}));
    m.importar(&manifesto("1.0")).unwrap();
    m.ligar(0, true).unwrap();
    m.a.quebrar_disco();
    assert!(m.ligar(2, true).is_err());
    assert_eq!((m.versoes(), m.jogo[2]), ([v("1.0"), None, None, None], true));
    m.conferir();
}

/// Sem poder gravar, nada muda pela metade.
#[test]
fn falha_de_disco_nao_perde_a_versao_boa_nem_liga_sozinha() {
    let mut m = Mesa::nova(json!({}));
    m.a.quebrar_disco();
    assert!(m.importar(&manifesto("1.0")).is_err(), "sem gravar o 'desligada', não importa");
    assert_eq!((&m.a.n.estado()["hunt"]["installed"], m.feito.len()), (&json!(false), 0));

    let mut m = Mesa::nova(json!({}));
    m.importar(&manifesto("1.0")).unwrap();
    m.ligar(0, true).unwrap();
    // A aprovação não pode ser trocada: uma pasta está no lugar dela.
    let aprovacao = m.a.pasta.join(PASTA).join("hunt-for-pokeidle.json");
    let guardada = fs::read(&aprovacao).unwrap();
    fs::remove_file(&aprovacao).unwrap();
    fs::create_dir_all(aprovacao.join("x")).unwrap();
    assert!(m.importar(&manifesto("2.0")).unwrap_err().contains("conferência"));
    let instalado = fs::read_to_string(m.instalada().join("manifest.json")).unwrap();
    assert!(instalado.contains("\"1.0\"") && !m.a.pasta.join(PASTA).join("hunt-for-pokeidle.novo").exists());
    fs::remove_dir_all(&aprovacao).unwrap();
    fs::write(&aprovacao, guardada).unwrap();
    m.reabrir();
    assert_eq!(m.versoes(), [v("1.0"), None, None, None]);

    // O app caiu no meio de uma troca, com as duas aprovadas: qualquer uma das duas que esteja no lugar serve.
    let uma: Value = serde_json::from_slice(&fs::read(&aprovacao).unwrap()).unwrap();
    let duas = json!({ "versao": "2.0", "impressoes": ["ff", uma["impressoes"][0]] });
    fs::write(&aprovacao, duas.to_string()).unwrap();
    m.reabrir();
    assert_eq!(m.versoes(), [v("1.0"), None, None, None]);
}

/// Preferências de versões antigas (com a /hunt e o Sniper ligados nas 4, e a atualização sozinha) não ligam nada: a tela
/// mostra tudo desligado, e importar começa desligada nas 4.
#[test]
fn preferencias_antigas_nao_ligam_nada() {
    let antigas = json!({ "setupDone": true, "hunt": { "enabled": [true, true, true, true], "autoUpdate": true },
        "sniper": { "enabled": [true, true, true, true], "autoUpdate": true }, "huntV2": [{ "pref": { "modo": "trocar" } }], "autoHunt": [true, true, true, true] });
    for mut m in [Mesa::nova(antigas.clone()), Mesa::real(antigas.clone())] {
        assert_eq!(m.feito, ["abrir 0", "abrir 1", "abrir 2", "abrir 3"]);
        let e = m.a.n.estado();
        assert_eq!((&e["hunt"]["enabled"], &e["hunt"]["autoUpdate"], &e["hunt"]["installed"]), (&json!(NADA), &json!(false), &json!(false)));
        m.importar(&manifesto("1.0")).unwrap();
        assert_eq!((m.salvas(), &m.a.n.estado()["hunt"]["enabled"]), (json!(NADA), &json!(NADA)));
        m.reabrir();
        assert_eq!(m.versoes(), [None, None, None, None]);
    }
}

/// Um backup antigo (versão 1.4, com a /hunt e o Sniper ligados nas 4 e a atualização sozinha) é aceito e aplicado, e não
/// mexe na /hunt: ela continua só na conta em que a pessoa a ligou, e nada liga sozinho depois de reiniciar.
#[test]
fn backup_antigo_nao_liga_a_hunt_nem_muda_a_escolha() {
    let mut m = Mesa::nova(json!({ "setupDone": true }));
    m.importar(&manifesto("1.0")).unwrap();
    m.ligar(1, true).unwrap();
    let arquivo = m.a.pasta.join("antigo.json");
    let antigo = json!({ "app": "pokeidle-multi", "formato": 1, "versao": "1.4.0", "criadoEm": "2026-12-01T00:00:00.000Z",
        "preferencias": { "names": ["Antigo Um", "Antigo Dois", "Antigo Três", "Antigo Quatro"],
            "hunt": { "enabled": [true, true, true, true], "autoUpdate": true }, "sniper": { "enabled": [true, true, true, true], "autoUpdate": true } } });
    fs::write(&arquivo, antigo.to_string()).unwrap();
    assert_eq!(m.pedir("backup-preview", None), Ok(Value::Null));
    let operacao = m.a.feitos.iter().find_map(|e| if let Efeito::EscolherArquivoBackup { operacao, .. } = e { Some(*operacao) } else { None }).unwrap();
    let previa = m.a.n.backup_escolheu(operacao, Ok(Escolha { cancelado: false, caminho: Some(arquivo.to_string_lossy().into()) })).unwrap();
    assert_eq!((&previa["ok"], &previa["trazidas"]), (&json!(true), &json!(["Nomes das contas"])), "{previa}");
    assert_eq!(m.pedir("backup-apply", None), Ok(json!({ "ok": true, "reiniciar": true })));
    assert!(m.feito.iter().all(|f| !f.starts_with("acertar")), "{:?}", m.feito);
    m.reabrir();
    assert_eq!(m.a.salvo()["names"][0], "Antigo Um", "o backup entrou");
    assert_eq!((m.versoes(), m.salvas()), ([None, v("1.0"), None, None], json!([false, true, false, false])));
    assert!(m.a.n.estado().get("sniper").is_none() && m.a.n.estado()["hunt"]["autoUpdate"] == false);
    m.conferir();
}

/// A camada do Windows não roda aqui. No texto dela: só as contas recebem extensão; telas, relatório e lives nascem sem.
#[test]
fn so_as_contas_do_jogo_recebem_extensao() {
    let app = include_str!("../../../app/src/app.rs");
    let navegador = include_str!("../../../app/src/navegador.rs");
    assert_eq!(app.matches("acertar_extensoes(").count(), 1);
    assert!(app.contains("navegador::acertar_extensoes(&self.contas[conta].webview, &pastas)"));
    assert_eq!(app.matches(".browser_extensions_enabled(").count(), 1);
    assert!(app.contains(".browser_extensions_enabled(self.extensoes)"));
    // Telas, relatório e lives: sempre sem. As contas: com, só se o núcleo disser.
    assert_eq!(app.matches("extensoes: false").count(), 3, "telas, relatório e lives");
    assert!(app.contains("pasta: PASTA_LIVES, extensoes: false,"));
    assert!(app.contains("extensoes: nucleo.extensoes_ligadas()"));
    // Com as contas aceitando extensões, as telas vão para um navegador (pasta) só delas.
    assert!(app.contains("fn pasta_das_telas(extensoes: bool)"));
    // A porta desde o início: só na primeira fase da conferência automática, com páginas sintéticas.
    assert!(include_str!("../src/nucleo.rs").contains("fn extensoes_desde_o_inicio(&self) -> bool {\n        false\n    }"));
    assert!(app.contains("extensoes: auto.as_ref().is_some_and(|a| a.com_extensoes())"));
    assert_eq!(navegador.matches(".AddBrowserExtension(").count(), 1);
    assert_eq!(navegador.matches(".Remove(").count(), 0, "desinstalar apagaria os dados da pessoa");
    // As impressões são conferidas antes de o primeiro navegador nascer.
    let abrir = app.split_once("fn abrir(app: &tauri::App").unwrap().1;
    assert!(abrir.find("Nucleo::abrir_com_novidades(").unwrap() < abrir.find("WindowBuilder::new(").unwrap());
}
