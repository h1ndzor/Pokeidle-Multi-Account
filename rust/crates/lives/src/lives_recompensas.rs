//! Porta de `src/lives-recompensas.js`: quando tentar cada recompensa e o que fazer com o resultado.
//! Os scripts da página (`safeButton`, `chest`, `daily` e os de saldo) continuam em JavaScript;
//! [`reward_script`] só decide qual deles `rewardScript` montaria.
use crate::twitch_farm::sanitize_reading;
use registro::tempo::iso;
use serde_json::{json, Value};

pub const LIMITE_FALTAS: u32 = 3;
const LIMITE_FALHAS: u32 = 3;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Acao {
    AutoBau,
    MostrarPontos,
    DailyKick,
}

/// `actions`, na ordem do original.
pub const ACOES: [Acao; 3] = [Acao::AutoBau, Acao::MostrarPontos, Acao::DailyKick];

impl Acao {
    pub fn nome(self) -> &'static str {
        match self {
            Acao::AutoBau => "autoBau",
            Acao::MostrarPontos => "mostrarPontos",
            Acao::DailyKick => "dailyKick",
        }
    }

    pub fn de_nome(nome: &str) -> Option<Acao> {
        ACOES.into_iter().find(|a| a.nome() == nome)
    }

    fn rotulo(self) -> &'static str {
        match self {
            Acao::AutoBau => "Baú",
            Acao::MostrarPontos => "Saldo",
            Acao::DailyKick => "Daily Kick",
        }
    }

    /// `interval`, em ms.
    pub fn intervalo(self) -> f64 {
        if self == Acao::DailyKick { 600_000.0 } else { 30_000.0 }
    }
}

/// `initial()`: a trava de uma ação.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Trava {
    pub next: f64,
    pub failures: u32,
    pub misses: u32,
    pub follow: bool,
}

/// `empty()`, sem o `erro` (que o runner sempre recalcula).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Recompensas {
    pub pontos: Option<f64>,
    pub bau_pronto: bool,
    pub ultimo_resgate: Option<String>,
}

/// O `patch` de `finish`: `None` é campo ausente.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Remendo {
    pub pontos: Option<Option<f64>>,
    pub bau_pronto: Option<bool>,
    pub ultimo_resgate: Option<String>,
}

impl Remendo {
    /// Aplica e diz se algo mudou.
    pub fn aplicar(self, r: &mut Recompensas) -> bool {
        let antes = r.clone();
        if let Some(p) = self.pontos {
            r.pontos = p;
        }
        if let Some(b) = self.bau_pronto {
            r.bau_pronto = b;
        }
        if self.ultimo_resgate.is_some() {
            r.ultimo_resgate = self.ultimo_resgate;
        }
        *r != antes
    }
}

pub fn missing_warning(acao: Acao, faltas: u32) -> String {
    if faltas >= LIMITE_FALTAS {
        format!("{}: botão não encontrado em 3 buscas seguidas. Pode não haver prêmio agora.", acao.rotulo())
    } else {
        String::new()
    }
}

pub fn failure(acao: Acao, falhas: u32) -> String {
    match falhas {
        0 => String::new(),
        LIMITE_FALHAS.. => format!("{}: ação pausada após 3 falhas.", acao.rotulo()),
        _ => format!("{}: falha temporária.", acao.rotulo()),
    }
}

pub fn due(acao: Acao, config: &Value, trava: &Trava, agora: f64) -> bool {
    config["acceptedRisk"] == true
        && config["enabled"] == true
        && config[acao.nome()] == true
        && trava.failures < LIMITE_FALHAS
        && agora >= trava.next
}

/// `finish`: `resultado` é `None` para `undefined` (inclusive quando o script falhou). Se o relógio
/// for inválido, o JS lança no `toISOString`; aqui só falta a hora do resgate.
pub fn finish(acao: Acao, trava: &Trava, resultado: Option<&Value>, agora: f64) -> (Trava, Remendo) {
    let diaria = acao == Acao::DailyKick;
    let saldo = acao == Acao::MostrarPontos;
    let texto = resultado.and_then(Value::as_str);
    let clicou = !saldo && texto == Some("clicked");
    let follow = diaria && !trava.follow && texto == Some("tracker");
    let faltou = !saldo && texto == Some("missing");
    let misses = if follow {
        trava.misses
    } else if faltou {
        LIMITE_FALTAS.min(trava.misses + 1)
    } else {
        0
    };
    let pontos = resultado.and_then(|r| sanitize_reading(&json!({ "points": r })).points);
    let valido = if saldo {
        pontos.is_some() || resultado == Some(&Value::Null)
    } else {
        clicou || follow || texto == Some("idle")
    };
    // Só do app em Rust: no Daily, abrir o painel ou achar o botão ainda cinza não apaga as falhas, e um painel aberto sem o
    // botão conta como uma. No app atual, abrir o painel zera a conta, e abrir e falhar se repetem sem fim.
    let failures = if clicou || (valido && !diaria) {
        0
    } else if valido || (faltou && !(diaria && trava.follow)) {
        trava.failures
    } else {
        trava.failures + 1
    };
    let remendo = Remendo {
        pontos: saldo.then_some(pontos),
        bau_pronto: (acao == Acao::AutoBau).then_some(clicou),
        ultimo_resgate: if clicou { iso(agora) } else { None },
    };
    let espera = if diaria && clicou {
        20.0 * 3_600_000.0
    } else if follow {
        5000.0
    } else if failures > 0 {
        acao.intervalo().max(60_000.0)
    } else {
        acao.intervalo()
    };
    (Trava { next: agora + espera, failures, misses, follow }, remendo)
}

/// Qual expressão de `rewardScript` executar no mundo isolado da página.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ScriptRecompensa {
    Saldo { kick: bool },
    Bau { kick: bool },
    Daily { follow: bool },
}

pub fn reward_script(plataforma: &str, acao: &str, follow: bool) -> Result<ScriptRecompensa, &'static str> {
    let kick = plataforma == "kick";
    if !kick && plataforma != "twitch" {
        return Err("Plataforma inválida.");
    }
    match Acao::de_nome(acao) {
        Some(Acao::MostrarPontos) => Ok(ScriptRecompensa::Saldo { kick }),
        Some(Acao::AutoBau) => Ok(ScriptRecompensa::Bau { kick }),
        Some(Acao::DailyKick) if kick => Ok(ScriptRecompensa::Daily { follow }),
        _ => Err("Recompensa inválida."),
    }
}
