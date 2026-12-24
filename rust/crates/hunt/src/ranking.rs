//! Porta de `src/hunt-ranking.js` (leitura pura do ranking da /hunt).
//!
//! Os nomes de campo vivem todos em `CAMPOS`/`lista_campos`, como no original.
//! Linhas inválidas, não liberadas ou inviáveis são descartadas.

use crate::js::{
    campo_objeto, inteiro_seguro, js_trim, limpar_controle, num_val, numero_finito, slice_utf16,
    substituir_espacos,
};
use serde_json::{json, Map, Value};
use std::collections::HashSet;

const MAX_LINHAS: usize = 500;
const MAX_TAXA: f64 = 1e9;
const MAX_SAFE_INT: f64 = 9_007_199_254_740_991.0;

fn lista_padrao(chave: &str) -> &'static [&'static str] {
    match chave {
        "regiao" => &["regiao", "regiaoNome", "region"],
        "nome" => &["nome", "name"],
        "slug" => &["slug", "id"],
        "nivel" => &["nivel", "level", "nivelMinimo"],
        "xpH" => &["xpH", "xpTreinadorH", "xpPorHora"],
        "ouroH" => &["ouroH", "goldH", "ouroPorHora"],
        "abatesH" => &["abatesH", "kph", "abatesPorHora"],
        "shinyH" => &["shinyH", "shinyPorHora"],
        "liberada" => &["liberada", "liberado", "acessivel", "available"],
        "inviavel" => &["inviavel", "inviável", "invalida", "blocked"],
        "outland" => &["outland", "numeroOutland", "outlandNum"],
        _ => &[],
    }
}

/// Lista de apelidos usada para a chave: a de `campos` se for uma lista de
/// strings não vazias; senão a padrão.
fn lista_campos(campos: Option<&Value>, chave: &str) -> Vec<String> {
    if let Some(Value::Object(mapa)) = campos {
        if let Some(Value::Array(lista)) = mapa.get(chave) {
            let valida = !lista.is_empty()
                && lista
                    .iter()
                    .all(|k| k.as_str().map(|s| !s.is_empty()).unwrap_or(false));
            if valida {
                return lista
                    .iter()
                    .map(|k| k.as_str().unwrap().to_string())
                    .collect();
            }
        }
    }
    lista_padrao(chave).iter().map(|s| s.to_string()).collect()
}

fn valor<'a>(linha: &'a Map<String, Value>, campos: Option<&Value>, chave: &str) -> Option<&'a Value> {
    for nome in lista_campos(campos, chave) {
        if let Some(v) = linha.get(&nome) {
            if !v.is_null() {
                return Some(v);
            }
        }
    }
    None
}

/// `^[a-z0-9-]{1,30}$` (ASCII).
fn regiao_valida(s: &str) -> bool {
    let b = s.as_bytes();
    (1..=30).contains(&b.len())
        && b.iter()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == b'-')
}

/// `^[a-z0-9-]{1,40}$` (ASCII).
fn slug_valido(s: &str) -> bool {
    let b = s.as_bytes();
    (1..=40).contains(&b.len())
        && b.iter()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == b'-')
}

/// `/^[+-]?\d+(?:[.,]\d+)?$/` no texto já sem espaços nas pontas.
fn decimal_simples(s: &str) -> bool {
    let b = s.as_bytes();
    let mut i = 0usize;
    if i < b.len() && (b[i] == b'+' || b[i] == b'-') {
        i += 1;
    }
    let inicio = i;
    while i < b.len() && b[i].is_ascii_digit() {
        i += 1;
    }
    if i == inicio {
        return false;
    }
    if i < b.len() && (b[i] == b'.' || b[i] == b',') {
        i += 1;
        let inicio_frac = i;
        while i < b.len() && b[i].is_ascii_digit() {
            i += 1;
        }
        if i == inicio_frac {
            return false;
        }
    }
    i == b.len()
}

fn numero(v: Option<&Value>, inteiro: bool, max: f64) -> Option<f64> {
    let n = match v? {
        Value::Number(n) => n.as_f64()?,
        Value::String(s) => {
            let t = js_trim(s);
            if !decimal_simples(t) {
                return None;
            }
            let normal = t.replacen(',', ".", 1);
            normal.parse::<f64>().ok()?
        }
        _ => return None,
    };
    if !n.is_finite() || n < 0.0 {
        return None;
    }
    if inteiro && !inteiro_seguro(n) {
        return None;
    }
    Some(n.min(max))
}

fn texto_limpo(v: Option<&Value>, max: usize) -> String {
    match v.and_then(|x| x.as_str()) {
        Some(s) => slice_utf16(&js_trim(&limpar_controle(s)), max),
        None => String::new(),
    }
}

/// `v === true || v === 1 || v === 'true' || v === '1'` do original.
fn valor_verdadeiro(v: Option<&Value>) -> bool {
    match v {
        Some(Value::Bool(true)) => true,
        Some(Value::Number(n)) => n.as_f64() == Some(1.0),
        Some(Value::String(s)) => s == "true" || s == "1",
        _ => false,
    }
}

fn ler_linha(row: &Value, campos: Option<&Value>) -> Option<Value> {
    let linha = row.as_object()?;

    let regiao_bruta = substituir_espacos(
        &texto_limpo(valor(linha, campos, "regiao"), 60).to_lowercase(),
        "-",
    );
    if !regiao_valida(&regiao_bruta) {
        return None;
    }

    let slug_bruto = valor(linha, campos, "slug")?;
    let slug = slug_bruto.as_str()?;
    if !slug_valido(slug) {
        return None;
    }
    let slug = slug.to_string();

    if !valor_verdadeiro(valor(linha, campos, "liberada")) {
        return None;
    }
    if valor_verdadeiro(valor(linha, campos, "inviavel")) {
        return None;
    }

    let nivel = numero(valor(linha, campos, "nivel"), true, MAX_SAFE_INT)?;
    if nivel > 100000.0 {
        return None;
    }

    let mut taxas = [0.0f64; 4];
    for (i, chave) in ["xpH", "ouroH", "abatesH", "shinyH"].iter().enumerate() {
        if let Some(bruto) = valor(linha, campos, chave) {
            taxas[i] = numero(Some(bruto), false, MAX_TAXA)?;
        }
    }

    let mut nome = substituir_espacos(&texto_limpo(valor(linha, campos, "nome"), 60), " ");
    if nome.is_empty() {
        nome = slug.clone();
    }

    let outland = if regiao_bruta == "outland" || regiao_bruta.starts_with("outland-") {
        match numero(valor(linha, campos, "outland"), true, 10000.0) {
            Some(direto) => Some(direto),
            None => {
                let sufixo = regiao_bruta.strip_prefix("outland-");
                let numero_sufixo = match sufixo {
                    Some(s)
                        if (1..=4).contains(&s.len())
                            && s.bytes().all(|b| b.is_ascii_digit()) =>
                    {
                        s.parse::<f64>().unwrap_or(0.0)
                    }
                    _ => 0.0,
                };
                Some(numero_sufixo)
            }
        }
    } else {
        None
    };

    Some(json!({
        "regiao": regiao_bruta,
        "nome": nome,
        "slug": slug,
        "nivel": num_val(nivel),
        "xpH": num_val(taxas[0]),
        "ouroH": num_val(taxas[1]),
        "abatesH": num_val(taxas[2]),
        "shinyH": num_val(taxas[3]),
        "liberada": true,
        "inviavel": false,
        "outland": outland.map(num_val).unwrap_or(Value::Null),
    }))
}

/// `normalizarRanking(ranking, campos)`: lista de linhas normalizadas.
pub fn normalizar_ranking(ranking: &Value, campos: Option<&Value>) -> Vec<Value> {
    let linhas = match ranking {
        Value::Object(mapa) => {
            if let Some(v) = mapa.get("linhas") {
                v
            } else if let Some(v) = mapa.get("itens") {
                v
            } else {
                ranking
            }
        }
        _ => ranking,
    };
    let Some(lista) = linhas.as_array() else {
        return Vec::new();
    };
    let mut vistos: HashSet<String> = HashSet::new();
    let mut saida = Vec::new();
    for row in lista.iter().take(MAX_LINHAS) {
        let Some(linha) = ler_linha(row, campos) else {
            continue;
        };
        let Some(slug) = linha.get("slug").and_then(|v| v.as_str()) else {
            continue;
        };
        if vistos.insert(slug.to_string()) {
            saida.push(linha);
        }
    }
    saida
}

fn numero_linha(linha: &Value, chave: &str) -> f64 {
    numero_finito(linha.get(chave).unwrap_or(&Value::Null)).unwrap_or(0.0)
}

fn chave_objetivo(objetivo: &Value) -> Option<&'static str> {
    match objetivo.as_str()? {
        "xp" => Some("xpH"),
        "ouro" => Some("ouroH"),
        "abates" => Some("abatesH"),
        "shiny" => Some("shinyH"),
        _ => None,
    }
}

/// `melhorPor(linhas, objetivo, campos)`.
pub fn melhor_por(linhas: &Value, objetivo: &Value, campos: Option<&Value>) -> Value {
    let Some(chave) = chave_objetivo(objetivo) else {
        return Value::Null;
    };
    let rows = normalizar_ranking(linhas, campos);
    if rows.is_empty() {
        return Value::Null;
    }
    let mut melhor: Option<&Value> = None;
    for linha in &rows {
        let escolher = match melhor {
            None => true,
            Some(atual) => numero_linha(linha, chave) > numero_linha(atual, chave),
        };
        if escolher {
            melhor = Some(linha);
        }
    }
    melhor.cloned().unwrap_or(Value::Null)
}

/// `ehOutland(linha)`: região `outland` ou `outland-*`.
pub fn eh_outland(linha: &Value) -> bool {
    let Some(obj) = linha.as_object() else {
        return false;
    };
    let Some(regiao) = campo_objeto(obj, "regiao").and_then(|v| v.as_str()) else {
        return false;
    };
    regiao == "outland" || regiao.starts_with("outland-")
}

/// `melhorOutland(linhas, campos)`: Outland liberada de maior número e, nela,
/// a área com mais abates/h (empate em abates desempata por XP/h, mantendo a
/// primeira em caso de empate total).
pub fn melhor_outland(linhas: &Value, campos: Option<&Value>) -> Value {
    let rows: Vec<Value> = normalizar_ranking(linhas, campos)
        .into_iter()
        .filter(eh_outland)
        .collect();
    if rows.is_empty() {
        return Value::Null;
    }
    let mut maior_numero = 0.0f64;
    for linha in &rows {
        if let Some(n) = linha.get("outland").and_then(numero_finito) {
            if n > maior_numero {
                maior_numero = n;
            }
        }
    }
    let mut melhor: Option<&Value> = None;
    for linha in &rows {
        let numero_outland = linha
            .get("outland")
            .and_then(numero_finito)
            .unwrap_or(0.0);
        if numero_outland != maior_numero {
            continue;
        }
        let abates = numero_linha(linha, "abatesH");
        let xp = numero_linha(linha, "xpH");
        let escolher = match melhor {
            None => true,
            Some(atual) => {
                let abates_atual = numero_linha(atual, "abatesH");
                let xp_atual = numero_linha(atual, "xpH");
                abates > abates_atual || (abates == abates_atual && xp > xp_atual)
            }
        };
        if escolher {
            melhor = Some(linha);
        }
    }
    melhor.cloned().unwrap_or(Value::Null)
}

/// Compatibilidade: mantém o mapa de apelidos disponível como JSON.
pub fn campos() -> Value {
    json!({
        "regiao": ["regiao", "regiaoNome", "region"],
        "nome": ["nome", "name"],
        "slug": ["slug", "id"],
        "nivel": ["nivel", "level", "nivelMinimo"],
        "xpH": ["xpH", "xpTreinadorH", "xpPorHora"],
        "ouroH": ["ouroH", "goldH", "ouroPorHora"],
        "abatesH": ["abatesH", "kph", "abatesPorHora"],
        "shinyH": ["shinyH", "shinyPorHora"],
        "liberada": ["liberada", "liberado", "acessivel", "available"],
        "inviavel": ["inviavel", "inviável", "invalida", "blocked"],
        "outland": ["outland", "numeroOutland", "outlandNum"],
    })
}
