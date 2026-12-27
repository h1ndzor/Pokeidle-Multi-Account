//! Porta de `src/extension-check.js`: consistência de extensões descompactadas. Não prova autoria.
//! O disco entra por [`Disco`]; nenhum erro daqui traz caminho ou conteúdo de arquivo.
use crate::caminho::Estilo;
use registro::js::{comprimento, trim, Js};
use remoto::cripto::CriptoReal;
use remoto::mobile_auth::Cripto;

const MIB: u64 = 1024 * 1024;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Tipo {
    Arquivo,
    Pasta,
    /// Link simbólico, junção ou outro ponto de nova análise do Windows.
    Link,
    Outro,
}

/// O que o `lstat` diz. `links` é a contagem de nomes do arquivo (`nlink`); quem não souber lê-la
/// deve devolver erro, não 1.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Estado {
    pub tipo: Tipo,
    pub links: u64,
    pub tamanho: u64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FalhaDisco {
    NaoExiste,
    Outra,
}

/// Leitura do disco, sem nunca seguir links em `estado`.
pub trait Disco {
    fn estado(&mut self, caminho: &str) -> Result<Estado, FalhaDisco>;
    /// Nomes dentro da pasta, na ordem do sistema.
    fn listar(&mut self, pasta: &str) -> Result<Vec<String>, FalhaDisco>;
    /// Conteúdo do arquivo; pode parar depois de `maximo` + 1 bytes.
    fn ler(&mut self, arquivo: &str, maximo: u64) -> Result<Vec<u8>, FalhaDisco>;
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Erro {
    Invalida,
    Disco(FalhaDisco),
}

impl From<FalhaDisco> for Erro {
    fn from(f: FalhaDisco) -> Erro {
        Erro::Disco(f)
    }
}

impl std::fmt::Display for Erro {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        f.write_str(match self {
            Erro::Invalida => "Extensão inválida: confira a origem, o manifesto, os caminhos e os limites de tamanho.",
            Erro::Disco(_) => "Não foi possível ler ou gravar os arquivos da extensão.",
        })
    }
}

fn check(ok: bool) -> Result<(), Erro> {
    if ok { Ok(()) } else { Err(Erro::Invalida) }
}

/// `^[a-p]{32}$`.
pub fn valid_id(id: &str) -> bool {
    id.len() == 32 && id.bytes().all(|b| (b'a'..=b'p').contains(&b))
}

/// Caminho relativo sem saída: nada de `\`, `:`, `%`, controles, partes vazias, `..` nem nome
/// terminado em ponto ou espaço (que o Windows ignora).
pub fn local(arquivo: &str) -> bool {
    !arquivo.is_empty()
        && !arquivo.contains(|c| matches!(c, '\\' | ':' | '%' | '\u{0}'..='\u{1f}'))
        && !arquivo.split('/').any(|p| p.is_empty() || p.ends_with(['.', ' ']))
}

fn texto_local(v: &Js) -> bool {
    v.as_str().is_some_and(local)
}

/// Cada pasta do caminho, desde a raiz, é pasta de verdade (nenhum link no meio).
pub fn directory(dir: &str, estilo: Estilo, disco: &mut dyn Disco) -> Result<(), Erro> {
    check(!dir.split(['\\', '/']).any(|p| p == ".."))?;
    let (raiz, nomes) = estilo.partes(dir).ok_or(Erro::Invalida)?;
    let mut atual = raiz;
    check(disco.estado(&atual)?.tipo == Tipo::Pasta)?;
    for nome in nomes {
        atual = estilo.juntar(&atual, &[nome]).ok_or(Erro::Invalida)?;
        check(disco.estado(&atual)?.tipo == Tipo::Pasta)?;
    }
    Ok(())
}

fn arquivo(caminho: &str, disco: &mut dyn Disco, limite: u64) -> Result<u64, Erro> {
    let e = disco.estado(caminho)?;
    check(e.tipo == Tipo::Arquivo && e.links == 1 && e.tamanho <= limite)?;
    Ok(e.tamanho)
}

/// Árvore inteira: até 16 níveis, 4096 itens, 32 MiB por arquivo, 128 MiB no total, sem links.
pub fn inspect_tree(dir: &str, estilo: Estilo, disco: &mut dyn Disco) -> Result<(), Erro> {
    directory(dir, estilo, disco)?;
    let (mut total, mut itens) = (0, 0);
    let dir = estilo.resolver(dir).ok_or(Erro::Invalida)?;
    andar(&dir, 0, estilo, disco, &mut total, &mut itens)
}

fn andar(pasta: &str, nivel: u32, estilo: Estilo, disco: &mut dyn Disco, total: &mut u64, itens: &mut u32) -> Result<(), Erro> {
    check(nivel <= 16)?;
    for nome in disco.listar(pasta)? {
        *itens += 1;
        check(*itens <= 4096 && local(&nome) && !nome.contains('/'))?;
        let caminho = estilo.juntar(pasta, &[&nome]).ok_or(Erro::Invalida)?;
        if disco.estado(&caminho)?.tipo == Tipo::Pasta {
            andar(&caminho, nivel + 1, estilo, disco, total, itens)?;
        } else {
            *total += arquivo(&caminho, disco, 32 * MIB)?;
            check(*total <= 128 * MIB)?;
        }
    }
    Ok(())
}

fn lista(v: Option<&Js>, valido: fn(&Js) -> bool) -> Result<&[Js], Erro> {
    v.and_then(Js::as_arr).filter(|a| a.iter().all(valido)).ok_or(Erro::Invalida)
}

fn texto_cheio(v: &Js) -> bool {
    v.as_str().is_some_and(|s| !s.is_empty())
}

/// `^(?:0|[1-9]\d{0,4})(?:\.(?:0|[1-9]\d{0,4})){0,3}$`, partes até 65535 e não toda zero.
fn versao(v: &str) -> bool {
    let partes: Vec<&str> = v.split('.').collect();
    partes.len() <= 4
        && partes.iter().all(|p| {
            (1..=5).contains(&p.len())
                && p.bytes().all(|b| b.is_ascii_digit())
                && (*p == "0" || !p.starts_with('0'))
                && p.parse::<u32>().is_ok_and(|n| n <= 65535)
        })
        && v.bytes().any(|b| (b'1'..=b'9').contains(&b))
}

/// Contrato estrito do manifesto: o que só o `JSON.parse` do JS lê é recusado,
/// nunca lido diferente. O [`Js::parse`] hoje lê como o `JSON.parse`: número fora
/// da faixa chega como ±Infinity e não há limite de profundidade (surrogate solto
/// o próprio leitor já recusa). O corte do leitor estrito antigo volta aqui, por
/// cima da árvore lida: número não finito e contêiner do 128º em diante recusam
/// (borda do serde_json 1.0.157, que o aprovado usava; só contêiner conta nível,
/// folha nenhuma é recusada por fundura). Em `read` o texto integral já passou
/// pelo `serde_json`, que enxerga também o valor inválido sob chave repetida
/// antes de o `Js::parse` guardar só o último; isto defende a árvore entregue.
fn estrito(v: &Js, nivel: usize) -> Result<(), Erro> {
    match v {
        Js::Num(n) if !n.is_finite() => Err(Erro::Invalida),
        Js::Arr(itens) => {
            if nivel > 127 {
                return Err(Erro::Invalida);
            }
            itens.iter().try_for_each(|i| estrito(i, nivel + 1))
        }
        Js::Obj(campos) => {
            if nivel > 127 {
                return Err(Erro::Invalida);
            }
            campos.iter().try_for_each(|(_, val)| estrito(val, nivel + 1))
        }
        _ => Ok(()),
    }
}

/// `read(dir, fs)`: o `manifest.json` conferido.
pub fn read(dir: &str, estilo: Estilo, disco: &mut dyn Disco) -> Result<Js, Erro> {
    directory(dir, estilo, disco)?;
    let caminho = estilo.juntar(dir, &["manifest.json"]).ok_or(Erro::Invalida)?;
    arquivo(&caminho, disco, MIB)?;
    let bytes = disco.ler(&caminho, MIB)?;
    check(bytes.len() as u64 <= MIB)?;
    let texto = String::from_utf8_lossy(&bytes);
    let texto = texto.strip_prefix('\u{feff}').unwrap_or(&texto);
    // A versão aprovada lia o manifesto com o `serde_json`, que confere o texto
    // inteiro: valor inválido sob chave repetida recusa antes de a chave ser
    // substituída. O `Js::parse` novo guarda só o último valor da chave repetida,
    // então a validação estrita do texto integral vem primeiro.
    serde_json::from_str::<serde_json::Value>(texto).map_err(|_| Erro::Invalida)?;
    let m = Js::parse(texto).map_err(|_| Erro::Invalida)?;
    estrito(&m, 1)?;
    conferir_manifesto(&m)?;
    Ok(m)
}

fn conferir_manifesto(m: &Js) -> Result<(), Erro> {
    let v2 = m.get("manifest_version") == Some(&Js::Num(2.0));
    check(v2 || m.get("manifest_version") == Some(&Js::Num(3.0)))?;
    let nome = m.get("name").and_then(Js::as_str).unwrap_or("");
    check(!trim(nome).is_empty() && comprimento(nome) <= 75)?;
    check(m.get("version").and_then(Js::as_str).is_some_and(versao))?;
    check(m.get("short_name").is_none_or(|v| v.as_str().is_some()))?;
    for chave in ["action", "browser_action", "page_action", "options_ui", "background", "side_panel", "sandbox", "chrome_url_overrides"] {
        check(m.get(chave).is_none_or(Js::is_obj))?;
    }
    for chave in ["permissions", "optional_permissions", "host_permissions", "optional_host_permissions"] {
        if let Some(v) = m.get(chave) {
            lista(Some(v), texto_cheio)?;
        }
    }
    let de = |a: &str, b: &str| m.get(a).and_then(|v| v.get(b));
    for v in [m.get("icons"), de("action", "default_icon"), de("browser_action", "default_icon"), de("page_action", "default_icon")].into_iter().flatten() {
        check(match v {
            Js::Str(s) => local(s),
            Js::Obj(o) => o.iter().all(|(_, v)| texto_local(v)),
            _ => false,
        })?;
    }
    let paginas = [
        de("action", "default_popup"),
        de("browser_action", "default_popup"),
        de("page_action", "default_popup"),
        m.get("options_page"),
        de("options_ui", "page"),
        de("background", "service_worker"),
        de("background", "page"),
        de("side_panel", "default_path"),
        m.get("devtools_page"),
    ];
    let trocadas = m.get("chrome_url_overrides").map_or(&[][..], Js::entradas).iter().map(|(_, v)| v);
    check(paginas.into_iter().flatten().chain(trocadas).all(texto_local))?;
    for v in [de("background", "scripts"), de("sandbox", "pages")].into_iter().flatten() {
        lista(Some(v), texto_local)?;
    }
    if let Some(scripts) = m.get("content_scripts") {
        for s in lista(Some(scripts), |_| true)? {
            let alvos = lista(s.get("matches"), texto_cheio)?;
            let (js, css) = (s.get("js"), s.get("css"));
            let mut algum = false;
            for v in [js, css].into_iter().flatten() {
                algum |= !lista(Some(v), texto_local)?.is_empty();
            }
            check(!alvos.is_empty() && algum)?;
        }
    }
    if let Some(recursos) = m.get("web_accessible_resources") {
        for r in lista(Some(recursos), |_| true)? {
            if v2 {
                check(texto_local(r))?;
            } else {
                lista(r.get("resources"), texto_local)?;
            }
        }
    }
    Ok(())
}

/// `Buffer.from(texto, 'base64')` para texto já conferido (`[A-Za-z0-9+/]+=*`).
fn base64(texto: &str) -> Vec<u8> {
    let (mut bits, mut n, mut saida) = (0u32, 0, Vec::new());
    for b in texto.bytes().take_while(|b| *b != b'=') {
        let v = match b {
            b'A'..=b'Z' => b - b'A',
            b'a'..=b'z' => b - b'a' + 26,
            b'0'..=b'9' => b - b'0' + 52,
            b'+' => 62,
            _ => 63,
        };
        bits = (bits << 6 | u32::from(v)) & 0xffff;
        n += 6;
        if n >= 8 {
            n -= 8;
            saida.push((bits >> n) as u8);
        }
    }
    saida
}

/// Um elemento DER com comprimento mínimo: `(conteúdo, resto)`.
fn der(dados: &[u8], etiqueta: u8) -> Option<(&[u8], &[u8])> {
    let (&t, resto) = dados.split_first()?;
    let (&l, mut resto) = resto.split_first()?;
    let mut tamanho = usize::from(l);
    if l >= 0x80 {
        let n = usize::from(l & 0x7f);
        if !(1..=2).contains(&n) || resto.len() < n || resto[0] == 0 {
            return None;
        }
        tamanho = resto[..n].iter().fold(0, |a, b| a << 8 | usize::from(*b));
        resto = &resto[n..];
        if tamanho < 0x80 {
            return None;
        }
    }
    (t == etiqueta && resto.len() >= tamanho).then(|| resto.split_at(tamanho))
}

/// Inteiro positivo na forma mínima, sem o zero do sinal.
fn inteiro_der(dados: &[u8]) -> Option<(&[u8], &[u8])> {
    let (v, resto) = der(dados, 0x02)?;
    let v = match v {
        [0, alto, ..] if *alto >= 0x80 => &v[1..],
        [alto, ..] if (1..0x80).contains(alto) => v,
        _ => return None,
    };
    Some((v, resto))
}

/// Chave pública RSA em SPKI DER, só na forma que o Chromium gera: módulo ímpar de 512 a 16384
/// bits, expoente ímpar de até 32 bits, nada sobrando. Só leitura de formato: nenhuma conta com a chave.
fn rsa(chave: &[u8]) -> Option<()> {
    const RSA: [u8; 15] = [0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00];
    let (corpo, fim) = der(chave, 0x30)?;
    let (bits, fim2) = der(corpo.strip_prefix(&RSA)?, 0x03)?;
    let (numeros, fim3) = der(bits.strip_prefix(&[0])?, 0x30)?;
    let (n, resto) = inteiro_der(numeros)?;
    let (e, fim4) = inteiro_der(resto)?;
    let impar = |v: &[u8]| v.last().is_some_and(|b| b & 1 == 1);
    let ok = [fim, fim2, fim3, fim4].iter().all(|f| f.is_empty()) && (64..=2048).contains(&n.len()) && impar(n) && e.len() <= 4 && impar(e) && e != [1];
    ok.then_some(())
}

/// `identity(manifest, expected, browserId)`. O ID do Chromium são os primeiros 128 bits do SHA-256
/// da chave PÚBLICA do manifesto. Um invasor pode copiá-la junto com o nome.
pub fn identity(manifesto: &Js, esperado: Option<&str>, do_navegador: Option<&str>) -> Result<(), Erro> {
    let esperado = esperado.filter(|e| !e.is_empty());
    if let Some(b) = do_navegador {
        check(valid_id(b) && esperado.is_none_or(|e| e == b))?;
    }
    let id = esperado.or(do_navegador);
    let proprio = manifesto.get("id");
    if let Some(p) = proprio {
        check(p.as_str().is_some_and(|p| valid_id(p) && id.is_none_or(|id| id == p)))?;
    }
    if let Some(chave) = manifesto.get("key") {
        let chave = chave.as_str().ok_or(Erro::Invalida)?;
        let corpo = chave.trim_end_matches('=');
        check(chave.len() <= 8192 && !corpo.is_empty() && corpo.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'+' || b == b'/'))?;
        let der = base64(chave);
        let mut cripto = CriptoReal;
        check(rsa(&der).is_some() || cripto.chave_p256(&der).is_some())?;
        let derivado: String = cripto.sha256(&der)[..16].iter().flat_map(|b| [b >> 4, b & 15]).map(|d| (b'a' + d) as char).collect();
        check(id.is_none_or(|id| id == derivado))?;
        check(proprio.and_then(Js::as_str).is_none_or(|p| p == derivado))?;
    }
    Ok(())
}
