//! Porta de `src/estoque.js`: estoque de bolas, poções e revives por conta. O relógio entra
//! por parâmetro (`agora` em ms). Entradas hostis viram o estado vazio/seguro.
use crate::js::{self, Js};
use std::cmp::Ordering;
use std::collections::{HashMap, HashSet};

pub const VERSAO: f64 = 1.0;
pub const HORA_MS: f64 = 3_600_000.0;
pub const DIA_MS: f64 = 86_400_000.0;
pub const JANELA_CURTA_MS: f64 = HORA_MS;
pub const JANELA_LONGA_MS: f64 = 6.0 * HORA_MS;
pub const LACUNA_MAX_MS: f64 = 300_000.0;
const MAX_TEMPO: f64 = 253_402_300_799_000.0;
const MAX_QTD: f64 = 1e12;
const MAX_AMOSTRAS: usize = 2000;
const MAX_ITENS: usize = 200;
const MAX_LISTA: usize = 500;
const MAX_TEXTO_ESTADO: usize = 600_000;
const MIN_CONSUMO: f64 = 1e-9;
const LIMIAR_PADRAO_H: f64 = 24.0;
const LIMIAR_MAX_H: f64 = 8760.0;
const PROIBIDAS: [&str; 3] = ["__proto__", "constructor", "prototype"];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Chave {
    Bolas,
    Pocoes,
    Revives,
}

/// Na ordem do `GRUPOS` do original; `chave as usize` indexa os arrays por grupo.
pub const GRUPOS: [Chave; 3] = [Chave::Bolas, Chave::Pocoes, Chave::Revives];

impl Chave {
    pub fn nome(self) -> &'static str {
        ["bolas", "pocoes", "revives"][self as usize]
    }
    pub fn rotulo(self) -> &'static str {
        ["Bolas", "Poções", "Revives"][self as usize]
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Aviso {
    Zerado,
    Baixo,
    Desligado,
}

impl Aviso {
    pub fn nome(self) -> &'static str {
        match self {
            Aviso::Zerado => "zerado",
            Aviso::Baixo => "baixo",
            Aviso::Desligado => "desligado",
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Item {
    pub id: String,
    pub nome: String,
    pub qtd: f64,
}

impl Item {
    fn para_js(&self) -> Js {
        Js::obj([("id", self.id.as_str().into()), ("nome", self.nome.as_str().into()), ("qtd", self.qtd.into())])
    }
}

fn itens_js(itens: &[Item]) -> Js {
    Js::Arr(itens.iter().map(Item::para_js).collect())
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Amostra {
    pub at: f64,
    pub qtd: f64,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Grupo {
    pub ativo: bool,
    pub estoque: f64,
    pub itens: Vec<Item>,
    pub amostras: Vec<Amostra>,
    pub desligou_baixo: bool,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Estado {
    pub grupos: [Grupo; 3],
}

impl Estado {
    pub fn para_js(&self) -> Js {
        let grupo = |g: &Grupo| {
            let amostras = g.amostras.iter().map(|a| Js::obj([("at", a.at.into()), ("qtd", a.qtd.into())])).collect();
            Js::obj([
                ("ativo", g.ativo.into()),
                ("estoque", g.estoque.into()),
                ("itens", itens_js(&g.itens)),
                ("amostras", Js::Arr(amostras)),
                ("desligouBaixo", g.desligou_baixo.into()),
            ])
        };
        Js::obj([
            ("versao", VERSAO.into()),
            ("grupos", Js::Obj(GRUPOS.iter().map(|&c| (c.nome().to_string(), grupo(&self.grupos[c as usize]))).collect())),
        ])
    }
}

/// Grupo normalizado de uma leitura.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct GrupoLido {
    pub ativo: bool,
    pub estoque: f64,
    pub itens: Vec<Item>,
}

impl GrupoLido {
    pub fn para_js(&self) -> Js {
        Js::obj([("ativo", self.ativo.into()), ("estoque", self.estoque.into()), ("itens", itens_js(&self.itens))])
    }
}

fn tempo_valido(v: f64) -> bool {
    v.is_finite() && (0.0..=MAX_TEMPO).contains(&v)
}

fn limpar_nome(valor: Option<&Js>) -> String {
    let Some(texto) = valor.and_then(Js::as_str) else { return String::new() };
    let sem_controle: String = texto
        .chars()
        .map(|c| if matches!(c, '\u{0}'..='\u{1f}' | '\u{7f}'..='\u{9f}') { ' ' } else { c })
        .collect();
    js::cortar(js::trim(&sem_controle), 80)
}

fn so_digitos(s: &str, max: usize) -> bool {
    !s.is_empty() && s.len() <= max && s.bytes().all(|b| b.is_ascii_digit())
}

fn normalizar_qtd(valor: Option<&Js>) -> Option<f64> {
    let n = match valor? {
        Js::Num(n) => *n,
        Js::Str(s) if so_digitos(js::trim(s), 13) => js::trim(s).parse().ok()?,
        _ => return None,
    };
    (n.is_finite() && n >= 0.0).then(|| n.floor().min(MAX_QTD))
}

fn normalizar_id(valor: Option<&Js>) -> Option<String> {
    match valor? {
        Js::Num(n) => (js::inteiro_seguro(*n) && (0.0..=1e12).contains(n)).then(|| js::numero(*n)),
        Js::Str(texto) => {
            let s = js::trim(texto);
            if s.is_empty() || js::comprimento(s) > 40 || PROIBIDAS.contains(&s) {
                return None;
            }
            if so_digitos(s, 12) {
                return s.parse::<u64>().ok().map(|n| n.to_string());
            }
            s.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'.' | b'-')).then(|| s.to_string())
        }
        _ => None,
    }
}

/// Primeiro valor presente e diferente de `null`, como a cadeia `??`.
fn primeiro<'a>(obj: &'a Js, nomes: &[&str]) -> Option<&'a Js> {
    nomes.iter().filter_map(|n| obj.get(n)).find(|v| **v != Js::Null)
}

/// Chaves de um objeto como o original as percorre: corta em 500 e depois pula as proibidas.
fn chaves(campos: &[(String, Js)]) -> impl Iterator<Item = &(String, Js)> {
    campos.iter().take(MAX_LISTA).filter(|(k, _)| !PROIBIDAS.contains(&k.as_str()))
}

fn ler_lista_ids(valor: Option<&Js>) -> Vec<String> {
    let mut saida = Vec::new();
    let mut vistos = HashSet::new();
    let mut guardar = |bruto: &Js| {
        if let Some(id) = normalizar_id(Some(bruto)) {
            if vistos.insert(id.clone()) {
                saida.push(id);
            }
        }
    };
    match valor {
        Some(Js::Arr(itens)) => itens.iter().take(MAX_LISTA).for_each(&mut guardar),
        Some(Js::Obj(campos)) => {
            for (chave, v) in chaves(campos) {
                if !matches!(v, Js::Bool(false) | Js::Null) && v.as_num() != Some(0.0) {
                    guardar(&Js::Str(chave.clone()));
                }
            }
        }
        _ => {}
    }
    saida
}

fn ler_toggle(automation: Option<&Js>, nomes: &[&str]) -> Option<bool> {
    let automation = automation?;
    for nome in nomes {
        match automation.get(nome) {
            Some(Js::Bool(b)) => return Some(*b),
            Some(Js::Num(n)) if *n == 1.0 || *n == 0.0 => return Some(*n == 1.0),
            Some(Js::Str(s)) => match js::trim(s).to_lowercase().as_str() {
                "true" | "on" | "sim" | "1" | "ligado" => return Some(true),
                "false" | "off" | "nao" | "não" | "0" | "desligado" => return Some(false),
                _ => {}
            },
            _ => {}
        }
    }
    None
}

/// Só o nome sai do catálogo para o resultado (a categoria do original nunca é observada).
fn ler_catalogo(origem: Option<&Js>) -> HashMap<String, Option<String>> {
    let mut mapa = HashMap::new();
    let entradas: Vec<(Option<&str>, &Js)> = match origem {
        Some(Js::Arr(itens)) => itens.iter().take(MAX_LISTA).map(|v| (None, v)).collect(),
        Some(Js::Obj(campos)) => chaves(campos).map(|(k, v)| (Some(k.as_str()), v)).collect(),
        _ => Vec::new(),
    };
    for (chave, valor) in entradas {
        let montado;
        let bruto = match valor {
            Js::Str(nome) => {
                montado = Js::obj([("nome", nome.as_str().into())]);
                &montado
            }
            Js::Obj(_) => valor,
            _ => continue,
        };
        let chave = chave.map(Js::from);
        let Some(id) = normalizar_id(primeiro(bruto, &["id", "ballId", "itemId"]).or(chave.as_ref())) else { continue };
        mapa.entry(id).or_insert_with(|| {
            let nome = limpar_nome(primeiro(bruto, &["nome", "name", "label"]));
            (!nome.is_empty()).then_some(nome)
        });
    }
    mapa
}

const CAMPOS_QTD: [&str; 4] = ["qtd", "quantidade", "quantity", "count"];

fn ler_contagens(origem: Option<&Js>) -> HashMap<String, f64> {
    let mut mapa = HashMap::new();
    let mut guardar = |id: Option<&Js>, qtd: Option<&Js>| {
        if let (Some(id), Some(qtd)) = (normalizar_id(id), normalizar_qtd(qtd)) {
            mapa.insert(id, qtd);
        }
    };
    match origem {
        Some(Js::Arr(itens)) => {
            for item in itens.iter().take(MAX_LISTA) {
                guardar(primeiro(item, &["id", "ballId", "itemId", "chave"]), primeiro(item, &CAMPOS_QTD));
            }
        }
        Some(Js::Obj(campos)) => {
            for (chave, valor) in chaves(campos) {
                let chave = Js::Str(chave.clone());
                if matches!(valor, Js::Obj(_)) {
                    guardar(primeiro(valor, &["id", "ballId", "itemId"]).or(Some(&chave)), primeiro(valor, &CAMPOS_QTD));
                } else {
                    guardar(Some(&chave), Some(valor));
                }
            }
        }
        _ => {}
    }
    mapa
}

fn montar_grupo(
    ids: &[String],
    contagens: &HashMap<String, f64>,
    catalogo: &HashMap<String, Option<String>>,
    ligado: Option<bool>,
    padrao: &str,
) -> GrupoLido {
    let mut estoque = 0.0_f64;
    let itens = ids
        .iter()
        .map(|id| {
            let qtd = contagens.get(id).copied().unwrap_or(0.0);
            estoque = (estoque + qtd).min(MAX_QTD);
            let nome = catalogo.get(id).cloned().flatten().unwrap_or_else(|| format!("{padrao} {id}"));
            Item { id: id.clone(), nome, qtd }
        })
        .collect();
    GrupoLido { ativo: !ids.is_empty() && ligado.unwrap_or(true), estoque, itens }
}

/// Estado cru do jogo → grupos com a soma só dos IDs usados pela automação.
pub fn ler_entrada(entrada: &Js) -> [GrupoLido; 3] {
    if !matches!(entrada, Js::Obj(_)) {
        return Default::default();
    }
    let balls = ler_contagens(entrada.get("balls"));
    let items = ler_contagens(entrada.get("items"));
    let catalogo_bolas = ler_catalogo(entrada.get("catalogoBolas"));
    let catalogo_itens = ler_catalogo(entrada.get("itensNossos"));
    let a = entrada.get("automation").filter(|a| matches!(a, Js::Obj(_)));
    let ids = |nome: &str| ler_lista_ids(a.and_then(|a| a.get(nome)));
    let t_bolas = ler_toggle(a, &["lancar", "lancarBolas", "ballEnabled", "ballOn", "ballsEnabled", "usarBolas"]);
    let t_revives = ler_toggle(a, &["usarRevive", "usarRevives", "reviveEnabled", "reviveOn", "reviver", "revive"]);
    let t_pocoes = ler_toggle(a, &["usarPocao", "usarPocoes", "potionEnabled", "potionOn", "potion", "pocoes"]);
    [
        montar_grupo(&ids("ballIds"), &balls, &catalogo_bolas, t_bolas, "Bola"),
        montar_grupo(&ids("potionIds"), &items, &catalogo_itens, t_pocoes, "Item"),
        montar_grupo(&ids("reviveIds"), &items, &catalogo_itens, t_revives, "Item"),
    ]
}

pub fn ler_limiar_horas(config: &Js) -> f64 {
    let n = config.get("limiarHoras").and_then(Js::as_num).filter(|n| n.is_finite());
    n.unwrap_or(LIMIAR_PADRAO_H).clamp(0.0, LIMIAR_MAX_H)
}

pub fn estado_inicial() -> Estado {
    Estado::default()
}

fn sanear_itens(lista: Option<&Js>) -> Vec<Item> {
    let Some(Js::Arr(itens)) = lista else { return Vec::new() };
    itens
        .iter()
        .take(MAX_ITENS)
        .filter_map(|it| {
            let id = normalizar_id(it.get("id"))?;
            let qtd = normalizar_qtd(it.get("qtd"))?;
            let nome = limpar_nome(it.get("nome"));
            let nome = if nome.is_empty() { format!("Item {id}") } else { nome };
            Some(Item { id, nome, qtd })
        })
        .collect()
}

fn ultimas(mut amostras: Vec<Amostra>) -> Vec<Amostra> {
    let sobra = amostras.len().saturating_sub(MAX_AMOSTRAS);
    amostras.drain(..sobra);
    amostras
}

fn sanear_amostras(lista: Option<&Js>) -> Vec<Amostra> {
    let Some(Js::Arr(itens)) = lista else { return Vec::new() };
    let inicio = itens.len().saturating_sub(MAX_AMOSTRAS);
    let mut bons: Vec<Amostra> = itens[inicio..]
        .iter()
        .filter_map(|a| {
            let at = a.get("at").and_then(Js::as_num).filter(|at| tempo_valido(*at))?;
            Some(Amostra { at, qtd: normalizar_qtd(a.get("qtd"))? })
        })
        .collect();
    bons.sort_by(|x, y| x.at.partial_cmp(&y.at).unwrap_or(Ordering::Equal));
    let mut saida: Vec<Amostra> = Vec::with_capacity(bons.len());
    for b in bons {
        match saida.last_mut() {
            Some(ultima) if ultima.at == b.at => *ultima = b,
            _ => saida.push(b),
        }
    }
    ultimas(saida)
}

fn sanear_grupo(g: Option<&Js>) -> Grupo {
    let Some(g @ Js::Obj(_)) = g else { return Grupo::default() };
    Grupo {
        ativo: g.get("ativo") == Some(&Js::Bool(true)),
        estoque: normalizar_qtd(g.get("estoque")).unwrap_or(0.0),
        itens: sanear_itens(g.get("itens")),
        amostras: sanear_amostras(g.get("amostras")),
        desligou_baixo: g.get("desligouBaixo") == Some(&Js::Bool(true)),
    }
}

pub fn sanear(estado: &Js) -> Estado {
    let grupos = estado.get("grupos");
    Estado { grupos: GRUPOS.map(|c| sanear_grupo(grupos.and_then(|g| g.get(c.nome())))) }
}

pub fn serializar(estado: &Js) -> String {
    sanear(estado).para_js().stringify()
}

/// `desserializar` de um texto. Para um valor já lido, use [`sanear`].
pub fn desserializar(texto: &str) -> Estado {
    if js::comprimento(texto) > MAX_TEXTO_ESTADO {
        return Estado::default();
    }
    Js::parse(texto).map(|v| sanear(&v)).unwrap_or_default()
}

#[derive(Clone, Copy)]
struct Taxa {
    taxa: Option<f64>,
    coberto: f64,
}

const SEM_TAXA: Taxa = Taxa { taxa: None, coberto: 0.0 };

/// Consumo por hora numa janela deslizante. Lacunas > 5 min e reposições não entram.
fn taxa_janela(amostras: &[Amostra], agora: f64, janela: f64) -> Taxa {
    if amostras.len() < 2 || !tempo_valido(agora) {
        return SEM_TAXA;
    }
    let inicio = agora - janela;
    let (mut coberto, mut consumido) = (0.0, 0.0);
    for par in amostras.windows(2) {
        let (a, b) = (par[0], par[1]);
        if b.at > agora {
            break;
        }
        let dt = b.at - a.at;
        if dt <= 0.0 || dt > LACUNA_MAX_MS || b.qtd > a.qtd {
            continue;
        }
        let de = a.at.max(inicio);
        let ate = b.at.min(agora);
        if ate <= de {
            continue;
        }
        let fracao = (ate - de) / dt;
        coberto += ate - de;
        consumido += (a.qtd - b.qtd) * fracao;
    }
    if coberto <= 0.0 {
        return SEM_TAXA;
    }
    Taxa { taxa: Some(consumido / (coberto / HORA_MS)), coberto }
}

fn taxa_escolhida(curta: Taxa, longa: Taxa) -> Option<f64> {
    [curta.taxa, longa.taxa]
        .into_iter()
        .flatten()
        .find(|t| *t > MIN_CONSUMO)
        .or_else(|| (curta.taxa.is_some() || longa.taxa.is_some()).then_some(0.0))
}

/// Duração em português: "zerado" (zero exato), "menos de 1 h", "5 h 20 min", "9 dias".
pub fn formatar_duracao(ms: Option<f64>) -> String {
    let Some(ms) = ms.filter(|ms| ms.is_finite() && *ms >= 0.0) else { return "sem consumo medido".into() };
    if ms == 0.0 {
        return "zerado".into();
    }
    if ms < HORA_MS {
        return "menos de 1 h".into();
    }
    if ms < DIA_MS {
        let horas = js::numero((ms / HORA_MS).floor());
        let minutos = ((ms % HORA_MS) / 60_000.0).floor();
        return if minutos > 0.0 { format!("{horas} h {} min", js::numero(minutos)) } else { format!("{horas} h") };
    }
    let dias = (ms / DIA_MS).floor();
    format!("{} {}", js::numero(dias), if dias == 1.0 { "dia" } else { "dias" })
}

/// Cada leitor confirmado devolve `{ativo, itens:[{id,qtd}]}`; qualquer outra coisa é recusada.
pub type Leitor = Box<dyn Fn(&Js, &Js) -> Js + Send>;

/// Leitores por grupo, indexados por `Chave as usize`.
#[derive(Default)]
pub struct Leitores(pub [Option<Leitor>; 3]);

/// Registra uma leitura no instante `agora`. O estado recebido é saneado e nunca mutado.
pub fn registrar(estado: &Js, entrada: &Js, agora: f64, config: &Js) -> Estado {
    let s = sanear(estado);
    if !tempo_valido(agora) || !matches!(entrada, Js::Obj(_)) {
        return s;
    }
    registrar_grupos(s, ler_entrada(entrada), agora, ler_limiar_horas(config))
}

/// Ordem do `localeCompare` para o alfabeto dos IDs (`A-Z a-z 0-9 _ . -`): `_ - .`, dígitos,
/// letras sem diferenciar caixa; no empate, minúscula antes de maiúscula.
pub fn comparar_ids(a: &str, b: &str) -> Ordering {
    let primario = |c: u8| match c {
        b'_' => 1,
        b'-' => 2,
        b'.' => 3,
        b'0'..=b'9' => 10 + u16::from(c - b'0'),
        _ => 100 + u16::from(c.to_ascii_lowercase()),
    };
    a.bytes()
        .map(primario)
        .cmp(b.bytes().map(primario))
        .then_with(|| a.bytes().map(|c| c.is_ascii_uppercase()).cmp(b.bytes().map(|c| c.is_ascii_uppercase())))
}

fn ler_confirmado(chave: Chave, entrada: &Js, leitores: &Leitores) -> Option<GrupoLido> {
    let lista = entrada.get(if chave == Chave::Bolas { "balls" } else { "items" }).filter(|v| **v != Js::Null)?;
    let automation = entrada.get("automation").filter(|v| **v != Js::Null)?;
    let g = (leitores.0[chave as usize].as_ref()?)(lista, automation);
    let ativo = g.get("ativo")?.as_bool()?;
    let Some(Js::Arr(brutos)) = g.get("itens") else { return None };
    let qtd_ok = |it: &Js| {
        it.get("qtd").and_then(Js::as_num).is_some_and(|q| js::inteiro_seguro(q) && (0.0..=MAX_QTD).contains(&q))
    };
    if brutos.is_empty() || brutos.len() > MAX_ITENS || !brutos.iter().all(qtd_ok) {
        return None;
    }
    let mut itens = sanear_itens(g.get("itens"));
    if itens.iter().map(|it| it.id.as_str()).collect::<HashSet<_>>().len() != brutos.len() {
        return None;
    }
    itens.sort_by(|a, b| comparar_ids(&a.id, &b.id));
    let total = itens.iter().fold(0.0, |n, it| n + it.qtd);
    // Soma acima do teto rejeita o grupo inteiro: nada de total parcial silencioso.
    (total <= MAX_QTD).then_some(GrupoLido { ativo, estoque: total, itens })
}

/// Caminho estrito do monitor: sem apelidos e sem inferir "ligado". Ausência não é desligamento.
pub fn registrar_confirmado(estado: &Js, entrada: &Js, agora: f64, leitores: &Leitores) -> Estado {
    let mut s = sanear(estado);
    if !tempo_valido(agora) {
        return Estado::default();
    }
    let norm = GRUPOS.map(|chave| ler_confirmado(chave, entrada, leitores).unwrap_or_default());
    for (grupo, lido) in s.grupos.iter_mut().zip(&norm) {
        let mesma_selecao = !lido.itens.is_empty()
            && grupo.itens.len() == lido.itens.len()
            && grupo.itens.iter().zip(&lido.itens).all(|(a, b)| a.id == b.id);
        if !mesma_selecao {
            *grupo = Grupo::default(); // troca de seleção não é consumo
        }
    }
    registrar_grupos(s, norm, agora, LIMIAR_PADRAO_H)
}

/// Acrescenta a leitura à série; reposição (estoque subiu) recomeça. Relógio atrás não empilha.
fn empilhar(amostras: &mut Vec<Amostra>, agora: f64, qtd: f64) {
    let ultima = amostras.last().copied();
    if ultima.is_none_or(|u| agora >= u.at) {
        if ultima.is_some_and(|u| qtd > u.qtd) {
            amostras.clear();
        }
        amostras.push(Amostra { at: agora, qtd });
    }
}

fn registrar_grupos(s: Estado, norm: [GrupoLido; 3], agora: f64, limiar_horas: f64) -> Estado {
    let limiar = limiar_horas * HORA_MS;
    let corte = agora - (JANELA_LONGA_MS + LACUNA_MAX_MS);
    let mut anteriores = s.grupos.into_iter();
    let grupos = norm.map(|novo| {
        let prev = anteriores.next().unwrap_or_default();
        let mut amostras = Vec::new();
        let mut desligou_baixo = false;
        if novo.ativo {
            if prev.ativo {
                amostras = prev.amostras;
            }
            empilhar(&mut amostras, agora, novo.estoque);
            let mut velhas = 0;
            while amostras.len() - velhas > 2 && amostras[velhas].at < corte && amostras[velhas + 1].at < corte {
                velhas += 1;
            }
            amostras.drain(..velhas);
            amostras = ultimas(amostras);
        } else if prev.ativo {
            let mut lista = prev.amostras;
            empilhar(&mut lista, agora, novo.estoque);
            let consumo = taxa_escolhida(
                taxa_janela(&lista, agora, JANELA_CURTA_MS),
                taxa_janela(&lista, agora, JANELA_LONGA_MS),
            );
            let duracao = if novo.estoque <= 0.0 {
                Some(0.0)
            } else {
                consumo.filter(|c| *c > MIN_CONSUMO).map(|c| novo.estoque / c * HORA_MS)
            };
            desligou_baixo = novo.estoque <= 0.0 || duracao.is_some_and(|d| d < limiar);
        }
        Grupo { ativo: novo.ativo, estoque: novo.estoque, itens: novo.itens, amostras, desligou_baixo }
    });
    Estado { grupos }
}

#[derive(Clone, Debug, PartialEq)]
pub struct GrupoRelatorio {
    pub ativo: bool,
    pub estoque: f64,
    pub itens: Vec<Item>,
    pub consumo_hora_1h: Option<f64>,
    pub consumo_hora_6h: Option<f64>,
    pub coberto_ms_1h: f64,
    pub coberto_ms_6h: f64,
    pub consumo_hora: Option<f64>,
    pub duracao_ms: Option<f64>,
    pub duracao_texto: String,
    pub aviso: Option<Aviso>,
    pub aviso_texto: Option<String>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Relatorio {
    /// `None` quando o relógio recebido não serve.
    pub agora: Option<f64>,
    pub limiar_horas: f64,
    pub grupos: [GrupoRelatorio; 3],
}

impl Relatorio {
    /// Avisos na ordem dos grupos.
    pub fn avisos(&self) -> impl Iterator<Item = (Chave, Aviso, &str)> {
        GRUPOS.iter().filter_map(|&c| {
            let g = &self.grupos[c as usize];
            Some((c, g.aviso?, g.aviso_texto.as_deref()?))
        })
    }

    pub fn para_js(&self) -> Js {
        let grupo = |g: &GrupoRelatorio| {
            Js::obj([
                ("ativo", g.ativo.into()),
                ("estoque", g.estoque.into()),
                ("itens", itens_js(&g.itens)),
                ("consumoHora1h", g.consumo_hora_1h.into()),
                ("consumoHora6h", g.consumo_hora_6h.into()),
                ("cobertoMs1h", g.coberto_ms_1h.into()),
                ("cobertoMs6h", g.coberto_ms_6h.into()),
                ("consumoHora", g.consumo_hora.into()),
                ("duracaoMs", g.duracao_ms.into()),
                ("duracaoTexto", g.duracao_texto.as_str().into()),
                ("semConsumo", g.duracao_ms.is_none().into()),
                ("aviso", g.aviso.map(Aviso::nome).into()),
                ("avisoTexto", g.aviso_texto.clone().into()),
            ])
        };
        let avisos = self
            .avisos()
            .map(|(c, tipo, texto)| Js::obj([("grupo", c.nome().into()), ("tipo", tipo.nome().into()), ("texto", texto.into())]))
            .collect();
        Js::obj([
            ("versao", VERSAO.into()),
            ("agora", self.agora.into()),
            ("limiarHoras", self.limiar_horas.into()),
            ("limiarMs", (self.limiar_horas * HORA_MS).into()),
            ("grupos", Js::Obj(GRUPOS.iter().map(|&c| (c.nome().to_string(), grupo(&self.grupos[c as usize]))).collect())),
            ("avisos", Js::Arr(avisos)),
        ])
    }
}

/// Consulta pura no instante `agora`.
pub fn calcular(estado: &Js, agora: f64, config: &Js) -> Relatorio {
    let limiar_horas = ler_limiar_horas(config);
    let s = sanear(estado);
    let tempo_ok = tempo_valido(agora);
    let limiar = limiar_horas * HORA_MS;
    let mut anteriores = s.grupos.into_iter();
    let grupos = GRUPOS.map(|chave| {
        let g = anteriores.next().unwrap_or_default();
        let (curta, longa) = if tempo_ok {
            (taxa_janela(&g.amostras, agora, JANELA_CURTA_MS), taxa_janela(&g.amostras, agora, JANELA_LONGA_MS))
        } else {
            (SEM_TAXA, SEM_TAXA)
        };
        let consumo_hora = tempo_ok.then(|| taxa_escolhida(curta, longa)).flatten();
        let duracao_ms = if g.estoque <= 0.0 {
            Some(0.0)
        } else {
            consumo_hora.filter(|c| *c > MIN_CONSUMO).map(|c| (g.estoque / c * HORA_MS).min(js::MAX_SEGURO))
        };
        let duracao_texto = formatar_duracao(duracao_ms);
        let aviso = if !g.ativo {
            (g.desligou_baixo && tempo_ok).then_some(Aviso::Desligado)
        } else if g.estoque <= 0.0 {
            Some(Aviso::Zerado)
        } else {
            duracao_ms.is_some_and(|d| d < limiar).then_some(Aviso::Baixo)
        };
        let rotulo = chave.rotulo().to_lowercase();
        let aviso_texto = aviso.map(|a| match a {
            Aviso::Zerado => format!("Estoque de {rotulo} zerado."),
            Aviso::Baixo => format!("Estoque de {rotulo} acaba em {duracao_texto}."),
            Aviso::Desligado => format!("Automação de {rotulo} desligou com estoque baixo."),
        });
        GrupoRelatorio {
            ativo: g.ativo,
            estoque: g.estoque,
            itens: g.itens,
            consumo_hora_1h: curta.taxa,
            consumo_hora_6h: longa.taxa,
            coberto_ms_1h: curta.coberto,
            coberto_ms_6h: longa.coberto,
            consumo_hora,
            duracao_ms,
            duracao_texto,
            aviso,
            aviso_texto,
        }
    });
    Relatorio { agora: tempo_ok.then_some(agora), limiar_horas, grupos }
}
