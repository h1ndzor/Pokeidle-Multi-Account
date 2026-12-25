//! Porta de `src/hunt-v2.js`: o motor do Auto-hunt V2. Lê a `/hunt`, decide, avisa e, com
//! consentimento, pede a troca ao executor depois de duas leituras coerentes.

use crate::hunt_executor::{Executor, Pedido};
use crate::hunt_leitor::Leitor;
use crate::js::{as_f64, campo, numero, refere, safe_integer, sim, texto, verdade};
use crate::mundo::{Diagnostico, Falha, Mundo};
use hunt::auto_hunt::{valid_slug, FRESH};
use hunt::decisao::{decidir, CARENCIA_MAX, CARENCIA_MIN, PADROES};
use hunt::{cotas, evento, intervalo, ranking};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::sync::Arc;

const CONTAS: usize = 4;
const VALIDADE_LEITURA: i64 = 10_000;
const VALIDADE_RESULTADO: i64 = 45_000;
const MAX_AVISOS: usize = 500;

/// Preferência inicial de cada conta.
pub fn padroes() -> Value {
    json!({
        "sugerirHunt": false,
        "plano": PADROES.plano,
        "modo": PADROES.modo,
        "limiarXpEvento": PADROES.limiar_xp_evento as i64,
        "restanteMinimoEvento": PADROES.restante_minimo_evento as i64,
        "carencia": PADROES.carencia_minima as i64,
    })
}

fn inteiro(v: &Value, min: f64, max: f64) -> bool {
    as_f64(v).is_some_and(|n| n.fract() == 0.0 && n >= min && n <= max)
}

/// Contrato completo: exatamente os seis campos, todos no tipo e na faixa.
fn valida(p: &Value) -> bool {
    p.as_object().is_some_and(|o| o.len() == 6)
        && campo(p, "sugerirHunt").is_boolean()
        && matches!(texto(p, "modo"), Some("trocar" | "sugerir"))
        && matches!(texto(p, "plano"), Some("xp" | "farm"))
        && inteiro(campo(p, "limiarXpEvento"), 0.0, evento::MAX_BONUS)
        && inteiro(campo(p, "restanteMinimoEvento"), 0.0, evento::MAX_RESTA)
        && inteiro(campo(p, "carencia"), CARENCIA_MIN, CARENCIA_MAX)
}

/// `comando(value)`: conta de 0 a 3 mais a preferência completa.
pub fn comando(valor: &Value) -> bool {
    let Some(o) = valor.as_object() else { return false };
    let mut pref = o.clone();
    let Some(id) = pref.remove("id") else { return false };
    inteiro(&id, 0.0, 3.0) && valida(&Value::Object(pref))
}

/// `carregar(saved)`: quatro linhas `{pref, intervalo, cotas}` saneadas. O consentimento de troca
/// nunca vem do disco: o modo volta sempre como "sugerir".
pub fn carregar(salvo: &Value) -> Vec<Value> {
    (0..CONTAS)
        .map(|id| {
            let linha = match salvo {
                Value::Array(a) => a.get(id),
                _ => salvo.get(id.to_string()),
            };
            let linha = linha.unwrap_or(&Value::Null);
            let mut pref = Some(campo(linha, "pref")).filter(|p| valida(p)).cloned().unwrap_or_else(padroes);
            pref["modo"] = "sugerir".into();
            let mut cota = cotas::sanear(campo(linha, "cotas"));
            cota["ultimaAmostra"] = Value::Null;
            cota["ultimoObjetivo"] = Value::Null;
            json!({ "pref": pref, "intervalo": intervalo::sanear(campo(linha, "intervalo")), "cotas": cota })
        })
        .collect()
}

fn esperar(motivo: &str, objetivo: Option<&str>) -> Value {
    json!({ "acao": "esperar", "objetivo": objetivo, "destino": null, "motivo": motivo })
}

/// Condições para ler e agir: conta na hunt, conectada, com leitura recente e sem nada no caminho.
fn pronta(x: &Value, agora: i64) -> bool {
    let recente = |k: &str| {
        numero(x, k).is_some_and(|t| t <= agora as f64 && agora as f64 - t < FRESH)
    };
    ["active", "inSchedule", "online", "welcomed"].iter().all(|k| sim(x, k))
        && refere(x, "document").is_some()
        && refere(x, "connection").is_some()
        && recente("frameAt")
        && recente("readAt")
        && texto(x, "place") == Some("hunt")
        && valid_slug(campo(x, "slug"))
        && safe_integer(campo(x, "xp"))
        && numero(x, "xp").is_some_and(|n| n >= 0.0)
        && !["locked", "tower", "towerPending", "arena", "mystic", "safari", "home", "busy", "expanded", "problem", "modal"]
            .iter()
            .any(|k| sim(x, k))
}

fn melhor(linhas: &Value, objetivo: Option<&str>) -> Value {
    match objetivo {
        Some("xp") => ranking::melhor_por(linhas, &"xp".into(), None),
        Some("farm") => ranking::melhor_outland(linhas, None),
        _ => Value::Null,
    }
}

/// `analisar(row, sinal, x, agora)`.
fn analisar(linha: &Value, sinal: &Value, x: &Value, agora: i64) -> Value {
    let linhas = campo(sinal, "ranking");
    if !sim(sinal, "legivel") || linhas.as_array().map_or(true, Vec::is_empty) {
        return esperar("Sem evento ou ranking confiável", None);
    }
    let (ev, p) = (campo(sinal, "evento"), &linha["pref"]);
    let n = |v: &Value, k: &str| numero(v, k).unwrap_or(0.0);
    let evento_xp = sim(ev, "ativo")
        && n(ev, "bonusXp") >= n(p, "limiarXpEvento")
        && n(ev, "restaSegundos") >= n(p, "restanteMinimoEvento");
    let objetivo = if texto(p, "plano") == Some("xp") || evento_xp { "xp" } else { "farm" };
    let alvo = melhor(linhas, Some(objetivo));
    if !valid_slug(campo(&alvo, "slug")) || !sim(&alvo, if objetivo == "xp" { "xpH" } else { "abatesH" }) {
        return esperar("Sem destino confiável", Some(objetivo));
    }
    if texto(p, "modo") == Some("trocar") {
        let sem_numero = |r: &Value| ranking::eh_outland(r) && !sim(r, "outland");
        if !sim(x, "switchEnabled")
            || !sim(sinal, "confiavel")
            || (objetivo == "farm" && linhas.as_array().unwrap().iter().any(sem_numero))
        {
            return esperar("Troca sem confirmação suficiente", Some(objetivo));
        }
        let limite = intervalo::pode(&linha["intervalo"], &agora.into(), &json!({ "intervaloMinimo": p["carencia"] }));
        if !sim(&limite, "permitido") {
            let motivo = if texto(&limite, "motivo") == Some("intervalo") { "Carência entre trocas" } else { "Limite de trocas" };
            return esperar(motivo, Some(objetivo));
        }
    }
    let mut config = p.clone();
    config["carenciaMinima"] = p["carencia"].clone();
    let mut d = decidir(&json!({
        "config": config, "evento": ev, "ranking": linhas, "agora": agora, "atual": campo(x, "slug"), "estado": {}
    }));
    d["objetivo"] = objetivo.into();
    d
}

/// Uma leitura em andamento: o retrato, a hora e a revisão de quando ela começou.
#[derive(Clone)]
struct Inicio {
    x: Value,
    em: i64,
    rev: u64,
}

impl Inicio {
    /// `mesmo(y, t)`: ainda é a mesma página, documento, conexão e hunt, dentro de 10 s.
    fn mesmo(&self, y: &Value, t: i64, rev: u64) -> bool {
        rev == self.rev
            && t >= self.em
            && t - self.em < VALIDADE_LEITURA
            && ["wc", "document", "base", "connection", "slug"].iter().all(|k| campo(y, k) == campo(&self.x, k))
            && pronta(y, t)
    }
}

struct Anterior {
    conexao: Value,
    slug: Value,
    objetivo: Option<String>,
    evento: Value,
    destino: Value,
    em: i64,
}

struct Resultado {
    em: i64,
    evento: Value,
    decisao: Value,
}

#[derive(Default)]
struct Vaga {
    avisos: HashSet<String>,
    rev: u64,
    /// Senha desta conta **neste motor**, trocada quando a preferência muda ou a troca é retirada.
    permissao: Senha,
    nulas: u64,
    pendente: Option<Inicio>,
    resultado: Option<Resultado>,
    anterior: Option<Anterior>,
}

/// Identidade que não se repete: vale o endereço, não o conteúdo. Enquanto uma caixa ou um
/// consentimento guardar a senha, nenhuma outra (nem de outro motor) pode ter o mesmo endereço.
/// Um contador não serve: todo motor novo começaria do mesmo número.
#[derive(Clone, Debug)]
struct Senha(Arc<()>);

impl Senha {
    fn nova() -> Self {
        Senha(Arc::new(()))
    }

    fn mesma(&self, outra: &Senha) -> bool {
        Arc::ptr_eq(&self.0, &outra.0)
    }
}

impl Default for Senha {
    fn default() -> Self {
        Senha::nova()
    }
}

/// A caixa de aviso da troca automática aberta para uma conta, com a preferência daquele instante.
#[derive(Debug)]
pub struct Caixa {
    permissao: Senha,
}

impl Caixa {
    /// A pessoa clicou em "Permitir trocas". Só o código da caixa chama isto, depois de conferir que
    /// a conta é a mesma, o Auto-hunt segue ligado e o app não está bloqueado nem fechando.
    /// Cancelar é largar a caixa.
    pub fn permitir(self) -> Consentimento {
        Consentimento(self)
    }
}

/// Prova de que a pessoa confirmou a troca automática **desta** conta. Vale uma vez, só no motor que
/// abriu a caixa e só enquanto a preferência da conta for a mesma de quando ela abriu.
#[derive(Debug)]
pub struct Consentimento(Caixa);

pub struct Motor {
    linhas: Vec<Value>,
    vagas: Vec<Vaga>,
    leitor: Leitor,
    /// Pedido de leitura → conta.
    leituras: HashMap<u64, usize>,
}

/// O pedido de troca que o executor confere de novo antes de navegar.
struct Troca<'a> {
    linhas: &'a mut Vec<Value>,
    id: usize,
    inicio: &'a Inicio,
    rev: u64,
    sinal: &'a Value,
    evento: &'a Value,
    decisao: &'a Value,
    aceito: bool,
}

impl Pedido for Troca<'_> {
    fn destino(&self) -> &str {
        texto(self.decisao, "destino").unwrap_or("")
    }

    fn valido(&mut self, amostra: &Value, t: i64) -> bool {
        if !self.inicio.mesmo(amostra, t, self.rev) {
            return false;
        }
        let mut sinal = self.sinal.clone();
        if sim(self.evento, "ativo") {
            let passou = (t - self.inicio.em).div_euclid(1000) as f64;
            let resta = numero(self.evento, "restaSegundos").unwrap_or(0.0) - passou;
            if resta <= 0.0 {
                return false;
            }
            sinal["evento"]["restaSegundos"] = resta.into();
        }
        let nova = analisar(&self.linhas[self.id], &sinal, amostra, t);
        texto(&nova, "acao") == Some("trocar")
            && campo(&nova, "objetivo") == campo(self.decisao, "objetivo")
            && campo(&nova, "destino") == campo(self.decisao, "destino")
    }

    fn aceito(&mut self, m: &mut dyn Mundo, t: i64) -> Result<(), Falha> {
        self.aceito = true;
        let linha = &mut self.linhas[self.id];
        linha["intervalo"] = intervalo::registrar_aceite(&linha["intervalo"], &t.into(), &Value::Null);
        m.gravar_linhas(self.linhas)
    }
}

impl Motor {
    /// Aceita as linhas gravadas ou o resultado de `carregar`: passa tudo por `carregar` de novo.
    /// "trocar" escrito numa linha nunca vale como consentimento; ele só entra por `configurar`.
    pub fn novo(linhas: Vec<Value>) -> Self {
        let linhas = carregar(&Value::Array(linhas));
        let vagas = linhas.iter().map(|_| Vaga::default()).collect();
        Motor { linhas, vagas, leitor: Leitor::novo(), leituras: HashMap::new() }
    }

    /// Linhas atuais, para gravar junto com o resto da configuração.
    pub fn linhas(&self) -> &[Value] {
        &self.linhas
    }

    pub fn preferencia(&self, id: usize) -> Option<&Value> {
        self.linhas.get(id).map(|l| &l["pref"])
    }

    /// Descarta o que estava em curso ou calculado para a conta.
    pub fn interromper(&mut self, id: usize) {
        let Some(s) = self.vagas.get_mut(id) else { return };
        s.rev += 1;
        s.resultado = None;
        s.anterior = None;
        self.linhas[id]["cotas"]["ultimaAmostra"] = Value::Null;
    }

    /// Abre a pergunta da troca automática. `None` = conta inexistente.
    pub fn abrir_caixa(&self, id: usize) -> Option<Caixa> {
        self.vagas.get(id).map(|s| Caixa { permissao: s.permissao.clone() })
    }

    /// A preferência mudou: descarta o que estava em curso e as caixas abertas.
    fn preferencia_mudou(&mut self, id: usize) {
        self.vagas[id].permissao = Senha::nova();
        self.interromper(id);
    }

    /// Muda a preferência e grava. O modo "trocar" exige o consentimento da própria conta, a cada
    /// vez; sem ele nada muda. Falha ao gravar devolve erro e a preferência antiga, menos no que a
    /// pessoa desligou: isso vale já, na memória. (O JS religava e seguia trocando de hunt.)
    /// Desligar as sugestões retira também a troca, sem pedir consentimento. (O `main.js` recusa
    /// `sugerirHunt: false` com `modo: "trocar"`, que é o que a tela manda, e a troca continua.)
    pub fn configurar(
        &mut self,
        m: &mut dyn Mundo,
        id: usize,
        pref: &Value,
        consentimento: Option<Consentimento>,
    ) -> Result<(), String> {
        if !valida(pref) || id >= self.linhas.len() {
            return Err("Conta ou preferência inválida".into());
        }
        let mut pref = pref.clone();
        if !sim(&pref, "sugerirHunt") {
            pref["modo"] = "sugerir".into();
        }
        let trocar = texto(&pref, "modo") == Some("trocar");
        let vale = |c: Consentimento| c.0.permissao.mesma(&self.vagas[id].permissao);
        if trocar && !consentimento.is_some_and(vale) {
            return Err("Confirme a troca automática nesta conta.".into());
        }
        let antiga = std::mem::replace(&mut self.linhas[id]["pref"], pref.clone());
        if m.gravar_linhas(&self.linhas).is_err() {
            let mut volta = antiga.clone();
            if !sim(&pref, "sugerirHunt") {
                volta["sugerirHunt"] = false.into();
            }
            if !trocar {
                volta["modo"] = "sugerir".into();
            }
            let desligou = volta != antiga;
            self.linhas[id]["pref"] = volta;
            if !desligou {
                return Err("Falha ao salvar a preferência.".into());
            }
            self.preferencia_mudou(id);
            return Err("Desligado até fechar o app, mas a preferência não foi salva.".into());
        }
        self.preferencia_mudou(id);
        Ok(())
    }

    /// Desligar o Auto-hunt da conta retira o consentimento de troca (o que o `main.js` faz em
    /// `auto-hunt`). Não grava: quem desliga grava a configuração inteira.
    pub fn revogar_troca(&mut self, id: usize) {
        if let Some(l) = self.linhas.get_mut(id) {
            l["pref"]["modo"] = "sugerir".into();
            self.preferencia_mudou(id);
        }
    }

    /// Estado para a tela: preferência, leituras nulas, evento, minutos de hoje e melhor hunt.
    pub fn estado(&self, m: &dyn Mundo, id: usize) -> Value {
        let (Some(linha), Some(s)) = (self.linhas.get(id), self.vagas.get(id)) else { return Value::Null };
        let agora = m.agora();
        let atual = s.resultado.as_ref().filter(|r| agora >= r.em && agora - r.em < VALIDADE_RESULTADO);
        let hoje = cotas::registrar(&linha["cotas"], &json!({ "agora": agora, "objetivo": null }), &Value::Null);
        let minutos: serde_json::Map<String, Value> = campo(&hoje, "acumulado")
            .as_object()
            .into_iter()
            .flatten()
            .map(|(k, v)| (k.clone(), ((v.as_f64().unwrap_or(0.0) / 60_000.0).floor() as i64).into()))
            .collect();
        let mut e = linha["pref"].clone();
        e["leiturasNulas"] = s.nulas.into();
        e["evento"] = atual.map_or_else(|| evento::parse_evento(&Value::Null), |r| r.evento.clone());
        e["minutosHoje"] = minutos.into();
        e["melhorHunt"] = atual.map_or_else(
            || esperar(if sim(&linha["pref"], "sugerirHunt") { "Aguardando leitura segura" } else { "Desligado" }, None),
            |r| r.decisao.clone(),
        );
        e
    }

    /// `tick(id)`: começa uma leitura, se a conta estiver pronta e o executor livre.
    pub fn tique(&mut self, m: &mut dyn Mundo, ex: &mut Executor, id: usize) -> Result<(), Falha> {
        let Some(s) = self.vagas.get(id) else { return Err(Falha) };
        if !sim(&self.linhas[id]["pref"], "sugerirHunt") || s.pendente.is_some() {
            return Ok(());
        }
        let em = m.agora();
        let x = m.ler(id, ex.dono())?;
        if !pronta(&x, em) || !ex.disponivel(id) {
            self.interromper(id);
            return Ok(());
        }
        self.vagas[id].pendente = Some(Inicio { x: x.clone(), em, rev: self.vagas[id].rev });
        let (wc, documento) = (refere(&x, "wc"), refere(&x, "document"));
        match self.leitor.ler(m, wc.as_deref(), texto(&x, "base"), documento.as_deref()) {
            Some(pedido) => {
                self.leituras.insert(pedido, id);
            }
            None => self.continuar(m, ex, id, Value::Null),
        }
        Ok(())
    }

    /// Resposta de `Roteiro::Coletar`.
    pub fn leitura_respondeu(&mut self, m: &mut dyn Mundo, ex: &mut Executor, pedido: u64, resposta: Result<Value, Falha>) {
        let id = self.leituras.remove(&pedido);
        if let (Some(sinal), Some(id)) = (self.leitor.respondeu(m, pedido, resposta), id) {
            self.continuar(m, ex, id, sinal);
        }
    }

    /// Alarme `Leitura`: dez segundos sem resposta.
    pub fn leitura_expirou(&mut self, m: &mut dyn Mundo, ex: &mut Executor, pedido: u64) {
        if self.leitor.expirou(pedido) {
            if let Some(id) = self.leituras.remove(&pedido) {
                self.continuar(m, ex, id, Value::Null);
            }
        }
    }

    fn continuar(&mut self, m: &mut dyn Mundo, ex: &mut Executor, id: usize, sinal: Value) {
        let Some(inicio) = self.vagas[id].pendente.take() else { return };
        if self.avancar(m, ex, id, &inicio, &sinal).is_err() {
            self.interromper(id);
            m.diagnosticar(id, Diagnostico::Falha);
        }
    }

    fn avancar(&mut self, m: &mut dyn Mundo, ex: &mut Executor, id: usize, inicio: &Inicio, sinal: &Value) -> Result<(), Falha> {
        if sinal.is_null() {
            self.vagas[id].nulas += 1;
            m.diagnosticar(id, Diagnostico::Nula(self.vagas[id].nulas));
        }
        let y = m.ler(id, ex.dono())?;
        let agora = m.agora();
        let rev = self.vagas[id].rev;
        if !inicio.mesmo(&y, agora, rev) || !ex.disponivel(id) {
            self.interromper(id);
            return Ok(());
        }
        let mut decisao = analisar(&self.linhas[id], sinal, &y, agora);
        if texto(&decisao, "motivo") == Some("Limite de trocas") {
            m.diagnosticar(id, Diagnostico::Limite);
        }
        let ev = match campo(sinal, "evento") {
            Value::Null => evento::parse_evento(&Value::Null),
            e => e.clone(),
        };
        // Não creditar o destino apenas sugerido. Só entre observações da mesma hunt, na mesma
        // conexão e com objetivo correspondente.
        let (conexao, slug) = (campo(&inicio.x, "connection"), campo(&inicio.x, "slug"));
        let alvo = melhor(campo(sinal, "ranking"), texto(&decisao, "objetivo"));
        let anterior = self.vagas[id].anterior.take().filter(|a| &a.conexao == conexao && &a.slug == slug);
        let objetivo = texto(&decisao, "objetivo").filter(|_| campo(&alvo, "slug") == slug).map(str::to_string);
        let creditar = anterior.as_ref().and_then(|a| a.objetivo.as_ref()).filter(|o| Some(*o) == objetivo.as_ref());
        self.linhas[id]["cotas"] =
            cotas::registrar(&self.linhas[id]["cotas"], &json!({ "agora": agora, "objetivo": creditar }), &Value::Null);
        let destino = campo(&decisao, "destino").clone();
        self.vagas[id].anterior =
            Some(Anterior { conexao: conexao.clone(), slug: slug.clone(), objetivo, evento: ev.clone(), destino: destino.clone(), em: agora });
        match texto(&decisao, "acao") {
            Some("sugerir") => {
                let nome = destino.as_str().unwrap_or("").to_string();
                let avisos = &mut self.vagas[id].avisos;
                if avisos.len() < MAX_AVISOS && avisos.insert(nome.clone()) {
                    m.alertar(id, &format!("Melhor hunt agora: {nome} · {}", texto(&decisao, "motivo").unwrap_or("")));
                }
            }
            Some("trocar") => {
                let motivo = if anterior.is_some_and(|a| coerente(&a, &destino, &ev, agora)) {
                    let mut pedido =
                        Troca { linhas: &mut self.linhas, id, inicio, rev, sinal, evento: &ev, decisao: &decisao, aceito: false };
                    let r = ex.observar(m, id, false, Some(&mut pedido))?;
                    (!pedido.aceito || r.pausado).then_some(r.motivo)
                } else {
                    // Exigir duas leituras coerentes e relógio em movimento antes de sair.
                    Some("Confirmando sinais da /hunt".to_string())
                };
                if let Some(motivo) = motivo {
                    decisao = esperar(&motivo, texto(&decisao, "objetivo"));
                }
            }
            _ => {}
        }
        self.vagas[id].resultado = Some(Resultado { em: agora, evento: ev, decisao });
        Ok(())
    }
}

/// A leitura anterior sustenta esta? Mesmo destino, de 15 a 45 s depois, mesmo evento e, com evento
/// ativo, relógio andando junto com o nosso (folga de 5 s).
fn coerente(a: &Anterior, destino: &Value, ev: &Value, agora: i64) -> bool {
    let tempo = agora - a.em;
    let resta = |e: &Value| numero(e, "restaSegundos").unwrap_or(0.0);
    &a.destino == destino
        && (15_000..=45_000).contains(&tempo)
        && verdade(campo(&a.evento, "ativo")) == sim(ev, "ativo")
        && numero(&a.evento, "bonusXp") == numero(ev, "bonusXp")
        && (!sim(ev, "ativo") || (resta(&a.evento) - resta(ev) - tempo as f64 / 1000.0).abs() <= 5.0)
}
