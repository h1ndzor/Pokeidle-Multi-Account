//! Porta de `src/history.js`: histórico civil derivado do acumulado por dia. O "hoje" entra por
//! parâmetro.
use crate::js::{self, Js};
use crate::tempo::Dia;

pub const SCHEMA_VERSION: f64 = 2.0;
pub const RETENTION_DAYS: usize = 90;
pub const MAX_FILE_BYTES: usize = 256 * 1024;
pub const MAX_VALUE: i64 = 9_007_199_254_740_991 / 64;
pub const METRICS: [&str; 7] = ["xp", "xpH", "gold", "goldH", "kills", "shinies", "ms"];
const INVALIDO: &str = "Histórico inválido.";

/// XP, gold, abates, shinies, milissegundos. `None` é "sem dado", nunca zero.
pub type Linha = [Option<i64>; 5];

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Historico {
    /// Na ordem de inserção, como o objeto do original (a ordem vai para o arquivo).
    pub dias: Vec<(String, [Linha; 4])>,
    pub diario: Option<String>,
    pub semanal: Option<String>,
}

pub fn blank_row() -> Linha {
    [None, None, Some(0), Some(0), Some(0)]
}

pub fn blank_rows() -> [Linha; 4] {
    [blank_row(); 4]
}

pub fn valid_day(chave: &str) -> bool {
    Dia::de_chave(chave).is_some()
}

pub fn valid_number(valor: &Js) -> Option<i64> {
    let n = valor.as_num()?;
    (js::inteiro_seguro(n) && n >= 0.0 && n <= MAX_VALUE as f64).then_some(n as i64)
}

impl Historico {
    pub fn dia(&self, chave: &str) -> Option<&[Linha; 4]> {
        self.dias.iter().find(|(k, _)| k == chave).map(|(_, v)| v)
    }

    pub fn para_js(&self) -> Js {
        let linha = |l: &Linha| Js::Arr(l.iter().map(|c| c.map(|n| n as f64).into()).collect());
        let dias = self.dias.iter().map(|(k, v)| (k.clone(), Js::Arr(v.iter().map(linha).collect()))).collect();
        Js::obj([
            ("version", SCHEMA_VERSION.into()),
            ("days", Js::Obj(dias)),
            ("daily", self.diario.clone().into()),
            ("weekly", self.semanal.clone().into()),
        ])
    }
}

fn ler_marca(valor: Option<&Js>) -> Option<Option<String>> {
    match valor? {
        Js::Null => Some(None),
        Js::Str(s) if valid_day(s) => Some(Some(s.clone())),
        _ => None,
    }
}

fn ler_linhas(valor: &Js) -> Option<[Linha; 4]> {
    let Js::Arr(linhas) = valor else { return None };
    let mut saida = blank_rows();
    if linhas.len() != 4 {
        return None;
    }
    for (destino, linha) in saida.iter_mut().zip(linhas) {
        let Js::Arr(celulas) = linha else { return None };
        if celulas.len() != 5 {
            return None;
        }
        for (i, celula) in celulas.iter().enumerate() {
            destino[i] = match valid_number(celula) {
                Some(n) => Some(n),
                None if i < 2 && *celula == Js::Null => None,
                None => return None,
            };
        }
    }
    Some(saida)
}

fn migrar(valor: &Js) -> Option<Historico> {
    let Js::Obj(campos) = valor else { return None };
    let atual = valor.get("version") == Some(&Js::Num(SCHEMA_VERSION));
    let mut nomes: Vec<&str> = campos.iter().map(|(k, _)| k.as_str()).collect();
    nomes.sort_unstable();
    if nomes.join(",") != if atual { "daily,days,version,weekly" } else { "daily,days,weekly" } {
        return None;
    }
    let diario = ler_marca(valor.get("daily"))?;
    let semanal = ler_marca(valor.get("weekly"))?;
    let Some(Js::Obj(brutos)) = valor.get("days") else { return None };
    if brutos.len() > if atual { RETENTION_DAYS } else { 16 } {
        return None;
    }
    let mut dias = Vec::with_capacity(brutos.len());
    for (chave, linhas) in brutos {
        if !valid_day(chave) {
            return None;
        }
        dias.push((chave.clone(), ler_linhas(linhas)?));
    }
    Some(Historico { dias, diario, semanal })
}

/// Aceita o envelope antigo (sem versão, até 16 dias) ou o atual, sem apagar dia válido.
pub fn migrate(valor: &Js) -> Result<Historico, &'static str> {
    migrar(valor).ok_or(INVALIDO)
}

pub fn parse(texto: &str) -> Result<Historico, &'static str> {
    if js::trim(texto).is_empty() || texto.len() > MAX_FILE_BYTES {
        return Err(INVALIDO);
    }
    migrate(&Js::parse(texto).map_err(|_| INVALIDO)?)
}

/// Guarda os 90 dias mais novos.
pub fn prune(estado: &mut Historico) {
    let mut chaves: Vec<&String> = estado.dias.iter().map(|(k, _)| k).collect();
    chaves.sort_unstable();
    let sobra = chaves.len().saturating_sub(RETENTION_DAYS);
    let velhas: Vec<String> = chaves.into_iter().take(sobra).cloned().collect();
    estado.dias.retain(|(k, _)| !velhas.contains(k));
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Metricas {
    pub xp: Option<f64>,
    pub xp_h: Option<f64>,
    pub gold: Option<f64>,
    pub gold_h: Option<f64>,
    pub kills: Option<f64>,
    pub shinies: Option<f64>,
    pub ms: Option<f64>,
}

impl Metricas {
    /// Pelo nome usado no original (`METRICS`).
    pub fn valor(&self, nome: &str) -> Option<f64> {
        match nome {
            "xp" => self.xp,
            "xpH" => self.xp_h,
            "gold" => self.gold,
            "goldH" => self.gold_h,
            "kills" => self.kills,
            "shinies" => self.shinies,
            "ms" => self.ms,
            _ => None,
        }
    }

    fn para_js(self, observado: bool) -> Js {
        let ordem = if observado { ["xp", "gold", "kills", "shinies", "ms", "xpH", "goldH"] } else { METRICS };
        Js::Obj(ordem.iter().map(|&n| (n.to_string(), self.valor(n).into())).collect())
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Periodo {
    pub start: String,
    pub end: String,
    pub days: u32,
    pub partial: bool,
    pub accounts: Vec<Metricas>,
    pub total: Metricas,
    /// Há ao menos um dia do período no histórico.
    pub observado: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Visao {
    pub privacy: bool,
    pub daily: Vec<Periodo>,
    pub weekly: Vec<Periodo>,
}

impl Visao {
    pub fn para_js(&self) -> Js {
        let periodo = |p: &Periodo| {
            Js::obj([
                ("start", p.start.as_str().into()),
                ("end", p.end.as_str().into()),
                ("days", f64::from(p.days).into()),
                ("partial", p.partial.into()),
                ("accounts", Js::Arr(p.accounts.iter().map(|m| m.para_js(p.observado)).collect())),
                ("total", p.total.para_js(p.observado)),
            ])
        };
        Js::obj([
            ("version", SCHEMA_VERSION.into()),
            ("privacy", self.privacy.into()),
            ("daily", Js::Arr(self.daily.iter().map(periodo).collect())),
            ("weekly", Js::Arr(self.weekly.iter().map(periodo).collect())),
        ])
    }
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Opcoes {
    /// Dia local de agora; `None` é o relógio inválido.
    pub hoje: Option<Dia>,
    /// Qualquer coisa fora de 1 a 4 inteiro vale 4.
    pub contas: Option<f64>,
    pub privado: bool,
}

/// Soma só o que existe; sem nada é `None`, e estouro também (nunca total parcial silencioso).
fn somar(valores: impl Iterator<Item = Option<i64>>) -> Option<i64> {
    let mut soma: Option<i128> = None;
    for v in valores.flatten() {
        soma = Some(soma.unwrap_or(0) + i128::from(v));
    }
    soma.filter(|s| (0..=9_007_199_254_740_991).contains(s)).map(|s| s as i64)
}

/// O total de uma métrica exige que todas as contas a tenham.
fn exigir_todas(valores: impl Iterator<Item = Option<i64>> + Clone) -> Option<i64> {
    if valores.clone().any(|v| v.is_none()) {
        None
    } else {
        somar(valores)
    }
}

fn taxa(valor: Option<i64>, ms: Option<i64>) -> Option<f64> {
    let (valor, ms) = (valor? as f64, ms? as f64);
    if ms <= 0.0 {
        return None;
    }
    let r = (valor * 3_600_000_000.0 / ms).round() / 1000.0;
    (r.is_finite() && r >= 0.0).then_some(r)
}

fn fechar(v: Linha) -> Metricas {
    let f = |c: Option<i64>| c.map(|n| n as f64);
    Metricas {
        xp: f(v[0]),
        gold: f(v[1]),
        kills: f(v[2]),
        shinies: f(v[3]),
        ms: f(v[4]),
        xp_h: taxa(v[0], v[4]),
        gold_h: taxa(v[1], v[4]),
    }
}

fn somar_taxas(valores: impl Iterator<Item = Option<f64>>) -> Option<f64> {
    let soma = valores.into_iter().try_fold(0.0, |s, v| v.map(|v| s + v))?;
    soma.is_finite().then(|| (soma * 1000.0).round() / 1000.0)
}

fn montar(estado: &Historico, inicio: Dia, dias: u32, parcial: bool, hoje: &str, contas: usize) -> Periodo {
    let todos: Vec<String> = (0..dias).map(|i| inicio.mover(i64::from(i)).chave()).collect();
    let presentes: Vec<&[Linha; 4]> =
        todos.iter().filter(|k| k.as_str() <= hoje).filter_map(|k| estado.dia(k)).collect();
    let (accounts, total) = if presentes.is_empty() {
        (vec![Metricas::default(); contas], Metricas::default())
    } else {
        let linhas: Vec<Linha> = (0..contas)
            .map(|id| std::array::from_fn(|col| somar(presentes.iter().map(|d| d[id][col]))))
            .collect();
        let total: Linha = std::array::from_fn(|col| exigir_todas(linhas.iter().map(|l| l[col])));
        let contas: Vec<Metricas> = linhas.into_iter().map(fechar).collect();
        let mut combinado = fechar(total);
        combinado.xp_h = somar_taxas(contas.iter().map(|m| m.xp_h));
        combinado.gold_h = somar_taxas(contas.iter().map(|m| m.gold_h));
        (contas, combinado)
    };
    Periodo {
        start: todos.first().cloned().unwrap_or_default(),
        end: todos.last().cloned().unwrap_or_default(),
        days: dias,
        partial: parcial,
        accounts,
        total,
        observado: !presentes.is_empty(),
    }
}

/// 14 dias e 8 semanas (domingo a sábado), com o período atual parcial.
pub fn build(entrada: &Js, opcoes: Opcoes) -> Result<Visao, &'static str> {
    let agora = opcoes.hoje.ok_or("Data inválida.")?;
    let estado = migrate(entrada)?;
    let contas = opcoes.contas.filter(|c| [1.0, 2.0, 3.0, 4.0].contains(c)).map_or(4, |c| c as usize);
    let hoje = agora.chave();
    let mut daily: Vec<Periodo> = (0..14)
        .map(|i| {
            let inicio = agora.mover(i - 13);
            montar(&estado, inicio, 1, inicio.chave() == hoje, &hoje, contas)
        })
        .collect();
    let domingo = agora.mover(-agora.semana());
    let mut weekly: Vec<Periodo> =
        (0..8).map(|i| montar(&estado, domingo.mover((i - 7) * 7), 7, i == 7, &hoje, contas)).collect();
    if opcoes.privado {
        daily.iter_mut().chain(weekly.iter_mut()).for_each(|p| p.accounts.clear());
    }
    Ok(Visao { privacy: opcoes.privado, daily, weekly })
}

/// Fórmula vira texto e o CSV continua válido com vírgulas, aspas ou quebras de linha.
pub fn csv_cell(valor: &Js) -> String {
    let mut texto = if *valor == Js::Null { String::new() } else { js::texto(valor) };
    if texto.trim_start_matches(['\t', '\r', ' ']).starts_with(['=', '+', '-', '@']) {
        texto.insert(0, '\'');
    }
    if texto.contains(['"', ',', '\r', '\n']) {
        format!("\"{}\"", texto.replace('"', "\"\""))
    } else {
        texto
    }
}

pub fn csv(entrada: &Js, opcoes: Opcoes) -> Result<String, &'static str> {
    let visao = build(entrada, opcoes)?;
    let cabecalho = ["dias", "inicio", "fim", "conta", "xp", "xp_h", "gold", "gold_h", "abates", "shinies", "tempo_ligado_ms"];
    let mut linhas = vec![cabecalho.map(|c| csv_cell(&c.into())).join(",")];
    for (dias, periodos) in [(1.0, &visao.daily), (7.0, &visao.weekly)] {
        for p in periodos {
            let contas = p.accounts.iter().enumerate().map(|(id, m)| ((id + 1) as f64, m));
            for (conta, m) in contas.chain([(0.0, &p.total)]) {
                let mut celulas: Vec<Js> = vec![dias.into(), p.start.as_str().into(), p.end.as_str().into(), conta.into()];
                celulas.extend(METRICS.iter().map(|n| Js::from(m.valor(n).map(js::numero).unwrap_or_default())));
                linhas.push(celulas.iter().map(csv_cell).collect::<Vec<_>>().join(","));
            }
        }
    }
    Ok(format!("\u{feff}{}\r\n", linhas.join("\r\n")))
}

pub fn file_name(hoje: Option<Dia>) -> String {
    format!("pokeidle-historico-{}.csv", hoje.map_or_else(|| "data".into(), Dia::chave))
}

pub fn metric_text(valor: &Js, chave: &str) -> String {
    let Some(valor) = valor.as_num().filter(|v| v.is_finite() && *v >= 0.0) else { return "indisponível".into() };
    if chave == "ms" {
        let minutos = (valor / 60_000.0).floor();
        let horas = (minutos / 60.0).floor();
        return if horas != 0.0 {
            format!("{} h {:0>2} min", js::numero(horas), js::numero(minutos % 60.0))
        } else {
            format!("{} min", js::numero(minutos))
        };
    }
    let por_hora = chave.ends_with('H');
    js::pt_br(valor, if por_hora { 2 } else { 0 }) + if por_hora { "/h" } else { "" }
}

pub fn period_text(periodo: &Periodo) -> String {
    let parte = |k: &str, r: std::ops::Range<usize>| k.get(r).unwrap_or_default().to_string();
    let curto = |k: &str| format!("{}/{}", parte(k, 8..10), parte(k, 5..7));
    let texto = if periodo.days == 1 {
        format!("{}/{}", curto(&periodo.start), parte(&periodo.start, 0..4))
    } else {
        format!("{}–{}/{}", curto(&periodo.start), curto(&periodo.end), parte(&periodo.end, 0..4))
    };
    texto + if periodo.partial { " (parcial)" } else { "" }
}

#[cfg(test)]
mod testes {
    use super::*;

    // Inalcançável por um arquivo válido (teto por célula), mas a soma não pode truncar.
    #[test]
    fn estouro_vira_sem_dado() {
        let muitos = vec![Some(MAX_VALUE); 65];
        assert_eq!(somar(muitos.into_iter()), None);
        assert_eq!(somar([Some(0), None].into_iter()), Some(0));
        assert_eq!(somar([None, None].into_iter()), None);
        assert_eq!(exigir_todas([Some(1), None].into_iter()), None);
    }
}
