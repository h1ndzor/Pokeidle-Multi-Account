//! O mesmo mundo simulado de `gerar-comum.cjs`, agora repetindo os passos congelados em Rust.
#![allow(dead_code)]
use jogo::hunt_executor::*;
use jogo::hunt_v2::{self, Consentimento, Motor};
use jogo::mundo::*;
use serde_json::{json, Value};
use std::collections::HashMap;

pub const INICIO: i64 = 1_796_475_600_000; // 2026-12-05T13:00:00Z

/// Igualdade de JSON com os números do JS (1 e 1.0 são o mesmo).
pub fn igual(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(x), Value::Number(y)) => x.as_f64() == y.as_f64(),
        (Value::Array(x), Value::Array(y)) => x.len() == y.len() && x.iter().zip(y).all(|(a, b)| igual(a, b)),
        (Value::Object(x), Value::Object(y)) => {
            x.len() == y.len() && x.iter().all(|(k, a)| y.get(k).is_some_and(|b| igual(a, b)))
        }
        _ => a == b,
    }
}

pub fn fixture(texto: &str) -> Value {
    serde_json::from_str(texto).unwrap()
}

pub fn s<'a>(v: &'a Value, k: &str) -> &'a str {
    v[k].as_str().unwrap_or("")
}

pub fn n(v: &Value, k: &str) -> i64 {
    v[k].as_i64().unwrap_or(0)
}

pub fn mesclar(alvo: &mut Value, campos: &Value) {
    for (k, v) in campos.as_object().into_iter().flatten() {
        alvo[k] = v.clone();
    }
}

struct Falsa {
    url: String,
    quadro: String,
    carregando: bool,
    destruida: bool,
    navegar_lanca: bool,
    script_lanca: bool,
}

impl Default for Falsa {
    fn default() -> Self {
        Falsa {
            url: "https://pokeidle.io/".into(),
            quadro: "q0".into(),
            carregando: false,
            destruida: false,
            navegar_lanca: false,
            script_lanca: false,
        }
    }
}

pub struct MundoCaca {
    pub at: i64,
    pub log: Vec<Value>,
    pub leituras: i64,
    pub contas: Vec<Value>,
    /// (roteiro é leitura?, pedido)
    pub scripts: Vec<(bool, u64)>,
    pub navs: Vec<u64>,
    pub alarmes: Vec<(i64, Alarme)>,
    paginas: HashMap<String, Falsa>,
    sobre: Vec<Value>,
    carimbos: u32,
    disco: bool,
    /// Só esta gravação falha (vazio = todas).
    so: String,
    troca_pela_preferencia: bool,
    /// Preferências atuais do motor, para `switchEnabled`.
    pub prefs: Vec<Value>,
}

impl MundoCaca {
    pub fn novo(def: &Value) -> Self {
        let contas = def["contas"].as_array().unwrap().iter().enumerate().map(|(i, c)| {
            let mut x = json!({
                "enabled": true, "active": true, "inSchedule": true, "online": true, "welcomed": true,
                "place": "centro", "placeFor": 300000, "enteredAt": 0, "slug": format!("rota-{i}"),
                "base": "https://pokeidle.io/", "wc": format!("w{i}"), "document": format!("d{i}"),
                "connection": format!("c{i}"), "attempts": [], "graceMs": 1000, "xp": 10,
                "readAt": INICIO, "frameAt": INICIO
            });
            mesclar(&mut x, c);
            x
        });
        MundoCaca {
            at: INICIO,
            log: vec![],
            leituras: 0,
            contas: contas.collect(),
            scripts: vec![],
            navs: vec![],
            alarmes: vec![],
            paginas: HashMap::new(),
            sobre: vec![],
            carimbos: 0,
            disco: true,
            so: String::new(),
            troca_pela_preferencia: def["trocaPelaPreferencia"] == true,
            prefs: vec![],
        }
    }

    fn gravar(&mut self, item: Value) -> Result<(), Falha> {
        let falha = !self.disco && (self.so.is_empty() || item[0] == self.so.as_str());
        self.log.push(item);
        if falha { Err(Falha) } else { Ok(()) }
    }

    /// Passos que só mexem no mundo. Devolve `false` se o passo é do código portado.
    pub fn passo(&mut self, p: &Value) -> bool {
        match s(p, "op") {
            "conta" => mesclar(&mut self.contas[n(p, "id") as usize], &p["campos"]),
            "pagina" => {
                let f = self.paginas.entry(s(p, "wc").into()).or_default();
                for (k, v) in p["campos"].as_object().unwrap() {
                    let (b, t) = (v == true, v.as_str().unwrap_or("").to_string());
                    match k.as_str() {
                        "url" => f.url = t,
                        "quadro" => f.quadro = t,
                        "carregando" => f.carregando = b,
                        "destruida" => f.destruida = b,
                        "navegarLanca" => f.navegar_lanca = b,
                        "scriptLanca" => f.script_lanca = b,
                        _ => panic!("campo {k}"),
                    }
                }
            }
            "tempo" => {
                self.at += n(p, "ms");
                let vivas = p["vivas"].as_array().map(|a| a.iter().map(|i| i.as_u64().unwrap() as usize).collect());
                for i in vivas.unwrap_or_else(|| (0..self.contas.len()).collect::<Vec<_>>()) {
                    self.contas[i]["readAt"] = self.at.into();
                    self.contas[i]["frameAt"] = self.at.into();
                }
            }
            "sobrepor" => {
                self.sobre = p["em"].as_array().unwrap().clone();
                for o in &mut self.sobre {
                    o["n"] = (self.leituras + n(o, "n")).into();
                }
            }
            "disco" => {
                self.disco = p["ok"] == true;
                self.so = s(p, "so").into();
            }
            _ => return false,
        }
        true
    }

    pub fn vencidos(&mut self) -> Vec<Alarme> {
        let at = self.at;
        let (ja, depois) = self.alarmes.drain(..).partition(|(em, _)| *em <= at);
        self.alarmes = depois;
        let ja: Vec<(i64, Alarme)> = ja;
        ja.into_iter().map(|(_, a)| a).collect()
    }
}

impl Mundo for MundoCaca {
    fn agora(&self) -> i64 {
        self.at
    }
    fn ler(&mut self, id: usize, dono: Option<usize>) -> Result<Value, Falha> {
        self.leituras += 1;
        let mut x = self.contas[id].clone();
        if let Some(o) = self.sobre.iter().find(|o| o["n"] == self.leituras) {
            if o["falha"] == true {
                return Err(Falha);
            }
            mesclar(&mut x, &o["campos"]);
        }
        if self.troca_pela_preferencia {
            let p = &self.prefs[id];
            x["switchEnabled"] = (x["enabled"] == true && p["sugerirHunt"] == true && p["modo"] == "trocar").into();
        }
        let carregando = x["wc"].as_str().and_then(|wc| self.pagina(wc)).is_some_and(|p| p.carregando);
        if dono != Some(id) && carregando {
            x["busy"] = true.into();
        }
        Ok(x)
    }
    fn gravar_tentativas(&mut self, id: usize, tentativas: &Value) -> Result<(), Falha> {
        self.gravar(json!(["tentativas", id, tentativas]))?;
        self.contas[id]["attempts"] = tentativas.clone();
        Ok(())
    }
    fn gravar_linhas(&mut self, linhas: &[Value]) -> Result<(), Falha> {
        self.gravar(json!(["linhas", linhas]))
    }
    fn anotar(&mut self, id: usize, texto: &str) {
        self.log.push(json!(["nota", id, texto]));
    }
    fn pausou(&mut self, id: usize, motivo: &str) {
        self.log.push(json!(["pausa", id, motivo]));
    }
    fn diagnosticar(&mut self, id: usize, o_que: Diagnostico) {
        self.log.push(match o_que {
            Diagnostico::Nula(n) => json!(["diag", id, "nula", n]),
            Diagnostico::Limite => json!(["diag", id, "limite"]),
            Diagnostico::Falha => json!(["diag", id, "falha"]),
        });
    }
    fn alertar(&mut self, id: usize, texto: &str) {
        self.log.push(json!(["alerta", id, texto]));
    }
    fn agendar(&mut self, ms: i64, alarme: Alarme) {
        self.log.push(json!(["alarme", ms]));
        self.alarmes.push((self.at + ms, alarme));
    }
    fn carimbo(&mut self) -> Result<String, Falha> {
        self.carimbos += 1;
        Ok(format!("carimbo-{}", self.carimbos))
    }
    fn pagina(&self, wc: &str) -> Option<Pagina> {
        let padrao = Falsa::default();
        let f = self.paginas.get(wc).unwrap_or(&padrao);
        (!f.destruida).then(|| Pagina { url: Some(f.url.clone()), quadro: f.quadro.clone(), carregando: f.carregando })
    }
    fn navegar(&mut self, wc: &str, url: &str, navegacao: u64) -> Result<(), Falha> {
        self.log.push(json!(["navegar", wc, url]));
        if self.paginas.get(wc).is_some_and(|f| f.navegar_lanca) {
            return Err(Falha);
        }
        self.navs.push(navegacao);
        Ok(())
    }
    fn executar(&mut self, wc: &str, roteiro: Roteiro, pedido: u64) -> Result<(), Falha> {
        self.log.push(match &roteiro {
            Roteiro::Coletar => json!(["script", wc, "coletar"]),
            Roteiro::Marcar { carimbo } => json!(["script", wc, "marcar", carimbo]),
            Roteiro::Limpar { carimbo, href } => json!(["script", wc, "limpar", carimbo, href]),
        });
        if self.paginas.get(wc).is_some_and(|f| f.script_lanca) {
            return Err(Falha);
        }
        self.scripts.push((roteiro == Roteiro::Coletar, pedido));
        Ok(())
    }
}

pub struct PedidoFalso<'a> {
    p: &'a Value,
    vez: usize,
    aceitos: Vec<Value>,
}
impl Pedido for PedidoFalso<'_> {
    fn destino(&self) -> &str {
        s(self.p, "slug")
    }
    fn valido(&mut self, _: &Value, _: i64) -> bool {
        self.vez += 1;
        self.p["valido"].get(self.vez - 1).map_or(true, |v| v == true)
    }
    fn aceito(&mut self, m: &mut dyn Mundo, t: i64) -> Result<(), Falha> {
        // O teste identifica o aceite no registro pela própria nota do mundo.
        m.anotar(usize::MAX, &t.to_string());
        self.aceitos.push(json!(["aceito", t]));
        if self.p["falha"] == true { Err(Falha) } else { Ok(()) }
    }
}

/// Executor e motor de verdade em cima do mundo simulado.
pub struct Caca {
    pub m: MundoCaca,
    pub e: Executor,
    pub motor: Motor,
    com_motor: bool,
    lidas: i64,
}

pub fn criar(def: &Value) -> Caca {
    let motor = Motor::novo(hunt_v2::carregar(&def["linhas"]));
    let com_motor = def["motor"] == true;
    Caca { m: MundoCaca::novo(def), e: Executor::novo(), motor, com_motor, lidas: 0 }
}

pub fn passo(a: &mut Caca, p: &Value) -> Value {
    let (m, e, motor, id) = (&mut a.m, &mut a.e, &mut a.motor, n(p, "id") as usize);
    m.prefs = motor.linhas().iter().map(|l| l["pref"].clone()).collect();
    let proprio = m.passo(p);
    match s(p, "op") {
        "tempo" => {
            for al in m.vencidos() {
                match al {
                    Alarme::Vigia { ficha, prazo } => e.vigia_venceu(m, ficha, prazo),
                    Alarme::Leitura { pedido } => motor.leitura_expirou(m, e, pedido),
                }
            }
        }
        "observar" => {
            let mut falso = PedidoFalso { p: &p["pedido"], vez: 0, aceitos: vec![] };
            let pedido = p["pedido"].is_object().then_some(&mut falso as &mut dyn Pedido);
            let r = e.observar(m, id, p["manual"] == true, pedido);
            for x in &mut m.log {
                if x[1] == usize::MAX {
                    *x = falso.aceitos.remove(0);
                }
            }
            return match r {
                Ok(r) => {
                    let mut o = json!({ "paused": r.pausado, "reason": r.motivo });
                    if !r.ligado.is_null() {
                        o["enabled"] = r.ligado;
                    }
                    o
                }
                Err(Falha) => "ERRO".into(),
            };
        }
        "documento" => {
            m.contas[id]["document"] = p["documento"].clone();
            let wc = s(&m.contas[id], "wc").to_string();
            e.documento_trocado(m, &wc, s(p, "documento"));
        }
        "navegou" => {
            if !m.navs.is_empty() {
                let nav = m.navs.remove(0);
                e.navegacao_terminou(m, nav, p["ok"] == true);
            }
        }
        "parou" => e.parou_de_carregar(m, s(p, "wc")),
        "recarregar" => return e.recarregar(m, id, s(p, "wc")).map_or(Value::Null, Value::from),
        "responder" => {
            if !m.scripts.is_empty() {
                let (leitura, pedido) = m.scripts.remove((n(p, "indice") as usize).min(m.scripts.len() - 1));
                let r = if p["falha"] == true { Err(Falha) } else { Ok(p["valor"].clone()) };
                if leitura {
                    motor.leitura_respondeu(m, e, pedido, r);
                } else {
                    e.script_respondeu(m, pedido, r);
                }
            }
        }
        "tique" => {
            if motor.tique(m, e, id).is_err() {
                m.log.push(json!(["tiqueFalhou", id]));
            }
        }
        "configurar" => {
            // No JS a confirmação acontece antes, no main.js; aqui ela é exigida pelo motor.
            let sim = Some(Consentimento::confirmado_na_caixa(id));
            return motor.configurar(m, id, &p["pref"], sim).map_or("ERRO".into(), |()| Value::Null);
        }
        "revogar" => motor.revogar_troca(id),
        "interromper" => motor.interromper(id),
        op => assert!(proprio, "passo desconhecido: {op}"),
    }
    Value::Null
}

pub fn colher(a: &mut Caca) -> (Vec<Value>, i64, Value) {
    let ids: Vec<usize> = (0..a.m.contas.len()).collect();
    let e = &a.e;
    let mut estado = json!({
        "ocupado": e.ocupado(),
        "ocupadas": ids.iter().map(|i| e.ocupada(*i)).collect::<Vec<_>>(),
        "livres": ids.iter().map(|i| e.disponivel(*i)).collect::<Vec<_>>(),
        "pausas": ids.iter().map(|i| e.motivo_pausa(*i)).collect::<Vec<_>>(),
    });
    if a.com_motor {
        estado["motor"] = ids.iter().map(|i| a.motor.estado(&a.m, *i)).collect();
    }
    let lidas = a.m.leituras - a.lidas;
    a.lidas = a.m.leituras;
    (std::mem::take(&mut a.m.log), lidas, estado)
}

/// Repete todos os roteiros de uma lista da fixture e compara passo a passo: retorno, registro
/// (com a ordem), quantidade de leituras e estado. Devolve quantos passos conferiu.
pub fn repetir<A>(
    lista: &Value,
    mut criar: impl FnMut(&Value) -> A,
    mut passo: impl FnMut(&mut A, &Value) -> Value,
    mut colher: impl FnMut(&mut A) -> (Vec<Value>, i64, Value),
) -> usize {
    let mut total = 0;
    let lista = lista.as_array().unwrap();
    assert!(!lista.is_empty());
    for r in lista {
        let mut a = criar(&r["def"]);
        let mut estado = Value::Null;
        for (i, linha) in r["passos"].as_array().unwrap().iter().enumerate() {
            let onde = format!("{} · passo {i} · {}", r["nome"], linha["p"]);
            let ret = passo(&mut a, &linha["p"]);
            let (log, leituras, depois) = colher(&mut a);
            assert!(igual(&ret, &linha["ret"]), "retorno: {onde}\nrust {ret}\njs   {}", linha["ret"]);
            let (log, js) = (Value::Array(log), linha.get("log").cloned().unwrap_or(json!([])));
            assert!(igual(&log, &js), "registro: {onde}\nrust {log}\njs   {js}");
            if let Some(e) = linha.get("estado") {
                estado = e.clone();
            }
            assert!(igual(&depois, &estado), "estado: {onde}\nrust {depois}\njs   {estado}");
            assert_eq!(leituras, n(linha, "n"), "leituras: {onde}");
            total += 1;
        }
    }
    total
}

/// Contas abertas e páginas do Passe e do ULTRA (o mesmo mundo de `gerar-paginas.cjs`).
pub struct Paginas {
    pub at: i64,
    pub log: Vec<Value>,
    pub abertas: Vec<ContaAberta>,
    pub scripts: Vec<u64>,
    pub nomes: HashMap<u64, Value>,
    destruidas: Vec<String>,
    lancam: Vec<String>,
}

impl Paginas {
    pub fn novo(def: &Value) -> Self {
        let abertas = (0..n(def, "contas") as usize).map(|id| ContaAberta { id, wc: format!("w{id}") }).collect();
        Paginas {
            at: def["inicio"].as_i64().unwrap_or(INICIO),
            log: vec![],
            abertas,
            scripts: vec![],
            nomes: HashMap::new(),
            destruidas: vec![],
            lancam: vec![],
        }
    }
    pub fn viva(&self, wc: &str) -> bool {
        !self.destruidas.iter().any(|x| x == wc)
    }
    pub fn executar(&mut self, wc: &str, tipo: &str, pedido: u64) -> Result<(), Falha> {
        self.log.push(json!(["script", wc, tipo]));
        if self.lancam.iter().any(|x| x == wc) {
            return Err(Falha);
        }
        self.scripts.push(pedido);
        Ok(())
    }
    /// O fim pode chegar antes de o teste saber o número da tarefa: guarda e batiza depois.
    pub fn concluiu(&mut self, tarefa: u64, r: Value) {
        self.log.push(json!(["fim", { "tarefa": tarefa }, r]));
    }
    pub fn comecou(&mut self, nome: &Value, r: Result<u64, String>) {
        match r {
            Ok(tarefa) => drop(self.nomes.insert(tarefa, nome.clone())),
            Err(e) => self.log.push(json!(["recusado", nome, e])),
        }
    }
    pub fn colher(&mut self) -> Vec<Value> {
        let mut log = std::mem::take(&mut self.log);
        for x in &mut log {
            if let Some(t) = x[1]["tarefa"].as_u64() {
                x[1] = self.nomes[&t].clone();
            }
        }
        log
    }
    pub fn passo(&mut self, p: &Value) -> bool {
        let (id, wc) = (n(p, "id") as usize, s(p, "wc").to_string());
        match s(p, "op") {
            "abrir" => {
                self.abertas.retain(|c| c.id != id);
                self.abertas.push(ContaAberta { id, wc });
                self.abertas.sort_by_key(|c| c.id);
            }
            "fechar" => self.abertas.retain(|c| c.id != id),
            "wc" => {
                for (campo, lista) in [("destruida", &mut self.destruidas), ("lanca", &mut self.lancam)] {
                    if let Some(v) = p["campos"][campo].as_bool() {
                        lista.retain(|x| *x != wc);
                        if v {
                            lista.push(wc.clone());
                        }
                    }
                }
            }
            "tempo" => self.at += n(p, "ms"),
            _ => return false,
        }
        true
    }
    pub fn resposta(&mut self, p: &Value) -> Option<(u64, Result<Value, Falha>)> {
        let i = n(p, "indice") as usize;
        (i < self.scripts.len())
            .then(|| (self.scripts.remove(i), if p["falha"] == true { Err(Falha) } else { Ok(p["valor"].clone()) }))
    }
}

/// Roteiros em que o original faz `proibido` e a porta tem de recusar. Tudo antes disso é igual.
pub fn recusar<A>(
    lista: &Value,
    mut criar: impl FnMut(&Value) -> A,
    mut passo: impl FnMut(&mut A, &Value) -> Value,
    mut colher: impl FnMut(&mut A) -> Vec<Value>,
) -> usize {
    let lista = lista.as_array().unwrap();
    for r in lista {
        let (mut a, proibido, mut achou) = (criar(&r["def"]), &r["proibido"], false);
        for linha in r["passos"].as_array().unwrap() {
            passo(&mut a, &linha["p"]);
            let log = colher(&mut a);
            let js = linha.get("log").cloned().unwrap_or(json!([]));
            achou |= js.as_array().unwrap().iter().any(|x| igual(x, proibido));
            assert!(!log.iter().any(|x| igual(x, proibido)), "{}: fez {proibido}", r["nome"]);
            if !achou {
                assert!(igual(&Value::Array(log.clone()), &js), "{}\nrust {log:?}\njs   {js}", r["nome"]);
            }
        }
        assert!(achou, "{}: a fixture precisa provar que o original fez", r["nome"]);
    }
    lista.len()
}
