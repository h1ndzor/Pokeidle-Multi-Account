//! Porta de `src/problem-report.js`: relatório de problema em português, sem dados pessoais.
//!
//! De cada conta entram só o número e o estado. Toda linha passa pelo filtro do registro
//! (`registro::app_log::sanitize_ate`) por último. Dado faltando ou de outro tipo aparece como
//! "desconhecido". Onde o original deixaria passar parte do nome da pasta ou do nick, este apaga
//! a mais (ver README).
use crate::letras::{dobra, palavra};
use registro::app_log::{local_stamp, sanitize_ate};
use registro::js::{comprimento, espaco, numero, texto, trim, Js, MAX_SEGURO};
use serde_json::json;

/// Últimos eventos do registro que vão no relatório.
pub const MAX_EVENTS: usize = 50;
const LIMITE_LINHA: usize = 2200;
const DESCONHECIDO: &str = "desconhecido";
const PERFIL: &str = "%USERPROFILE%";
/// Como o registro grava a pasta de um usuário do Windows.
const USUARIO: &str = "<usuario>";
/// O que o registro põe no fim de uma linha que passou do limite.
const CORTE: char = '…';
const TITULO: &str = "Relatório de problema do PokeIdle Multi";
const SISTEMAS: [(&str, &str); 7] =
    [("win32", "Windows"), ("darwin", "macOS"), ("linux", "Linux"), ("freebsd", "FreeBSD"), ("openbsd", "OpenBSD"), ("aix", "AIX"), ("sunos", "SunOS")];
const ARQUITETURAS: [&str; 9] = ["arm64", "arm", "ia32", "loong64", "mips64", "ppc64", "riscv64", "s390x", "x64"];
const VISTAS: [(&str, &str); 3] = [("grid", "Grid"), ("colunas", "Colunas"), ("foco", "Foco")];
const PULSOS: [(&str, &str); 6] =
    [("off", "desativada"), ("ok", "caçando"), ("slow", "ritmo caindo"), ("problem", "problema"), ("busy", "ocupada"), ("waiting", "aguardando dados")];

fn buscar(tabela: &[(&str, &'static str)], chave: &str) -> Option<&'static str> {
    tabela.iter().find(|(k, _)| *k == chave).map(|(_, v)| *v)
}

fn campo<'a>(v: Option<&'a Js>, chave: &str) -> Option<&'a Js> {
    v.and_then(|v| v.get(chave))
}

fn aparado(v: Option<&Js>) -> &str {
    trim(v.and_then(Js::as_str).unwrap_or(""))
}

fn inteiro(v: Option<&Js>) -> Option<f64> {
    v.and_then(Js::as_num).filter(|n| n.fract() == 0.0 && *n > 0.0 && *n <= MAX_SEGURO)
}

/// `^\d+(?:\.\d+){2,3}(?:[-+][a-zA-Z0-9.-]+)?$`, até 48 caracteres.
fn versao(v: Option<&Js>) -> String {
    let t = aparado(v);
    let fim = t.find(['-', '+']).unwrap_or(t.len());
    let numeros: Vec<&str> = t[..fim].split('.').collect();
    let sufixo = t.get(fim + 1..);
    let ok = t.len() <= 48
        && (3..=4).contains(&numeros.len())
        && numeros.iter().all(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()))
        && sufixo.is_none_or(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-'));
    if ok { t.to_string() } else { DESCONHECIDO.into() }
}

// ---- limpeza das linhas do registro ----

fn barra(c: char) -> bool {
    c == '\\' || c == '/'
}

/// O que um nome de pasta pode ter: `[^\\/<>"|?*\u0000-\u001f]`.
fn de_nome(c: char) -> bool {
    !matches!(c, '\\' | '/' | '<' | '>' | '"' | '|' | '?' | '*' | '\u{0}'..='\u{1f}')
}

/// Uma pasta em pedaços, já com as maiúsculas dobradas. Pedaço vazio é o começo de `/x` ou `\\\\x`.
type Pasta = Vec<Vec<char>>;

/// `home` nas formas em que pode aparecer no registro: como é, como o filtro a deixa (sem caractere
/// invisível, espaços juntos) e as duas como em `file:///D:/Perfis/Ana%20Maria`. Vazio se não parece
/// uma pasta absoluta com nome.
fn perfil(home: Option<&Js>) -> Vec<Pasta> {
    let home = aparado(home);
    let limpa = achatado(home);
    let mut formas: Vec<Pasta> = Vec::new();
    for forma in [home.to_string(), limpa.clone(), em_endereco(home), em_endereco(&limpa)].iter().filter_map(|h| pasta(h)) {
        if !formas.contains(&forma) {
            formas.push(forma);
        }
    }
    formas
}

/// Um caminho como o `pathToFileURL` o escreve, com as barras do original (qualquer uma casa).
fn em_endereco(caminho: &str) -> String {
    let mut saida = String::new();
    for c in caminho.chars() {
        if c.is_ascii_graphic() && !matches!(c, '"' | '#' | '%' | '<' | '>' | '?' | '`' | '{' | '}' | '^') {
            saida.push(c);
        } else {
            c.encode_utf8(&mut [0; 4]).bytes().for_each(|b| saida.push_str(&format!("%{b:02X}")));
        }
    }
    saida
}

fn pasta(caminho: &str) -> Option<Pasta> {
    let t: Vec<char> = caminho.chars().collect();
    let inicio = match t.as_slice() {
        [a, ':', b, ..] if a.is_ascii_alphabetic() && barra(*b) => 3,
        ['\\', '\\', ..] => 2,
        ['/', ..] => 1,
        _ => return None,
    };
    // `D:\Perfis\Ana\` vale como `D:\Perfis\Ana`; `/home/` sozinho não é a pasta de ninguém.
    let fim = t.len() - t.iter().rev().take_while(|c| barra(**c)).count();
    if fim <= inicio || (fim < t.len() && inicio == 1 && !t[1..fim].iter().any(|c| barra(*c))) {
        return None;
    }
    let t = &t[..fim];
    let nomes: Vec<&[char]> = t[inicio..].split(|c| barra(*c)).collect();
    if nomes.iter().any(|n| n.is_empty() || !n.iter().all(|c| de_nome(*c))) {
        return None;
    }
    Some(t.split(|c| barra(*c)).map(|p| p.iter().map(|c| dobra(*c)).collect()).collect())
}

/// Fim das barras seguidas a partir de `i`: um texto em JSON traz cada `\` dobrada (ou mais).
fn barras(t: &[char], i: usize) -> usize {
    i + t[i.min(t.len())..].iter().take_while(|c| barra(**c)).count()
}

/// Fim da pasta que começa em `p`, com qualquer uma das barras, simples ou repetidas, em cada separador.
/// Só letra ou número colado diz que é OUTRA pasta ("ana2"). Com espaço não dá para saber ("ana ao abrir
/// x/y", "ana Junior\x"): na dúvida, apaga.
fn casa_pasta(t: &[char], p: usize, pedacos: &Pasta) -> Option<usize> {
    let mut i = p;
    for (n, pedaco) in pedacos.iter().enumerate() {
        if n > 0 {
            if !t.get(i).copied().is_some_and(barra) {
                return None;
            }
            i = if pedacos[n - 1].is_empty() { i + 1 } else { barras(t, i) };
        }
        let iguais = pedaco.iter().zip(&t[i..]).take_while(|(a, b)| **a == dobra(**b)).count();
        i += iguais;
        if iguais < pedaco.len() {
            // O limite do registro cortou no meio do último nome: "D:\Perfis\Zac…".
            let cortada = n + 1 == pedacos.len() && iguais > 0 && t.get(i) == Some(&CORTE);
            return cortada.then_some(i);
        }
    }
    (!t.get(i).copied().is_some_and(palavra)).then_some(i)
}

fn trocar(t: &[char], casar: impl Fn(&[char], usize) -> Option<(usize, String)>) -> Vec<char> {
    let mut saida = Vec::with_capacity(t.len());
    let mut p = 0;
    while p < t.len() {
        match casar(t, p) {
            Some((fim, novo)) if fim > p => {
                saida.extend(novo.chars());
                p = fim;
            }
            _ => {
                saida.push(t[p]);
                p += 1;
            }
        }
    }
    saida
}

fn literal(t: &[char], p: usize, texto: &str) -> Option<usize> {
    let mut i = p;
    for c in texto.chars() {
        if t.get(i)?.to_ascii_lowercase() != c {
            return None;
        }
        i += 1;
    }
    Some(i)
}

/// Aqui começa outro caminho: uma unidade (`D:\`, mesmo colada no texto) ou um endereço (`https://`)?
fn outro_caminho(t: &[char], i: usize) -> bool {
    let em = |i: usize| t.get(i).copied().unwrap_or(' ');
    let solto = !palavra(t[i - 1]);
    let esquema = || i + t[i..].iter().take_while(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '.' | '-')).count();
    let endereco = |fim: usize| em(fim) == ':' && em(fim + 1) == '/' && em(fim + 2) == '/';
    t[i].is_ascii_alphabetic() && ((solto && endereco(esquema())) || (em(i + 1) == ':' && barra(em(i + 2)) && (solto || !endereco(i + 1))))
}

/// Fim do nome de pasta que começa em `p`. O nome pode ter espaço, então "C:\Users\Ana e D:\x" só se
/// separa pelo caminho seguinte: ele fica de fora, senão sobraria sem o começo e ninguém o reconheceria.
fn fim_do_nome(t: &[char], p: usize) -> usize {
    let Some(fim) = (p..t.len()).find(|i| !de_nome(t[*i]) || (*i > p && outro_caminho(t, *i))) else { return t.len() };
    // O espaço antes do outro caminho é da frase.
    if de_nome(t[fim]) { fim - t[p..fim].iter().rev().take_while(|c| espaco(**c)).count() } else { fim }
}

/// `users[\\/]+<nome>` a partir de `p`: onde o nome começa e acaba.
fn nome_em_users(t: &[char], p: usize) -> Option<(usize, usize)> {
    let nome = barras(t, literal(t, p, "users").filter(|i| t.get(*i).copied().is_some_and(barra))?);
    let fim = fim_do_nome(t, nome);
    (fim > nome).then_some((nome, fim))
}

/// `[a-z]:[\\/]+users[\\/]+<nome>[\\/]?`: a pasta de qualquer usuário do Windows.
fn pasta_de_usuario(t: &[char], p: usize) -> Option<(usize, String)> {
    if !t[p].is_ascii_alphabetic() || t.get(p + 1) != Some(&':') || !barra(*t.get(p + 2)?) {
        return None;
    }
    let (_, fim) = nome_em_users(t, barras(t, p + 2))?;
    match t.get(fim) {
        Some(c) if barra(*c) => Some((fim + 1, format!("{PERFIL}{c}"))),
        _ => Some((fim, PERFIL.into())),
    }
}

/// As pastas pessoais que se reconhecem pelo caminho: a de qualquer usuário do Windows e a do perfil.
fn mascarar_pastas(linha: &str, perfil: &[Pasta]) -> String {
    let t: Vec<char> = linha.chars().collect();
    let t = trocar(&t, pasta_de_usuario);
    trocar(&t, |t, p| perfil.iter().find_map(|f| casa_pasta(t, p, f)).map(|fim| (fim, PERFIL.to_string()))).into_iter().collect()
}

/// O que sobra quando o caminho perdeu o começo (o registro grava "C:\Users\A e C:\Users\B\x" como
/// "<usuario>\Users\B\x") ou está noutra unidade: depois de uma barra, `Users\<nome>` e o último nome
/// da pasta do perfil. Só depois do filtro, que já tirou o caminho dos endereços da internet.
fn mascarar_restos(linha: &str, perfil: &[Pasta]) -> String {
    let t: Vec<char> = linha.chars().collect();
    let depois_de_barra = |t: &[char], p: usize| p > 0 && barra(t[p - 1]);
    let t = trocar(&t, |t, p| {
        let (nome, fim) = nome_em_users(t, p).filter(|_| depois_de_barra(t, p))?;
        Some((fim, t[p..nome].iter().collect::<String>() + USUARIO))
    });
    trocar(&t, |t, p| {
        // "file:///D:/Ana Maria/x" com espaço de verdade: o filtro corta no espaço e deixa "file:// Maria/x".
        let resto_de_endereco = p >= 8 && t[p - 8..p].iter().copied().eq("file:// ".chars());
        if !resto_de_endereco && !depois_de_barra(t, p) {
            return None;
        }
        let nomes = perfil.iter().filter_map(|f| f.last()).filter(|n| comprimento(&n.iter().collect::<String>()) >= 2);
        let fim = nomes.flat_map(|n| {
            let cortes = (0..n.len()).filter(|i| if resto_de_endereco { *i > 0 && n[i - 1] == ' ' } else { *i == 0 });
            cortes.map(|i| &n[i..])
        });
        fim.into_iter().find_map(|n| fim_do_texto(t, p, n, |c| c != '_' && palavra(c))).map(|fim| (fim, USUARIO.to_string()))
    })
    .into_iter()
    .collect()
}

/// Fim de `nome` (já dobrado) em `p`: inteiro, sem `colado` depois, ou cortado pelo limite do registro
/// ("Zac…", com pelo menos duas letras).
fn fim_do_texto(t: &[char], p: usize, nome: &[char], colado: impl Fn(char) -> bool) -> Option<usize> {
    let iguais = nome.iter().zip(&t[p..]).take_while(|(a, b)| **a == dobra(**b)).count();
    let depois = t.get(p + iguais).copied();
    let ok = if iguais == nome.len() { !depois.is_some_and(colado) } else { iguais >= 2 && depois == Some(CORTE) };
    ok.then_some(p + iguais)
}

/// `^conta\s*\d{1,2}$`: o nome padrão não diz nada de pessoal.
fn nome_padrao(p: &str) -> bool {
    let t: Vec<char> = p.chars().collect();
    let Some(i) = literal(&t, 0, "conta") else { return false };
    let resto: Vec<char> = t[i..].iter().copied().skip_while(|c| espaco(*c)).collect();
    (1..=2).contains(&resto.len()) && resto.iter().all(char::is_ascii_digit)
}

/// O texto como o filtro do registro o deixaria: sem caractere invisível, espaços juntos.
fn achatado(p: &str) -> String {
    let limpo: String = p
        .chars()
        .filter(|c| !matches!(c, '\u{ad}' | '\u{61c}' | '\u{180e}' | '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2060}'..='\u{206f}' | '\u{feff}'))
        .map(|c| if c.is_control() || matches!(c, '\u{2028}' | '\u{2029}') { ' ' } else { c })
        .collect();
    limpo.split(espaco).filter(|s| !s.is_empty()).collect::<Vec<_>>().join(" ")
}

/// Nomes escolhidos e nicks a apagar, do mais longo para o mais curto.
fn nomes_a_apagar(lista: Option<&Js>) -> Vec<Vec<char>> {
    let mut nomes: Vec<String> = Vec::new();
    for item in lista.and_then(Js::as_arr).unwrap_or(&[]).iter().filter_map(Js::as_str) {
        // Além do nome como foi escrito, a forma em que ele chega à linha já filtrada.
        for nome in [trim(item).to_string(), achatado(item)] {
            if comprimento(&nome) >= 2 && !nome_padrao(&nome) && !nomes.contains(&nome) {
                nomes.push(nome);
            }
        }
    }
    nomes.sort_by_key(|n| std::cmp::Reverse(comprimento(n)));
    nomes.iter().map(|n| n.chars().map(dobra).collect()).collect()
}

/// Só palavra inteira, sem diferenciar maiúsculas.
fn esconder(linha: &str, nomes: &[Vec<char>]) -> String {
    let t: Vec<char> = linha.chars().collect();
    trocar(&t, |t, p| {
        if p > 0 && palavra(t[p - 1]) {
            return None;
        }
        nomes.iter().find_map(|n| fim_do_texto(t, p, n, palavra)).map(|fim| (fim, "<conta>".to_string()))
    })
    .into_iter()
    .collect()
}

/// Uma linha do registro ou do diagnóstico, sem pasta pessoal, nome de conta ou nick.
fn linha_limpa(linha: &str, perfil: &[Pasta], nomes: &[Vec<char>]) -> String {
    let linha = mascarar_pastas(linha, perfil).replace(USUARIO, PERFIL);
    // De novo depois do filtro: um caractere invisível no meio da pasta a esconderia da primeira passada.
    let limpa = mascarar_restos(&mascarar_pastas(&sanitize_ate(&linha, LIMITE_LINHA), perfil), perfil);
    sanitize_ate(&esconder(&limpa, nomes), LIMITE_LINHA)
}

fn eventos(log: Option<&Js>, perfil: &[Pasta], nomes: &[Vec<char>]) -> Vec<String> {
    let linhas: Vec<&str> =
        log.and_then(Js::as_arr).unwrap_or(&[]).iter().filter_map(Js::as_str).filter(|l| !l.to_ascii_lowercase().contains("[bloqueio]")).collect();
    linhas[linhas.len().saturating_sub(MAX_EVENTS)..].iter().map(|l| linha_limpa(l, perfil, nomes)).filter(|l| !l.is_empty()).collect()
}

// ---- estado do app ----

/// "15,9 GB". `toFixed(1)`: o meio exato sobe (o `format!` do Rust iria para o par).
fn memoria(total: Option<&Js>) -> String {
    let Some(t) = total.and_then(Js::as_num).filter(|t| *t > 0.0 && *t <= 1_125_899_906_842_624.0) else { return DESCONHECIDO.into() };
    let gb = t / 1_073_741_824.0;
    let meio = (gb * 4.0).fract() == 0.0 && (gb * 4.0) % 2.0 == 1.0;
    let gb = if meio { ((gb * 10.0) + 0.5).floor() / 10.0 } else { gb };
    format!("{gb:.1}").replace('.', ",") + " GB"
}

fn sistema(os: Option<&Js>) -> String {
    let Some(nome) = buscar(&SISTEMAS, aparado(campo(os, "platform"))) else { return format!("Sistema operacional: {DESCONHECIDO}") };
    let versao = aparado(campo(os, "release"));
    let ok = (1..=40).contains(&versao.len()) && versao.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'));
    format!("Sistema operacional: {nome}{}", if ok { format!(" {versao}") } else { String::new() })
}

fn leitura(ms: Option<&Js>) -> String {
    let Some(ms) = ms.and_then(Js::as_num).filter(|n| n.is_finite()) else { return "nenhuma leitura até agora".into() };
    let segundos = (ms.max(0.0) / 1000.0).floor();
    let minutos = (segundos / 60.0).floor();
    if segundos < 60.0 {
        return format!("última leitura há {} s", numero(segundos));
    }
    if minutos < 60.0 {
        return format!("última leitura há {} min", numero(minutos));
    }
    let resto = minutos % 60.0;
    format!("última leitura há {} h{}", numero((minutos / 60.0).floor()), if resto > 0.0 { format!(" {resto:02} min") } else { String::new() })
}

/// Pulso como na barra: conta desligada; problema da página ou do jogo vence; depois o do jogo.
fn chave_do_pulso(ligada: bool, problema_da_pagina: bool, jogo: Option<&Js>) -> &'static str {
    if !ligada {
        return "off";
    }
    let jogo = jogo.filter(|g| **g != Js::Null);
    if problema_da_pagina || campo(jogo, "problem").is_some_and(Js::truthy) {
        return "problem";
    }
    let estado = jogo.map(|_| {
        json!({ "slow": campo(jogo, "slow") == Some(&Js::Bool(true)), "place": campo(jogo, "place").and_then(Js::as_str) })
    });
    regras::pulse::pulse_of(estado.as_ref())
}

/// `pulseLabel(account)`: a conta como o app a guarda (`on` e `pageProblem` por verdade, não `=== true`).
pub fn pulse_label(conta: &Js) -> &'static str {
    let verdade = |chave: &str| conta.get(chave).is_some_and(Js::truthy);
    rotulo(chave_do_pulso(verdade("on"), verdade("pageProblem"), conta.get("game")))
}

fn rotulo(chave: &str) -> &'static str {
    buscar(&PULSOS, chave).unwrap_or("aguardando dados")
}

fn linha_da_conta(conta: &Js, posicao: usize) -> String {
    let n = inteiro(conta.get("number")).unwrap_or(posicao as f64 + 1.0);
    let cabeca = format!("Conta {}: ", numero(n));
    let sim = |chave: &str| conta.get(chave) == Some(&Js::Bool(true));
    let pulso = chave_do_pulso(sim("on"), sim("pageProblem"), conta.get("game"));
    if pulso == "off" {
        return cabeca + rotulo(pulso);
    }
    let taxas = conta.get("rates").and_then(Js::as_arr).unwrap_or(&[]);
    let com = taxas.iter().take(2).any(|t| t.as_num().is_some_and(|n| n.is_finite() && n >= 0.0));
    let visivel = match conta.get("visible") {
        Some(Js::Bool(true)) => "visível",
        Some(Js::Bool(false)) => "oculta",
        _ => "visibilidade desconhecida",
    };
    format!("{cabeca}pulso {}; {}; {} métricas; {visivel}", rotulo(pulso), leitura(conta.get("readMs")), if com { "com" } else { "sem" })
}

fn desempenho(o: Option<&Js>) -> String {
    let estado = |chave: &str, sim: &'static str, nao: &'static str, nada: &'static str| match campo(o, chave) {
        Some(Js::Bool(true)) => sim,
        Some(Js::Bool(false)) => nao,
        _ => nada,
    };
    let vista = campo(o, "view").and_then(|v| buscar(&VISTAS, &texto(v))).unwrap_or(DESCONHECIDO);
    format!(
        "Desempenho: modo leve {}; economia {}; vista {vista}",
        estado("light", "ligado", "desligado", DESCONHECIDO),
        estado("economy", "ligada", "desligada", "desconhecida")
    )
}

fn janela(b: Option<&Js>) -> String {
    let tamanho = match (inteiro(campo(b, "width")), inteiro(campo(b, "height"))) {
        (Some(l), Some(a)) => format!("{} × {}", numero(l), numero(a)),
        _ => DESCONHECIDO.into(),
    };
    format!("Janela: {tamanho}{}", if campo(b, "maximized") == Some(&Js::Bool(true)) { " (maximizada)" } else { "" })
}

/// `...(diagnostics ?? [])`; `None` onde o JS lançaria (o relatório sai sem diagnóstico).
fn diagnostico(v: Option<&Js>) -> Option<Vec<String>> {
    match v {
        None | Some(Js::Null) => Some(Vec::new()),
        Some(Js::Str(s)) => Some(s.chars().map(String::from).collect()),
        Some(Js::Arr(a)) => Some(a.iter().map(|l| if l.truthy() { texto(l) } else { String::new() }).collect()),
        Some(_) => None,
    }
}

/// `buildProblemReport(data)`: o texto pronto para a área de transferência. `agora` e o fuso
/// (`-getTimezoneOffset()`) entram por parâmetro; `agora` ausente vira "data-inválida".
pub fn build_problem_report(dados: &Js, agora: Option<f64>, deslocamento_min: i32) -> String {
    let quando = format!("Gerado em: {}", local_stamp(agora.unwrap_or(f64::NAN), deslocamento_min));
    let Some(diagnostico) = diagnostico(dados.get("diagnostics")) else {
        return [TITULO, &quando, "", "O app não conseguiu montar o diagnóstico deste relatório."].join("\n");
    };
    let perfil = perfil(dados.get("home"));
    let nomes = nomes_a_apagar(dados.get("private"));
    let contas: Vec<(usize, &Js)> = dados
        .get("accounts")
        .and_then(Js::as_arr)
        .unwrap_or(&[])
        .iter()
        .enumerate()
        // Conta fora do modo (a quarta no modo de 3) não aparece.
        .filter(|(_, c)| c.get("inMode") != Some(&Js::Bool(false)))
        .collect();
    let ligadas = contas.iter().filter(|(_, c)| c.get("on") == Some(&Js::Bool(true))).count();
    let app = dados.get("app");
    let os = dados.get("os");
    let arquitetura = campo(os, "arch").and_then(Js::as_str).filter(|a| ARQUITETURAS.contains(a)).unwrap_or(DESCONHECIDO);
    let eventos = eventos(dados.get("log"), &perfil, &nomes);

    let mut linhas = vec![
        TITULO.to_string(),
        quando,
        String::new(),
        format!("Versão do app: {}", versao(campo(app, "version"))),
        format!("Electron: {}", versao(campo(app, "electron"))),
        sistema(os),
        format!("Arquitetura: {arquitetura}"),
        format!("RAM total: {}", memoria(campo(dados.get("memory"), "total"))),
        format!(
            "Contas configuradas: {} ({ligadas}{}",
            numero(inteiro(dados.get("accountCount")).unwrap_or(contas.len() as f64)),
            if ligadas == 1 { " ligada)" } else { " ligadas)" }
        ),
        desempenho(dados.get("performance")),
        janela(dados.get("window")),
        String::new(),
        "Estado das contas".into(),
    ];
    linhas.extend(contas.iter().map(|(i, c)| linha_da_conta(c, *i)));
    linhas.push(String::new());
    linhas.extend(diagnostico.iter().map(|l| linha_limpa(l, &perfil, &nomes)));
    linhas.push(if eventos.is_empty() {
        "Últimos eventos do Registro de erros: nenhum evento registrado ainda.".into()
    } else {
        format!("Últimos eventos do Registro de erros ({})", eventos.len())
    });
    linhas.extend(eventos);
    linhas.push(String::new());
    linhas.push("Fim do relatório.".into());
    // Toda linha, as do relatório e as do registro, sai pelo filtro.
    linhas.iter().map(|l| if l.is_empty() { String::new() } else { sanitize_ate(l, LIMITE_LINHA) }).collect::<Vec<_>>().join("\n")
}

#[cfg(test)]
mod testes {
    use super::*;

    fn faixas(v: &Js) -> Vec<(u32, u32)> {
        let n: Vec<u32> = v.as_arr().unwrap()[0].as_arr().unwrap().iter().map(|x| x.as_num().unwrap() as u32).collect();
        n.chunks(2).map(|p| (p[0], p[1])).collect()
    }

    #[test]
    fn letras_e_dobra_iguais_as_do_js_em_todo_o_unicode() {
        let f = Js::parse(include_str!("../tests/fixtures/letras.json")).unwrap();
        let mut esperado = vec![false; 0x110000];
        for (a, b) in faixas(f.get("palavra").unwrap()) {
            esperado[a as usize..=b as usize].fill(true);
        }
        for c in '\0'..=char::MAX {
            assert_eq!(palavra(c), esperado[c as usize], "U+{:04X}", c as u32);
        }
        for (a, b) in faixas(f.get("iguais").unwrap()) {
            let (a, b) = (char::from_u32(a).unwrap(), char::from_u32(b).unwrap());
            assert_eq!(dobra(a), dobra(b), "{a} e {b}");
        }
    }
}
