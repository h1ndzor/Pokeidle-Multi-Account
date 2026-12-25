//! Porta de `src/hunt-leitor.js`: pede a leitura da `/hunt` à página, espera no máximo 10 s e decide
//! se o que veio é legível e confiável. A coleta em si (`coletar`) continua em JavaScript.

use crate::hunt_executor::{pagina_valida, tem_hunt};
use crate::js::{as_f64, js_trim, regex_s, verdade};
use crate::mundo::{Alarme, Falha, Mundo, Roteiro};
use hunt::{evento, ranking};
use serde_json::{json, Map, Value};
use std::collections::HashMap;

const ESPERA_MS: i64 = 10_000;

struct Espera {
    wc: String,
    base: String,
    documento: Option<String>,
    quadro: String,
    href: String,
    vencida: bool,
}

/// Leituras em curso. A API não cancela script já enviado: depois do prazo a espera acaba, mas o
/// mesmo documento não recebe outra leitura até a primeira responder.
#[derive(Default)]
pub struct Leitor {
    esperas: HashMap<u64, Espera>,
    pendentes: HashMap<String, Option<String>>,
    seq: u64,
}

impl Leitor {
    pub fn novo() -> Self {
        Self::default()
    }

    /// `ler({wc, base, document})`. `None` = não dá para ler agora (sinal nulo); `Some(pedido)` = o
    /// resultado sai de `respondeu` ou de `expirou`, o que vier primeiro.
    pub fn ler(&mut self, m: &mut dyn Mundo, wc: Option<&str>, base: Option<&str>, documento: Option<&str>) -> Option<u64> {
        if !pagina_valida(m, wc, base) {
            return None;
        }
        let (wc, p) = (wc?, m.pagina(wc?)?);
        let href = p.url?;
        let documento = documento.map(str::to_string);
        if p.carregando || tem_hunt(&href) || self.pendentes.get(wc) == Some(&documento) {
            return None;
        }
        self.seq += 1;
        let pedido = self.seq;
        m.executar(wc, Roteiro::Coletar, pedido).ok()?;
        self.pendentes.insert(wc.to_string(), documento.clone());
        self.esperas.retain(|_, e| !e.vencida || e.wc != wc);
        self.esperas.insert(pedido, Espera {
            wc: wc.to_string(),
            base: base?.to_string(),
            documento,
            quadro: p.quadro,
            href,
            vencida: false,
        });
        m.agendar(ESPERA_MS, Alarme::Leitura { pedido });
        Some(pedido)
    }

    /// A página respondeu. `None` = pedido desconhecido, repetido ou já vencido;
    /// `Some(sinal)` = resultado, nulo se não servir.
    pub fn respondeu(&mut self, m: &dyn Mundo, pedido: u64, resposta: Result<Value, Falha>) -> Option<Value> {
        let e = self.esperas.remove(&pedido)?;
        if self.pendentes.get(&e.wc) == Some(&e.documento) {
            self.pendentes.remove(&e.wc);
        }
        if e.vencida {
            return None;
        }
        let igual = pagina_valida(m, Some(&e.wc), Some(&e.base))
            && m.pagina(&e.wc).is_some_and(|p| {
                !p.carregando && p.quadro == e.quadro && p.url.as_deref() == Some(e.href.as_str())
            });
        Some(match resposta {
            Ok(bruto) if igual => interpretar(&bruto),
            _ => Value::Null,
        })
    }

    /// Passaram 10 s. `true` = a leitura ainda era esperada e agora vale como nula.
    pub fn expirou(&mut self, pedido: u64) -> bool {
        match self.esperas.get_mut(&pedido) {
            Some(e) if !e.vencida => {
                e.vencida = true;
                true
            }
            _ => false,
        }
    }
}

fn digitos(s: &[char], i: usize) -> usize {
    s[i..].iter().take_while(|c| c.is_ascii_digit()).count()
}

/// Algum `(\d+(?:[.,]\d+)?)\s*%` do texto passa de 10000?
fn percentual_absurdo(s: &[char]) -> bool {
    let mut i = 0;
    while i < s.len() {
        let inteiros = digitos(s, i);
        if inteiros == 0 {
            i += 1;
            continue;
        }
        let mut fim = i + inteiros;
        if matches!(s.get(fim), Some('.' | ',')) && fim + 1 < s.len() {
            let decimais = digitos(s, fim + 1);
            if decimais > 0 {
                fim += 1 + decimais;
            }
        }
        let depois = fim + s[fim..].iter().take_while(|c| regex_s(**c)).count();
        if s.get(depois) == Some(&'%') {
            let n: String = s[i..fim].iter().map(|c| if *c == ',' { '.' } else { *c }).collect();
            if !n.parse::<f64>().is_ok_and(|n| n <= 10_000.0) {
                return true;
            }
            i = depois + 1;
        } else {
            i += 1;
        }
    }
    false
}

/// `/[-−]\s*\d/`: número negativo.
fn tem_negativo(s: &[char]) -> bool {
    (0..s.len()).any(|i| {
        matches!(s[i], '-' | '−') && s[i + 1..].iter().find(|c| !regex_s(**c)).is_some_and(char::is_ascii_digit)
    })
}

/// `/^outland[-\s]+(\d+)$/i`.
fn sufixo_outland(regiao: &str) -> Option<f64> {
    let resto = regiao.get(..7).filter(|p| p.eq_ignore_ascii_case("outland")).map(|_| &regiao[7..])?;
    let numero = resto.trim_start_matches(|c| c == '-' || regex_s(c));
    let so_digitos = !numero.is_empty() && numero.bytes().all(|b| b.is_ascii_digit());
    (numero.len() < resto.len() && so_digitos).then(|| numero.parse().unwrap_or(f64::INFINITY))
}

/// Número de Outland inteiro de 1 a 9999, em número ou texto (`/^[1-9]\d{0,3}$/`).
fn numero_outland(v: &Value) -> Option<f64> {
    match v {
        Value::String(s) => (!s.starts_with('0') && s.len() <= 4 && !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()))
            .then(|| s.parse().ok())?,
        _ => as_f64(v).filter(|n| n.fract() == 0.0 && (1.0..=9999.0).contains(n)),
    }
}

/// `includes` da lista `[n, 'n', nome]`.
fn um_de(v: Option<&Value>, n: f64, digito: &str, nome: &str) -> bool {
    match v {
        Some(Value::String(s)) => s == digito || s == nome,
        Some(v) => as_f64(v) == Some(n),
        None => false,
    }
}

/// Transforma a resposta crua de `coletar` em `{evento, ranking, legivel, confiavel}` ou nulo.
///
/// Ausência de evento não significa fim do evento, e "id" pode ser de área, não de hunt: para
/// navegar só vale slug explícito e único, com viabilidade também explícita.
pub fn interpretar(bruto: &Value) -> Value {
    if !verdade(bruto) {
        return Value::Null;
    }
    let vazio = Value::Null;
    let bruto_evento = bruto.get("evento").unwrap_or(&vazio);
    let evento = evento::parse_evento(bruto_evento);
    let linhas_brutas = bruto.get("ranking").unwrap_or(&vazio);
    let ranking = ranking::normalizar_ranking(linhas_brutas, None);
    let texto = bruto_evento.get("texto").and_then(Value::as_str).unwrap_or("");
    let bonus: Vec<f64> =
        ["bonusXp", "bonusFarm", "bonusShiny"].iter().map(|k| evento[*k].as_f64().unwrap_or(0.0)).collect();
    let sem_evento = ["sem evento", "sem evento ativo"].iter().any(|s| texto.eq_ignore_ascii_case(s));
    let letras: Vec<char> = texto.chars().collect();
    let resta = evento["restaSegundos"].as_f64().unwrap_or(0.0);
    let legivel = sem_evento
        || (evento["ativo"] == true
            && resta > 0.0
            && resta < 604_800.0
            && bonus.iter().any(|b| *b > 0.0)
            && !tem_negativo(&letras)
            && !letras.windows(6).any(|j| j.iter().all(char::is_ascii_digit))
            && !percentual_absurdo(&letras));
    let mut confiavel = sem_evento
        || (legivel
            && texto.to_ascii_lowercase().matches("xp").count() == usize::from(bonus[0] > 0.0)
            && texto.matches('%').count() == bonus.iter().filter(|b| **b > 0.0).count());
    let nenhuma = vec![];
    let linhas = match linhas_brutas {
        Value::Null => &nenhuma,
        Value::Array(a) => a,
        // O JS lançaria ao percorrer; `coletar` só manda lista ou nulo.
        _ => return Value::Null,
    };
    let campos = ranking::campos();
    let nomes = |chave: &str| -> Vec<String> {
        campos[chave].as_array().into_iter().flatten().filter_map(|n| n.as_str().map(str::to_string)).collect()
    };
    let sem_campos = Map::new();
    let mut slugs: Vec<Option<&Value>> = Vec::new();
    for linha in linhas {
        let linha = match linha {
            Value::Null => return Value::Null,
            Value::Object(o) => o,
            _ => &sem_campos,
        };
        let proprios = |chave: &str| -> Vec<&Value> { nomes(chave).iter().filter_map(|k| linha.get(k)).collect() };
        let unico = |chave: &str| proprios(chave).len() == 1;
        let algum = |chave: &str, n: f64, digito: &str, nome: &str| {
            proprios(chave).iter().any(|v| um_de(Some(v), n, digito, nome))
        };
        if !unico("liberada") {
            confiavel = false;
        }
        if algum("liberada", 0.0, "0", "false") {
            continue;
        }
        if !unico("inviavel") {
            confiavel = false;
        }
        if algum("inviavel", 1.0, "1", "true") {
            continue;
        }
        let slug = linha.get("slug");
        let repetido = slugs.iter().any(|s| match (s, &slug) {
            (Some(a), Some(b)) => a == b || as_f64(a).is_some_and(|x| as_f64(b) == Some(x)),
            (a, b) => a.is_none() && b.is_none(),
        });
        if !algum("inviavel", 0.0, "0", "false")
            || !slug.is_some_and(verdade)
            || repetido
            || !["slug", "regiao", "nivel", "xpH", "abatesH"].iter().all(|k| unico(k))
        {
            confiavel = false;
        }
        let numeros = proprios("outland");
        if !numeros.is_empty() {
            let regiao = proprios("regiao").first().and_then(|r| r.as_str()).map(js_trim).unwrap_or("");
            let direto = if numeros.len() == 1 { numero_outland(numeros[0]) } else { None };
            if direto.is_none() || sufixo_outland(regiao).is_some_and(|s| Some(s) != direto) {
                confiavel = false;
            }
        }
        if !repetido {
            slugs.push(slug);
        }
    }
    confiavel = confiavel
        && slugs.len() == ranking.len()
        && ranking.iter().all(|r| {
            slugs.contains(&r.get("slug"))
                && ["xpH", "abatesH"].iter().all(|k| r[*k].as_f64().is_some_and(|n| n < 1e9))
        });
    json!({ "evento": evento, "ranking": ranking, "legivel": legivel, "confiavel": confiavel })
}
