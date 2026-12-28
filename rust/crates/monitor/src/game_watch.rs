//! Porta de `src/game-watch.js` (lógica pura, sem Electron).
//!
//! `EstadoJogo` é o objeto devolvido por `createGameState`. O relógio entra por
//! parâmetro em cada chamada (`agora` em ms e `mono` em ms do relógio
//! monotônico); os callbacks `discarded` e `record` viram os registros
//! `descartes()` e `gravacoes()`.
use crate::js::*;
use serde_json::{json, Map, Value};
use util::game_clock::torre_day_key;

pub const FRESH_MS: f64 = 60000.0;
const PACE_KEEP_MS: f64 = 80.0 * 60000.0;
const CLOCK_TTL: f64 = 30.0 * 60000.0;
const CLOCK_MARGIN: f64 = 250.0;

pub const SESSION_DROPS: [&str; 12] = [
    "bossTokens",
    "fragChave",
    "fragShiny",
    "fragBicicleta",
    "ossoSacrificio",
    "fragMega",
    "fragMegaShiny",
    "tmPeca",
    "tmPecaAoe",
    "ticketMistico",
    "ticketSafari",
    "fragOvoShiny",
];

pub const RARE_DROPS: [(f64, &str); 8] = [
    (70000.0, "Boss Token"),
    (70011.0, "Fragmento de Chave"),
    (70012.0, "Fragmento de Shiny Stone"),
    (70013.0, "Fragmento de Bicicleta"),
    (70014.0, "Fragmento de Mega Stone"),
    (70015.0, "Fragmento de Mega Stone Shiny"),
    (59194.0, "Peça de TM"),
    (40530.0, "Peça de TM AoE"),
];

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Stats {
    pub frames: u64,
    pub ignored: u64,
    pub invalid_json: u64,
    pub unknown_types: u64,
    pub captures: u64,
    pub kills: u64,
}

impl Stats {
    pub fn para_json(&self) -> Value {
        json!({
            "frames": self.frames,
            "ignored": self.ignored,
            "invalidJson": self.invalid_json,
            "unknownTypes": self.unknown_types,
            "captures": self.captures,
            "kills": self.kills,
        })
    }
}

#[derive(Clone, Debug)]
struct Calibracao {
    at: f64,
    mono: f64,
    confirmed_at: f64,
    last_server: f64,
    offset: f64,
    error: f64,
}

#[derive(Clone, Debug)]
pub struct MembroEscolha {
    pub id: Value,
    pub slot: Option<f64>,
    pub species_id: Option<f64>,
    pub hp: Option<f64>,
    pub hp_max: Option<f64>,
    pub caido: Option<bool>,
    pub nivel: Option<f64>,
    pub poder: Option<f64>,
}

impl MembroEscolha {
    pub fn para_json(&self) -> Value {
        json!({
            "id": self.id,
            "slot": numero_json_opt(self.slot),
            "speciesId": numero_json_opt(self.species_id),
            "hp": numero_json_opt(self.hp),
            "hpMax": numero_json_opt(self.hp_max),
            "caido": match self.caido { Some(b) => Value::Bool(b), None => Value::Null },
            "nivel": numero_json_opt(self.nivel),
            "poder": numero_json_opt(self.poder),
        })
    }
}

#[derive(Clone, Debug)]
pub struct EquipeMembro {
    pub id: Value,
    pub slot: f64,
    pub nome: String,
    pub species_id: f64,
    pub level: f64,
    pub hp: f64,
    pub max_hp: f64,
    pub poder: f64,
    pub tipos: Vec<String>,
    pub tm_elemental: Option<String>,
}

impl EquipeMembro {
    pub fn para_json(&self) -> Value {
        json!({
            "id": self.id,
            "slot": numero_json(self.slot),
            "nome": self.nome,
            "speciesId": numero_json(self.species_id),
            "level": numero_json(self.level),
            "hp": numero_json(self.hp),
            "maxHp": numero_json(self.max_hp),
            "poder": numero_json(self.poder),
            "tipos": self.tipos,
            "tmElemental": match &self.tm_elemental { Some(s) => Value::String(s.clone()), None => Value::Null },
        })
    }
}

#[derive(Clone, Debug)]
struct Amostra {
    at: f64,
    k: f64,
    ms: f64,
}

#[derive(Clone, Debug, Default)]
pub struct OpcoesProblema {
    pub stuck_ms: f64,
    pub silent_ms: f64,
    pub idle_ms: f64,
}

impl OpcoesProblema {
    pub fn padrao() -> Self {
        Self {
            stuck_ms: 180000.0,
            silent_ms: 120000.0,
            idle_ms: 8.0 * 60000.0,
        }
    }
}

#[derive(Clone, Debug)]
pub struct EstadoJogo {
    handshake: Option<f64>,
    calibration: Option<Calibracao>,
    welcomed: bool,
    clock_issue: Option<String>,
    reward_floor: Option<f64>,
    has_team: bool,
    choice_team: Vec<(i64, MembroEscolha)>,
    fields: Option<Value>,
    team: Vec<(Value, EquipeMembro)>,
    type_chart: Option<Value>,
    amplification: f64,
    tower_rotation: Option<f64>,
    /// Quando o campo `torre` foi confirmado e em qual conexão (`torreAt`/`torreConnection` do JS).
    torre_at: f64,
    torre_conexao: Option<u64>,
    sessao_estoque: Option<u64>,
    estado_lido_em: f64,
    estoque_campos_em: [f64; 3],
    last_hunt: String,
    hunt_read_at: Option<f64>,
    connection: Option<u64>,
    last_frame_at: f64,
    socket_open: bool,
    socket_closed_at: f64,
    probe: Option<Value>,
    probe_at: f64,
    place_since: f64,
    last_place: Option<&'static str>,
    pace_samples: Vec<Amostra>,
    stats: Stats,
    proximo_simbolo: u64,
    precisa_ressincronizar: bool,
    descartes: Vec<Value>,
    gravacoes: Vec<Value>,
}

impl Default for EstadoJogo {
    fn default() -> Self {
        Self::novo()
    }
}

impl EstadoJogo {
    pub fn novo() -> Self {
        Self {
            handshake: None,
            calibration: None,
            welcomed: false,
            clock_issue: Some("sem calibração".to_string()),
            reward_floor: None,
            has_team: false,
            choice_team: Vec::new(),
            fields: None,
            team: Vec::new(),
            type_chart: None,
            amplification: 1.5,
            tower_rotation: None,
            torre_at: 0.0,
            torre_conexao: None,
            sessao_estoque: None,
            estado_lido_em: 0.0,
            estoque_campos_em: [0.0; 3],
            last_hunt: String::new(),
            hunt_read_at: None,
            connection: None,
            last_frame_at: 0.0,
            socket_open: false,
            socket_closed_at: 0.0,
            probe: None,
            probe_at: 0.0,
            place_since: 0.0,
            last_place: None,
            pace_samples: Vec::new(),
            stats: Stats::default(),
            proximo_simbolo: 0,
            precisa_ressincronizar: false,
            descartes: Vec::new(),
            gravacoes: Vec::new(),
        }
    }

    pub fn stats(&self) -> Value {
        self.stats.para_json()
    }

    pub fn descartes(&self) -> Vec<Value> {
        self.descartes.clone()
    }

    pub fn gravacoes(&self) -> Vec<Value> {
        self.gravacoes.clone()
    }

    /// Entrega as gravações (0 brilhante, 1 lendário, 2 abate) e esvazia as duas listas. No app elas cresceriam a cada
    /// mensagem do jogo, por dias. Não muda nenhuma leitura nem os contadores de `stats`.
    pub fn tomar_gravacoes(&mut self) -> Vec<Value> {
        self.descartes.clear();
        std::mem::take(&mut self.gravacoes)
    }

    fn campo(&self, k: &str) -> Option<&Value> {
        self.fields.as_ref().and_then(|f| prop(f, k))
    }

    fn descartar(&mut self, tipo: Option<&str>, esperado: bool) -> Vec<Value> {
        self.stats.ignored += 1;
        match tipo {
            Some("invalidJson") => self.stats.invalid_json += 1,
            Some("unknownTypes") => self.stats.unknown_types += 1,
            _ => {}
        }
        self.descartes.push(json!({
            "ignored": self.stats.ignored,
            "expected": esperado,
        }));
        Vec::new()
    }

    // --- relógio -----------------------------------------------------------

    fn invalidar_relogio(&mut self, motivo: &str) {
        self.calibration = None;
        self.clock_issue = Some(motivo.to_string());
    }

    fn checar_relogio(&mut self, at: f64, mono: f64) {
        let Some(c) = self.calibration.clone() else {
            return;
        };
        let idade = at - c.confirmed_at;
        if idade > CLOCK_TTL {
            self.invalidar_relogio("calibração expirada (30 min)");
        } else if !idade.is_finite()
            || idade < 0.0
            || (mono - c.mono - (at - c.at)).abs() > CLOCK_MARGIN
        {
            self.invalidar_relogio("salto no relógio");
        }
    }

    fn confirmar_relogio(&mut self, server: Option<f64>, at: f64) {
        let Some(mut c) = self.calibration.clone() else {
            return;
        };
        let Some(server) = server else {
            return;
        };
        let delta = server - at - c.offset;
        if delta.abs() > c.error + 1500.0 {
            self.invalidar_relogio("carimbo do servidor divergente");
            return;
        }
        if !f64_seguro(server) || server <= c.last_server {
            return;
        }
        c.last_server = server;
        if delta >= -c.error - CLOCK_MARGIN && delta <= c.error {
            c.confirmed_at = at;
        }
        self.calibration = Some(c);
    }

    pub fn choice_handshake(&mut self, enviado: Option<&Value>) {
        self.handshake = enviado
            .and_then(numero_estrito)
            .filter(|x| x.is_finite());
    }

    pub fn choice_clock_issue(&mut self, agora: f64, mono: f64) -> Option<String> {
        if !self.socket_open || !self.welcomed {
            return Some("conexão sem welcome".to_string());
        }
        self.checar_relogio(agora, mono);
        if self.calibration.is_some() {
            None
        } else {
            self.clock_issue.clone()
        }
    }

    pub fn choice_clock(&mut self, agora: f64, mono: f64) -> Option<Value> {
        if self.choice_clock_issue(agora, mono).is_some() {
            return None;
        }
        let c = self.calibration.as_ref()?;
        Some(json!({
            "offset": numero_json(c.offset),
            "error": numero_json(c.error + CLOCK_MARGIN),
        }))
    }

    // --- save/merge da equipe e escolha -----------------------------------

    fn update_choice(&mut self, p: &Value) {
        let Some(obj) = p.as_object() else {
            self.has_team = false;
            return;
        };
        let Some(id_v) = obj.get("id") else {
            self.has_team = false;
            return;
        };
        let Some(id) = inteiro_seguro(id_v) else {
            self.has_team = false;
            return;
        };
        if id <= 0.0 {
            self.has_team = false;
            return;
        }
        let Some(slot_v) = obj.get("slot") else {
            self.has_team = false;
            return;
        };
        let chave = id as i64;
        if slot_v.is_null() {
            self.choice_team.retain(|(k, _)| *k != chave);
        } else {
            let membro = escolha_de_obj(obj);
            self.definir_escolha(chave, membro);
        }
    }

    fn definir_escolha(&mut self, chave: i64, membro: MembroEscolha) {
        if let Some((_, atual)) = self.choice_team.iter_mut().find(|(k, _)| *k == chave) {
            *atual = membro;
        } else {
            self.choice_team.push((chave, membro));
        }
    }

    fn merge(&mut self, partial: &Value, full: bool, agora: f64) {
        let (eh_lista, obj): (bool, Map<String, Value>) = match partial {
            Value::Object(m) => (false, m.clone()),
            Value::Array(a) => (
                true,
                a.iter()
                    .enumerate()
                    .map(|(i, v)| (i.to_string(), v.clone()))
                    .collect(),
            ),
            _ => return,
        };
        let mut rest = Map::new();
        for (k, v) in &obj {
            if !matches!(
                k.as_str(),
                "pokemons" | "pkMud" | "pkParcial" | "pkFora" | "dexMud" | "dexFora" | "pokedex" | "cheio"
            ) {
                rest.insert(k.clone(), v.clone());
            }
        }
        let cheio = obj.get("cheio").map(verdadeiro).unwrap_or(false);
        let plena = full || cheio;
        if plena {
            self.precisa_ressincronizar = false;
        }
        let restart = plena || self.fields.is_none();
        let pokemons_lista = obj.get("pokemons").filter(|v| v.is_array());
        if restart || pokemons_lista.is_some() {
            self.has_team = pokemons_lista.is_some();
            self.choice_team.clear();
        }
        if let Some(Value::Array(lista)) = obj.get("pokemons") {
            let mut ids: Vec<Option<Value>> = Vec::new();
            for p in lista {
                let id = prop(p, "id").cloned();
                if ids.iter().any(|x| mesmo_option(x, &id)) {
                    self.has_team = false;
                }
                ids.push(id);
                self.update_choice(p);
            }
        }
        if let Some(Value::Array(lista)) = obj.get("pkMud") {
            for p in lista {
                self.update_choice(p);
            }
        }
        if !restart {
            if let Some(pk_parcial) = obj.get("pkParcial") {
                if !pk_parcial.is_null() {
                    if !pk_parcial.is_array() {
                        self.has_team = false;
                    } else if let Value::Array(lista) = pk_parcial {
                        for p in lista {
                            let Some(p_obj) = p.as_object() else {
                                self.has_team = false;
                                continue;
                            };
                            let Some(id) = p_obj.get("id").and_then(inteiro_seguro) else {
                                self.has_team = false;
                                continue;
                            };
                            if id <= 0.0 {
                                self.has_team = false;
                                continue;
                            }
                            let chave = id as i64;
                            let slot_nulo = p_obj.get("slot").map(|v| v.is_null()).unwrap_or(false);
                            if slot_nulo {
                                self.choice_team.retain(|(k, _)| *k != chave);
                                continue;
                            }
                            let old = self
                                .choice_team
                                .iter()
                                .find(|(k, _)| *k == chave)
                                .map(|(_, m)| m.clone());
                            let Some(old) = old else {
                                if let Some(v) = p_obj.get("slot") {
                                    if !v.is_null() {
                                        self.has_team = false;
                                    }
                                }
                                continue;
                            };
                            let mut base = Map::new();
                            base.insert("slot".into(), numero_json_opt(old.slot));
                            base.insert("speciesId".into(), numero_json_opt(old.species_id));
                            base.insert("hp".into(), numero_json_opt(old.hp));
                            base.insert("maxHp".into(), numero_json_opt(old.hp_max));
                            base.insert("level".into(), numero_json_opt(old.nivel));
                            base.insert("poder".into(), numero_json_opt(old.poder));
                            base.insert("id".into(), old.id.clone());
                            for (k, v) in p_obj {
                                base.insert(k.clone(), v.clone());
                            }
                            self.definir_escolha(chave, escolha_de_obj(&base));
                        }
                    }
                }
            }
        }
        if let Some(Value::Array(lista)) = obj.get("pkFora") {
            for id in lista {
                if let Some(n) = inteiro_seguro(id) {
                    let chave = n as i64;
                    self.choice_team.retain(|(k, _)| *k != chave);
                }
            }
        }
        if !eh_lista {
            self.estado_lido_em = agora;
        }
        if restart {
            self.estoque_campos_em = [0.0; 3];
        }
        // A Torre só foi confirmada quando o campo vem no quadro, nesta conexão. Delta sem "torre" não renova nem apaga o
        // carimbo (a idade vale em tower()); sessão nova sem "torre" apaga. Conexão que troca zera nos eventos de socket.
        if restart {
            self.torre_at = 0.0;
            self.torre_conexao = None;
        }
        if rest.contains_key("torre") {
            self.torre_at = agora;
            self.torre_conexao = self.connection;
        }
        for (idx, campo) in ["balls", "items", "automation"].iter().enumerate() {
            if let Some(v) = rest.get(*campo) {
                if !v.is_null() {
                    self.estoque_campos_em[idx] = agora;
                }
            }
        }
        if restart {
            self.fields = Some(Value::Object(rest));
        } else if let Some(Value::Object(mapa)) = self.fields.as_mut() {
            for (k, v) in rest {
                mapa.insert(k, v);
            }
        }
        if restart || pokemons_lista.is_some() {
            let mut nova: Vec<(Value, EquipeMembro)> = Vec::new();
            if let Some(Value::Array(lista)) = obj.get("pokemons") {
                for p in lista {
                    if let Some(m) = membro_equipe(p) {
                        definir_equipe(&mut nova, m.id.clone(), m);
                    }
                }
            }
            self.team = nova;
        }
        if let Some(Value::Array(lista)) = obj.get("pkMud") {
            for p in lista {
                match membro_equipe(p) {
                    Some(m) => definir_equipe(&mut self.team, m.id.clone(), m),
                    None => {
                        if let Some(id) = prop(p, "id") {
                            if !id.is_null() {
                                let id = id.clone();
                                self.team.retain(|(k, _)| !mesmo_valor_zero(k, &id));
                            }
                        }
                    }
                }
            }
        }
        if let Some(Value::Array(lista)) = obj.get("pkFora") {
            for id in lista {
                self.team.retain(|(k, _)| !mesmo_valor_zero(k, id));
            }
        }
        {
            let torre = self.campo("torre").cloned();
            let torre_verdadeira = torre.as_ref().map(verdadeiro).unwrap_or(false);
            let no_centro_exato = matches!(self.campo("noCentro"), Some(Value::Bool(true)));
            let mut limpar = !torre_verdadeira || no_centro_exato;
            if !limpar {
                if let Some(andar_v) = torre.as_ref().and_then(|t| prop(t, "andar")) {
                    let piso = self.reward_floor.unwrap_or(0.0);
                    if para_numero(andar_v) > piso {
                        limpar = true;
                    }
                }
            }
            if limpar {
                self.reward_floor = None;
            }
            if let Some(t) = torre.as_ref() {
                let tem_escolha = prop(t, "escolha").map(verdadeiro).unwrap_or(false);
                if tem_escolha {
                    if let Some(andar) = prop(t, "andar").and_then(inteiro_seguro) {
                        self.reward_floor = Some(andar);
                    }
                }
            }
        }
        let atual = self.place();
        if atual != self.last_place {
            self.last_place = atual;
            self.place_since = agora;
        }
    }

    pub fn place(&self) -> Option<&'static str> {
        if let Some(p) = &self.probe {
            if !verdadeiro_opt(prop(p, "inGame")) {
                return Some("login");
            }
        }
        let Some(fields) = &self.fields else {
            return None;
        };
        let no_centro = valor_verdadeiro(fields, "noCentro");
        let torre = prop(fields, "torre");
        if torre.map(verdadeiro).unwrap_or(false) && !no_centro {
            return Some("torre");
        }
        if prop(fields, "boss")
            .and_then(|b| prop(b, "arena"))
            .map(verdadeiro)
            .unwrap_or(false)
        {
            return Some("arena");
        }
        if valor_verdadeiro(fields, "mistico") {
            return Some("mistico");
        }
        let safari_dentro = prop(fields, "safari")
            .and_then(|s| prop(s, "dentro"))
            .map(verdadeiro)
            .unwrap_or(false);
        if safari_dentro && !no_centro {
            return Some("safari");
        }
        if prop(fields, "casa")
            .and_then(|c| prop(c, "dentro"))
            .map(verdadeiro)
            .unwrap_or(false)
        {
            return Some("casa");
        }
        if no_centro {
            return Some("centro");
        }
        if valor_verdadeiro(fields, "huntSlug") {
            return Some("hunt");
        }
        Some("outro")
    }

    fn remember_hunt(&mut self) {
        if !self.socket_open || !self.welcomed || self.place() != Some("hunt") {
            return;
        }
        let slug = self.campo("huntSlug").cloned();
        self.last_hunt = match &slug {
            Some(v) if slug_valido(v) => self.hunt(),
            _ => String::new(),
        };
    }

    fn forget_hunt(&mut self) {
        self.last_hunt.clear();
        self.hunt_read_at = None;
    }

    pub fn hunt(&self) -> String {
        match self.campo("huntSlug") {
            Some(v) if v.is_string() => texto(Some(v), 40),
            _ => String::new(),
        }
    }

    // --- paridade de escolha da Torre -------------------------------------

    pub fn choice_policy_issue(&self, principal_id: &Value) -> Option<&'static str> {
        if self.precisa_ressincronizar {
            return Some("estado em ressincronização");
        }
        if !self.socket_open || !matches!(self.campo("noCentro"), Some(Value::Bool(false))) {
            return Some("Torre não confirmada");
        }
        let Some(t) = self.campo("torre") else {
            return Some("andar ou meta inválidos");
        };
        let andar = prop(t, "andar").and_then(inteiro_seguro);
        let Some(andar) = andar else {
            return Some("andar ou meta inválidos");
        };
        if andar < 1.0 || prop(t, "alvo").and_then(inteiro_seguro).is_none() {
            return Some("andar ou meta inválidos");
        }
        let alvo = prop(t, "alvo").and_then(inteiro_seguro).unwrap();
        if andar >= alvo {
            return Some("andar final ou além da meta");
        }
        let ate = prop(t, "escolha")
            .and_then(|e| prop(e, "ate"))
            .and_then(inteiro_seguro);
        let Some(ate) = ate else {
            return Some("prazo inválido");
        };
        if ate <= 0.0 {
            return Some("prazo inválido");
        }
        if !self.has_team {
            return Some("lista da equipe incompleta");
        }
        let chave = chave_escolha(principal_id);
        let contem = chave
            .map(|c| self.choice_team.iter().any(|(k, _)| *k == c))
            .unwrap_or(false);
        if !contem {
            return Some("principal fora da equipe");
        }
        None
    }

    pub fn choice_blocks_swap(&self) -> bool {
        self.precisa_ressincronizar || self.reward_floor.is_some()
    }

    pub fn choice_window(&self) -> Value {
        let t = self.campo("torre");
        let mut saida = Map::new();
        saida.insert(
            "online".into(),
            Value::Bool(self.socket_open && self.welcomed),
        );
        saida.insert(
            "outside".into(),
            Value::Bool(self.welcomed && self.fields.is_some() && !t.map(verdadeiro).unwrap_or(false)),
        );
        let no_centro_false = matches!(self.campo("noCentro"), Some(Value::Bool(false)));
        let andar = t.and_then(|t| prop(t, "andar"));
        let andar_seguro = andar
            .map(|v| inteiro_seguro(v).is_some())
            .unwrap_or(false);
        saida.insert(
            "inside".into(),
            Value::Bool(
                t.map(verdadeiro).unwrap_or(false) && no_centro_false && andar_seguro,
            ),
        );
        if let Some(v) = andar {
            saida.insert("andar".into(), v.clone());
        }
        let escolha = t.and_then(|t| prop(t, "escolha"));
        saida.insert(
            "pending".into(),
            Value::Bool(escolha.map(verdadeiro).unwrap_or(false)),
        );
        if let Some(v) = escolha.and_then(|e| prop(e, "tipo")) {
            saida.insert("tipo".into(), v.clone());
        }
        if let Some(v) = escolha.and_then(|e| prop(e, "ate")) {
            saida.insert("ate".into(), v.clone());
        }
        Value::Object(saida)
    }

    // --- conexão -----------------------------------------------------------

    pub fn safe_to_hibernate(&self, agora: f64) -> bool {
        !self.precisa_ressincronizar
            && self.socket_open
            && self.welcomed
            && self.fields.is_some()
            && agora >= self.last_frame_at
            && agora - self.last_frame_at < 60000.0
            && matches!(self.place(), Some("centro") | Some("casa") | Some("hunt"))
    }

    pub fn socket_opened(&mut self) {
        self.proximo_simbolo += 1;
        self.connection = Some(self.proximo_simbolo);
        self.forget_hunt();
        self.welcomed = false;
        self.calibration = None;
        self.handshake = None;
        self.socket_open = true;
        self.torre_at = 0.0;
        self.torre_conexao = None;
    }

    pub fn socket_closed(&mut self, agora: f64) {
        self.forget_hunt();
        self.welcomed = false;
        self.calibration = None;
        self.handshake = None;
        self.socket_open = false;
        self.socket_closed_at = agora;
        self.torre_at = 0.0;
        self.torre_conexao = None;
    }

    pub fn reset(&mut self, agora: f64) {
        self.forget_hunt();
        self.reward_floor = None;
        self.welcomed = false;
        self.calibration = None;
        self.handshake = None;
        self.choice_team.clear();
        self.has_team = false;
        self.fields = None;
        self.team.clear();
        self.probe = None;
        self.socket_open = false;
        self.socket_closed_at = 0.0;
        self.last_frame_at = 0.0;
        self.last_place = None;
        self.place_since = agora;
        self.pace_samples.clear();
        self.precisa_ressincronizar = false;
        self.torre_at = 0.0;
        self.torre_conexao = None;
    }

    pub fn connection_id(&self) -> Value {
        match self.connection {
            Some(id) => json!(id),
            None => Value::Null,
        }
    }

    // --- frames ------------------------------------------------------------

    pub fn on_frame(&mut self, payload: &Value, agora: f64, mono: f64) -> Vec<Value> {
        if agora < self.last_frame_at || agora - self.last_frame_at >= FRESH_MS {
            self.forget_hunt();
        }
        self.last_frame_at = agora;
        self.checar_relogio(agora, mono);
        self.stats.frames += 1;
        let Some(s) = payload.as_str() else {
            return self.descartar(None, false);
        };
        if s.len() > 4_000_000 && s.chars().map(|c| c.len_utf16()).sum::<usize>() > 4_000_000 {
            return self.descartar(None, false);
        }
        if pular_tipo(s) {
            return self.descartar(None, true);
        }
        let message: Value = match serde_json::from_str(s) {
            Ok(m) => m,
            Err(_) => {
                self.precisa_ressincronizar = true;
                return self.descartar(Some("invalidJson"), false);
            }
        };
        let tipo = match prop(&message, "t") {
            Some(Value::String(t)) if !t.is_empty() => t.clone(),
            _ => return self.descartar(None, false),
        };
        if matches!(tipo.as_str(), "estado" | "welcome") {
            let estado_valido = matches!(prop(&message, "estado"), Some(Value::Object(_)));
            if !estado_valido {
                self.descartar(None, false);
            }
        }
        let mut events: Vec<Value> = Vec::new();
        let nick = {
            let cru = self.fields.as_ref().and_then(|f| prop(f, "nick"));
            match cru {
                None | Some(Value::Null) => String::new(),
                Some(v) => para_texto(v),
            }
            .to_lowercase()
        };
        match tipo.as_str() {
            "welcome" => {
                let at = agora;
                let estado = prop(&message, "estado").cloned().unwrap_or(Value::Null);
                let server = prop(&estado, "servidorAgora").and_then(numero_estrito);
                self.forget_hunt();
                self.welcomed = true;
                let mut nova: Option<Calibracao> = None;
                match self.handshake {
                    None => {
                        self.clock_issue = Some("handshake não observado".to_string());
                    }
                    Some(h) => {
                        let span = at - h;
                        let server_seguro = server
                            .filter(|s| f64_seguro(*s))
                            .filter(|s| *s > 0.0);
                        if server_seguro.is_none() {
                            self.clock_issue = Some("welcome sem carimbo válido".to_string());
                        } else if !span.is_finite() || span < 0.0 {
                            self.clock_issue = Some("intervalo de handshake inválido".to_string());
                        } else if span > 2000.0 {
                            self.clock_issue =
                                Some("welcome demorou mais de 2 s".to_string());
                        } else {
                            let server = server_seguro.unwrap();
                            self.clock_issue = None;
                            nova = Some(Calibracao {
                                at,
                                mono,
                                confirmed_at: at,
                                last_server: server,
                                offset: server - (at - span / 2.0),
                                error: (span / 2.0).ceil(),
                            });
                        }
                    }
                }
                self.calibration = nova;
                self.handshake = None;
                if let Some(v) = prop(&message, "tabelaTipos") {
                    if v.is_object() || v.is_array() {
                        self.type_chart = Some(v.clone());
                    }
                }
                if let Some(v) = prop(&message, "ampliacaoHunt") {
                    let amp = para_numero(v);
                    if amp > 0.0 {
                        self.amplification = amp;
                    }
                }
                if matches!(prop(&message, "estado"), Some(Value::Object(_))) {
                    self.proximo_simbolo += 1;
                    self.sessao_estoque = Some(self.proximo_simbolo);
                } else {
                    self.sessao_estoque = None;
                }
                self.merge(&estado, true, agora);
            }
            "torre" => {
                if let Some(v) = prop(&message, "info").and_then(|i| prop(i, "rotacao")) {
                    let n = para_numero(v);
                    if f64_seguro(n) {
                        self.tower_rotation = Some(n);
                    }
                }
            }
            "estado" => {
                let server = prop(&message, "estado")
                    .and_then(|e| prop(e, "servidorAgora"))
                    .and_then(numero_estrito);
                let frame = self.last_frame_at;
                self.confirmar_relogio(server, frame);
                let estado = prop(&message, "estado").cloned().unwrap_or(Value::Null);
                self.merge(&estado, false, agora);
            }
            "batalha" => {
                let vazia: Vec<Value> = Vec::new();
                let lista: &Vec<Value> = match prop(&message, "ev") {
                    Some(Value::Array(a)) => a,
                    _ => &vazia,
                };
                for e in lista {
                    let k = prop(e, "k").and_then(|v| v.as_str());
                    if k == Some("torreLimpo")
                        && !verdadeiro_opt(prop(e, "ultimo"))
                        && verdadeiro_opt(prop(e, "escolha"))
                    {
                        let andar_e = prop(e, "andar").and_then(inteiro_seguro);
                        let andar_fields = self
                            .campo("torre")
                            .and_then(|t| prop(t, "andar"))
                            .cloned();
                        if let (Some(andar_e), Some(andar_f)) = (andar_e, andar_fields) {
                            if estrito_igual(&andar_f, &numero_json(andar_e)) {
                                self.reward_floor = Some(andar_e);
                            }
                        }
                    }
                    if k == Some("capturado") && verdadeiro_opt(prop(e, "pokemon")) {
                        self.stats.captures += 1;
                        let p = prop(e, "pokemon").unwrap().clone();
                        let what = format!(
                            "{} Nv {}",
                            texto(prop(&p, "nome"), 30),
                            numero_para_texto(contar_opt(prop(&p, "level")))
                        );
                        let shiny = prop(&p, "shiny").cloned().unwrap_or(Value::Null);
                        if estrito_igual(&shiny, &Value::Bool(true))
                            || estrito_igual(&shiny, &json!(1))
                        {
                            self.gravacoes.push(json!(0));
                        }
                        if verdadeiro(&shiny) {
                            events.push(json!({
                                "type": "shiny",
                                "text": format!("✨ Shiny capturado: {}", what),
                            }));
                        }
                        if contar_opt(prop(&p, "potencia")) >= 5.0 {
                            events.push(json!({
                                "type": "p5",
                                "text": format!("💎 P5 capturado: {}", what),
                            }));
                        }
                    } else if k == Some("morte")
                        && matches!(prop(e, "quem"), Some(Value::String(q)) if q == "selvagem")
                    {
                        self.stats.kills += 1;
                        self.gravacoes.push(json!(2));
                        let vazia_d: Vec<Value> = Vec::new();
                        let drops: &Vec<Value> = match prop(e, "drops") {
                            Some(Value::Array(a)) => a,
                            _ => &vazia_d,
                        };
                        for d in drops {
                            let id = prop(d, "itemId").map(para_numero).unwrap_or(f64::NAN);
                            let nome_cru = match prop(d, "nome") {
                                None | Some(Value::Null) => String::new(),
                                Some(v) => para_texto(v),
                            };
                            let raro = RARE_DROPS
                                .iter()
                                .find(|(chave, _)| *chave == id)
                                .map(|(_, nome)| *nome);
                            if raro.is_some() || nome_raro(&nome_cru) {
                                let nome = raro
                                    .map(|s| s.to_string())
                                    .unwrap_or_else(|| texto(prop(d, "nome"), 40));
                                let qtd = contar_opt(prop(d, "qtd"));
                                let sufixo = if qtd > 1.0 {
                                    format!(" ×{}", numero_para_texto(qtd))
                                } else {
                                    String::new()
                                };
                                events.push(json!({
                                    "type": "drop",
                                    "text": format!("🎁 Drop raro: {}{}", nome, sufixo),
                                }));
                            }
                        }
                    }
                }
            }
            "drop.raro" => {
                let nick_msg = match prop(&message, "nick") {
                    None | Some(Value::Null) => String::new(),
                    Some(v) => para_texto(v),
                }
                .to_lowercase();
                if !nick.is_empty() && nick_msg == nick {
                    let tipo_drop = match prop(&message, "tipo") {
                        Some(Value::String(s)) if s == "casa" => "Casa",
                        _ => "Bicicleta",
                    };
                    events.push(json!({
                        "type": "drop",
                        "text": format!(
                            "🎁 {} {} no drop!",
                            tipo_drop,
                            texto(prop(&message, "raridade"), 12)
                        ),
                    }));
                }
            }
            "lendario.captura" => {
                let nick_msg = match prop(&message, "nick") {
                    None | Some(Value::Null) => String::new(),
                    Some(v) => para_texto(v),
                }
                .to_lowercase();
                if !nick.is_empty() && nick_msg == nick {
                    self.gravacoes.push(json!(1));
                    events.push(json!({
                        "type": "shiny",
                        "text": format!(
                            "👑 Lendário capturado: {}",
                            texto(
                                prop(&message, "pokemon").and_then(|p| prop(p, "nome")),
                                30
                            )
                        ),
                    }));
                }
            }
            _ => {
                self.descartar(Some("unknownTypes"), false);
            }
        }
        self.remember_hunt();
        events
    }

    // --- consulta da página (probe) ---------------------------------------

    pub fn set_probe(&mut self, resultado: &Value, agora: f64) {
        if !(resultado.is_object() || resultado.is_array()) {
            return;
        }
        self.probe = Some(resultado.clone());
        self.probe_at = agora;
        self.hunt_read_at = Some(agora);
        let in_game = verdadeiro_opt(prop(resultado, "inGame"));
        let taken = verdadeiro_opt(prop(resultado, "taken"));
        if !in_game || taken {
            self.forget_hunt();
        } else {
            self.remember_hunt();
        }
        let atual = self.place();
        if atual != self.last_place {
            self.last_place = atual;
            self.place_since = agora;
            self.pace_samples.clear();
        }
        let s = prop(resultado, "session");
        let kills = s
            .and_then(|s| prop(s, "abates"))
            .map(para_numero)
            .unwrap_or(f64::NAN);
        if atual == Some("hunt") && verdadeiro_opt(s) && kills.is_finite() && kills >= 0.0 {
            let ms = contar_opt(s.and_then(|s| prop(s, "ms")));
            let ultima = self.pace_samples.last().cloned();
            if let Some(u) = ultima {
                if kills < u.k || ms < u.ms {
                    self.pace_samples.clear();
                }
            }
            self.pace_samples.push(Amostra { at: agora, k: kills, ms });
            let corte = agora - PACE_KEEP_MS;
            while self.pace_samples.len() > 2 && self.pace_samples[0].at < corte {
                self.pace_samples.remove(0);
            }
        }
    }

    pub fn pace(&self, agora: f64) -> Option<Value> {
        if self.pace_samples.len() < 3 || agora - self.pace_samples[0].at < 74.0 * 60000.0 {
            return None;
        }
        let em = |t: f64| -> Option<f64> {
            let mut v = None;
            for p in &self.pace_samples {
                if p.at <= t {
                    v = Some(p.k);
                } else {
                    break;
                }
            }
            v
        };
        let ultima = self.pace_samples.last()?.k;
        let k15 = em(agora - 15.0 * 60000.0)?;
        let k75 = em(agora - 75.0 * 60000.0).unwrap_or(self.pace_samples[0].k);
        Some(json!({
            "last": numero_json(ultima - k15),
            "prev": numero_json(arredondar((k15 - k75) / 4.0)),
        }))
    }

    pub fn idle_for(&self, agora: f64) -> f64 {
        if self.pace_samples.len() < 2 {
            return 0.0;
        }
        let mut since = self.pace_samples[0].at;
        for i in 1..self.pace_samples.len() {
            if self.pace_samples[i].k > self.pace_samples[i - 1].k {
                since = self.pace_samples[i].at;
            }
        }
        agora - since
    }

    // --- snapshots e leituras ---------------------------------------------

    pub fn place_for(&self, agora: f64) -> f64 {
        if self.last_place == self.place() {
            agora - self.place_since
        } else {
            0.0
        }
    }

    pub fn auto_hunt_snapshot(&self, agora: f64) -> Value {
        let mut saida = Map::new();
        saida.insert(
            "connection".into(),
            match self.connection {
                Some(id) => json!(id),
                None => Value::Null,
            },
        );
        saida.insert("welcomed".into(), Value::Bool(self.welcomed));
        saida.insert(
            "online".into(),
            Value::Bool(
                self.socket_open
                    && self.welcomed
                    && self
                        .probe
                        .as_ref()
                        .and_then(|p| prop(p, "inGame"))
                        .map(|v| estrito_igual(v, &Value::Bool(true)))
                        .unwrap_or(false),
            ),
        );
        saida.insert("frameAt".into(), numero_json(self.last_frame_at));
        saida.insert(
            "readAt".into(),
            match self.hunt_read_at {
                Some(v) => numero_json(v),
                None => Value::Null,
            },
        );
        saida.insert(
            "place".into(),
            match self.place() {
                Some(p) => Value::String(p.to_string()),
                None => Value::Null,
            },
        );
        saida.insert("placeFor".into(), numero_json(self.place_for(agora)));
        saida.insert("enteredAt".into(), numero_json(self.place_since));
        saida.insert("slug".into(), Value::String(self.last_hunt.clone()));
        if let Some(xp) = self
            .probe
            .as_ref()
            .and_then(|p| prop(p, "session"))
            .and_then(|s| prop(s, "xpTreinador"))
        {
            saida.insert("xp".into(), xp.clone());
        }
        saida.insert(
            "tower".into(),
            Value::Bool(
                self.campo("torre").map(verdadeiro).unwrap_or(false)
                    || self.reward_floor.is_some(),
            ),
        );
        saida.insert(
            "arena".into(),
            Value::Bool(
                self.campo("boss")
                    .and_then(|b| prop(b, "arena"))
                    .map(verdadeiro)
                    .unwrap_or(false),
            ),
        );
        saida.insert(
            "safari".into(),
            Value::Bool(
                self.campo("safari")
                    .and_then(|s| prop(s, "dentro"))
                    .map(verdadeiro)
                    .unwrap_or(false),
            ),
        );
        saida.insert(
            "mystic".into(),
            Value::Bool(self.campo("mistico").map(verdadeiro).unwrap_or(false)),
        );
        saida.insert(
            "home".into(),
            Value::Bool(
                self.campo("casa")
                    .and_then(|c| prop(c, "dentro"))
                    .map(verdadeiro)
                    .unwrap_or(false),
            ),
        );
        if let Some(p) = self.problem(agora) {
            if let Some(kind) = prop(&p, "kind") {
                saida.insert("problem".into(), kind.clone());
            }
        }
        Value::Object(saida)
    }

    pub fn nick(&self) -> String {
        let do_probe = self.probe.as_ref().and_then(|p| prop(p, "nick"));
        let escolhido = if verdadeiro_opt(do_probe) {
            do_probe
        } else {
            let f = self.campo("nick");
            if verdadeiro_opt(f) {
                f
            } else {
                None
            }
        };
        texto(escolhido, 24)
    }

    pub fn entrada_estoque(&self, agora: f64) -> Option<Value> {
        if !self.socket_open || !self.welcomed || self.sessao_estoque.is_none() || self.fields.is_none()
        {
            return None;
        }
        let mut saida = Map::new();
        saida.insert("sessao".into(), json!(self.sessao_estoque.unwrap()));
        let mut algum = false;
        for (idx, campo) in ["balls", "items", "automation"].iter().enumerate() {
            let idade = agora - self.estoque_campos_em[idx];
            if idade >= 0.0 && idade <= 120000.0 {
                if let Some(v) = self.campo(campo) {
                    saida.insert((*campo).to_string(), v.clone());
                    algum = true;
                }
            }
        }
        if !algum {
            return None;
        }
        Some(Value::Object(saida))
    }

    pub fn app_lives(&self, agora: f64) -> Value {
        if self.socket_open && self.welcomed && agora - self.last_frame_at <= 120000.0 {
            match &self.fields {
                Some(f) => Value::Array(linhas_oficiais(f)),
                None => Value::Array(Vec::new()),
            }
        } else {
            Value::Array(Vec::new())
        }
    }

    /// As plataformas cuja lista de oficiais desta conexão vale agora (mesma condição de
    /// [`Self::app_lives`]: socket aberto, welcome visto, quadro há até 120 s e a lista presente).
    /// Lista vazia aqui é "sem leitura", não "nenhuma live no ar".
    pub fn app_lives_lidas(&self, agora: f64) -> Vec<&'static str> {
        if !(self.socket_open && self.welcomed && agora - self.last_frame_at <= 120000.0) {
            return Vec::new();
        }
        let Some(f) = &self.fields else { return Vec::new() };
        ["twitch", "kick"]
            .into_iter()
            .filter(|p| matches!(prop(f, p).and_then(|x| prop(x, "oficiais")), Some(Value::Array(_))))
            .collect()
    }

    pub fn live_signals(&self, agora: f64) -> Option<Value> {
        let idade = agora - self.last_frame_at;
        if !self.socket_open || !self.welcomed || idade < 0.0 || idade > 120000.0 {
            return None;
        }
        let mut online: Vec<String> = Vec::new();
        let mut offline: Vec<String> = Vec::new();
        for plataforma in ["twitch", "kick"] {
            let linhas = self
                .campo(plataforma)
                .and_then(|p| prop(p, "oficiais"));
            let Some(Value::Array(linhas)) = linhas else {
                continue;
            };
            for row in linhas {
                if !matches!(prop(row, "ativo"), Some(Value::Bool(true))) {
                    continue;
                }
                let ao_vivo = match prop(row, "aoVivo") {
                    Some(Value::Bool(b)) => *b,
                    _ => continue,
                };
                let nome_bruto = if plataforma == "twitch" {
                    prop(row, "login")
                } else {
                    prop(row, "slug")
                };
                let nome = canal(plataforma, nome_bruto);
                if nome.is_empty() {
                    continue;
                }
                let chave = format!("{}:{}", plataforma, nome);
                let lista = if ao_vivo { &mut online } else { &mut offline };
                if !lista.contains(&chave) {
                    lista.push(chave);
                }
            }
        }
        Some(json!({
            "connection": match self.connection { Some(id) => json!(id), None => Value::Null },
            "online": online,
            "offline": offline,
        }))
    }

    pub fn lives(&self) -> Value {
        let twitch = lista_ao_vivo(self.campo("twitch"), "login");
        let kick = lista_ao_vivo(self.campo("kick"), "slug");
        json!({
            "twitch": twitch.unwrap_or(Value::Null),
            "kick": kick.unwrap_or(Value::Null),
        })
    }

    pub fn kick(&self) -> Value {
        let Some(k) = self.campo("kick") else {
            return Value::Null;
        };
        if !verdadeiro(k) || !(k.is_object() || k.is_array()) {
            return Value::Null;
        }
        let login = match prop(k, "login") {
            Some(Value::String(s))
                if s.len() >= 1
                    && s.len() <= 40
                    && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '.' || c == '-') =>
            {
                Some(s.to_lowercase())
            }
            _ => None,
        };
        let vinculado = match prop(k, "vinculado") {
            Some(v) if !v.is_null() => verdadeiro(v),
            _ => login.is_some(),
        };
        let bonus = prop(k, "bonus");
        let ate = |chave: &str| -> Value {
            match bonus.and_then(|b| prop(b, chave)) {
                Some(v) => {
                    let n = para_numero(v);
                    if n.is_finite() {
                        numero_json(n)
                    } else {
                        json!(0)
                    }
                }
                None => json!(0),
            }
        };
        json!({
            "linked": vinculado,
            "login": match login { Some(s) => Value::String(s), None => Value::Null },
            "pct": numero_json(contar_opt(prop(k, "pct"))),
            "bonus": {
                "xp": ate("xp"),
                "captura": ate("captura"),
                "shiny": ate("shiny"),
            },
        })
    }

    pub fn safe_to_reload(&self) -> bool {
        if self.precisa_ressincronizar {
            return false;
        }
        let onde = self.place();
        matches!(onde, Some("hunt") | Some("centro") | Some("casa") | Some("outro") | Some("login"))
            && !self
                .probe
                .as_ref()
                .map(|p| verdadeiro_opt(prop(p, "taken")))
                .unwrap_or(false)
    }

    pub fn problem(&self, agora: f64) -> Option<Value> {
        self.problem_com(agora, &OpcoesProblema::padrao())
    }

    pub fn problem_com(&self, agora: f64, opts: &OpcoesProblema) -> Option<Value> {
        let probe = self.probe.as_ref()?;
        if verdadeiro_opt(prop(probe, "taken")) {
            return Some(json!({
                "kind": "taken",
                "text": "Conta aberta em outro lugar: o jogo pausou esta sessão.",
            }));
        }
        if let Some(alert) = prop(probe, "alert") {
            if verdadeiro(alert) {
                return Some(json!({
                    "kind": "alert",
                    "text": format!("O jogo avisou: {}", texto(Some(alert), 80)),
                }));
            }
        }
        if !verdadeiro_opt(prop(probe, "inGame")) {
            return Some(json!({
                "kind": "login",
                "text": "Na tela de login: entre de novo nesta conta.",
            }));
        }
        if !self.socket_open
            && self.socket_closed_at != 0.0
            && agora - self.socket_closed_at > 60000.0
        {
            return Some(json!({
                "kind": "offline",
                "text": "Sem conexão com o servidor do jogo há mais de 1 minuto.",
            }));
        }
        if self.last_frame_at != 0.0 && agora - self.last_frame_at > opts.silent_ms {
            return Some(json!({
                "kind": "silent",
                "text": "O servidor do jogo parou de responder.",
            }));
        }
        if self.place() == Some("centro") && agora - self.place_since > opts.stuck_ms {
            return Some(json!({
                "kind": "stuck",
                "text": format!(
                    "Parada no Centro Pokémon há {} min (sem poção ou revive?).",
                    numero_para_texto(arredondar((agora - self.place_since) / 60000.0))
                ),
            }));
        }
        if self.place() == Some("hunt") && self.idle_for(agora) > opts.idle_ms {
            return Some(json!({
                "kind": "semAbates",
                "text": format!(
                    "Sem abater nada na hunt há {} min (equipe sem força ou sem poção?).",
                    numero_para_texto(arredondar(self.idle_for(agora) / 60000.0))
                ),
            }));
        }
        None
    }

    pub fn mobile_reading(&self) -> Option<Value> {
        if !self.socket_open || !self.welcomed || self.sessao_estoque.is_none() || self.fields.is_none()
        {
            return None;
        }
        let s = self.probe.as_ref().and_then(|p| prop(p, "session"));
        let session = match s {
            Some(v) if v.is_object() => {
                let mut sessao = Map::new();
                for chave in ["ms", "abates", "shinies", "capturas", "shiniesVistos"] {
                    if let Some(valor) = prop(v, chave) {
                        let destino = match chave {
                            "abates" => "kills",
                            "capturas" => "captures",
                            "shiniesVistos" => "seen",
                            outra => outra,
                        };
                        sessao.insert(destino.to_string(), valor.clone());
                    }
                }
                let mut drops = Map::new();
                for chave in SESSION_DROPS {
                    if let Some(valor) = prop(v, chave) {
                        drops.insert(chave.to_string(), valor.clone());
                    }
                }
                sessao.insert("drops".into(), Value::Object(drops));
                Some(Value::Object(sessao))
            }
            _ => None,
        };
        let team_rows = if self.has_team && self.choice_team.len() <= 6 {
            let active = self.campo("activeId").cloned();
            let mut linhas = Vec::new();
            for (_, m) in &self.choice_team {
                let ativo = match &active {
                    Some(a) => estrito_igual(&m.id, a),
                    None => false,
                };
                linhas.push(json!({
                    "slot": numero_json_opt(m.slot),
                    "speciesId": numero_json_opt(m.species_id),
                    "level": numero_json_opt(m.nivel),
                    "hp": numero_json_opt(m.hp),
                    "maxHp": numero_json_opt(m.hp_max),
                    "active": ativo,
                }));
            }
            Some(Value::Array(linhas))
        } else {
            None
        };
        let mut saida = Map::new();
        saida.insert("stateAt".into(), numero_json(self.estado_lido_em));
        saida.insert(
            "team".into(),
            match team_rows {
                Some(v) => v,
                None => Value::Null,
            },
        );
        saida.insert(
            "session".into(),
            match session {
                Some(v) => v,
                None => Value::Null,
            },
        );
        if let Some(andar) = self.campo("torre").and_then(|t| prop(t, "andar")) {
            saida.insert("floor".into(), andar.clone());
        }
        if let Some(alvo) = self.campo("torre").and_then(|t| prop(t, "alvo")) {
            saida.insert("goal".into(), alvo.clone());
        }
        Some(Value::Object(saida))
    }

    pub fn summary(&self) -> Value {
        let Some(s) = self.probe.as_ref().and_then(|p| prop(p, "session")) else {
            return Value::Null;
        };
        if !(s.is_object() || s.is_array()) {
            return Value::Null;
        }
        let valid = |v: Option<&Value>| -> Option<f64> {
            let n = v.and_then(numero_estrito)?;
            if n.is_finite() && n >= 0.0 {
                Some(n)
            } else {
                None
            }
        };
        let ms = valid(prop(s, "ms"));
        let hours = ms.map(|m| m.max(60000.0) / 3600000.0);
        let rate = |chave: &str| -> Value {
            match (hours, valid(prop(s, chave))) {
                (Some(h), Some(n)) if h != 0.0 => numero_json(arredondar(n / h)),
                _ => Value::Null,
            }
        };
        let drops: f64 = SESSION_DROPS
            .iter()
            .map(|k| contar_opt(prop(s, k)))
            .sum();
        json!({
            "minutes": numero_json(arredondar(contar_opt(prop(s, "ms")) / 60000.0)),
            "xpH": rate("xpTreinador"),
            "goldH": rate("gold"),
            "kills": numero_json(contar_opt(prop(s, "abates"))),
            "captures": numero_json(contar_opt(prop(s, "capturas"))),
            "shinies": numero_json(contar_opt(prop(s, "shinies"))),
            "seen": numero_json(contar_opt(prop(s, "shiniesVistos"))),
            "drops": numero_json(drops),
        })
    }

    pub fn vote(&self) -> bool {
        self.probe
            .as_ref()
            .and_then(|p| prop(p, "vote"))
            .map(verdadeiro)
            .unwrap_or(false)
    }

    pub fn choice_policy_input(&self, principal_id: &Value) -> Value {
        if self.choice_policy_issue(principal_id).is_some() {
            return Value::Null;
        }
        let Some(t) = self.campo("torre").cloned() else {
            return Value::Null;
        };
        let aoe: Option<Vec<Value>> = match prop(&t, "aoe") {
            Some(Value::Array(lista))
                if lista
                    .iter()
                    .all(|id| inteiro_seguro(id).map(|n| n > 0.0).unwrap_or(false)) =>
            {
                Some(lista.clone())
            }
            _ => None,
        };
        let mut equipe = Vec::new();
        for (_, m) in &self.choice_team {
            let mut linha = Map::new();
            linha.insert("id".into(), m.id.clone());
            linha.insert("hp".into(), numero_json_opt(m.hp));
            linha.insert("hpMax".into(), numero_json_opt(m.hp_max));
            linha.insert(
                "caido".into(),
                match m.caido {
                    Some(b) => Value::Bool(b),
                    None => Value::Null,
                },
            );
            linha.insert("nivel".into(), numero_json_opt(m.nivel));
            linha.insert("poder".into(), numero_json_opt(m.poder));
            let tem_aoe = match &aoe {
                Some(lista) => Value::Bool(lista.iter().any(|id| mesmo_valor_zero(id, &m.id))),
                None => Value::Null,
            };
            linha.insert("temAoE".into(), tem_aoe);
            equipe.push(Value::Object(linha));
        }
        let mut saida = Map::new();
        saida.insert("andar".into(), prop(&t, "andar").cloned().unwrap_or(Value::Null));
        saida.insert(
            "ate".into(),
            prop(&t, "escolha")
                .and_then(|e| prop(e, "ate"))
                .cloned()
                .unwrap_or(Value::Null),
        );
        if let Some(tipo) = prop(&t, "escolha").and_then(|e| prop(e, "tipo")) {
            saida.insert("tipoAndar".into(), tipo.clone());
        }
        saida.insert("principalId".into(), principal_id.clone());
        saida.insert("equipe".into(), Value::Array(equipe));
        Value::Object(saida)
    }

    pub fn choice_fields(&mut self, agora: f64, mono: f64) -> Value {
        let clock = self.choice_clock(agora, mono);
        let t = self.campo("torre").cloned();
        let mut saida = Map::new();
        if let Some(v) = t.as_ref().and_then(|t| prop(t, "andar")) {
            saida.insert("andarEstado".into(), v.clone());
        }
        if let Some(v) = t
            .as_ref()
            .and_then(|t| prop(t, "escolha"))
            .and_then(|e| prop(e, "tipo"))
        {
            saida.insert("tipoEstado".into(), v.clone());
        }
        let ate_seguro = t
            .as_ref()
            .and_then(|t| prop(t, "escolha"))
            .and_then(|e| prop(e, "ate"))
            .and_then(inteiro_seguro);
        let segundos = match (&clock, ate_seguro) {
            (Some(c), Some(ate)) => {
                let offset = numero_estrito(prop(c, "offset").unwrap()).unwrap_or(f64::NAN);
                Some(((ate - agora - offset) / 1000.0).ceil())
            }
            _ => None,
        };
        saida.insert(
            "segundosEstado".into(),
            match segundos {
                Some(v) => numero_json(v),
                None => Value::Null,
            },
        );
        saida.insert(
            "andar".into(),
            Value::Bool(
                t.as_ref()
                    .and_then(|t| prop(t, "andar"))
                    .and_then(inteiro_seguro)
                    .is_some(),
            ),
        );
        saida.insert(
            "ate".into(),
            Value::Bool(ate_seguro.is_some()),
        );
        saida.insert("equipe".into(), Value::Bool(self.has_team));
        saida.insert(
            "aoe".into(),
            Value::Bool(
                t.as_ref()
                    .and_then(|t| prop(t, "aoe"))
                    .map(|v| v.is_array())
                    .unwrap_or(false),
            ),
        );
        saida.insert("calibrado".into(), Value::Bool(clock.is_some()));
        saida.insert(
            "relogio".into(),
            Value::Bool(
                self.campo("servidorAgora")
                    .map(|v| inteiro_seguro(v).is_some())
                    .unwrap_or(false),
            ),
        );
        Value::Object(saida)
    }

    /// Para a lista de diárias e o lembrete da Torre. Evidência atual e válida: conexão viva, boas-vindas válidas do
    /// servidor, campo "torre" confirmado nesta conexão, dentro da janela de leitura e no mesmo dia da Torre (renova às
    /// 18h de Brasília). Campo de conexão que caiu, de delta antigo ou de antes da renovação não marca dia novo como feito.
    pub fn tower_confirmada(&self, agora: f64) -> Value {
        if !self.socket_open || !self.welcomed || self.torre_at == 0.0 || self.torre_conexao != self.connection {
            return Value::Null;
        }
        let age = agora - self.torre_at;
        let mesmo_dia = match (torre_day_key(self.torre_at as i64), torre_day_key(agora as i64)) {
            (Ok(a), Ok(b)) => a == b,
            _ => false,
        };
        if age < 0.0 || age > FRESH_MS || !mesmo_dia {
            return Value::Null;
        }
        self.tower()
    }

    /// Compatibilidade com o fixture congelado (o `tower()` da porta original, sem a validação de frescor).
    pub fn tower(&self) -> Value {
        let Some(t) = self.campo("torre") else {
            return Value::Null;
        };
        if !verdadeiro(t) {
            return Value::Null;
        }
        let andar = prop(t, "andar").map(para_numero).unwrap_or(f64::NAN);
        if !f64_seguro(andar) {
            return Value::Null;
        }
        let alvo = prop(t, "alvo").map(para_numero).unwrap_or(f64::NAN);
        let alvo = if alvo.is_nan() || alvo == 0.0 { 0.0 } else { alvo };
        json!({
            "andar": numero_json(andar),
            "alvo": numero_json(alvo),
            "rotacao": match self.tower_rotation { Some(r) => numero_json(r), None => Value::Null },
        })
    }

    pub fn in_center(&self) -> bool {
        self.campo("noCentro").map(verdadeiro).unwrap_or(false)
    }

    pub fn active_id(&self) -> Value {
        match self.campo("activeId") {
            Some(Value::Null) | None => Value::Null,
            Some(v) => v.clone(),
        }
    }

    pub fn trainer_level(&self) -> Value {
        numero_json(contar_opt(self.campo("level")))
    }

    pub fn team(&self) -> Value {
        let mut membros = self.team.clone();
        membros.sort_by(|a, b| {
            let d = a.1.slot - b.1.slot;
            if d.is_nan() {
                std::cmp::Ordering::Equal
            } else if d < 0.0 {
                std::cmp::Ordering::Less
            } else if d > 0.0 {
                std::cmp::Ordering::Greater
            } else {
                std::cmp::Ordering::Equal
            }
        });
        Value::Array(membros.into_iter().map(|(_, m)| m.para_json()).collect())
    }

    pub fn type_chart(&self) -> Value {
        self.type_chart.clone().unwrap_or(Value::Null)
    }

    pub fn amplification(&self) -> Value {
        numero_json(self.amplification)
    }

    pub fn probe_age(&self, agora: f64) -> Value {
        if self.probe_at != 0.0 {
            numero_json(agora - self.probe_at)
        } else {
            Value::Null
        }
    }
}

// --- funções livres ---------------------------------------------------------

fn valor_verdadeiro(fields: &Value, chave: &str) -> bool {
    prop(fields, chave).map(verdadeiro).unwrap_or(false)
}

fn chave_escolha(v: &Value) -> Option<i64> {
    let n = inteiro_seguro(v)?;
    if n >= i64::MIN as f64 && n <= i64::MAX as f64 {
        Some(n as i64)
    } else {
        None
    }
}

fn escolha_de_obj(obj: &Map<String, Value>) -> MembroEscolha {
    let numero = |k: &str| obj.get(k).and_then(numero_estrito).filter(|x| x.is_finite());
    let hp = numero("hp");
    MembroEscolha {
        id: obj.get("id").cloned().unwrap_or(Value::Null),
        slot: numero("slot"),
        species_id: numero("speciesId"),
        hp,
        hp_max: numero("maxHp"),
        caido: hp.map(|h| h == 0.0),
        nivel: numero("level"),
        poder: numero("poder"),
    }
}

fn numero_ou_zero(v: Option<&Value>) -> f64 {
    match v {
        None => 0.0,
        Some(v) => {
            let n = para_numero(v);
            if n.is_nan() || n == 0.0 {
                0.0
            } else {
                n
            }
        }
    }
}

fn membro_equipe(p: &Value) -> Option<EquipeMembro> {
    let obj = p.as_object()?;
    let slot_v = obj.get("slot")?;
    if slot_v.is_null() {
        return None;
    }
    let id_v = obj.get("id")?;
    if id_v.is_null() {
        return None;
    }
    let tipos = match obj.get("tipos") {
        Some(Value::Array(lista)) => lista
            .iter()
            .take(2)
            .map(|t| texto(Some(t), 12).to_uppercase())
            .collect(),
        _ => Vec::new(),
    };
    let tm_elemental = match obj.get("tmElemental") {
        Some(v) if verdadeiro(v) => Some(texto(Some(v), 12).to_uppercase()),
        _ => None,
    };
    Some(EquipeMembro {
        id: id_v.clone(),
        slot: para_numero(slot_v),
        nome: texto(obj.get("nome"), 30),
        species_id: numero_ou_zero(obj.get("speciesId")),
        level: contar_opt(obj.get("level")),
        hp: numero_ou_zero(obj.get("hp")),
        max_hp: numero_ou_zero(obj.get("maxHp")),
        poder: numero_ou_zero(obj.get("poder")),
        tipos,
        tm_elemental,
    })
}

fn definir_equipe(equipe: &mut Vec<(Value, EquipeMembro)>, id: Value, m: EquipeMembro) {
    if let Some((_, atual)) = equipe.iter_mut().find(|(k, _)| mesmo_valor_zero(k, &id)) {
        *atual = m;
    } else {
        equipe.push((id, m));
    }
}

fn slug_valido(v: &Value) -> bool {
    let Some(s) = v.as_str() else {
        return false;
    };
    let mut chars = s.chars();
    let Some(primeiro) = chars.next() else {
        return false;
    };
    if !primeiro.is_ascii_alphanumeric() {
        return false;
    }
    let resto: Vec<char> = chars.collect();
    if resto.len() > 39 {
        return false;
    }
    resto
        .iter()
        .all(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
}

/// `SKIP_TYPES.test(payload)`: prefixo exato `{"t":"` e o tipo na lista.
fn pular_tipo(payload: &str) -> bool {
    let Some(resto) = payload.strip_prefix("{\"t\":\"") else {
        return false;
    };
    let Some(fim) = resto.find('"') else {
        return false;
    };
    let tipo = &resto[..fim];
    if matches!(
        tipo,
        "campo"
            | "campo.init"
            | "pong"
            | "vivo"
            | "praca.salas"
            | "market"
            | "onlineUnicos"
            | "comunidade"
            | "amigos"
            | "comercio"
    ) {
        return true;
    }
    for prefixo in ["chat", "ranking", "mercado"] {
        if let Some(cauda) = tipo.strip_prefix(prefixo) {
            if cauda
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '.')
            {
                return true;
            }
        }
    }
    false
}

/// Nome raro pelo texto: `/ticket|bone|osso|fragment|fragmento|token|tm disk|egg|ovo/i`.
fn nome_raro(nome: &str) -> bool {
    let s = nome.to_lowercase();
    ["ticket", "bone", "osso", "fragment", "fragmento", "token", "tm disk", "egg", "ovo"]
        .iter()
        .any(|p| s.contains(p))
}

/// `channel(platform, name)` de lives-policy.js (twitch: 3..25 [A-Za-z0-9_];
/// kick: 2..25 [a-z0-9_-], tudo em minúsculas).
pub fn canal(plataforma: &str, nome: Option<&Value>) -> String {
    let Some(Value::String(s)) = nome else {
        return String::new();
    };
    if plataforma == "twitch" {
        let n = s.chars().count();
        if (3..=25).contains(&n)
            && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
        {
            return s.to_ascii_lowercase();
        }
        return String::new();
    }
    if plataforma != "kick" {
        return String::new();
    }
    if s.chars()
        .any(|c| !(c.is_ascii_alphanumeric() || c == '_' || c == '-'))
    {
        return String::new();
    }
    let slug = s.to_ascii_lowercase();
    let n = slug.chars().count();
    if (2..=25).contains(&n) {
        slug
    } else {
        String::new()
    }
}

/// `officialRows(estado)` de lives-policy.js.
pub fn linhas_oficiais(estado: &Value) -> Vec<Value> {
    let mut linhas = Vec::new();
    for plataforma in ["twitch", "kick"] {
        let Some(Value::Array(lista)) = prop(estado, plataforma).and_then(|p| prop(p, "oficiais"))
        else {
            continue;
        };
        for item in lista {
            if !matches!(prop(item, "aoVivo"), Some(Value::Bool(true)))
                || !matches!(prop(item, "ativo"), Some(Value::Bool(true)))
            {
                continue;
            }
            let campo_nome = if plataforma == "twitch" { "login" } else { "slug" };
            let nome = canal(plataforma, prop(item, campo_nome));
            if nome.is_empty() {
                continue;
            }
            let viewers = match prop(item, "espectadores") {
                Some(v) => inteiro_seguro(v)
                    .filter(|n| *n > 0.0)
                    .map(numero_json)
                    .unwrap_or_else(|| json!(0)),
                None => json!(0),
            };
            linhas.push(json!({
                "platform": plataforma,
                "channel": nome,
                "viewers": viewers,
            }));
        }
    }
    linhas
}

fn lista_ao_vivo(source: Option<&Value>, chave: &str) -> Option<Value> {
    let lista = match source.and_then(|s| prop(s, "oficiais")) {
        Some(Value::Array(a)) => a,
        _ => return None,
    };
    let mut linhas: Vec<(String, f64)> = Vec::new();
    for c in lista {
        if !verdadeiro(c) {
            continue;
        }
        if !verdadeiro_opt(prop(c, "aoVivo")) {
            continue;
        }
        if matches!(prop(c, "ativo"), Some(Value::Bool(false))) {
            continue;
        }
        let Some(Value::String(nome)) = prop(c, chave) else {
            continue;
        };
        let n = nome.chars().count();
        if !(1..=40).contains(&n)
            || !nome
                .chars()
                .all(|ch| ch.is_ascii_alphanumeric() || ch == '_' || ch == '.' || ch == '-')
        {
            continue;
        }
        let viewers = contar_opt(prop(c, "espectadores"));
        linhas.push((nome.clone(), viewers));
    }
    linhas.sort_by(|a, b| {
        let d = b.1 - a.1;
        if d.is_nan() {
            std::cmp::Ordering::Equal
        } else if d < 0.0 {
            std::cmp::Ordering::Less
        } else if d > 0.0 {
            std::cmp::Ordering::Greater
        } else {
            std::cmp::Ordering::Equal
        }
    });
    Some(Value::Array(
        linhas
            .into_iter()
            .map(|(nome, viewers)| json!({"name": nome, "viewers": numero_json(viewers)}))
            .collect(),
    ))
}

/// `purchaseText(p)` de game-watch.js. Devolve `None` quando o original lança
/// `TypeError` (entrada `null`/`undefined`, ao ler `p.currency`).
pub fn purchase_text(p: &Value) -> Option<String> {
    if p.is_null() {
        return None;
    }
    let moeda = {
        let bruto = match prop(p, "currency") {
            None => Value::String("undefined".to_string()),
            Some(v) => v.clone(),
        };
        let s = para_texto(&bruto);
        let minusculo = s.to_lowercase();
        if matches!(
            minusculo.as_str(),
            "orb" | "orbs" | "gema" | "gemas" | "gems"
        ) {
            "Gemas"
        } else if minusculo.contains("diamante") {
            "Diamantes"
        } else {
            "Coins"
        }
    };
    let bruto_item = texto(prop(p, "item"), 40);
    let item = remover_prefixo_quantidade(&bruto_item);
    let preco = contar_opt(prop(p, "price"));
    let qtd = contar_opt(prop(p, "qty"));
    let mut saida = format!(
        "🎯 Sniper comprou {}× {}",
        numero_para_texto(qtd),
        item
    );
    if preco > 0.0 {
        saida.push_str(&format!(
            " por {} {}",
            agrupar_pt_br(preco),
            moeda
        ));
    }
    Some(saida)
}

fn remover_prefixo_quantidade(item: &str) -> String {
    let chars: Vec<char> = item.chars().collect();
    let mut i = 0usize;
    while i < chars.len() && chars[i].is_ascii_digit() {
        i += 1;
    }
    if i == 0 {
        return item.to_string();
    }
    let mut j = i;
    while j < chars.len() && espaco_js_char(chars[j]) {
        j += 1;
    }
    if j < chars.len() && matches!(chars[j], 'x' | 'X' | '×') {
        j += 1;
        while j < chars.len() && espaco_js_char(chars[j]) {
            j += 1;
        }
        return chars[j..].iter().collect();
    }
    item.to_string()
}

fn agrupar_pt_br(valor: f64) -> String {
    if !valor.is_finite() {
        return numero_para_texto(valor);
    }
    let inteiro = valor.trunc().abs();
    let texto = format!("{:.0}", inteiro);
    let mut saida = String::new();
    let n = texto.len();
    for (i, c) in texto.chars().enumerate() {
        if i > 0 && (n - i) % 3 == 0 {
            saida.push('.');
        }
        saida.push(c);
    }
    if valor < 0.0 {
        format!("-{}", saida)
    } else {
        saida
    }
}
