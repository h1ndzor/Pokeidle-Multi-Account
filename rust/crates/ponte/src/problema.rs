//! Relatório de problema (`src/problem-report.js`): um texto em português, sem dados pessoais, para quem testa pedir ajuda.
//! Só regra: tudo entra por parâmetro e o texto sai pronto para a área de transferência. De cada conta entram só o número e
//! o estado. O filtro do registro (`sanitize`) esconde e-mail, token, senha, cookie e a pasta do usuário do Windows, que
//! aqui vira `%USERPROFILE%`; os nomes escolhidos e os nicks da lista `private` viram `<conta>`. Nunca lança: dado faltando,
//! de outro tipo ou hostil vale como "desconhecido".
use crate::js::sim;
use registro::app_log::{local_stamp, sanitize_ate};
use regras::pulse;
use serde_json::Value;

pub const MAX_EVENTOS: usize = 50; // Últimos eventos do registro que vão no relatório.
const LIMITE_DE_LINHA: usize = 2200; // Cada linha chega de uma vez; o filtro só corta acima disto.
const DESCONHECIDO: &str = "desconhecido";
const PERFIL: &str = "%USERPROFILE%";
const TITULO: &str = "Relatório de problema do PokeIdle Multi";

const PULSOS: [(&str, &str); 6] = [
    ("off", "desativada"),
    ("ok", "caçando"),
    ("slow", "ritmo caindo"),
    ("problem", "problema"),
    ("busy", "ocupada"),
    ("waiting", "aguardando dados"),
];

const VISTAS: [(&str, &str); 3] = [("grid", "Grid"), ("colunas", "Colunas"), ("foco", "Foco")];

const SISTEMAS: [(&str, &str); 7] = [
    ("win32", "Windows"),
    ("darwin", "macOS"),
    ("linux", "Linux"),
    ("freebsd", "FreeBSD"),
    ("openbsd", "OpenBSD"),
    ("aix", "AIX"),
    ("sunos", "SunOS"),
];

const ARQUITETURAS: [&str; 9] = ["arm64", "arm", "ia32", "loong64", "mips64", "ppc64", "riscv64", "s390x", "x64"];

fn texto(v: &Value) -> String {
    v.as_str().map(str::trim).unwrap_or_default().to_string()
}

/// `^\d+(\.\d+){2,3}(?:[-+][a-zA-Z0-9.-]+)?$`, o formato de versão que Ajustes → Sobre aceita.
fn e_versao(v: &str) -> bool {
    let (base, resto) = match v.find(|c: char| c == '-' || c == '+') {
        Some(i) => (&v[..i], Some(&v[i + 1..])),
        None => (v, None),
    };
    let partes: Vec<&str> = base.split('.').collect();
    let numeros = (3..=4).contains(&partes.len()) && partes.iter().all(|p| !p.is_empty() && p.bytes().all(|b| b.is_ascii_digit()));
    let sufixo = resto.map_or(true, |r| !r.is_empty() && r.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-'));
    numeros && sufixo
}

/// `^[0-9A-Za-z._-]{1,40}$`: versão do Windows.
fn e_versao_do_windows(v: &str) -> bool {
    !v.is_empty() && v.len() <= 40 && v.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
}

/// Texto curto que bate com um formato; qualquer outra coisa vale "desconhecido".
fn limpar(v: &Value, limite: usize, vale: impl Fn(&str) -> bool) -> String {
    let bruto = texto(v);
    if bruto.chars().count() <= limite && vale(&bruto) { bruto } else { DESCONHECIDO.into() }
}

fn inteiro_positivo(v: &Value) -> Option<i64> {
    v.as_f64().filter(|n| n.fract() == 0.0 && *n > 0.0 && *n <= 9_007_199_254_740_991.0).map(|n| n as i64)
}

/// Em GB com uma casa decimal, no formato do Brasil: "15,9 GB".
fn memoria_gb(total: &Value) -> String {
    match total.as_f64() {
        Some(t) if t.is_finite() && t > 0.0 && t <= 2f64.powi(50) => {
            let decimos = (t / 2f64.powi(30) * 10.0).round() as i64;
            format!("{},{} GB", decimos / 10, decimos % 10)
        }
        _ => DESCONHECIDO.into(),
    }
}

fn linha_do_sistema(os: &Value) -> String {
    let plataforma = texto(&os["platform"]);
    let Some((_, nome)) = SISTEMAS.iter().find(|(k, _)| plataforma.as_str() == *k) else {
        return format!("Sistema operacional: {DESCONHECIDO}");
    };
    let versao = texto(&os["release"]);
    format!("Sistema operacional: {nome}{}", if e_versao_do_windows(&versao) { format!(" {versao}") } else { String::new() })
}

fn ambiente(app: &Value, os: &Value, memoria: &Value) -> Vec<String> {
    let arquitetura = texto(&os["arch"]);
    vec![
        format!("Versão do app: {}", limpar(&app["version"], 48, e_versao)),
        format!("Electron: {}", limpar(&app["electron"], 48, e_versao)),
        linha_do_sistema(os),
        format!("Arquitetura: {}", if ARQUITETURAS.contains(&arquitetura.as_str()) { arquitetura } else { DESCONHECIDO.into() }),
        format!("RAM total: {}", memoria_gb(&memoria["total"])),
    ]
}

/// "última leitura há 5 s", "há 2 min", "há 1 h 05 min". Idade sem número fica explícita.
fn leitura_ha(ms: &Value) -> String {
    let Some(secs) = ms.as_f64().filter(|t| t.is_finite()).map(|t| (t.max(0.0) / 1000.0).floor()) else {
        return "nenhuma leitura até agora".into();
    };
    let (minutos, segundos) = ((secs / 60.0).floor(), secs % 60.0);
    if minutos == 0.0 {
        return format!("última leitura há {segundos} s");
    }
    if minutos < 60.0 {
        return format!("última leitura há {minutos} min");
    }
    format!("última leitura há {} h{} min", (minutos / 60.0).floor(), format!("{:0>2}", minutos % 60.0))
}

/// Pulso como na barra: conta desligada; problema da página ou do jogo vence o resto; depois o pulso do jogo.
fn pulso_chave(conta: &Value) -> &'static str {
    if !sim(&conta["on"]) {
        return "off";
    }
    if sim(&conta["pageProblem"]) || conta["game"]["problem"].as_str().is_some_and(|t| !t.trim().is_empty()) {
        return "problem";
    }
    let jogo = conta.get("game").filter(|j| !j.is_null());
    pulse::pulse_of(jogo)
}

/// Com métricas quando o app mediu ao menos uma das duas taxas (XP/h ou Gold/h); zero conta como medido.
fn tem_taxas(taxas: &Value) -> bool {
    taxas.as_array().is_some_and(|l| l.iter().take(2).any(|t| t.as_f64().is_some_and(|n| n.is_finite() && n >= 0.0)))
}

fn rotulo_de<'a>(tabela: &[(&'a str, &'a str)], chave: &str) -> &'a str {
    tabela.iter().find(|(k, _)| *k == chave).map(|(_, v)| *v).unwrap_or("aguardando dados")
}

fn linha_da_conta(conta: &Value) -> String {
    let pulso = pulso_chave(conta);
    let cabeca = format!("Conta {}: ", inteiro_positivo(&conta["number"]).unwrap_or(1));
    if pulso == "off" {
        return cabeca + "desativada";
    }
    let vista = if sim(&conta["visible"]) {
        "visível"
    } else if conta.get("visible") == Some(&Value::Bool(false)) {
        "oculta"
    } else {
        "visibilidade desconhecida"
    };
    format!("{}pulso {}; {}; {} métricas; {}", cabeca, rotulo_de(&PULSOS, pulso), leitura_ha(&conta["readMs"]), if tem_taxas(&conta["rates"]) { "com" } else { "sem" }, vista)
}

/// A contagem e uma linha por conta do modo. Conta fora do modo (a quarta no modo de 3) não aparece.
fn secao_das_contas(quantas: &Value, linhas: &Value) -> (String, Vec<String>) {
    let contas: Vec<Value> = linhas.as_array().cloned().unwrap_or_default();
    let no_modo: Vec<&Value> = contas.iter().filter(|c| c.get("inMode") != Some(&Value::Bool(false))).collect();
    let ligadas = no_modo.iter().filter(|c| sim(&c["on"])).count();
    let total = inteiro_positivo(quantas).unwrap_or(no_modo.len() as i64);
    let resumo = format!("Contas configuradas: {total} ({ligadas}{})", if ligadas == 1 { " ligada" } else { " ligadas" });
    (resumo, no_modo.iter().map(|c| linha_da_conta(c)).collect())
}

fn linha_do_desempenho(opcoes: &Value) -> String {
    let estado = |v: &Value, ligado: &str, desligado: &str, sabe: &str| {
        if sim(v) { ligado.to_string() } else if v == &Value::Bool(false) { desligado.to_string() } else { sabe.to_string() }
    };
    let vista = texto(&opcoes["view"]);
    format!("Desempenho: modo leve {}; economia {}; vista {}",
        estado(&opcoes["light"], "ligado", "desligado", DESCONHECIDO),
        estado(&opcoes["economy"], "ligada", "desligada", DESCONHECIDO),
        VISTAS.iter().find(|(k, _)| vista.as_str() == *k).map(|(_, v)| *v).unwrap_or(DESCONHECIDO))
}

fn linha_da_janela(limites: &Value) -> String {
    let (largura, altura) = (inteiro_positivo(&limites["width"]), inteiro_positivo(&limites["height"]));
    let medida = match (largura, altura) {
        (Some(l), Some(a)) => format!("{l} × {a}"),
        _ => DESCONHECIDO.into(),
    };
    format!("Janela: {medida}{}", if sim(&limites["maximized"]) { " (maximizada)" } else { "" })
}

// ---- o que sai das linhas do registro ----

/// Nome padrão ("Conta 2": não diz nada de pessoal) não entra na lista do que apagar.
fn nome_padrao(palavra: &str) -> bool {
    let baixa = palavra.to_lowercase();
    let Some(resto) = baixa.strip_prefix("conta") else { return false };
    let r = resto.trim_start();
    !r.is_empty() && r.len() <= 2 && r.bytes().all(|b| b.is_ascii_digit())
}

/// O que apagar das linhas do registro: nomes escolhidos e nicks, sem repetição, do maior para o menor.
fn palavras_privadas(lista: &Value) -> Vec<String> {
    let mut v: Vec<String> = lista.as_array().map(|a| a.iter().filter_map(Value::as_str).map(|s| s.trim().to_string()).collect()).unwrap_or_default();
    v.retain(|p| p.chars().count() >= 2 && !nome_padrao(p));
    v.sort();
    v.dedup();
    v.sort_by_key(|p| std::cmp::Reverse(p.chars().count()));
    v
}

/// Letra, número ou sublinha: o vizinho que impede um casamento no meio de uma palavra.
fn continua(c: char) -> bool {
    c.is_alphanumeric() || c == '_'
}

/// Apaga as palavras privadas da linha, só palavra inteira e sem ligar para maiúsculas. Viram `<conta>`.
fn esconder_palavras(linha: &str, palavras: &[String]) -> String {
    if palavras.is_empty() {
        return linha.into();
    }
    let baixas: Vec<Vec<char>> = palavras.iter().map(|p| p.to_lowercase().chars().collect()).collect();
    let linha_baixa: Vec<char> = linha.to_lowercase().chars().collect();
    let original: Vec<char> = linha.chars().collect();
    let mut saida = String::with_capacity(linha.len());
    let mut i = 0;
    while i < linha_baixa.len() {
        let mut casou = None;
        if i == 0 || !continua(linha_baixa[i - 1]) {
            for (n, palavra) in baixas.iter().enumerate() {
                let fim = i + palavra.len();
                if fim <= linha_baixa.len() && linha_baixa[i..fim] == palavra[..] && (fim == linha_baixa.len() || !continua(linha_baixa[fim])) {
                    casou = Some(n);
                    break;
                }
            }
        }
        match casou {
            Some(n) => {
                saida.push_str("<conta>");
                i += baixas[n].len();
            }
            None => {
                saida.push(original[i]);
                i += 1;
            }
        }
    }
    saida
}

/// Uma pasta parece pasta quando começa por unidade, duas barras ou barra e termina com um nome, sem barra sobrando.
fn parece_pasta(p: &str) -> bool {
    if p.is_empty() || p.ends_with('/') || p.ends_with('\\') { return false; }
    let b = p.as_bytes();
    let unidade = b.len() >= 2 && b[0].is_ascii_alphabetic() && b[1] == b':';
    let dupla = b.len() >= 2 && b[0] == b'\\' && b[1] == b'\\';
    let barra = b[0] == b'/' || b[0] == b'\\';
    (unidade || dupla || barra) && !p.chars().any(|c| matches!(c, '<' | '>' | '"' | '|' | '?' | '*'))
}

/// Troca `agulha` (sem ligar para maiúsculas) por `substituto`; não corta o começo de outro nome parecido.
fn trocar_insensivel(linha: &str, agulha: &str, substituto: &str) -> String {
    if !parece_pasta(agulha) {
        return linha.into();
    }
    let alvo: Vec<char> = agulha.to_lowercase().chars().collect();
    let linha_baixa: Vec<char> = linha.to_lowercase().chars().collect();
    let original: Vec<char> = linha.chars().collect();
    let mut saida = String::with_capacity(linha.len());
    let mut i = 0;
    while i < linha_baixa.len() {
        let fim = i + alvo.len();
        if linha_baixa[i..].starts_with(&alvo) && (fim >= linha_baixa.len() || linha_baixa[fim] == '/' || linha_baixa[fim] == '\\') {
            saida.push_str(substituto);
            i = fim;
        } else {
            saida.push(original[i]);
            i += 1;
        }
    }
    saida
}

/// A pasta do usuário do Windows vira `%USERPROFILE%`: a que o filtro do registro já virou `<usuario>`, e a pasta real do
/// perfil informada em `home`.
fn tirar_pastas(linha: &str, home: &Value) -> String {
    let com_perfil = linha.replace("<usuario>", PERFIL);
    match home.as_str().map(str::trim) {
        Some(h) if !h.is_empty() => trocar_insensivel(&com_perfil, h, PERFIL),
        _ => com_perfil,
    }
}

/// Linha do registro como vai no relatório: limpa, sem pastas de usuário e sem palavras privadas; a última operação é
/// sempre o filtro. Linha que não sobra sai de fora.
fn linha_do_evento(linha: &str, home: &Value, palavras: &[String]) -> Option<String> {
    let passada = esconder_palavras(&tirar_pastas(&sanitize_ate(linha, LIMITE_DE_LINHA), home), palavras);
    let saida = sanitize_ate(&passada, LIMITE_DE_LINHA);
    (!saida.is_empty()).then_some(saida)
}

fn linhas_dos_eventos(registro: &Value, home: &Value, palavras: &[String]) -> Vec<String> {
    let guardadas: Vec<&str> = registro
        .as_array()
        .map(|l| l.iter().filter_map(Value::as_str).filter(|l| !l.to_lowercase().contains("[bloqueio]")).collect())
        .unwrap_or_default();
    let ultimas = guardadas.len().saturating_sub(MAX_EVENTOS);
    guardadas[ultimas..].iter().filter_map(|l| linha_do_evento(l, home, palavras)).collect()
}

/// Monta o relatório. `dados`: app { version, electron }, os { platform, release, arch }, memory { total } em bytes,
/// accountCount, accounts [{ number, inMode, on, pageProblem, game { problem, slow, place }, readMs, rates, visible }],
/// performance { light, economy, view }, window { width, height, maximized }, diagnostics (linhas prontas), log (linhas
/// do registro, a mais antiga primeiro), private (o que apagar), home (pasta do perfil); `agora` em ms e `fuso` em minutos
/// a leste de UTC. Devolve o texto pronto para a área de transferência.
pub fn texto_de(dados: &Value, agora: f64, fuso: i32) -> String {
    let palavras = palavras_privadas(&dados["private"]);
    let (resumo, linhas) = secao_das_contas(&dados["accountCount"], &dados["accounts"]);
    let eventos = linhas_dos_eventos(&dados["log"], &dados["home"], &palavras);
    let titulo_dos_eventos = if eventos.is_empty() {
        "Últimos eventos do Registro de erros: nenhum evento registrado ainda.".to_string()
    } else {
        format!("Últimos eventos do Registro de erros ({})", eventos.len())
    };
    let diagnostico: Vec<String> = dados["diagnostics"].as_array().map(|l| l.iter().filter_map(Value::as_str).map(String::from).collect()).unwrap_or_default();
    let mut fora = vec![TITULO.to_string(), format!("Gerado em: {}", local_stamp(agora, fuso)), String::new()];
    fora.extend(ambiente(&dados["app"], &dados["os"], &dados["memory"]));
    fora.push(resumo);
    fora.push(linha_do_desempenho(&dados["performance"]));
    fora.push(linha_da_janela(&dados["window"]));
    fora.push(String::new());
    fora.push("Estado das contas".to_string());
    fora.extend(linhas);
    fora.push(String::new());
    fora.extend(diagnostico);
    fora.push(titulo_dos_eventos);
    fora.extend(eventos);
    fora.push(String::new());
    fora.push("Fim do relatório.".to_string());
    fora.iter().map(|l| if l.is_empty() { String::new() } else { sanitize_ate(l, LIMITE_DE_LINHA) }).collect::<Vec<_>>().join("\n")
}