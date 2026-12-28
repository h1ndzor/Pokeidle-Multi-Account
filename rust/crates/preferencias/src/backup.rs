//! Porta de `src/backup.js`: o que vai para o arquivo de backup e o que volta dele.
use crate::validadores::*;
use kick::priority::valid_priority;
use registro::app_log::sanitize;
use registro::js::{comprimento, texto, trim, Js};
use registro::tempo;

const APP: &str = "pokeidle-multi";
const FORMATO: f64 = 1.0;
pub const MAX_BYTES: u64 = 256 * 1024;
const MAX_NIVEIS: usize = 6;

pub const ALLOWED: [&str; 41] = [
    "appearance", "rail", "focusColumn", "performanceProfile", "viewMode", "accountCount", "alerts", "notify",
    "names", "colors", "zoom", "muted", "browsers", "lightMode", "lightPinned", "economy", "memory", "trayMode", "startWithWindows", "objectives",
    "order", "autoHunt", "torreAuto", "torreSwap", "passeAuto", "passeRemind", "url",
    "schedules", "kick", "periodSummary", "alertRules", "updateChannel", "shortcuts",
    "autoRecover", "enabled", "zoomFull", "keepAwake", "accountAlerts",
    "quietHours", "privateAlerts", "miniReport",
];

/// O que restaurar pode mudar no app em Rust: só aparência, nomes, cores e disposição. Lista fechada: o que não está aqui
/// (inclusive uma chave que entre no formato depois) fica como está no computador. Só acrescente o que não liga nem desliga
/// conta, som, envio, aviso, regra, automação, proteção, privacidade, bandeja ou início, nem muda o endereço aberto.
pub const RESTAURAVEIS: [&str; 10] =
    ["appearance", "rail", "focusColumn", "viewMode", "names", "colors", "zoom", "order", "zoomFull", "miniReport"];

/// A chave está na lista permitida?
pub fn permitida(chave: &str) -> bool {
    ALLOWED.contains(&chave)
}

/// Chaves de automação e extensão que versões antigas podiam trazer: são aceitas para descarte, nunca restauradas.
const LEGADO: [&str; 7] = ["sniper", "hunt", "huntV2", "huntAttempts", "torreEscolha", "mobileActionsEnabled", "torreDia"];

fn legado(chave: &str) -> bool {
    LEGADO.contains(&chave)
}

fn proibida(chave: &str) -> bool {
    matches!(chave, "__proto__" | "constructor" | "prototype")
}

/// Campos que podem sair de cada objeto aninhado. Caminho em falta aqui é objeto fechado:
/// nada dele sai na exportação.
fn campos_aninhados(caminho: &str) -> Option<&'static [&'static str]> {
    let campos: &'static [&'static str] = match caminho {
        "appearance" => &["palette", "density", "text", "motion"],
        "rail" | "focusColumn" => &["collapsed"],
        "notify" => &NOTIFY,
        "memory" => &["enabled", "limitMb", "hours"],
        "objectives" => &["tasks"],
        "objectives.tasks" => &["id", "text", "period", "doneAt"],
        "torreAuto" => &["enabled", "alvo", "done", "hour", "remind", "remindHour"],
        "torreSwap" => &["enabled"],
        "schedules" => &["enabled", "ranges"],
        "schedules.ranges" => &["days", "start", "end"],
        "periodSummary" => &["daily", "weekly", "hour"],
        "alertRules" => &["enabled", "type", "account", "limit", "minutes"],
        "shortcuts" => &ATALHOS_CHAVES,
        "accountAlerts" => &["windows", "remote"],
        "quietHours" => &["enabled", "start", "end"],
        _ => return None,
    };
    Some(campos)
}

#[derive(Default)]
struct Estado {
    descartadas: usize,
    fundas: usize,
    insegura: Option<String>,
}

impl Estado {
    fn descartar(&mut self) {
        self.descartadas += 1;
    }
    fn marcar(&mut self, chave: &str) {
        if self.insegura.is_none() {
            self.insegura = Some(chave.to_string());
        }
    }
}

fn id_valido(id: &str) -> bool {
    (1..=40).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

/// `/^https:\/\/[^/?#\\\s]+(?:\/[^/?#\\\s]{0,16}){0,2}$/i`
fn caminho_curto(valor: &str) -> bool {
    let Some(prefixo) = valor.get(..8) else { return false };
    if !prefixo.eq_ignore_ascii_case("https://") {
        return false;
    }
    let partes: Vec<&str> = valor[8..].split('/').collect();
    !partes[0].is_empty()
        && partes.len() <= 3
        && partes.iter().all(|p| !p.chars().any(|c| matches!(c, '?' | '#' | '\\') || registro::js::espaco(c)))
        && partes[1..].iter().all(|p| comprimento(p) <= 16)
}

/// Cópia limpa de um valor; `None` é o descarte. Com `podar`, objeto aninhado só leva os campos
/// da lista fechada do seu caminho (sem contar como descarte, como as chaves de fora já fazem na exportação).
fn limpar(valor: &Js, nivel: usize, caminho: &str, estado: &mut Estado, podar: bool) -> Option<Js> {
    match valor {
        Js::Null | Js::Bool(_) => Some(valor.clone()),
        Js::Num(n) if n.is_finite() => Some(valor.clone()),
        Js::Num(_) => {
            estado.descartar();
            None
        }
        Js::Str(s) => {
            if caminho == "url" && game_url(s) && caminho_curto(s) && comprimento(s) <= 500 && sanitize(&s[8..]) == s[8..] {
                return Some(valor.clone());
            }
            if caminho == "objectives.tasks.id" && id_valido(s) {
                return Some(valor.clone());
            }
            if !s.starts_with("enc:") && sanitize(s) == *s {
                Some(valor.clone())
            } else {
                estado.descartar();
                None
            }
        }
        _ if nivel > MAX_NIVEIS => {
            estado.descartar();
            estado.fundas += 1;
            None
        }
        Js::Arr(itens) => Some(Js::Arr(
            itens
                .iter()
                .map(|item| {
                    let antes = estado.descartadas;
                    let copia = limpar(item, nivel + 1, caminho, estado, podar);
                    match copia {
                        Some(c) if estado.descartadas == antes => c,
                        _ => Js::Null,
                    }
                })
                .collect(),
        )),
        Js::Obj(campos) => {
            let mut saida = Vec::new();
            let permitidos = if podar { Some(campos_aninhados(caminho)) } else { None };
            for (chave, v) in campos {
                if proibida(chave) {
                    estado.marcar(chave);
                    estado.descartar();
                    continue;
                }
                let aceita = match permitidos {
                    Some(Some(lista)) => lista.contains(&chave.as_str()),
                    Some(None) => false,
                    None => true,
                };
                // O valor fora da lista fechada continua sendo conferido só para a contagem de
                // descartados (senha/token escondido não muda a contagem), mas não sai.
                let item = limpar(v, nivel + 1, &format!("{caminho}.{chave}"), estado, podar);
                if aceita {
                    if let Some(item) = item {
                        saida.push((chave.clone(), item));
                    }
                }
            }
            Some(Js::Obj(saida))
        }
    }
}

/// A chave `kick` tem regra própria: só a prioridade manual sai.
fn escolher_kick(entrada: &Js, contar: bool, estado: &mut Estado) -> Vec<(String, Js)> {
    let mut kick: Vec<(String, Js)> = Vec::new();
    for (campo, valor) in entrada.entradas() {
        match (campo.as_str(), valor) {
            ("priorityEnabled", Js::Bool(_)) => kick.push((campo.clone(), valor.clone())),
            ("priority", Js::Arr(slugs)) => {
                let mut aceitos: Vec<Js> = Vec::new();
                for slug in slugs {
                    aceitos.push(slug.clone());
                    if !prioridade_valida(&aceitos) {
                        aceitos.pop();
                        estado.descartar();
                    }
                }
                kick.push((campo.clone(), Js::Arr(aceitos)));
            }
            _ => {
                if contar || campo == "priority" || campo == "priorityEnabled" {
                    estado.descartar();
                }
            }
        }
        if proibida(campo) {
            estado.marcar(campo);
        }
    }
    kick
}

/// `validPriority` da porta `kick`, que recebe `serde_json::Value` (aqui só textos importam).
fn prioridade_valida(lista: &[Js]) -> bool {
    let valores = lista
        .iter()
        .map(|v| v.as_str().map_or(serde_json::Value::Null, |s| serde_json::Value::String(s.to_string())))
        .collect();
    valid_priority(&serde_json::Value::Array(valores))
}

/// Copia da fonte só as chaves da lista, já limpas. `podar` fecha os objetos aninhados na
/// lista de campos permitidos (a exportação usa; a leitura estrita confere as chaves antes).
fn escolher(fonte: Option<&Js>, estado: &mut Estado, contar: bool, podar: bool) -> Js {
    let mut saida = Js::Obj(Vec::new());
    let Some(fonte @ Js::Obj(_)) = fonte else { return saida };
    for chave in ALLOWED {
        let Some(valor) = fonte.get(chave) else { continue };
        match chave {
            "autoHunt" => {
                if valid_auto_hunt(Some(valor)) {
                    saida.set("autoHunt", Js::Arr(vec![Js::Bool(false); 4]));
                } else {
                    estado.descartar();
                }
                continue;
            }
            "shortcuts" => {
                if valid_shortcuts(Some(valor)) {
                    let mut atalhos = valor.clone();
                    atalhos.set("enabled", Js::Bool(false));
                    saida.set("shortcuts", atalhos);
                } else {
                    estado.descartar();
                }
                continue;
            }
            "updateChannel" if !valid_channel(Some(valor)) => {
                estado.descartar();
                continue;
            }
            "alertRules" if !valid_alert_rules(Some(valor)) => {
                estado.descartar();
                continue;
            }
            "periodSummary" if !valid_period_pref(Some(valor)) => {
                estado.descartar();
                continue;
            }
            "kick" => {
                if !valor.is_obj() {
                    estado.descartar();
                    continue;
                }
                let kick = escolher_kick(valor, contar, estado);
                if !kick.is_empty() {
                    saida.set("kick", Js::Obj(kick));
                }
                continue;
            }
            _ => {}
        }
        let fundas = estado.fundas;
        let item = limpar(valor, 1, chave, estado, podar);
        if chave == "schedules" && !matches!(&item, Some(Js::Arr(a)) if a.len() == 4 && a.iter().all(valid_schedule)) {
            estado.descartar();
            continue;
        }
        if chave == "performanceProfile" && item != Some(Js::Null) && !valid_profile(item.as_ref()) {
            estado.descartar();
            continue;
        }
        let Some(item) = item else { continue };
        if chave == "url" && !item.as_str().is_some_and(game_url) {
            estado.descartar();
            continue;
        }
        if estado.fundas == fundas {
            saida.set(chave, item); // Estrutura funda demais: a chave inteira fica fora.
        }
    }
    for (chave, _) in fonte.entradas() {
        if !permitida(chave) {
            if proibida(chave) {
                estado.marcar(chave);
            }
            if contar {
                estado.descartar();
            }
        }
    }
    saida
}

/// Resultado de `exportOf`: o conteúdo do arquivo e a conta dos descartados (fora dele).
pub struct Exportacao {
    pub arquivo: Js,
    pub descartadas: usize,
}

/// `exportOf(saved, { version, now })`. `version` omitida vale `''`; `agora` inválido vira
/// `"data-inválida"`.
pub fn export_of(salvo: Option<&Js>, versao: Option<&Js>, agora: f64) -> Exportacao {
    let mut estado = Estado::default();
    // O valor de tipo ou faixa errados não sai: a leitura estrita recusaria o arquivo inteiro por causa dele.
    let mut preferencias = Js::Obj(Vec::new());
    for (chave, valor) in escolher(salvo, &mut estado, false, true).entradas() {
        if conferir(chave, valor).is_ok() {
            preferencias.set(chave, valor.clone());
        }
    }
    let versao = match versao {
        None | Some(Js::Null) => String::new(),
        Some(v) => texto(v),
    };
    let arquivo = Js::obj([
        ("app", APP.into()),
        ("formato", Js::Num(FORMATO)),
        ("versao", versao.into()),
        ("criadoEm", tempo::iso(agora).unwrap_or_else(|| "data-inválida".into()).into()),
        ("preferencias", preferencias),
    ]);
    Exportacao { arquivo, descartadas: estado.descartadas }
}

/// Resultado de `parseBackup`.
#[derive(Debug)]
pub struct Leitura {
    pub ok: bool,
    pub preferencias: Js,
    pub descartadas: usize,
    pub erro: String,
}

impl Leitura {
    fn falha(erro: impl Into<String>) -> Leitura {
        Leitura { ok: false, preferencias: Js::Obj(Vec::new()), descartadas: 0, erro: erro.into() }
    }

    pub fn como_js(&self) -> Js {
        Js::obj([
            ("ok", self.ok.into()),
            ("preferencias", self.preferencias.clone()),
            ("descartadas", Js::Num(self.descartadas as f64)),
            ("erro", self.erro.as_str().into()),
        ])
    }
}

/// `parseBackup(text, { strict })`. `None` é uma entrada que não é texto.
pub fn parse_backup(entrada: Option<&str>, estrito: bool) -> Leitura {
    let Some(entrada) = entrada else { return Leitura::falha("O arquivo do backup não pôde ser lido.") };
    let corpo = entrada.strip_prefix('\u{feff}').unwrap_or(entrada);
    if trim(corpo).is_empty() {
        return Leitura::falha("O arquivo do backup está vazio.");
    }
    if corpo.len() as u64 > MAX_BYTES {
        return Leitura::falha("O arquivo é grande demais para ser um backup (o máximo é 256 KB).");
    }
    let Ok(lido) = Js::parse(corpo) else { return Leitura::falha("O arquivo do backup está corrompido ou não é um backup.") };
    if !lido.is_obj() || lido.get("app").and_then(Js::as_str) != Some(APP) {
        return Leitura::falha("Este arquivo não é um backup do PokeIdle Multi.");
    }
    if lido.get("formato").and_then(Js::as_num) != Some(FORMATO) {
        return Leitura::falha("Este backup usa um formato que esta versão do app não conhece. Atualize o app e tente de novo.");
    }
    if lido.entradas().iter().any(|(k, _)| !["app", "formato", "versao", "criadoEm", "preferencias"].contains(&k.as_str())) {
        return Leitura::falha("Backup recusado: o arquivo traz um campo que esta versão do app não conhece.");
    }
    let Some(cru @ Js::Obj(_)) = lido.get("preferencias") else {
        return Leitura::falha("O backup não tem a lista de preferências no formato esperado.");
    };
    let mut estado = Estado::default();
    let preferencias = escolher(Some(cru), &mut estado, true, false);
    if let Some(chave) = &estado.insegura {
        return Leitura::falha(format!("Backup recusado: ele traz a chave proibida \"{chave}\"."));
    }
    if estado.fundas > 0 {
        return Leitura::falha("Backup recusado: a estrutura é profunda demais.");
    }
    if estrito {
        let erro = validate_preferences(cru);
        if !erro.is_empty() {
            return Leitura::falha(erro);
        }
    }
    Leitura { ok: true, preferencias, descartadas: estado.descartadas, erro: String::new() }
}

/// O nome da configuração para a pessoa.
pub fn rotulo(chave: &str) -> &'static str {
    match chave {
        "appearance" => "Aparência",
        "rail" => "Barra lateral",
        "focusColumn" => "Coluna do foco",
        "performanceProfile" => "Perfil de desempenho",
        "viewMode" => "Modo de visão",
        "accountCount" => "Número de contas",
        "alerts" => "Alertas",
        "notify" => "Avisos",
        "names" => "Nomes das contas",
        "colors" => "Cores das contas",
        "zoom" => "Zoom",
        "muted" => "Contas sem som",
        "browsers" => "Navegador dos links",
        "lightMode" => "Modo leve",
        "lightPinned" => "Contas fixadas no modo leve",
        "economy" => "Modo econômico",
        "memory" => "Recarga por memória",
        "trayMode" => "Bandeja",
        "startWithWindows" => "Iniciar com o Windows",
        "objectives" => "Objetivos",
        "order" => "Ordem das contas",
        "autoHunt" => "Auto hunt",
        "torreAuto" => "Torre automática",
        "torreSwap" => "Troca da Torre",
        "passeAuto" => "Passe automático",
        "passeRemind" => "Lembrete do Passe",
        "url" => "Endereço do jogo",
        "schedules" => "Agendas",
        "kick" => "Prioridade da Kick",
        "periodSummary" => "Resumo por período",
        "alertRules" => "Regras de alerta",
        "updateChannel" => "Canal de atualização",
        "shortcuts" => "Atalhos",
        "autoRecover" => "Recuperação automática",
        "enabled" => "Contas ligadas",
        "zoomFull" => "Zoom ampliado",
        "keepAwake" => "Manter acordado",
        "accountAlerts" => "Avisos por conta",
        "quietHours" => "Não incomodar",
        "privateAlerts" => "Modo privacidade",
        "miniReport" => "Relatório mini",
        _ => "Configuração",
    }
}

const NOTIFY: [&str; 12] = ["quedas", "lenta", "shiny", "p5", "drop", "sniper", "reminders", "lives", "liveEnded", "estoque", "kick", "objetivos"];
const DESCONHECIDA: &str = "Backup recusado: o arquivo traz uma configuração que esta versão do app não conhece.";

#[derive(Clone, Copy)]
enum Problema {
    Tipo,
    Faixa,
    Chave,
    Formato,
}
use Problema::{Chave, Faixa, Formato, Tipo};

type Conferencia = Result<(), Problema>;

fn exigir(condicao: bool, problema: Problema) -> Conferencia {
    if condicao { Ok(()) } else { Err(problema) }
}

fn objeto<'a>(valor: &'a Js, chaves: &[&str]) -> Result<&'a Js, Problema> {
    exigir(valor.is_obj(), Formato)?;
    exigir(valor.entradas().iter().all(|(k, _)| chaves.contains(&k.as_str())), Chave)?;
    Ok(valor)
}

fn booleano(valor: &Js) -> Conferencia {
    exigir(valor.as_bool().is_some(), Tipo)
}

fn lista4(valor: &Js) -> Result<&[Js], Problema> {
    let itens = valor.as_arr().ok_or(Tipo)?;
    exigir(itens.len() == 4, Faixa)?;
    Ok(itens)
}

fn quatro_booleanos(valor: &Js) -> Conferencia {
    lista4(valor)?.iter().try_for_each(booleano)
}

fn numero_em(valor: &Js, lista: &[f64]) -> Conferencia {
    let n = valor.as_num().ok_or(Tipo)?;
    exigir(lista.contains(&n), Faixa)
}

fn texto_em(valor: &Js, lista: &[&str]) -> Conferencia {
    let s = valor.as_str().ok_or(Tipo)?;
    exigir(lista.contains(&s), Faixa)
}

/// `^\d{4}-\d{2}-\d{2}$`
fn dia(s: &str) -> bool {
    s.len() == 10 && s.bytes().enumerate().all(|(i, b)| if i == 4 || i == 7 { b == b'-' } else { b.is_ascii_digit() })
}

/// `text.replace(/<[^>]*>/g, '').replace(/[\x00-\x1f\x7f-\x9f]/g, '').trim()`
fn texto_de_objetivo(s: &str) -> String {
    let mut sem_marcas = String::new();
    let mut resto = s;
    while let Some(abre) = resto.find('<') {
        let Some(fecha) = resto[abre..].find('>') else { break };
        sem_marcas.push_str(&resto[..abre]);
        resto = &resto[abre + fecha + 1..];
    }
    sem_marcas.push_str(resto);
    let limpo: String = sem_marcas.chars().filter(|c| !matches!(c, '\u{0}'..='\u{1f}' | '\u{7f}'..='\u{9f}')).collect();
    trim(&limpo).to_string()
}

fn conferir_objetivos(valor: &Js) -> Conferencia {
    let valor = objeto(valor, &["tasks"])?;
    let tarefas = valor.get("tasks").and_then(Js::as_arr).ok_or(Tipo)?;
    exigir(tarefas.len() <= MAX_TASKS, Faixa)?;
    let mut ids: Vec<&str> = Vec::new();
    for tarefa in tarefas {
        if *tarefa == Js::Null {
            continue; // Tarefa omitida pelo filtro nas versões 1.0 a 1.3.
        }
        let tarefa = objeto(tarefa, &["id", "text", "period", "doneAt"])?;
        let id = tarefa.get("id").and_then(Js::as_str).ok_or(Tipo)?;
        exigir(id_valido(id) && !ids.contains(&id), Faixa)?;
        ids.push(id);
        texto_em(tarefa.get("period").ok_or(Tipo)?, &PERIODS)?;
        let feito = tarefa.get("doneAt").and_then(Js::as_num).filter(|n| n.is_finite()).ok_or(Tipo)?;
        exigir(feito >= 0.0, Faixa)?;
        let limpo = texto_de_objetivo(tarefa.get("text").and_then(Js::as_str).ok_or(Tipo)?);
        exigir(!limpo.is_empty() && comprimento(&limpo) <= MAX_TEXT, Faixa)?;
    }
    Ok(())
}

/// Confere o valor de uma chave já reconhecida como permitida.
fn conferir(chave: &str, valor: &Js) -> Conferencia {
    match chave {
        "appearance" => {
            let v = objeto(valor, &["palette", "density", "text", "motion"])?;
            for (campo, item) in v.entradas() {
                let s = item.as_str().ok_or(Tipo)?;
                exigir(valid_appearance(campo, s), Faixa)?;
            }
        }
        "rail" | "focusColumn" => {
            if let Some(c) = objeto(valor, &["collapsed"])?.get("collapsed") {
                booleano(c)?;
            }
        }
        "performanceProfile" => {
            if *valor != Js::Null {
                exigir(valor.as_str().is_some(), Tipo)?;
                exigir(valid_profile(Some(valor)), Faixa)?;
            }
        }
        "viewMode" => texto_em(valor, &VIEW_MODES)?,
        "accountCount" => numero_em(valor, &[3.0, 4.0])?,
        "notify" => {
            for (_, item) in objeto(valor, &NOTIFY)?.entradas() {
                booleano(item)?;
            }
        }
        "names" => {
            for nome in lista4(valor)? {
                if *nome == Js::Null {
                    continue; // Nome barrado pelo filtro nas versões 1.0 a 1.3.
                }
                let limpo = trim(nome.as_str().ok_or(Tipo)?);
                exigir(!limpo.is_empty() && comprimento(limpo) <= 24, Faixa)?;
            }
        }
        "colors" => {
            for cor in lista4(valor)? {
                let s = cor.as_str().ok_or(Tipo)?;
                exigir(s.len() == 7 && s.starts_with('#') && s.bytes().skip(1).all(|b| b.is_ascii_hexdigit()), Faixa)?;
            }
        }
        "zoom" | "zoomFull" => {
            for item in lista4(valor)? {
                let n = item.as_num().filter(|n| n.is_finite()).ok_or(Tipo)?;
                exigir((0.5..=2.0).contains(&n), Faixa)?;
            }
        }
        "browsers" => {
            for item in lista4(valor)? {
                texto_em(item, &BROWSER_IDS)?;
            }
        }
        "memory" => {
            let v = objeto(valor, &["enabled", "limitMb", "hours"])?;
            if let Some(x) = v.get("enabled") {
                booleano(x)?;
            }
            if let Some(x) = v.get("limitMb") {
                numero_em(x, &[400.0, 500.0, 600.0, 800.0, 1000.0])?;
            }
            if let Some(x) = v.get("hours") {
                numero_em(x, &[0.0, 0.5, 1.0, 2.0, 4.0, 6.0, 8.0, 12.0, 24.0])?;
            }
        }
        "objectives" => conferir_objetivos(valor)?,
        "order" => {
            let ids = lista4(valor)?;
            exigir(ids.iter().all(|i| i.as_num().is_some()), Tipo)?;
            exigir([0.0, 1.0, 2.0, 3.0].iter().all(|n| ids.iter().any(|i| i.as_num() == Some(*n))), Faixa)?;
        }
        "torreAuto" => {
            let v = objeto(valor, &["enabled", "alvo", "done", "hour", "remind", "remindHour"])?;
            for (campo, item) in v.entradas() {
                match campo.as_str() {
                    "enabled" | "remind" => quatro_booleanos(item)?,
                    "alvo" => {
                        for alvo in lista4(item)? {
                            numero_em(alvo, &TORRE_TARGETS)?;
                        }
                    }
                    "done" => {
                        for d in lista4(item)? {
                            let s = d.as_str().ok_or(Tipo)?;
                            exigir(s.is_empty() || dia(s), Faixa)?;
                        }
                    }
                    _ => {
                        for hora in lista4(item)? {
                            let n = hora.as_num().ok_or(Tipo)?;
                            exigir(n.fract() == 0.0 && (0.0..=23.0).contains(&n), Faixa)?;
                        }
                    }
                }
            }
        }
        "torreSwap" => {
            if let Some(x) = objeto(valor, &["enabled"])?.get("enabled") {
                quatro_booleanos(x)?;
            }
        }
        "url" => {
            let s = valor.as_str().ok_or(Tipo)?;
            exigir(game_url(s), Faixa)?;
        }
        "schedules" => {
            for item in lista4(valor)? {
                exigir(valid_schedule(item), Formato)?;
            }
        }
        "kick" => {
            let v = objeto(valor, &["priorityEnabled", "priority"])?;
            if let Some(x) = v.get("priorityEnabled") {
                booleano(x)?;
            }
            if let Some(x) = v.get("priority") {
                exigir(prioridade_valida(x.as_arr().ok_or(Tipo)?), Faixa)?;
            }
        }
        "periodSummary" => {
            objeto(valor, &["daily", "weekly", "hour"])?;
            exigir(valid_period_pref(Some(valor)), Formato)?;
        }
        "alertRules" => {
            exigir(valor.as_arr().is_some(), Tipo)?;
            exigir(valid_alert_rules(Some(valor)), Formato)?;
        }
        "updateChannel" => texto_em(valor, &["stable", "beta"])?,
        "shortcuts" => exigir(valid_shortcuts(Some(valor)), Formato)?,
        "quietHours" => {
            let v = objeto(valor, &["enabled", "start", "end"])?;
            let (Some(ligado), Some(de), Some(ate)) = (v.get("enabled"), v.get("start"), v.get("end")) else { return Err(Formato) };
            booleano(ligado)?;
            let (Some(de), Some(ate)) = (de.as_str(), ate.as_str()) else { return Err(Tipo) };
            exigir(minutes_of(de).is_some() && minutes_of(ate).is_some() && de != ate, Faixa)?;
        }
        "accountAlerts" => {
            for (_, item) in objeto(valor, &["windows", "remote"])?.entradas() {
                quatro_booleanos(item)?;
            }
        }
        "alerts" | "autoRecover" | "economy" | "trayMode" | "startWithWindows" | "lightMode" | "keepAwake" | "privateAlerts" | "miniReport" => {
            booleano(valor)?
        }
        _ => quatro_booleanos(valor)?,
    }
    Ok(())
}

/// `validatePreferences`: `""` se válido, senão a mensagem de recusa (sem valores do arquivo).
pub fn validate_preferences(preferencias: &Js) -> String {
    if !preferencias.is_obj() {
        return "Backup recusado: a lista de preferências está em um formato inválido.".into();
    }
    if preferencias.entradas().iter().any(|(k, _)| !permitida(k) && !legado(k)) {
        return DESCONHECIDA.into();
    }
    for (chave, valor) in preferencias.entradas() {
        if legado(chave) {
            continue;
        }
        if let Err(problema) = conferir(chave, valor) {
            let o_que = match problema {
                Tipo => "está com um valor de tipo inválido.",
                Faixa => "está com um valor fora do limite permitido.",
                Chave => "traz uma chave desconhecida.",
                Formato => "está em um formato inválido.",
            };
            return format!("Backup recusado: a configuração \"{}\" {o_que}", rotulo(chave));
        }
    }
    String::new()
}

/// `mergeInto`: preferências atuais com as chaves permitidas do backup por cima.
pub fn merge_into(salvo: Option<&Js>, preferencias: Option<&Js>) -> Js {
    let mut atual = match salvo {
        Some(v @ Js::Obj(_)) => v.clone(),
        _ => Js::Obj(Vec::new()),
    };
    let mut entrando = escolher(preferencias, &mut Estado::default(), false, false);
    if let Some(Js::Arr(nomes)) = entrando.get("names") {
        let resolvidos = nomes
            .iter()
            .enumerate()
            .map(|(i, nome)| {
                if *nome != Js::Null {
                    return nome.clone();
                }
                match atual.get("names").and_then(Js::as_arr).and_then(|a| a.get(i)) {
                    Some(Js::Str(s)) if !trim(s).is_empty() => Js::Str(s.clone()),
                    _ => Js::Null,
                }
            })
            .collect();
        entrando.set("names", Js::Arr(resolvidos));
    }
    if let Some(objetivos) = entrando.get("objectives") {
        if let Some(Js::Arr(tarefas)) = objetivos.get("tasks") {
            let mut novo = objetivos.clone();
            novo.set("tasks", Js::Arr(tarefas.iter().filter(|t| **t != Js::Null).cloned().collect()));
            entrando.set("objectives", novo);
        }
    }
    if let Some(kick) = entrando.get("kick") {
        let mut junto = Js::espalhar(atual.get("kick"));
        for (k, v) in kick.entradas() {
            junto.set(k, v.clone());
        }
        entrando.set("kick", junto);
    }
    for (k, v) in entrando.entradas() {
        atual.set(k, v.clone());
    }
    atual
}
