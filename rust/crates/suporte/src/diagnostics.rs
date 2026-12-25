//! Porta de `src/diagnostics.js`: só constantes locais e contadores. Nunca encaminha tipos de
//! mensagem, exceções, destinos da hunt, nomes de canal ou textos de erro externos.
use crate::Log;
use registro::js::{comprimento, numero, texto, Js, MAX_SEGURO};
use std::collections::HashMap;

fn count(n: Option<&Js>) -> String {
    match n {
        Some(Js::Num(x)) if x.fract() == 0.0 && *x >= 0.0 && *x <= MAX_SEGURO => numero(*x),
        _ => "?".into(),
    }
}

fn flag(b: Option<&Js>) -> &'static str {
    match b {
        Some(Js::Bool(true)) => "sim",
        Some(Js::Bool(false)) => "não",
        _ => "?",
    }
}

fn campo<'a>(v: Option<&'a Js>, chave: &str) -> Option<&'a Js> {
    v.and_then(|v| v.get(chave))
}

fn verdade(v: Option<&Js>) -> bool {
    v.is_some_and(Js::truthy)
}

fn quadros(s: Option<&Js>) -> String {
    format!(
        "quadros: {}; ignorados: {}; JSON inválido: {}; tipos desconhecidos: {}",
        count(campo(s, "frames")),
        count(campo(s, "ignored")),
        count(campo(s, "invalidJson")),
        count(campo(s, "unknownTypes"))
    )
}

const MOTIVOS: [&str; 30] = [
    "Limite de três retornos por hora", "Limite de trocas", "Carência entre trocas",
    "Aguardando leitura segura", "Sem evento ou ranking confiável", "Sem destino confiável",
    "Troca sem confirmação suficiente", "Confirmando sinais da /hunt", "Já está na hunt de destino",
    "Sem hunt liberada para XP", "Sem Outland liberada no ranking", "Confirmando retorno",
    "Endereço inesperado.", "Limpeza não confirmada.", "Falha na limpeza.", "Falha ao navegar.",
    "Origem inesperada.", "Documento substituído.", "Recarga durante o retorno.", "Recarga protegida.",
    "Falha no temporizador de confirmação.", "Troca interrompida.", "Retorno interrompido.",
    "XP não aumentou em cinco minutos.", "Retorno não confirmado em 60 s.", "Hunt diferente da solicitada.",
    "Saiu da hunt após o retorno.", "Conexão substituída.", "Retorno cancelado após a reserva.",
    "Falha ao salvar a troca.",
];

/// Motivo só se for um dos textos fixos; qualquer outro vira "Sem confirmação".
fn motivo(valor: Option<&Js>) -> &'static str {
    let curto = valor.and_then(Js::as_str).unwrap_or("");
    let curto = curto.strip_suffix(" Confira e desligue/ligue a opção.").unwrap_or(curto);
    MOTIVOS.iter().copied().find(|m| *m == curto).unwrap_or("Sem confirmação")
}

/// `createDiagnostics(log, now)`. O instante de cada chamada entra em `agora`.
#[derive(Default)]
pub struct Diagnostico {
    ultimo: HashMap<(i64, String), f64>,
}

impl Diagnostico {
    pub fn new() -> Self {
        Self::default()
    }

    fn vencido(&mut self, agora: f64, id: i64, grupo: &str, periodo: f64) -> bool {
        let chave = (id, grupo.to_string());
        if self.ultimo.get(&chave).is_some_and(|antes| agora >= *antes && agora - antes < periodo) {
            return false;
        }
        self.ultimo.insert(chave, agora);
        true
    }

    /// Chat e ping (`esperado`) não escondem a primeira anomalia nem viram avisos.
    pub fn frames(&mut self, log: &mut dyn Log, agora: f64, id: i64, stats: Option<&Js>, esperado: bool) {
        if esperado {
            if self.vencido(agora, id, "filtro", 3_600_000.0) {
                log.info("vigia", &format!("Conta {}: filtro normal; {}", id + 1, quadros(stats)));
            }
        } else if self.vencido(agora, id, "formato", 300_000.0) {
            log.warn("vigia", &format!("Conta {}: {}", id + 1, quadros(stats)));
        }
    }

    pub fn pause(&mut self, log: &mut dyn Log, agora: f64, id: i64, texto: Option<&Js>) {
        let mensagem = motivo(texto);
        if self.vencido(agora, id, mensagem, 300_000.0) {
            log.warn("auto-hunt", &format!("Conta {}: pausa: {mensagem}", id + 1));
        }
    }

    pub fn hunt(&mut self, log: &mut dyn Log, agora: f64, id: i64, tipo: &str, total: Option<&Js>) {
        let mensagem = match tipo {
            "nula" => format!("leituras nulas da /hunt: {}", count(total)),
            "falha" => "falha no ciclo de leitura".into(),
            "limite" => "pausa: limite de trocas".into(),
            "temporizador" => "falha no temporizador".into(),
            _ => return,
        };
        if self.vencido(agora, id, tipo, 300_000.0) {
            log.warn("auto-hunt", &format!("Conta {}: {mensagem}", id + 1));
        }
    }
}

fn tipo(x: Option<&Js>) -> &'static str {
    match x {
        None => "ausente",
        Some(Js::Null) => "nulo",
        Some(Js::Arr(_)) => "lista",
        Some(Js::Num(_)) => "número",
        Some(Js::Bool(_)) => "booleano",
        Some(Js::Str(_)) => "texto",
        Some(Js::Obj(_)) => "objeto",
    }
}

/// Só a forma do valor: tipo, quantas chaves e os tipos dentro. As chaves podem ser IDs: nunca saem.
fn forma(valor: Option<&Js>) -> String {
    let dentro: Vec<&Js> = match valor {
        Some(Js::Arr(a)) => a.iter().collect(),
        Some(Js::Obj(o)) => o.iter().map(|(_, v)| v).collect(),
        _ => return tipo(valor).into(),
    };
    let mut tipos: Vec<&str> = Vec::new();
    for v in dentro.iter().take(128) {
        let t = tipo(Some(v));
        if !tipos.contains(&t) {
            tipos.push(t);
        }
    }
    let amostra = if dentro.len() > 128 { " (amostra)" } else { "" };
    let tipos = if tipos.is_empty() { "nenhum".into() } else { tipos.join("/") };
    format!("{}{{chaves:{}, valores:{tipos}{amostra}}}", tipo(valor), dentro.len())
}

/// Sem `u`, o `i` do JavaScript não junta letra de fora do ASCII com letra do ASCII (`K` não é `k`).
fn minuscula(c: char) -> char {
    let mut m = c.to_lowercase();
    match (m.next(), m.next()) {
        (Some(x), None) if c.is_ascii() || !x.is_ascii() => x,
        _ => c,
    }
}

/// Posições alcançadas depois de uma das `opcoes` a partir de cada posição.
fn passo(t: &[char], de: &[usize], opcoes: &[&str], opcional: bool) -> Vec<usize> {
    let mut para: Vec<usize> = if opcional { de.to_vec() } else { Vec::new() };
    for &p in de {
        for o in opcoes {
            let o: Vec<char> = o.chars().collect();
            if t[p..].starts_with(&o) && !para.contains(&(p + o.len())) {
                para.push(p + o.len());
            }
        }
    }
    para
}

/// `automationKey`: vocabulário fechado, não uma regra de "identificador válido" (até uma chave
/// booleana pode ser um nick).
fn chave_de_automacao(chave: &str) -> bool {
    let t: Vec<char> = chave.chars().map(minuscula).collect();
    let p = passo(&t, &[0], &["auto", "auto_"], true);
    let p = passo(&t, &p, &["use", "usar", "lancar", "lançar", "throw", "enable"], true);
    let p = passo(&t, &p, &["_"], true);
    let p = passo(
        &t,
        &p,
        &[
            "ball", "balls", "pokeball", "pokeballs", "bola", "bolas", "potion", "potions", "pocoes", "pocao", "poções", "poção", "revive", "revives",
            "reviver", "capture", "catch", "captura", "capturar", "heal", "cura", "curar", "lancar", "lançar", "throw", "throws", "launch", "arremessar",
            "arremesso", "jogar", "jogada", "tirar", "disparar",
        ],
        false,
    );
    let fim = passo(&t, &p, &["_"], true);
    let fim = passo(
        &t,
        &fim,
        &[
            "enabled", "active", "ativo", "ativa", "auto", "on", "ids", "always", "sempre", "all", "tudo", "loop", "continuo", "contínuo", "automatico",
            "automático",
        ],
        false,
    );
    p.contains(&t.len()) || fim.contains(&t.len())
}

fn forma_do_estoque(estoque: Option<&Js>) -> String {
    let Some(estoque) = estoque.filter(|e| e.truthy()) else { return "indisponível (sem estado recente)".into() };
    let automacao = estoque.get("automation");
    let mut chaves = Vec::new();
    if let Some(Js::Obj(campos)) = automacao {
        for (k, v) in campos {
            if chaves.len() >= 24 {
                break;
            }
            if comprimento(k) > 40 || !chave_de_automacao(k) {
                continue;
            }
            if matches!(v, Js::Bool(_) | Js::Arr(_)) || k.to_ascii_lowercase().ends_with("ids") {
                chaves.push(format!("{k}: {}", forma(Some(v))));
            }
        }
    }
    let lista = if chaves.is_empty() { String::new() } else { format!(" [{}]", chaves.join(", ")) };
    format!("balls: {}; items: {}; automation: {}{lista}", forma(estoque.get("balls")), forma(estoque.get("items")), forma(automacao))
}

fn linha_da_hunt(hunt: Option<&Js>, pausa: Option<&Js>) -> String {
    let Some(hunt) = hunt.filter(|h| h.truthy()) else { return "indisponível".into() };
    let decisao = hunt.get("melhorHunt");
    let um_de = |chave: &str, a: &'static str, b: &'static str| match hunt.get(chave).and_then(Js::as_str) {
        Some(v) if v == a => a,
        Some(v) if v == b => b,
        _ => "?",
    };
    let ligado = hunt.get("sugerirHunt") == Some(&Js::Bool(true));
    let do_motivo = campo(decisao, "motivo");
    let pausada = ligado && (verdade(pausa) || do_motivo.and_then(Js::as_str) == Some("Limite de trocas"));
    let porque = if !ligado {
        "desligado"
    } else if verdade(pausa) {
        motivo(pausa)
    } else {
        match campo(decisao, "acao").and_then(Js::as_str) {
            Some("sugerir") => "sugestão disponível",
            Some("trocar") => "troca solicitada",
            _ => motivo(do_motivo),
        }
    };
    format!(
        "ligado: {}; modo: {}; plano: {}; pausa: {}; motivo: {porque}; leituras nulas da /hunt: {}",
        flag(Some(&Js::Bool(ligado))),
        um_de("modo", "trocar", "sugerir"),
        um_de("plano", "farm", "xp"),
        flag(Some(&Js::Bool(pausada))),
        count(hunt.get("leiturasNulas"))
    )
}

/// `supportLines(dados)`. `None` onde o JS lançaria (linhas ou lives que não são lista, conta nula):
/// o relatório sai sem esta parte.
pub fn support_lines(dados: &Js) -> Option<Vec<String>> {
    if *dados == Js::Null {
        return None;
    }
    let lives = dados.get("lives");
    let nada = Vec::new();
    let abertas = match campo(lives, "lives") {
        None | Some(Js::Null) => &nada,
        Some(Js::Arr(a)) => a,
        Some(_) => return None,
    };
    let Some(Js::Arr(contas)) = dados.get("rows") else { return None };
    if contas.contains(&Js::Null) {
        return None;
    }
    let com_erro = abertas.iter().filter(|l| verdade(l.get("erro"))).count();
    let mut linhas = vec![
        "Opções e leituras".to_string(),
        format!("Modo estrito: {}; ocultar jogos: {}", flag(dados.get("strict")), flag(dados.get("hidden"))),
        format!(
            "Lives no app: ligado: {}; limites Twitch/Kick: {}/{}; vigia de memória: {}; memoryWarning: {}; abertas: {}; com erro: {com_erro}; erro geral: {}",
            flag(campo(lives, "enabled")),
            count(campo(lives, "maxTwitch")),
            count(campo(lives, "maxKick")),
            flag(campo(lives, "memoryGuard")),
            flag(campo(lives, "memoryWarning")),
            abertas.len(),
            flag(Some(&Js::Bool(verdade(campo(lives, "error")))))
        ),
        format!("Avisos de estoque — Windows: {}; remoto: {}", flag(dados.get("windows")), flag(dados.get("remote"))),
    ];
    for (i, conta) in contas.iter().enumerate() {
        let rotulo = format!("Conta {}: ", i + 1);
        let resumo = match conta.get("choiceSummary") {
            None | Some(Js::Null) => "?".into(),
            Some(v) => texto(v),
        };
        linhas.push(format!("{rotulo}Escolha da Torre ligada: {}; motivos e sinais nesta sessão: {resumo}", flag(conta.get("choiceEnabled"))));
        linhas.push(format!("{rotulo}{}", quadros(conta.get("stats"))));
        linhas.push(format!("{rotulo}Auto hunt v2: {}", linha_da_hunt(conta.get("hunt"), conta.get("pause"))));
        let grupos = ["bolas", "pocoes", "revives"].map(|k| {
            let g = campo(conta.get("groups"), k);
            if verdade(campo(g, "disponivel")) { format!("{k} ativo: {}", flag(campo(g, "ativo"))) } else { format!("{k} indisponível") }
        });
        linhas.push(format!("{rotulo}estoque: {}", grupos.join("; ")));
    }
    linhas.push(String::new());
    linhas.push("Formato do estoque (amostra)".into());
    for (i, conta) in contas.iter().enumerate() {
        linhas.push(format!("Conta {}: {}", i + 1, forma_do_estoque(conta.get("stock"))));
    }
    linhas.push(String::new());
    Some(linhas)
}
