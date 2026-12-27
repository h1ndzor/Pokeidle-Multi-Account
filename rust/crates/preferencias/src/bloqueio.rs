//! Porta da política de `src/password-lock.js` (registro, atraso por tentativa, regras da senha).
//!
//! A derivação `scrypt` (N=32768, r=8, p=1, 32 bytes) entra por `Cofre::derivar`; a de verdade é [`crate::senha::derivar`].
use crate::gravacao::ErroDisco;
use registro::js::{comprimento, Js};

pub const PARAMS: [(&str, f64); 3] = [("N", 32768.0), ("r", 8.0), ("p", 1.0)];
const NAO_CALCULOU: &str = "Não foi possível conferir ou proteger a senha neste computador. Nada mudou.";
const INTERVALOS: [f64; 5] = [0.0, 5.0, 15.0, 30.0, 60.0];

/// Disco, relógio, sorteio, derivação e registro do bloqueio.
pub trait Cofre {
    fn ler(&mut self, arquivo: &str) -> Result<Vec<u8>, ErroDisco>;
    /// `writeFileSync` com `flag: 'wx'` e `mode: 0o600`.
    fn gravar_novo(&mut self, arquivo: &str, dados: &[u8]) -> Result<(), ErroDisco>;
    fn renomear(&mut self, de: &str, para: &str) -> Result<(), ErroDisco>;
    fn apagar(&mut self, arquivo: &str) -> Result<(), ErroDisco>;
    fn agora(&mut self) -> f64;
    /// UUID novo, para o nome do temporário.
    fn uuid(&mut self) -> String;
    /// 16 bytes aleatórios em hexadecimal. None: o sistema não sorteou, e a senha não é gravada.
    fn sal(&mut self) -> Option<String>;
    /// `scrypt` da senha com o sal (hexadecimal). None: a conta não pôde ser feita, e nenhuma senha vale.
    fn derivar(&mut self, senha: &str, sal: &str) -> Option<[u8; 32]>;
    fn registrar(&mut self, mensagem: &str);
}

#[derive(Debug, PartialEq, Eq)]
pub enum Erro {
    /// Mensagem que o original lança.
    Recusa(String),
    Disco(ErroDisco),
}

impl From<ErroDisco> for Erro {
    fn from(e: ErroDisco) -> Erro {
        Erro::Disco(e)
    }
}

fn recusa<T>(mensagem: impl Into<String>) -> Result<T, Erro> {
    Err(Erro::Recusa(mensagem.into()))
}

fn atraso(tentativas: f64) -> f64 {
    2f64.powf(tentativas - 1.0).min(60.0)
}

fn hexadecimal(v: Option<&Js>, tamanho: usize) -> bool {
    matches!(v, Some(Js::Str(s)) if s.len() == tamanho && s.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')))
}

fn registro_valido(dados: &Js) -> bool {
    const CHAVES: [&str; 6] = ["salt", "hash", "params", "minutes", "failures", "lastFailure"];
    if !dados.is_obj() || dados.entradas().iter().any(|(k, _)| !CHAVES.contains(&k.as_str())) {
        return false;
    }
    let Some(params) = dados.get("params") else { return false };
    if !hexadecimal(dados.get("salt"), 32)
        || !hexadecimal(dados.get("hash"), 64)
        || params.entradas().len() != 3
        || !PARAMS.iter().all(|(k, v)| params.get(k).and_then(Js::as_num) == Some(*v))
        || !dados.get("minutes").and_then(Js::as_num).is_some_and(|m| INTERVALOS.contains(&m))
    {
        return false;
    }
    let (falhas, ultima) = (dados.get("failures"), dados.get("lastFailure"));
    if falhas.is_none() && ultima.is_none() {
        return true; // Registros anteriores não tinham nenhum dos dois campos.
    }
    let seguro = |v: Option<&Js>| v.and_then(Js::as_num).filter(|n| n.fract() == 0.0 && *n >= 0.0 && *n <= registro::js::MAX_SEGURO);
    match (seguro(falhas), seguro(ultima)) {
        (Some(f), Some(u)) => f <= 7.0 && u <= registro::js::MAX_SEGURO - 60_000.0 && (f != 0.0 || u == 0.0),
        _ => false,
    }
}

/// Comparação sem atalho no primeiro byte diferente.
fn iguais(derivado: &[u8; 32], hex: &str) -> bool {
    let digito = |b: u8| if b.is_ascii_digit() { b - b'0' } else { b - b'a' + 10 };
    let diferenca = hex.as_bytes().chunks(2).zip(derivado).fold(0u8, |acc, (par, d)| acc | ((digito(par[0]) << 4 | digito(par[1])) ^ d));
    std::hint::black_box(diferenca) == 0
}

/// Argumentos de `update(action, {...})`; `None` = `undefined`.
#[derive(Default)]
pub struct Pedido<'a> {
    pub action: Option<&'a Js>,
    pub current: Option<&'a Js>,
    pub password: Option<&'a Js>,
    pub confirmation: Option<&'a Js>,
    pub minutes: Option<&'a Js>,
}

pub struct Bloqueio<C: Cofre> {
    pub cofre: C,
    arquivo: String,
    registro: Option<Js>,
    travado: bool,
}

impl<C: Cofre> Bloqueio<C> {
    /// Só a ausência confirmada (`ENOENT`) deixa sem bloqueio; arquivo ilegível trava.
    pub fn abrir(arquivo: &str, mut cofre: C) -> Self {
        let registro = match cofre.ler(arquivo) {
            Err(e) if e.codigo.as_deref() == Some("ENOENT") => None,
            lido => Some(
                lido.ok()
                    .and_then(|b| String::from_utf8(b).ok())
                    .and_then(|t| Js::parse(&t).ok())
                    // Muito fundo não entra no ciclo do cofre, pelos mesmos
                    // motivos do LIMITE_NIVEIS no lib.rs.
                    .filter(|registro| registro.profundidade() <= crate::LIMITE_NIVEIS)
                    .filter(registro_valido)
                    .unwrap_or_else(|| Js::Obj(Vec::new())),
            ),
        };
        let travado = registro.is_some();
        if travado {
            cofre.registrar("bloqueado");
        }
        Bloqueio { cofre, arquivo: arquivo.to_string(), registro, travado }
    }

    pub fn locked(&self) -> bool {
        self.travado
    }

    fn minutos(&self) -> f64 {
        self.registro.as_ref().and_then(|r| r.get("minutes")).and_then(Js::as_num).unwrap_or(0.0)
    }

    /// `(enabled, minutes)`.
    pub fn state(&self) -> (bool, f64) {
        (self.registro.is_some(), self.minutos())
    }

    pub fn lock(&mut self) -> bool {
        if self.registro.is_none() || self.travado {
            return false;
        }
        self.travado = true;
        self.cofre.registrar("bloqueado");
        true
    }

    pub fn idle(&mut self, segundos: f64) -> bool {
        let minutos = self.minutos();
        minutos != 0.0 && segundos >= minutos * 60.0 && self.lock()
    }

    fn salvar(&mut self, dados: Js) -> Result<(), Erro> {
        let temporario = format!("{}.{}", self.arquivo, self.cofre.uuid());
        self.cofre.gravar_novo(&temporario, dados.stringify().as_bytes())?;
        self.cofre.renomear(&temporario, &self.arquivo)?;
        self.registro = Some(dados);
        Ok(())
    }

    fn verificar(&mut self, valor: Option<&Js>) -> Result<(), Erro> {
        let indisponivel = "Registro de bloqueio indisponível.";
        let Some(registro) = self.registro.clone() else { return recusa(indisponivel) };
        let (Some(hash), Some(sal)) = (registro.get("hash").and_then(Js::as_str), registro.get("salt").and_then(Js::as_str)) else {
            return recusa(indisponivel);
        };
        let numero = |k: &str| registro.get(k).and_then(Js::as_num).unwrap_or(0.0);
        let falhas = numero("failures");
        let agora = self.cofre.agora();
        if falhas != 0.0 && agora - numero("lastFailure") < atraso(falhas) * 1000.0 {
            return recusa("Aguarde antes de tentar novamente.");
        }
        let certa = match valor.and_then(Js::as_str) {
            Some(senha) if comprimento(senha) <= 256 => match self.cofre.derivar(senha, sal) {
                Some(derivado) => iguais(&derivado, hash),
                None => return recusa(NAO_CALCULOU),
            },
            _ => false,
        };
        if !certa {
            let total = (falhas + 1.0).min(7.0);
            let mut novo = registro.clone();
            novo.set("failures", Js::Num(total));
            novo.set("lastFailure", Js::Num(agora));
            self.salvar(novo)?;
            self.cofre.registrar("tentativa falhou");
            return recusa(format!("Senha incorreta. Aguarde {} s.", atraso(total)));
        }
        if falhas != 0.0 {
            let mut novo = registro.clone();
            novo.set("failures", Js::Num(0.0));
            novo.set("lastFailure", Js::Num(0.0));
            self.salvar(novo)?;
        }
        Ok(())
    }

    pub fn unlock(&mut self, valor: Option<&Js>) -> Result<(), Erro> {
        if !self.travado {
            return recusa("Não está bloqueado.");
        }
        self.verificar(valor)?;
        self.travado = false;
        self.cofre.registrar("desbloqueado");
        Ok(())
    }

    pub fn update(&mut self, pedido: Pedido) -> Result<(), Erro> {
        if self.travado {
            return recusa("Aplicativo bloqueado.");
        }
        let tinha = self.registro.is_some();
        if tinha {
            self.verificar(pedido.current)?;
        }
        let acao = pedido.action.and_then(Js::as_str);
        if acao == Some("remove") && tinha {
            self.cofre.apagar(&self.arquivo)?;
            self.registro = None;
            return Ok(());
        }
        let Some(minutos) = pedido.minutes.and_then(Js::as_num).filter(|m| INTERVALOS.contains(m)) else { return recusa("Tempo inválido.") };
        let vazio = |v: Option<&Js>| v.and_then(Js::as_str) == Some("");
        if let Some(registro) = &self.registro {
            if acao == Some("save") && vazio(pedido.password) && vazio(pedido.confirmation) {
                let mut novo = registro.clone();
                novo.set("minutes", Js::Num(minutos));
                return self.salvar(novo);
            }
        }
        let senha = pedido
            .password
            .and_then(Js::as_str)
            .filter(|s| acao == Some("save") && s.chars().count() >= 6 && comprimento(s) <= 256)
            .filter(|s| pedido.confirmation.and_then(Js::as_str) == Some(*s));
        let Some(senha) = senha else { return recusa("Informe e confirme uma senha com pelo menos 6 caracteres.") };
        let Some((sal, derivado)) = self.cofre.sal().and_then(|s| self.cofre.derivar(senha, &s).map(|d| (s, d))) else { return recusa(NAO_CALCULOU) };
        let hash: String = derivado.iter().map(|b| format!("{b:02x}")).collect();
        let params = Js::Obj(PARAMS.iter().map(|(k, v)| (k.to_string(), Js::Num(*v))).collect());
        self.salvar(Js::obj([
            ("salt", sal.into()),
            ("hash", hash.into()),
            ("params", params),
            ("minutes", Js::Num(minutos)),
            ("failures", Js::Num(0.0)),
            ("lastFailure", Js::Num(0.0)),
        ]))
    }
}
