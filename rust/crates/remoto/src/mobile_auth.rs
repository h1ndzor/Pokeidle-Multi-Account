//! Pareamento e provas do celular (`src/mobile-auth.js`), e a leitura do corpo dos pedidos
//! (`parse` de `src/mobile-server.js`), que é a fronteira de texto da autenticação.
//!
//! Relógio, cripto (chave P-256, SHA-256, ECDSA, sorteio) e auditoria entram por trait.
//! O estado vive só na memória da instância, como o `Map` privado do JS.
use crate::jsjson::{self, Js};
use crate::jsurl;
use crate::mobile_actions::valid_op;

const MIN: f64 = 60_000.0;
const DAY: f64 = 24.0 * 60.0 * MIN;
const SPKI_PREFIX: [u8; 27] = [
    0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01, 0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07,
    0x03, 0x42, 0x00, 0x04,
];
/// Tamanho máximo do corpo aceito pelo servidor (`MAX_BODY`).
pub const MAX_BODY: usize = 4096;

/// Corpo de pedido já lido: objeto plano, só texto, chaves sem repetição. Texto em UTF-16.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Corpo(Vec<(Vec<u16>, Vec<u16>)>);

impl Corpo {
    /// Monta um corpo a partir de pares (chave repetida fica com o último valor, como no JS).
    pub fn de(campos: &[(&str, &str)]) -> Corpo {
        let mut out: Vec<(Vec<u16>, Vec<u16>)> = Vec::new();
        for (k, v) in campos {
            let k: Vec<u16> = k.encode_utf16().collect();
            let v: Vec<u16> = v.encode_utf16().collect();
            match out.iter_mut().find(|(name, _)| *name == k) {
                Some(slot) => slot.1 = v,
                None => out.push((k, v)),
            }
        }
        Corpo(out)
    }

    /// Os pares (chave, valor) em UTF-16, na ordem em que apareceram.
    pub fn campos(&self) -> &[(Vec<u16>, Vec<u16>)] {
        &self.0
    }

    fn get(&self, key: &str) -> Option<&[u16]> {
        let k: Vec<u16> = key.encode_utf16().collect();
        self.0.iter().find(|(name, _)| *name == k).map(|(_, v)| v.as_slice())
    }

    /// `exact(body, fields)`: exatamente essas chaves.
    fn exact(&self, fields: &[&str]) -> bool {
        self.0.len() == fields.len() && fields.iter().all(|f| self.get(f).is_some())
    }

    /// Valor em ASCII (todo valor útil aqui é ASCII; o resto é recusado por quem lê).
    fn ascii(&self, key: &str) -> Option<String> {
        let v = self.get(key)?;
        v.iter().all(|u| *u < 0x80).then(|| v.iter().map(|u| *u as u8 as char).collect())
    }
}

/// `parse(buffer)` do servidor: UTF-8 estrito (BOM fica e derruba o `JSON.parse`), objeto com
/// valores só de texto e tantas chaves quantos `:` houver no texto (pega chave repetida, mesmo
/// escapada). `None` é o 400 do servidor, venha de exceção ou de `null`.
pub fn ler_corpo(bytes: &[u8]) -> Option<Corpo> {
    let text = std::str::from_utf8(bytes).ok()?;
    let Js::Obj(fields) = &jsjson::parse(text)? else { return None };
    let colons = text.bytes().filter(|b| *b == b':').count();
    if fields.len() != colons {
        return None;
    }
    let mut out = Vec::with_capacity(fields.len());
    for (k, v) in fields {
        let Js::Str(v) = v else { return None };
        out.push((k.clone(), v.clone()));
    }
    Some(Corpo(out))
}

const B64: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/// `Buffer#toString('base64url')`.
pub fn base64url(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let n = (chunk[0] as u32) << 16 | (*chunk.get(1).unwrap_or(&0) as u32) << 8 | *chunk.get(2).unwrap_or(&0) as u32;
        let chars = chunk.len() + 1;
        for i in 0..chars {
            out.push(B64[(n >> (18 - 6 * i) & 63) as usize] as char);
        }
    }
    out
}

/// `decode(value, size)`: base64url com ida e volta exata (sem preenchimento, sem bits sobrando).
pub fn decode(value: &str, size: usize) -> Option<Vec<u8>> {
    if value.len() != (size * 4).div_ceil(3) {
        return None;
    }
    let mut bits: u32 = 0;
    let mut nbits = 0;
    let mut out = Vec::with_capacity(size);
    for b in value.bytes() {
        let v = B64.iter().position(|c| *c == b)? as u32;
        bits = bits << 6 | v;
        nbits += 6;
        if nbits >= 8 {
            nbits -= 8;
            out.push((bits >> nbits) as u8);
            bits &= (1 << nbits) - 1;
        }
    }
    (out.len() == size && base64url(&out) == value).then_some(out)
}

/// Relógios. `Err` é o relógio que lança: a instância se desliga.
pub trait Relogio {
    /// `now()` (relógio civil, ms).
    fn agora(&mut self) -> Result<f64, ()>;
    /// `monotonic()` (`performance.now()`, ms).
    fn monotonico(&mut self) -> Result<f64, ()>;
}

/// Criptografia e sorteio (`node:crypto` no JS).
pub trait Cripto {
    type Chave: Clone;
    /// `createPublicKey({ key: der, format: 'der', type: 'spki' })` aceito como EC `prime256v1`.
    /// `None` quando o JS devolveria `null` (lança, outro tipo ou outra curva).
    fn chave_p256(&mut self, der: &[u8]) -> Option<Self::Chave>;
    fn sha256(&mut self, dados: &[u8]) -> [u8; 32];
    /// `crypto.verify('sha256', mensagem, { key, dsaEncoding: 'ieee-p1363' }, assinatura)`.
    /// `Err` quando o JS lançaria (o servidor responde 400).
    fn verificar(&mut self, chave: &Self::Chave, mensagem: &[u8], assinatura: &[u8]) -> Result<bool, ()>;
    /// `crypto.randomInt(limite)`.
    fn inteiro_aleatorio(&mut self, limite: u32) -> u64;
    /// `crypto.randomBytes(n)`.
    fn bytes_aleatorios(&mut self, n: usize) -> Vec<u8>;
}

/// `audit?.record(evento, id)` e `onDeviceLost(id)`.
pub trait Auditoria {
    fn registrar(&mut self, _evento: &str, _id: Option<&str>) {}
    /// Avisado antes de apagar o último registro do aparelho. Falha aqui não muda nada.
    fn aparelho_perdido(&mut self, _id: &str) {}
}

impl Auditoria for () {}

#[derive(Clone, Copy, Debug, PartialEq)]
struct Instante {
    wall: f64,
    mono: f64,
}

#[derive(Clone, Debug)]
struct Ticket {
    start: Instante,
    code: String,
    failures: u32,
}

#[derive(Clone, Debug)]
struct Pendente<K> {
    device_id: String,
    start: Instante,
    key: K,
    fingerprint: String,
}

#[derive(Clone, Debug)]
struct Nonce {
    start: Instante,
    epoch: u64,
    op: String,
}

#[derive(Clone, Debug)]
struct Aparelho<K> {
    id: String,
    /// Identidade do registro (o `===` do objeto no JS).
    serial: u64,
    key: K,
    fingerprint: String,
    origin: String,
    scopes: Vec<String>,
    issued: Instante,
    last: Instante,
    nonces: Vec<(String, Nonce)>,
    requests: Vec<f64>,
}

/// Resposta para o celular (`{ status, body }`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Resposta {
    /// `{ error: 'denied' }` com esse status.
    Negado(u16),
    /// 202 `{ deviceId }`.
    Pareando { device_id: String },
    /// 200 `{ nonce, expiresIn: 30 }`.
    Desafio { nonce: String, expires_in: u32 },
}

impl Resposta {
    pub fn status(&self) -> u16 {
        match self {
            Resposta::Negado(s) => *s,
            Resposta::Pareando { .. } => 202,
            Resposta::Desafio { .. } => 200,
        }
    }
}

/// Prova aceita. Resultado interno, não vai para o celular. Revalidar com
/// [`MobileAuth::atual`] depois de qualquer espera e antes de responder.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Concessao {
    pub locked: bool,
    pub op: String,
    epoch: u64,
    device_id: String,
    serial: u64,
}

/// `openPair()`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Codigo {
    pub code: String,
    pub expires_in: u32,
}

/// `localPair()`.
#[derive(Clone, Debug, PartialEq)]
pub enum ParLocal {
    Codigo { code: String, expires_in: f64 },
    Aparelho { id: String, fingerprint: String, expires_in: f64 },
}

/// Linha de `list()`.
#[derive(Clone, Debug, PartialEq)]
pub struct Listado {
    pub device_id: String,
    pub fingerprint: String,
    pub scopes: Vec<String>,
    pub issued_at: f64,
    pub last_used_at: f64,
    pub expires_at: f64,
}

/// Origem recusada (`TypeError('Configuração móvel inválida')`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ConfiguracaoInvalida;

/// `createMobileAuth({ origin, audit, now, monotonic, randomInt, randomBytes, onDeviceLost })`.
pub struct MobileAuth<R: Relogio, C: Cripto, A: Auditoria> {
    origin: String,
    relogio: R,
    cripto: C,
    audit: A,
    devices: Vec<Aparelho<C::Chave>>,
    serial: u64,
    epoch: u64,
    locked: bool,
    disabled: bool,
    previous: Option<Instante>,
    ticket: Option<Ticket>,
    pending: Option<Pendente<C::Chave>>,
    penalty: f64,
    blocked_until: f64,
}

fn deny(status: u16) -> Resposta {
    Resposta::Negado(status)
}

impl<R: Relogio, C: Cripto, A: Auditoria> MobileAuth<R, C, A> {
    /// Só `https://host[:porta]` já na forma canônica (ver `jsurl`).
    pub fn new(origin: &str, relogio: R, cripto: C, audit: A) -> Result<Self, ConfiguracaoInvalida> {
        if !jsurl::exact_https_origin(origin) {
            return Err(ConfiguracaoInvalida);
        }
        Ok(MobileAuth {
            origin: origin.to_owned(),
            relogio,
            cripto,
            audit,
            devices: Vec::new(),
            serial: 0,
            epoch: 0,
            locked: false,
            disabled: false,
            previous: None,
            ticket: None,
            pending: None,
            penalty: 0.0,
            blocked_until: 0.0,
        })
    }

    pub fn relogio(&mut self) -> &mut R {
        &mut self.relogio
    }
    pub fn cripto(&mut self) -> &mut C {
        &mut self.cripto
    }
    pub fn auditoria(&mut self) -> &mut A {
        &mut self.audit
    }

    fn parse_key(&mut self, value: &str) -> Option<(C::Chave, String)> {
        let der = decode(value, 91)?;
        if der[..SPKI_PREFIX.len()] != SPKI_PREFIX {
            return None;
        }
        let key = self.cripto.chave_p256(&der)?;
        let hash = self.cripto.sha256(&der);
        let hex: String = hash[..8].iter().map(|b| format!("{b:02X}")).collect();
        let fingerprint = [&hex[0..4], &hex[4..8], &hex[8..12], &hex[12..16]].join("-");
        Some((key, fingerprint))
    }

    fn invalidate(&mut self, all: bool) {
        self.epoch += 1;
        self.cancel_pair("denied");
        if all {
            let ids: Vec<String> = self.devices.iter().map(|d| d.id.clone()).collect();
            for id in ids {
                self.revoke(&id);
            }
        } else {
            for d in &mut self.devices {
                d.nonces.clear();
            }
        }
    }

    fn cancel_pair(&mut self, reason: &str) {
        if self.ticket.is_none() && self.pending.is_none() {
            return;
        }
        self.ticket = None;
        self.pending = None;
        self.audit.registrar(reason, None);
    }

    /// `revoke(id)`.
    pub fn revoke(&mut self, id: &str) -> bool {
        if !self.devices.iter().any(|d| d.id == id) {
            return false;
        }
        self.audit.aparelho_perdido(id);
        let Some(pos) = self.devices.iter().position(|d| d.id == id) else { return false };
        self.devices.remove(pos);
        self.audit.registrar("revoked", Some(id));
        true
    }

    /// `disable()` / `passwordChanged()`: desliga de vez e revoga tudo.
    pub fn disable(&mut self) {
        self.disabled = true;
        self.invalidate(true);
    }

    pub fn password_changed(&mut self) {
        self.disable();
    }

    /// `invalidatePending()`.
    pub fn invalidate_pending(&mut self) {
        self.invalidate(false);
    }

    /// `revokeAll()`.
    pub fn revoke_all(&mut self) {
        self.invalidate(true);
    }

    fn tick(&mut self) -> Option<Instante> {
        if self.disabled {
            return None;
        }
        let Ok(wall) = self.relogio.agora() else {
            self.disable();
            return None;
        };
        let Ok(mono) = self.relogio.monotonico() else {
            self.disable();
            return None;
        };
        let backwards = self.previous.is_some_and(|p| wall < p.wall || mono < p.mono);
        if !crate::js::safe_f(wall) || wall < 0.0 || !mono.is_finite() || mono < 0.0 || backwards {
            self.disable();
            return None;
        }
        let now = Instante { wall, mono };
        self.previous = Some(now);
        let expired = |start: &Instante, ttl: f64| mono - start.mono >= ttl || wall - start.wall >= ttl;
        if self.ticket.as_ref().is_some_and(|t| expired(&t.start, 90_000.0)) {
            self.cancel_pair("timeout");
        }
        if self.pending.as_ref().is_some_and(|p| expired(&p.start, MIN)) {
            self.cancel_pair("timeout");
        }
        let mut i = 0;
        while i < self.devices.len() {
            let d = &self.devices[i];
            if expired(&d.issued, DAY) || expired(&d.last, 30.0 * MIN) {
                let id = d.id.clone();
                self.audit.aparelho_perdido(&id);
                self.devices.remove(i);
                self.audit.registrar("expired", Some(&id));
                continue;
            }
            let d = &mut self.devices[i];
            d.nonces.retain(|(_, e)| !expired(&e.start, 30_000.0));
            d.requests.retain(|t| mono - t < MIN);
            i += 1;
        }
        Some(now)
    }

    /// `openPair()`: código de 8 dígitos por 90 s.
    pub fn open_pair(&mut self) -> Option<Codigo> {
        let start = self.tick()?;
        if self.locked || self.devices.len() >= 4 || start.mono < self.blocked_until {
            return None;
        }
        let code = format!("{:08}", self.cripto.inteiro_aleatorio(100_000_000));
        self.cancel_pair("denied");
        self.audit.registrar("open", None);
        self.ticket = Some(Ticket { start, code: code.clone(), failures: 0 });
        Some(Codigo { code, expires_in: 90 })
    }

    /// `pair(from, body)`.
    pub fn pair(&mut self, from: &str, body: &Corpo) -> Resposta {
        if from != self.origin {
            return deny(403);
        }
        if !body.exact(&["code", "publicKey"]) {
            return deny(400);
        }
        let code = body.ascii("code").filter(|c| c.len() == 8 && c.bytes().all(|b| b.is_ascii_digit()));
        let Some(code) = code else { return deny(400) };
        let Some((key, fingerprint)) = body.ascii("publicKey").and_then(|k| self.parse_key(&k)) else { return deny(400) };
        let start = self.tick();
        let Some(start) = start.filter(|_| !self.locked && self.ticket.is_some()) else { return deny(401) };
        let ticket = self.ticket.as_mut().expect("conferido");
        // `timingSafeEqual` lança com tamanhos diferentes: o servidor responde 400.
        if ticket.code.len() != code.len() {
            return deny(400);
        }
        if !constant_eq(ticket.code.as_bytes(), code.as_bytes()) {
            ticket.failures += 1;
            if ticket.failures >= 5 {
                self.cancel_pair("denied");
                self.penalty = (if self.penalty != 0.0 { self.penalty * 2.0 } else { 30_000.0 }).min(5.0 * MIN);
                self.blocked_until = start.mono + self.penalty;
            }
            return deny(401);
        }
        self.ticket = None;
        let device_id = base64url(&self.cripto.bytes_aleatorios(16));
        if self.devices.len() >= 4 || self.devices.iter().any(|d| d.id == device_id) {
            return deny(401);
        }
        self.pending = Some(Pendente { device_id: device_id.clone(), start, key, fingerprint });
        Resposta::Pareando { device_id }
    }

    /// `localPair()`: o que a tela do PC mostra do pareamento em curso.
    pub fn local_pair(&mut self) -> Option<ParLocal> {
        let time = self.tick()?;
        if self.locked {
            return None;
        }
        let start = match (&self.ticket, &self.pending) {
            (Some(t), _) => t.start,
            (None, Some(p)) => p.start,
            (None, None) => return None,
        };
        let age = (time.wall - start.wall).max(time.mono - start.mono);
        let ttl = if self.ticket.is_some() { 90_000.0 } else { MIN };
        let expires_in = ((ttl - age) / 1000.0).ceil();
        Some(match (&self.ticket, &self.pending) {
            (Some(t), _) => ParLocal::Codigo { code: t.code.clone(), expires_in },
            (None, Some(p)) => ParLocal::Aparelho { id: p.device_id.chars().take(12).collect(), fingerprint: p.fingerprint.clone(), expires_in },
            (None, None) => unreachable!(),
        })
    }

    /// `approval()`: `(deviceId, fingerprint)` à espera da decisão local.
    pub fn approval(&mut self) -> Option<(String, String)> {
        self.tick()?;
        self.pending.as_ref().map(|p| (p.device_id.clone(), p.fingerprint.clone()))
    }

    /// `decide(deviceId, approve)`: só o id exato que a tela mostrou.
    pub fn decide(&mut self, device_id: &str, approve: bool) -> bool {
        let Some(issued) = self.tick() else { return false };
        if self.locked || self.pending.as_ref().is_none_or(|p| p.device_id != device_id) {
            return false;
        }
        let p = self.pending.take().expect("conferido");
        if !approve || self.devices.len() >= 4 {
            self.audit.registrar("denied", None);
            return false;
        }
        self.serial += 1;
        self.devices.push(Aparelho {
            id: p.device_id.clone(),
            serial: self.serial,
            key: p.key,
            fingerprint: p.fingerprint,
            origin: self.origin.clone(),
            scopes: vec!["read".into()],
            issued,
            last: issued,
            nonces: Vec::new(),
            requests: Vec::new(),
        });
        self.audit.registrar("approved", Some(&p.device_id));
        self.penalty = 0.0;
        true
    }

    fn charge(device: &mut Aparelho<C::Chave>, time: Instante) -> bool {
        if device.requests.len() >= 24 {
            return false;
        }
        device.requests.push(time.mono);
        true
    }

    /// `challenge(from, body)`: o desafio sai sempre; só aparelho aprovado guarda estado.
    pub fn challenge(&mut self, from: &str, body: &Corpo) -> Resposta {
        if from != self.origin {
            return deny(403);
        }
        let op = body.ascii("op").filter(|op| valid_op(op));
        let id = body.ascii("deviceId").filter(|id| decode(id, 16).is_some());
        let (true, Some(op), Some(id)) = (body.exact(&["deviceId", "op"]), op, id) else { return deny(400) };
        let start = self.tick();
        let epoch = self.epoch;
        let admit = match start {
            Some(start) => match self.devices.iter_mut().find(|d| d.id == id) {
                Some(d) => Self::charge(d, start) && d.nonces.len() < 2,
                None => false,
            },
            None => false,
        };
        let nonce = base64url(&self.cripto.bytes_aleatorios(32));
        if admit {
            let d = self.devices.iter_mut().find(|d| d.id == id).expect("conferido");
            let entry = Nonce { start: start.expect("conferido"), epoch, op };
            // `Map.set`: o sorteio pode repetir um nonce ativo; a mesma chave troca a entrada no lugar
            // (sem segunda cópia), para o `verify` consumir uma vez só. Cota e capacidade já foram contadas acima.
            match d.nonces.iter_mut().find(|(n, _)| *n == nonce) {
                Some((_, e)) => *e = entry,
                None => d.nonces.push((nonce.clone(), entry)),
            }
        }
        Resposta::Desafio { nonce, expires_in: 30 }
    }

    /// `verify(from, body)`. O nonce é consumido antes de olhar a assinatura.
    pub fn verify(&mut self, from: &str, body: &Corpo) -> Result<Concessao, u16> {
        if from != self.origin {
            return Err(403);
        }
        let id = body.ascii("deviceId").filter(|v| decode(v, 16).is_some());
        let nonce = body.ascii("nonce").filter(|v| decode(v, 32).is_some());
        let (true, Some(device_id), Some(nonce)) = (body.exact(&["deviceId", "nonce", "signature"]), id, nonce) else { return Err(400) };
        let time = self.tick();
        let mut entry = None;
        let mut admit = false;
        let mut found = None;
        if let Some(time) = time {
            if let Some(pos) = self.devices.iter().position(|d| d.id == device_id) {
                let d = &mut self.devices[pos];
                if let Some(i) = d.nonces.iter().position(|(n, _)| *n == nonce) {
                    entry = Some(d.nonces.remove(i).1);
                }
                admit = Self::charge(d, time);
                found = Some(pos);
            }
        }
        let signature = body.ascii("signature").and_then(|s| decode(&s, 64));
        let Some(signature) = signature else { return Err(400) };
        let (true, Some(pos), Some(entry), Some(time)) = (admit, found, entry, time) else { return Err(401) };
        let d = &self.devices[pos];
        if entry.epoch != self.epoch || !valid_op(&entry.op) || d.origin != from || !d.scopes.iter().any(|s| s == "read") {
            return Err(401);
        }
        let message = ["pokeidle-mobile-v1", &self.origin, &device_id, &entry.op, &nonce].join("\n");
        let key = d.key.clone();
        match self.cripto.verificar(&key, message.as_bytes(), &signature) {
            Ok(true) => {}
            Ok(false) => return Err(401),
            Err(()) => return Err(400),
        }
        let d = &mut self.devices[pos];
        d.last = time;
        Ok(Concessao { locked: self.locked, op: entry.op, epoch: entry.epoch, device_id, serial: d.serial })
    }

    /// O `current()` da concessão: relógio ok, mesma época e o mesmo registro do aparelho.
    pub fn atual(&mut self, c: &Concessao) -> bool {
        self.tick().is_some() && self.epoch == c.epoch && self.devices.iter().any(|d| d.id == c.device_id && d.serial == c.serial)
    }

    /// `list()`.
    pub fn list(&mut self) -> Vec<Listado> {
        if self.tick().is_none() {
            return Vec::new();
        }
        self.devices
            .iter()
            .map(|d| Listado {
                device_id: d.id.clone(),
                fingerprint: d.fingerprint.clone(),
                scopes: d.scopes.clone(),
                issued_at: d.issued.wall,
                last_used_at: d.last.wall,
                expires_at: (d.issued.wall + DAY).min(d.last.wall + 30.0 * MIN),
            })
            .collect()
    }

    /// `setLocked(value)`.
    pub fn set_locked(&mut self, value: bool) {
        if self.locked != value {
            self.locked = value;
            self.invalidate(false);
        }
    }
}

/// `crypto.timingSafeEqual` (os tamanhos já foram conferidos antes): comparação sem atalho, do `subtle`.
fn constant_eq(a: &[u8], b: &[u8]) -> bool {
    use subtle::ConstantTimeEq;
    a.len() == b.len() && bool::from(a.ct_eq(b))
}
