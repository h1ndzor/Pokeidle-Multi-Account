//! Importação das extensões reais: mesmas conferências de src/extension-check.js e a mesma cópia limpa de
//! src/rotom-sniper.js. Consistência, não prova de autoria.
//! Diferenças: a chave do manifesto não passa por createPublicKey (só o ID derivado é conferido) e a pasta
//! de dados do app atual é recusada como origem.
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::BTreeSet;
use std::ffi::OsString;
use std::fs;
use std::path::{Component, Path, PathBuf};

const MIB: u64 = 1024 * 1024;
const ID_ROTOM: &str = "olccbpdjdkbfgondiiaicmlifhbcggmk";
const INVALIDA: &str = "Extensão inválida: confira a origem, o manifesto, os caminhos e os limites de tamanho.";

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Qual {
    Rotom,
    Hunt,
}

impl Qual {
    pub const TODAS: [Qual; 2] = [Qual::Rotom, Qual::Hunt];
    pub fn titulo(self) -> &'static str {
        match self {
            Qual::Rotom => "Rotom Sniper",
            Qual::Hunt => "/hunt for PokeIdle",
        }
    }
    pub fn pasta(self) -> &'static str {
        match self {
            Qual::Rotom => "rotom-sniper",
            Qual::Hunt => "hunt-for-pokeidle",
        }
    }
    /// ID conhecido da Web Store (a /hunt não tem um registrado no app atual).
    pub fn id_loja(self) -> Option<&'static str> {
        match self {
            Qual::Rotom => Some(ID_ROTOM),
            Qual::Hunt => None,
        }
    }
    pub fn nome_confere(self, nome: &str) -> bool {
        let n = nome.to_ascii_lowercase().replace('É', "é").split_whitespace().collect::<Vec<_>>().join(" ");
        match self {
            Qual::Rotom => {
                let Some(resto) = n.strip_prefix("rotom sniper") else { return false };
                let Some(fim) = resto.trim_start().strip_prefix(['-', '–', '—']) else { return resto.is_empty() };
                matches!(fim.trim_start(), "assistente pokeidle" | "assistente pokéidle")
            }
            Qual::Hunt => matches!(n.strip_prefix('/').unwrap_or(&n), "hunt for pokeidle" | "hunt for poke idle"),
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Manifesto {
    pub nome: String,
    pub versao: String,
    json: Value,
}

fn checar(ok: bool) -> Result<(), String> {
    if ok { Ok(()) } else { Err(INVALIDA.into()) }
}

/// Caminho relativo simples dentro da extensão.
fn local(arquivo: &str) -> bool {
    !arquivo.is_empty()
        && !arquivo.chars().any(|c| matches!(c, '\\' | ':' | '%') || c <= '\u{1f}')
        && !arquivo.split('/').any(|p| p.is_empty() || p == ".." || p.ends_with('.') || p.ends_with(' '))
}

/// A pasta e todas as pastas acima dela existem e nenhuma é atalho (link ou junção).
fn diretorio(dir: &Path) -> Result<(), String> {
    checar(dir.is_absolute() && !dir.components().any(|c| c == Component::ParentDir))?;
    let mut atual = PathBuf::new();
    for parte in dir.components() {
        atual.push(parte);
        if matches!(parte, Component::Normal(_)) {
            let m = fs::symlink_metadata(&atual).map_err(|_| INVALIDA)?;
            checar(m.is_dir() && !m.file_type().is_symlink())?;
        }
    }
    Ok(())
}

#[cfg(unix)]
fn nomes_do_arquivo(arquivo: &Path) -> std::io::Result<u64> {
    use std::os::unix::fs::MetadataExt;
    Ok(fs::symlink_metadata(arquivo)?.nlink())
}

/// Quantos nomes (hard links) o arquivo tem: só 1 é aceito, como no app atual.
#[cfg(windows)]
fn nomes_do_arquivo(arquivo: &Path) -> std::io::Result<u64> {
    use std::os::windows::io::AsRawHandle;
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::Storage::FileSystem::{GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION};
    let aberto = fs::File::open(arquivo)?;
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    // SAFETY: o identificador vale enquanto `aberto` existir e `info` é uma estrutura local.
    unsafe { GetFileInformationByHandle(HANDLE(aberto.as_raw_handle()), &mut info) }?;
    Ok(info.nNumberOfLinks.into())
}

fn arquivo_ok(arquivo: &Path, limite: u64) -> Result<u64, String> {
    let m = fs::symlink_metadata(arquivo).map_err(|_| INVALIDA)?;
    checar(m.is_file() && !m.file_type().is_symlink() && m.len() <= limite)?;
    checar(nomes_do_arquivo(arquivo).map_err(|_| INVALIDA)? == 1)?;
    Ok(m.len())
}

fn conferir_arvore(raiz: &Path) -> Result<(), String> {
    fn andar(pasta: &Path, fundo: u32, total: &mut u64, itens: &mut u32) -> Result<(), String> {
        checar(fundo <= 16)?;
        for item in fs::read_dir(pasta).map_err(|_| INVALIDA)? {
            let item = item.map_err(|_| INVALIDA)?;
            *itens += 1;
            checar(*itens <= 4096 && item.file_name().to_str().is_some_and(local))?;
            let caminho = item.path();
            let m = fs::symlink_metadata(&caminho).map_err(|_| INVALIDA)?;
            checar(!m.file_type().is_symlink())?;
            if m.is_dir() {
                andar(&caminho, fundo + 1, total, itens)?;
            } else {
                *total += arquivo_ok(&caminho, 32 * MIB)?;
                checar(*total <= 128 * MIB)?;
            }
        }
        Ok(())
    }
    diretorio(raiz)?;
    andar(raiz, 0, &mut 0, &mut 0)
}

fn versao_ok(v: &str) -> bool {
    let partes: Vec<&str> = v.split('.').collect();
    partes.len() <= 4
        && partes.iter().all(|p| {
            !p.is_empty() && p.len() <= 5 && p.bytes().all(|b| b.is_ascii_digit()) && (p.len() == 1 || !p.starts_with('0'))
                && p.parse::<u32>().is_ok_and(|n| n <= 65535)
        })
        && v.bytes().any(|b| (b'1'..=b'9').contains(&b))
}

/// Lista de textos não vazios; com `caminhos`, cada um precisa ser um caminho local.
fn textos(v: &Value, caminhos: bool) -> Result<(), String> {
    let lista = v.as_array().ok_or(INVALIDA)?;
    checar(lista.iter().all(|i| i.as_str().is_some_and(|s| !s.is_empty() && (!caminhos || local(s)))))
}

fn icones(v: &Value) -> Result<(), String> {
    match v {
        Value::String(s) => checar(local(s)),
        Value::Object(o) => checar(o.values().all(|i| i.as_str().is_some_and(local))),
        _ => Err(INVALIDA.into()),
    }
}

/// Permissões que merecem aviso, em palavras simples. Aparecem sempre primeiro.
const SENSIVEIS: [(&str, &str); 14] = [
    ("debugger", "controlar as páginas por completo"),
    ("nativeMessaging", "conversar com outros programas do computador"),
    ("cookies", "ler os cookies, que guardam os seus logins"),
    ("webRequest", "ver o que as páginas enviam e recebem"),
    ("webRequestBlocking", "mudar o que as páginas enviam e recebem"),
    ("declarativeNetRequest", "bloquear ou desviar endereços"),
    ("proxy", "desviar a sua internet"),
    ("management", "mexer em outras extensões"),
    ("scripting", "rodar código dentro das páginas"),
    ("tabs", "ver o endereço das abas"),
    ("history", "ler o histórico"),
    ("downloads", "baixar arquivos"),
    ("clipboardRead", "ler o que você copiou"),
    ("desktopCapture", "gravar a tela"),
];

fn limpo(s: &str) -> String {
    s.chars().filter(|c| !c.is_control()).take(60).collect()
}

fn cortar(itens: &[String]) -> String {
    let n = itens.len();
    let mais = if n > 12 { format!("\n  - e mais {}", n - 12) } else { String::new() };
    itens.iter().take(12).map(|i| format!("\n  - {i}")).collect::<String>() + &mais
}

impl Manifesto {
    /// O que mostrar antes de instalar: nome, versão, sites e permissões (inclusive as opcionais).
    pub fn resumo(&self) -> String {
        let lista = |v: &Value| -> Vec<String> { v.as_array().into_iter().flatten().filter_map(Value::as_str).map(str::to_string).collect() };
        let mut tudo = BTreeSet::new();
        for k in ["permissions", "optional_permissions", "host_permissions", "optional_host_permissions"] {
            tudo.extend(lista(&self.json[k]));
        }
        for s in self.json["content_scripts"].as_array().into_iter().flatten() {
            tudo.extend(lista(&s["matches"]));
        }
        let (sites, permissoes): (Vec<String>, Vec<String>) = tudo.into_iter().partition(|p| p == "<all_urls>" || p.contains("://"));
        let todos = |s: &String| s == "<all_urls>" || s.split_once("://").is_some_and(|(_, r)| r.starts_with("*/") || r == "*");
        let sites = if sites.iter().any(todos) {
            "\n  - ATENÇÃO: TODOS os sites".into()
        } else if sites.is_empty() {
            "\n  - nenhum declarado".into()
        } else {
            cortar(&sites.iter().map(|s| limpo(s)).collect::<Vec<_>>())
        };
        let mut linhas: Vec<String> = SENSIVEIS.iter().filter(|(p, _)| permissoes.iter().any(|x| x == p)).map(|(p, d)| format!("ATENÇÃO: {d} ({p})")).collect();
        linhas.extend(permissoes.iter().filter(|p| !SENSIVEIS.iter().any(|(s, _)| s == p)).map(|p| limpo(p)));
        let permissoes = if linhas.is_empty() { "\n  - nenhuma".into() } else { cortar(&linhas) };
        format!("Nome: {}\nVersão: {}\n\nSites que ela pode ler e mudar:{sites}\n\nPermissões:{permissoes}", limpo(&self.nome), self.versao)
    }
}

pub fn ler(dir: &Path) -> Result<Manifesto, String> {
    diretorio(dir)?;
    let arquivo = dir.join("manifest.json");
    arquivo_ok(&arquivo, MIB)?;
    let texto = fs::read_to_string(&arquivo).map_err(|_| INVALIDA)?;
    let m: Value = serde_json::from_str(texto.trim_start_matches('\u{feff}')).map_err(|_| INVALIDA)?;
    checar(m.is_object() && matches!(m["manifest_version"].as_f64(), Some(v) if v == 2.0 || v == 3.0))?;
    let nome = m["name"].as_str().ok_or(INVALIDA)?.to_string();
    checar(!nome.trim().is_empty() && nome.encode_utf16().count() <= 75)?;
    let versao = m["version"].as_str().ok_or(INVALIDA)?.to_string();
    checar(versao_ok(&versao))?;
    if let Some(v) = m.get("short_name") {
        checar(v.is_string())?;
    }
    for k in ["action", "browser_action", "page_action", "options_ui", "background", "side_panel", "sandbox", "chrome_url_overrides"] {
        if let Some(v) = m.get(k) {
            checar(v.is_object())?;
        }
    }
    for k in ["permissions", "optional_permissions", "host_permissions", "optional_host_permissions"] {
        if let Some(v) = m.get(k) {
            textos(v, false)?;
        }
    }
    for p in ["/icons", "/action/default_icon", "/browser_action/default_icon", "/page_action/default_icon"] {
        if let Some(v) = m.pointer(p) {
            icones(v)?;
        }
    }
    for p in ["/action/default_popup", "/browser_action/default_popup", "/page_action/default_popup", "/options_page",
        "/options_ui/page", "/background/service_worker", "/background/page", "/side_panel/default_path", "/devtools_page"] {
        if let Some(v) = m.pointer(p) {
            checar(v.as_str().is_some_and(local))?;
        }
    }
    if let Some(o) = m.get("chrome_url_overrides").and_then(Value::as_object) {
        checar(o.values().all(|v| v.as_str().is_some_and(local)))?;
    }
    for p in ["/background/scripts", "/sandbox/pages"] {
        if let Some(v) = m.pointer(p) {
            textos(v, true)?;
        }
    }
    if let Some(v) = m.get("content_scripts") {
        for s in v.as_array().ok_or(INVALIDA)? {
            textos(&s["matches"], false)?;
            let tem = |k: &str| s[k].as_array().is_some_and(|l| !l.is_empty());
            checar(tem("matches") && (tem("js") || tem("css")))?;
            for k in ["js", "css"] {
                if let Some(l) = s.get(k) {
                    textos(l, true)?;
                }
            }
        }
    }
    if let Some(v) = m.get("web_accessible_resources") {
        let lista = v.as_array().ok_or(INVALIDA)?;
        for r in lista {
            if m["manifest_version"].as_f64() == Some(2.0) {
                checar(r.as_str().is_some_and(local))?;
            } else {
                textos(&r["resources"], true)?;
            }
        }
    }
    Ok(Manifesto { nome, versao, json: m })
}

/// ID do Chromium: 128 bits iniciais do SHA-256 da chave pública, em letras de a até p.
fn id_da_chave(der: &[u8]) -> String {
    Sha256::digest(der)[..16].iter().flat_map(|b| [b >> 4, b & 15]).map(|n| (b'a' + n) as char).collect()
}

fn conferir_identidade(m: &Manifesto, esperado: Option<&str>, da_pasta: Option<&str>) -> Result<(), String> {
    if let Some(id) = da_pasta {
        checar(crate::navegacao::id_valido(id) && esperado.is_none_or(|e| e == id))?;
    }
    let id = esperado.or(da_pasta);
    let declarado = match m.json.get("id") {
        Some(v) => Some(v.as_str().filter(|s| crate::navegacao::id_valido(s)).ok_or(INVALIDA)?),
        None => None,
    };
    checar(declarado.is_none() || id.is_none() || declarado == id)?;
    if let Some(chave) = m.json.get("key") {
        let chave = chave.as_str().filter(|c| c.len() <= 8192).ok_or(INVALIDA)?;
        let derivado = id_da_chave(&STANDARD.decode(chave).map_err(|_| INVALIDA)?);
        checar(id.is_none_or(|i| i == derivado) && declarado.is_none_or(|i| i == derivado))?;
    }
    Ok(())
}

fn conferir_origem(dir: &Path, m: &Manifesto, qual: Qual) -> Result<(), String> {
    if !qual.nome_confere(&m.nome) {
        return Err(format!("A pasta escolhida não parece ser a extensão {}.", qual.titulo()));
    }
    // Pasta do navegador: …/Extensions/<ID>/<versão>_0
    let nome = |p: Option<&Path>| p.and_then(Path::file_name).and_then(|n| n.to_str()).unwrap_or("").to_string();
    let pai = dir.parent();
    let do_navegador = nome(pai.and_then(Path::parent)).eq_ignore_ascii_case("extensions");
    let id = nome(pai);
    if do_navegador {
        let base = nome(Some(dir));
        let versao = match base.rsplit_once('_') {
            Some((v, n)) if !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()) => v,
            _ => &base,
        };
        if versao != m.versao {
            return Err("A versão da extensão não bate com o nome da pasta.".into());
        }
    }
    conferir_identidade(m, qual.id_loja(), do_navegador.then_some(id.as_str()))
}

/// Procura a extensão na pasta que a pessoa escolheu e até dois níveis abaixo (a pasta "Extensions" do
/// navegador é …/<ID>/<versão>). Lê só os manifest.json e fica com a versão mais nova de nome certo.
pub fn achar(escolhida: &Path, qual: Qual) -> Result<PathBuf, String> {
    recusar_app_atual(escolhida)?; // Antes de listar ou ler qualquer coisa.
    fn filhas(p: &Path) -> Vec<PathBuf> {
        fs::read_dir(p).into_iter().flatten().flatten()
            .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()) && !e.file_name().to_str().is_some_and(nome_do_app_atual))
            .map(|e| e.path())
            .collect()
    }
    let mut pastas = vec![escolhida.to_path_buf()];
    for filha in filhas(escolhida) {
        pastas.extend(filhas(&filha));
        pastas.push(filha);
    }
    let numeros = |v: &str| -> Vec<u32> { v.split('.').map(|n| n.parse().unwrap_or(0)).collect() };
    pastas.into_iter()
        .filter_map(|p| ler(&p).ok().filter(|m| conferir_origem(&p, m, qual).is_ok()).map(|m| (numeros(&m.versao), p)))
        .max()
        .map(|(_, p)| p)
        .ok_or_else(|| format!("Não achei a extensão {} nesta pasta. Confira a pasta e tente de novo.", qual.titulo()))
}

fn nome_do_app_atual(nome: &str) -> bool {
    ["pokeidlemulti", "pokeidlemulti-dev"].contains(&nome.to_lowercase().as_str())
}

/// Recusa a pasta de dados do app atual, inclusive por atalho ou nome curto do Windows (POKEID~1).
fn recusar_app_atual(p: &Path) -> Result<(), String> {
    let dentro = |p: &Path| p.components().any(|c| c.as_os_str().to_str().is_some_and(nome_do_app_atual));
    // canonicalize só descobre o nome verdadeiro da pasta; não lê o que há dentro.
    if dentro(p) || fs::canonicalize(p).is_ok_and(|r| dentro(&r)) {
        return Err("Esta é a pasta do app atual, e este teste nunca lê nada dela. Escolha a pasta da extensão no navegador.".into());
    }
    Ok(())
}

fn com_sufixo(p: &Path, sufixo: &str) -> PathBuf {
    let mut s = OsString::from(p);
    s.push(sufixo);
    PathBuf::from(s)
}

fn apagar(p: &Path) -> Result<(), String> {
    match fs::remove_dir_all(p) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(format!("Não consegui apagar uma cópia antiga da extensão ({}).", e.kind())),
        _ => Ok(()),
    }
}

/// Cópia conferida e pronta para entrar no lugar da anterior.
#[derive(Debug)]
pub struct Preparada {
    pub manifesto: Manifesto,
    destino: PathBuf,
}

/// Confere a origem e copia para "<destino>.novo". Nada do que está em uso muda ainda.
/// Itens da raiz que começam com "_" (como _metadata) ficam de fora: o Chromium os recusa, exceto _locales.
pub fn preparar(origem: &Path, destino: &Path, qual: Qual) -> Result<Preparada, String> {
    recusar_app_atual(origem)?;
    let partes = |p: &Path| -> Vec<String> { p.components().map(|c| c.as_os_str().to_string_lossy().to_lowercase()).collect() };
    let o = partes(origem);
    let d = partes(destino.parent().unwrap_or(destino));
    if o.starts_with(&d) || d.starts_with(&o) {
        return Err("Escolha uma pasta fora deste app de teste.".into());
    }
    let manifesto = ler(origem)?;
    conferir_origem(origem, &manifesto, qual)?;
    conferir_arvore(origem)?;
    let novo = com_sufixo(destino, ".novo");
    apagar(&novo)?;
    copiar(origem, &novo, true).map_err(|e| format!("Não consegui copiar a extensão ({}).", e.kind()))?;
    conferir_arvore(&novo)?;
    if ler(&novo)? != manifesto {
        return Err("O manifesto mudou durante a cópia. Tente de novo.".into());
    }
    Ok(Preparada { manifesto, destino: destino.to_path_buf() })
}

fn copiar(de: &Path, para: &Path, raiz: bool) -> std::io::Result<()> {
    fs::create_dir_all(para)?;
    for item in fs::read_dir(de)? {
        let item = item?;
        let nome = item.file_name();
        let n = nome.to_string_lossy();
        if raiz && n.starts_with('_') && n != "_locales" {
            continue;
        }
        let alvo = para.join(&nome);
        if item.file_type()?.is_dir() {
            copiar(&item.path(), &alvo, false)?;
        } else {
            fs::copy(item.path(), alvo)?;
        }
    }
    Ok(())
}

impl Preparada {
    /// A pessoa não quis instalar: apaga a cópia que esperava a confirmação.
    pub fn desistir(self) {
        let _ = fs::remove_dir_all(com_sufixo(&self.destino, ".novo"));
    }

    /// Troca a cópia em uso pela nova; se a troca falhar, a anterior volta.
    pub fn trocar(self) -> Result<Manifesto, String> {
        let (novo, antigo) = (com_sufixo(&self.destino, ".novo"), com_sufixo(&self.destino, ".antigo"));
        let erro = |e: std::io::Error| format!("Não consegui trocar a cópia da extensão ({}).", e.kind());
        apagar(&antigo)?;
        if self.destino.exists() {
            fs::rename(&self.destino, &antigo).map_err(erro)?;
        }
        if let Err(e) = fs::rename(&novo, &self.destino) {
            if antigo.exists() {
                let _ = fs::rename(&antigo, &self.destino);
            }
            return Err(erro(e));
        }
        let _ = fs::remove_dir_all(&antigo); // Sobra inofensiva: a próxima troca apaga.
        Ok(self.manifesto)
    }
}

/// Página que faz o papel do painel (cockpit) da extensão.
pub fn pagina_do_painel(dir: &Path, m: &Manifesto) -> Option<String> {
    if dir.join("cockpit.html").is_file() {
        return Some("cockpit.html".into());
    }
    ["/action/default_popup", "/browser_action/default_popup", "/side_panel/default_path", "/options_ui/page", "/options_page"]
        .iter()
        .find_map(|p| m.json.pointer(p).and_then(Value::as_str).filter(|s| local(s)).map(str::to_string))
}

#[cfg(test)]
mod testes {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering};

    struct Pasta(PathBuf);
    impl Pasta {
        fn nova() -> Pasta {
            static N: AtomicU32 = AtomicU32::new(0);
            // canonicalize: no macOS e em alguns runners a pasta temporária passa por um atalho.
            let base = fs::canonicalize(std::env::temp_dir()).unwrap();
            let p = base.join(format!("real-{}-{}", std::process::id(), N.fetch_add(1, Ordering::Relaxed)));
            fs::create_dir_all(&p).unwrap();
            Pasta(p)
        }
    }
    impl Drop for Pasta {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn extensao(dir: &Path, manifesto: &str) {
        fs::create_dir_all(dir.join("_metadata")).unwrap();
        fs::create_dir_all(dir.join("_locales/pt")).unwrap();
        fs::write(dir.join("_metadata/x.json"), "{}").unwrap();
        fs::write(dir.join("_locales/pt/messages.json"), "{}").unwrap();
        fs::write(dir.join("c.js"), "1").unwrap();
        fs::write(dir.join("manifest.json"), manifesto).unwrap();
    }
    fn manifesto(nome: &str, versao: &str, extra: &str) -> String {
        format!(r#"{{"manifest_version":3,"name":"{nome}","version":"{versao}","content_scripts":[{{"matches":["https://pokeidle.io/*"],"js":["c.js"]}}]{extra}}}"#)
    }

    #[test]
    fn nomes_aceitos() {
        for n in ["Rotom Sniper", " rotom  sniper ", "Rotom Sniper - Assistente PokéIdle", "Rotom Sniper—assistente pokeidle", "ROTOM SNIPER – ASSISTENTE POKÉIDLE"] {
            assert!(Qual::Rotom.nome_confere(n), "{n}");
        }
        for n in ["Rotom Sniper 2", "Rotom Sniperx", "Meu Rotom Sniper", "Rotom Sniper -", "Rotom Sniper - Assistente", ""] {
            assert!(!Qual::Rotom.nome_confere(n), "{n}");
        }
        for n in ["/hunt for PokeIdle", "Hunt for Poke Idle"] {
            assert!(Qual::Hunt.nome_confere(n), "{n}");
        }
        assert!(!Qual::Hunt.nome_confere("//hunt for pokeidle") && !Qual::Hunt.nome_confere("hunt for pokeidle pro"));
    }

    #[test]
    fn copia_limpa_e_troca() {
        let p = Pasta::nova();
        let (origem, destino) = (p.0.join("baixada"), p.0.join("app/extensoes/rotom-sniper"));
        extensao(&origem, &manifesto("Rotom Sniper", "1.2.3", ""));
        preparar(&origem, &destino, Qual::Rotom).unwrap().trocar().unwrap();
        assert!(destino.join("c.js").is_file() && destino.join("_locales/pt/messages.json").is_file());
        assert!(!destino.join("_metadata").exists());
        extensao(&origem, &manifesto("Rotom Sniper", "1.2.4", ""));
        assert_eq!(preparar(&origem, &destino, Qual::Rotom).unwrap().trocar().unwrap().versao, "1.2.4");
        assert_eq!(ler(&destino).unwrap().versao, "1.2.4");
        assert!(!com_sufixo(&destino, ".antigo").exists() && !com_sufixo(&destino, ".novo").exists());
    }

    #[test]
    fn origem_ruim_nao_mexe_na_copia_em_uso() {
        let p = Pasta::nova();
        let (origem, destino) = (p.0.join("baixada"), p.0.join("app/extensoes/rotom-sniper"));
        extensao(&origem, &manifesto("Rotom Sniper", "1.0", ""));
        preparar(&origem, &destino, Qual::Rotom).unwrap().trocar().unwrap();
        for ruim in [manifesto("Outra coisa", "2.0", ""), manifesto("Rotom Sniper", "0", ""), manifesto("Rotom Sniper", "01.2", ""),
            manifesto("Rotom Sniper", "2.0", r#","options_page":"../x.html""#), manifesto("Rotom Sniper", "2.0", r#","key":"AAAA""#),
            manifesto("Rotom Sniper", "2.0", &format!(r#","id":"{}""#, "a".repeat(32))), "{".into(), "[]".into()] {
            extensao(&origem, &ruim);
            assert!(preparar(&origem, &destino, Qual::Rotom).is_err(), "{ruim}");
            assert_eq!(ler(&destino).unwrap().versao, "1.0");
        }
    }

    #[test]
    fn recusa_pasta_do_app_atual_e_a_propria_pasta() {
        let p = Pasta::nova();
        let destino = p.0.join("app/extensoes/rotom-sniper");
        let atual = p.0.join("PokeIdleMulti/extensions/rotom-sniper");
        extensao(&atual, &manifesto("Rotom Sniper", "1.0", ""));
        assert!(preparar(&atual, &destino, Qual::Rotom).unwrap_err().contains("app atual"));
        let dentro = p.0.join("app/extensoes/copia");
        extensao(&dentro, &manifesto("Rotom Sniper", "1.0", ""));
        assert!(preparar(&dentro, &destino, Qual::Rotom).unwrap_err().contains("fora deste app"));
        assert!(preparar(&p.0, &destino, Qual::Rotom).is_err());
    }

    #[test]
    fn pasta_do_navegador_confere_id_e_versao() {
        let p = Pasta::nova();
        let destino = p.0.join("app/extensoes/rotom-sniper");
        let certa = p.0.join("Extensions").join(ID_ROTOM);
        extensao(&certa.join("1.9.0_0"), &manifesto("Rotom Sniper", "1.9.0", ""));
        extensao(&certa.join("1.10.0_0"), &manifesto("Rotom Sniper", "1.10.0", ""));
        for escolhida in [certa.clone(), certa.join("1.10.0_0"), p.0.join("Extensions")] {
            assert_eq!(achar(&escolhida, Qual::Rotom).unwrap(), certa.join("1.10.0_0"));
        }
        assert!(achar(&p.0.join("Extensions"), Qual::Hunt).is_err());
        assert!(preparar(&certa.join("1.10.0_0"), &destino, Qual::Rotom).is_ok());
        extensao(&certa.join("3.0_0"), &manifesto("Rotom Sniper", "3.1", ""));
        assert!(preparar(&certa.join("3.0_0"), &destino, Qual::Rotom).is_err());
        let falsa = p.0.join("Extensions").join("a".repeat(32)).join("1.0_0");
        extensao(&falsa, &manifesto("Rotom Sniper", "1.0", ""));
        assert!(preparar(&falsa, &destino, Qual::Rotom).is_err());
        extensao(&falsa, &manifesto("/hunt for PokeIdle", "1.0", ""));
        assert!(preparar(&falsa, &p.0.join("app/extensoes/hunt"), Qual::Hunt).is_ok());
    }

    /// B6: antes, achar() lia os manifest.json do app atual e só depois preparar() recusava.
    #[test]
    fn procura_nao_entra_na_pasta_do_app_atual() {
        let p = Pasta::nova();
        let atual = p.0.join("Roaming/PokeIdleMulti");
        extensao(&atual, &manifesto("Rotom Sniper", "9.0", ""));
        extensao(&atual.join("extensions/rotom-sniper"), &manifesto("Rotom Sniper", "9.0", ""));
        for escolhida in [atual.clone(), atual.join("extensions"), atual.join("extensions/rotom-sniper"), p.0.join("Roaming/pokeidlemulti-dev")] {
            assert!(achar(&escolhida, Qual::Rotom).unwrap_err().contains("app atual"), "{escolhida:?}");
        }
        // Escolhendo a pasta de cima, a do app atual é pulada.
        assert!(achar(&p.0.join("Roaming"), Qual::Rotom).unwrap_err().contains("Não achei"));
        assert!(achar(&p.0, Qual::Rotom).unwrap_err().contains("Não achei"));
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(&atual, p.0.join("disfarce")).unwrap();
            assert!(achar(&p.0.join("disfarce"), Qual::Rotom).unwrap_err().contains("app atual"));
        }
    }

    /// B4: o caso da pré-revisão (pasta baixada com o nome certo e poderes demais) agora aparece antes de instalar.
    #[test]
    fn resumo_mostra_os_poderes_da_extensao() {
        let p = Pasta::nova();
        let (origem, destino) = (p.0.join("Downloads/rotom"), p.0.join("app/extensoes/rotom-sniper"));
        extensao(&origem, &manifesto("Rotom Sniper", "1.0", r#","permissions":["storage","cookies","debugger"],"optional_permissions":["nativeMessaging"],"host_permissions":["<all_urls>"]"#));
        let pronta = preparar(&achar(&origem, Qual::Rotom).unwrap(), &destino, Qual::Rotom).unwrap();
        let r = pronta.manifesto.resumo();
        for t in ["Nome: Rotom Sniper", "Versão: 1.0", "ATENÇÃO: TODOS os sites", "(cookies)", "(debugger)", "(nativeMessaging)", "- storage"] {
            assert!(r.contains(t), "{t}\n{r}");
        }
        pronta.desistir();
        assert!(!destino.exists() && !com_sufixo(&destino, ".novo").exists());

        extensao(&origem, &manifesto("Rotom Sniper", "1.0", ""));
        let r = ler(&origem).unwrap().resumo();
        assert!(r.contains("- https://pokeidle.io/*") && r.contains("Permissões:\n  - nenhuma") && !r.contains("ATENÇÃO"), "{r}");
    }

    #[test]
    fn resumo_nao_esconde_o_perigoso_nem_aceita_texto_forjado() {
        let p = Pasta::nova();
        let muitas: Vec<String> = (0..40).map(|n| format!("\"a{n}\"")).collect();
        extensao(&p.0, &manifesto("Rotom Sniper", "1.0", &format!(r#","permissions":[{},"x\nVersão: 9","debugger","*://*/*"]"#, muitas.join(","))));
        let r = ler(&p.0).unwrap().resumo();
        assert!(r.contains("(debugger)") && r.contains("TODOS os sites") && r.contains("- e mais ") && !r.contains("\nVersão: 9"), "{r}");
    }

    #[test]
    fn id_calculado_como_o_chromium() {
        // Mesmo cálculo do app atual, conferido no Node: sha256("abc") em hexadecimal, 0-f vira a-p.
        assert_eq!(id_da_chave(b"abc"), "lkhibglpipabmpokebebeanofnkocccd");
        assert!(crate::navegacao::id_valido(ID_ROTOM));
    }

    #[cfg(unix)]
    #[test]
    fn atalhos_e_hard_links_sao_recusados() {
        let p = Pasta::nova();
        let (origem, destino) = (p.0.join("baixada"), p.0.join("app/extensoes/rotom-sniper"));
        extensao(&origem, &manifesto("Rotom Sniper", "1.0", ""));
        std::os::unix::fs::symlink("/etc/hostname", origem.join("a.txt")).unwrap();
        assert!(preparar(&origem, &destino, Qual::Rotom).is_err());
        fs::remove_file(origem.join("a.txt")).unwrap();
        fs::hard_link(origem.join("c.js"), origem.join("d.js")).unwrap();
        assert!(preparar(&origem, &destino, Qual::Rotom).is_err());
        fs::remove_file(origem.join("d.js")).unwrap();
        std::os::unix::fs::symlink(&origem, p.0.join("atalho")).unwrap();
        assert!(preparar(&p.0.join("atalho"), &destino, Qual::Rotom).is_err());
        assert!(preparar(&origem, &destino, Qual::Rotom).is_ok());
    }

    #[test]
    fn painel_preferido_e_o_cockpit() {
        let p = Pasta::nova();
        extensao(&p.0, &manifesto("Rotom Sniper", "1.0", r#","action":{"default_popup":"popup.html"}"#));
        let m = ler(&p.0).unwrap();
        assert_eq!(pagina_do_painel(&p.0, &m).as_deref(), Some("popup.html"));
        fs::write(p.0.join("cockpit.html"), "x").unwrap();
        assert_eq!(pagina_do_painel(&p.0, &m).as_deref(), Some("cockpit.html"));
    }
}
