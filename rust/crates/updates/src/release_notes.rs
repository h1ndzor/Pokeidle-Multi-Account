//! Porta de `src/release-notes.js`: novidades da versão em texto puro e a decisão de mostrar.
//! As marcações do Markdown saem (`texto_puro`), cada linha tem `MAX_LINE` caracteres e cada
//! seção `MAX_LINES` linhas. Regras de contagem e corte seguem o JavaScript (unidades UTF-16).
use crate::js::{self, Js};

pub const MAX_LINES: usize = 80; // Linhas de cada seção.
pub const MAX_LINE: usize = 600; // Caracteres de cada linha.

/// Uma linha de novidade: item de lista (`bullet`) ou texto.
#[derive(Clone, Debug, PartialEq)]
pub struct Linha {
    pub bullet: bool,
    pub text: String,
}

/// O espaço do JavaScript (`\\s` e `trim`): difere do `char::is_whitespace`
/// (inclui U+00A0 e U+FEFF; exclui U+0085).
fn e_espaco(c: char) -> bool {
    matches!(c, '\t' | '\n' | '\u{b}' | '\u{c}' | '\r' | ' ' | '\u{a0}' | '\u{1680}'
        | '\u{2000}'..='\u{200a}' | '\u{2028}' | '\u{2029}' | '\u{202f}' | '\u{205f}'
        | '\u{3000}' | '\u{feff}')
}

fn trim_fim(texto: &str) -> &str {
    texto.trim_end_matches(e_espaco)
}

/// `\\w` do JavaScript sem bandeira unicode: só ASCII.
fn e_palavra(c: char) -> bool {
    c.is_ascii_alphanumeric() || c == '_'
}

/// `isVersion`: o mesmo formato de versão da tela Sobre (settings-tools.js),
/// com no máximo 48 caracteres.
pub fn e_versao(value: &Js) -> bool {
    let Js::Str(s) = value else { return false };
    js::comprimento(s) <= 48 && versao_valida(s)
}

/// `^\\d+(?:\\.\\d+){2,3}(?:[-+][a-zA-Z0-9.-]+)?$`. O `{2,3}` e o sufixo são greedy e
/// só o fim exato fecha: consumir até parar e exigir o fim é equivalente (ver README).
fn versao_valida(s: &str) -> bool {
    let b = s.as_bytes();
    let mut i = 0;
    let numero = |i: &mut usize| -> bool {
        let inicio = *i;
        while *i < b.len() && b[*i].is_ascii_digit() {
            *i += 1;
        }
        *i > inicio
    };
    if !numero(&mut i) {
        return false;
    }
    let mut grupos = 0;
    while grupos < 3 && i + 1 < b.len() && b[i] == b'.' {
        let mut j = i + 1;
        if !numero(&mut j) {
            break;
        }
        i = j;
        grupos += 1;
    }
    if grupos < 2 {
        return false;
    }
    if i < b.len() && (b[i] == b'-' || b[i] == b'+') {
        i += 1;
        let inicio = i;
        while i < b.len() && (b[i].is_ascii_alphanumeric() || b[i] == b'.' || b[i] == b'-') {
            i += 1;
        }
        if i == inicio {
            return false;
        }
    }
    i == b.len()
}

/// `clip`: cada linha tem no máximo MAX_LINE caracteres (unidades UTF-16); o corte
/// tira o espaço do fim e fecha com reticências.
fn cortar(texto: &str) -> String {
    if js::comprimento(texto) > MAX_LINE {
        format!("{}\u{2026}", trim_fim(&js::cortar(texto, MAX_LINE - 1)))
    } else {
        texto.to_string()
    }
}

/// Link e imagem ficam só com o texto: `!?\\[([^\\]]*)\\]([^()\\s]*)` -> texto capturado.
fn substituir_links(texto: &[char]) -> String {
    let mut saida = String::new();
    let mut i = 0;
    while i < texto.len() {
        let mut j = i;
        let mut achou = false;
        if texto.get(j) == Some(&'!') {
            j += 1;
        }
        if texto.get(j) == Some(&'[') {
            j += 1;
            let inicio = j;
            while j < texto.len() && texto[j] != ']' {
                j += 1;
            }
            if j < texto.len() {
                let captura: String = texto[inicio..j].iter().collect();
                j += 1; // ']'
                if texto.get(j) == Some(&'(') {
                    j += 1;
                    while j < texto.len() && texto[j] != '(' && texto[j] != ')' && !e_espaco(texto[j]) {
                        j += 1;
                    }
                    if texto.get(j) == Some(&')') {
                        saida.push_str(&captura);
                        i = j + 1;
                        achou = true;
                    }
                }
            }
        }
        if !achou {
            saida.push(texto[i]);
            i += 1;
        }
    }
    saida
}

/// ``\\*\\*(?=\\S)[^*]+\\*\\*`` -> conteúdo. O trecho sem `*` para na primeira estrela:
/// só fecha com `**` logo depois dela (o recuo do greedy não abre alternativa).
fn substituir_negrito(texto: &[char]) -> String {
    let mut saida = String::new();
    let mut i = 0;
    while i < texto.len() {
        if texto.get(i) == Some(&'*') && texto.get(i + 1) == Some(&'*') && i + 2 < texto.len() && !e_espaco(texto[i + 2]) {
            let mut j = i + 2;
            while j < texto.len() && texto[j] != '*' {
                j += 1;
            }
            if texto.get(j + 1) == Some(&'*') {
                saida.extend(&texto[i + 2..j]);
                i = j + 2;
                continue;
            }
        }
        saida.push(texto[i]);
        i += 1;
    }
    saida
}

/// `(ok|[^m\\w])m(?=\\S)[^m]+m(?![m\\w])` com `ok` consumido e `m` o marcador:
/// itálico do JS, que consome o caractere de antes (ou a posição inicial) e exige
/// que o que vem depois do fecho não seja marcador nem palavra.
fn substituir_italico(texto: &[char], marcador: char) -> String {
    let nao_marca = |c: char| c != marcador && !e_palavra(c);
    let mut saida = String::new();
    let mut p = 0;
    while p < texto.len() {
        let (antes, estrela) = if p == 0 {
            (0usize, 0usize)
        } else if nao_marca(texto[p]) {
            (1usize, 1usize)
        } else {
            saida.push(texto[p]);
            p += 1;
            continue;
        };
        if texto.get(p + estrela) == Some(&marcador)
            && p + estrela + 1 < texto.len()
            && !e_espaco(texto[p + estrela + 1])
        {
            let mut k = p + estrela + 1;
            while k < texto.len() && texto[k] != marcador {
                k += 1;
            }
            let fecho_ok = k < texto.len() && (k + 1 == texto.len() || nao_marca(texto[k + 1]));
            if k > p + estrela + 1 && fecho_ok {
                if antes == 1 {
                    saida.push(texto[p]);
                }
                saida.extend(&texto[p + estrela + 1..k]);
                p = k + 1;
                continue;
            }
        }
        // Sem casamento: o caractere consumido (o de antes, ou o da posição 0) fica,
        // e o motor da regex anda uma posição.
        saida.push(texto[p]);
        p += 1;
    }
    saida
}

/// `` \\x60[^\\x60]+\\x60 `` -> conteúdo.
fn substituir_codigo(texto: &[char]) -> String {
    let mut saida = String::new();
    let mut i = 0;
    while i < texto.len() {
        if texto[i] == '\u{60}' {
            let mut k = i + 1;
            while k < texto.len() && texto[k] != '\u{60}' {
                k += 1;
            }
            if k < texto.len() && k > i + 1 {
                saida.extend(&texto[i + 1..k]);
                i = k + 1;
                continue;
            }
        }
        saida.push(texto[i]);
        i += 1;
    }
    saida
}

/// `\\s+` vira um espaço; o `trim` final tira o espaço das pontas.
fn colapsar_espacos(texto: &[char]) -> String {
    let mut bruto = String::new();
    let mut em_espaco = false;
    for &c in texto {
        if e_espaco(c) {
            em_espaco = true;
        } else {
            if em_espaco {
                bruto.push(' ');
                em_espaco = false;
            }
            bruto.push(c);
        }
    }
    if em_espaco {
        bruto.push(' ');
    }
    bruto.trim_matches(e_espaco).to_string()
}

/// `plain`: texto de uma linha sem as marcações do Markdown.
pub fn texto_puro(texto: &str) -> String {
    let chars: Vec<char> = substituir_links(&texto.chars().collect::<Vec<char>>())
        .chars()
        .collect();
    let chars: Vec<char> = substituir_negrito(&chars).chars().collect();
    let chars: Vec<char> = substituir_italico(&chars, '*').chars().collect();
    let chars: Vec<char> = substituir_italico(&chars, '_').chars().collect();
    let chars: Vec<char> = substituir_codigo(&chars).chars().collect();
    colapsar_espacos(&chars)
}

/// Citação (`>`) vira texto comum: `^\\s*(?:>\\s?)+` sai da linha.
fn tirar_citacao(bruto: &str) -> String {
    let chars: Vec<char> = bruto.chars().collect();
    let mut i = 0;
    while i < chars.len() && e_espaco(chars[i]) {
        i += 1;
    }
    loop {
        if chars.get(i) != Some(&'>') {
            break;
        }
        i += 1;
        if let Some(&c) = chars.get(i) {
            if e_espaco(c) {
                i += 1;
            }
        }
    }
    chars[i..].iter().collect()
}

/// `\\r?\\n`: quebra em \n e \r\\n; \r solto fica na linha.
fn dividir_linhas(texto: &str) -> Vec<String> {
    let mut linhas: Vec<String> = texto.split('\n').map(String::from).collect();
    for linha in &mut linhas {
        if linha.ends_with('\r') {
            linha.pop();
        }
    }
    linhas
}

/// `^(#{1,6})(?:\\s+(.*))?$`: de 1 a 6 "#"; com título só se vier espaço depois
/// (##1.0.0 sem espaço não é título). O título já sai sem os espaços do começo.
fn cabecalho(linha: &str) -> Option<(usize, Option<&str>)> {
    let nivel = linha.chars().take_while(|&c| c == '#').count();
    if nivel == 0 || nivel > 6 {
        return None;
    }
    let resto = &linha[nivel..];
    if resto.is_empty() {
        return Some((nivel, None));
    }
    let Some(prim) = resto.chars().next() else { return None };
    if !e_espaco(prim) {
        return None;
    }
    let titulo = resto.trim_start_matches(e_espaco);
    // O . do original no cabeçalho não casa com terminador de linha: título com um
    // deles não chega ao $, e a linha deixa de ser título.
    if titulo.chars().any(|c| c == '\r' || c == '\u{2028}' || c == '\u{2029}') {
        return None;
    }
    Some((nivel, Some(titulo)))
}

/// `split(/\\s+/)[0]` do título (ele não começa com espaço).
fn primeira_palavra(titulo: &str) -> &str {
    let fim = titulo.find(e_espaco).unwrap_or(titulo.len());
    &titulo[..fim]
}

/// `^([-*_])\\1{2,}$`: três ou mais do mesmo caractere.
fn separador(linha: &str) -> bool {
    let mut chars = linha.chars();
    let Some(prim) = chars.next() else { return false };
    if prim != '-' && prim != '*' && prim != '_' {
        return false;
    }
    let mut total = 1;
    for c in chars {
        if c != prim {
            return false;
        }
        total += 1;
    }
    total >= 3
}

/// `^[-*+]\\s+(\\S.*)$` ou `^\\d+[.)]\\s+(\\S.*)$`: marcador, espaço e conteúdo.
fn item_lista(linha: &str) -> Option<String> {
    let chars: Vec<char> = linha.chars().collect();
    let marcador = matches!(chars.first(), Some('-' | '*' | '+'));
    let mut i = if marcador { 1 } else { 0 };
    if !marcador {
        let inicio = i;
        while i < chars.len() && chars[i].is_ascii_digit() {
            i += 1;
        }
        if i == inicio || !matches!(chars.get(i), Some('.' | ')')) {
            return None;
        }
        i += 1;
    }
    let inicio_espacos = i;
    while i < chars.len() && e_espaco(chars[i]) {
        i += 1;
    }
    if i == inicio_espacos || i >= chars.len() {
        return None;
    }
    Some(chars[i..].iter().collect())
}

/// `parseNotes`: para cada versão do arquivo (na ordem de entrada; repetida junta), as
/// linhas da seção em texto puro. Seções sem linha nenhuma saem do resultado.
pub fn analisar(texto: &Js) -> Vec<(String, Vec<Linha>)> {
    let mut notas: Vec<(String, Vec<Linha>)> = Vec::new();
    let Js::Str(s) = texto else { return notas };
    let texto = s.strip_prefix('\u{feff}').unwrap_or(s);
    let mut secao: Option<usize> = None;
    let mut aberta: Option<(usize, usize)> = None;
    for bruto in dividir_linhas(texto) {
        let linha_dona = tirar_citacao(&bruto);
        let linha = js::trim(&linha_dona);
        if let Some((nivel, titulo)) = cabecalho(&linha) {
            if nivel == 2 {
                let proxima = primeira_palavra(titulo.unwrap_or(""));
                if e_versao(&Js::Str(proxima.to_string())) {
                    secao = match notas.iter().position(|(k, _)| k == proxima) {
                        Some(i) => Some(i),
                        None => {
                            notas.push((proxima.to_string(), Vec::new()));
                            Some(notas.len() - 1)
                        }
                    };
                    aberta = None;
                } else {
                    secao = None;
                    aberta = None;
                }
            } else if nivel > 2 && secao.is_some() {
                aberta = adicionar(&mut notas, secao.unwrap(), false, &texto_puro(titulo.unwrap_or("")));
            } else {
                secao = None;
                aberta = None;
            }
            continue;
        }
        let Some(sec) = secao else { continue };
        if linha.is_empty() || separador(&linha) {
            aberta = None;
            continue;
        }
        if let Some(item) = item_lista(&linha) {
            aberta = adicionar(&mut notas, sec, true, &texto_puro(&item));
            continue;
        }
        let junto = texto_puro(&linha);
        if junto.is_empty() {
            aberta = None;
            continue;
        }
        let recuo = bruto.chars().next().is_some_and(e_espaco);
        match aberta {
            Some((s, l)) if recuo || !notas[s].1[l].bullet => {
                let texto_antigo = notas[s].1[l].text.clone();
                notas[s].1[l].text = cortar(&format!("{texto_antigo} {junto}"));
            }
            _ => aberta = adicionar(&mut notas, sec, false, &junto),
        }
    }
    notas.retain(|(_, linhas)| !linhas.is_empty());
    notas
}

fn adicionar(
    notas: &mut Vec<(String, Vec<Linha>)>,
    secao: usize,
    bullet: bool,
    valor: &str,
) -> Option<(usize, usize)> {
    if valor.is_empty() || notas[secao].1.len() >= MAX_LINES {
        return None;
    }
    notas[secao].1.push(Linha { bullet, text: cortar(valor) });
    Some((secao, notas[secao].1.len() - 1))
}

/// `notesFor`: as linhas de uma versão, ou lista vazia.
pub fn linhas_para(texto: &Js, versao: &Js) -> Vec<Linha> {
    let Js::Str(alvo) = versao else { return Vec::new() };
    if !e_versao(versao) {
        return Vec::new();
    }
    analisar(texto)
        .into_iter()
        .find(|(k, _)| k == alvo)
        .map(|(_, l)| l)
        .unwrap_or_default()
}

/// `seenVersionOf`: a versão já vista, como está nas preferências; qualquer outra coisa
/// vale como "ainda não viu nenhuma".
pub fn versao_vista_de(value: &Js) -> String {
    match value {
        Js::Str(s) if e_versao(value) => s.clone(),
        _ => String::new(),
    }
}

// `Send`: as Notas moram no núcleo, que atravessa threads no app. Públicos: o núcleo monta as caixas.
pub type Ler = dyn FnMut() -> Result<Js, String> + Send;
pub type Gravar = dyn FnMut(&Js) -> Result<(), String> + Send;

/// `createReleaseNotes`: decide ao abrir o app. A leitura do arquivo e a gravação da
/// preferência entram por parâmetro; `ler` devolve `Err` quando o original lança
/// (arquivo ausente ou ilegível), `gravar` quando o `persist` lança.
pub struct Notas {
    versao: Js,
    vista: Js,
    pendente: Option<(String, Vec<Linha>)>,
    gravar: Box<Gravar>,
}

impl Notas {
    pub fn criar(versao: Js, vista: Js, mut ler: Box<Ler>, gravar: Box<Gravar>) -> Notas {
        // O original chama read() antes de olhar a versão: arquivo ausente vale "sem novidades".
        let linhas = match ler() {
            Ok(texto) => linhas_para(&texto, &versao),
            Err(_) => Vec::new(),
        };
        let pendente = if e_versao(&versao)
            && e_versao(&vista)
            && vista != versao
            && !linhas.is_empty()
        {
            versao.as_str().map(|v| (v.to_string(), linhas.clone()))
        } else {
            None
        };
        Notas { versao, vista, pendente, gravar }
    }

    /// `view`: as novidades pendentes (ou nenhuma), sempre como cópia.
    pub fn ver(&self) -> Option<(String, Vec<Linha>)> {
        self.pendente.clone()
    }

    /// `start`: primeira execução, ou versão sem novidades no arquivo: grava a versão
    /// atual. Falha de gravação fica para a próxima abertura.
    pub fn iniciar(&mut self) {
        if self.pendente.is_some() || self.vista == self.versao || !e_versao(&self.versao) {
            return;
        }
        if (self.gravar)(&self.versao.clone()).is_ok() {
            self.vista = self.versao.clone();
        }
    }

    /// `dismiss`: a pessoa dispensou; grava a versão atual (a falha volta para a tela,
    /// como no original) e as novidades saem do estado.
    pub fn dispensar(&mut self) -> Result<Option<(String, Vec<Linha>)>, String> {
        if self.pendente.is_some() {
            (self.gravar)(&self.versao.clone())?;
            self.vista = self.versao.clone();
            self.pendente = None;
        }
        Ok(self.ver())
    }
}
