//! Porta de src/account-health.js: máquina de estados da saúde da página com relógio,
//! temporizadores e callbacks injetados (nada de setTimeout real aqui).
//! Diferença documentada: o JS lê Date.now() dentro do agendamento; aqui o relógio entra
//! pelo Ctx::agora (o comportamento é igual com o mesmo relógio).

/// Contexto injetado, como options()/online()/reload()/notify()/changed()/log()/later/cancel.
pub trait Ctx {
    /// options().alerts
    fn alertas(&self) -> bool;
    /// options().autoRecover
    fn auto_recuperar(&self) -> bool;
    /// online()
    fn online(&self) -> bool;
    /// reload()
    fn recarregar(&mut self);
    /// notify(mensagem)
    fn notificar(&mut self, mensagem: &str);
    /// changed()
    fn mudou(&mut self);
    /// log(tipo, mensagem, detalhe) — detalhe None quando o JS não passou o 3º argumento.
    fn registrar(&mut self, tipo: &str, mensagem: &str, detalhe: Option<&str>);
    /// Date.now()
    fn agora(&self) -> i64;
    /// later(callback, delay): agenda e devolve o id do temporizador.
    fn agendar(&mut self, acao: TimerAcao, delay_ms: i64) -> u64;
    /// cancel(timer): cancela um temporizador pendente (ignora id já disparado).
    fn cancelar(&mut self, id: u64);
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TimerAcao {
    /// Tentativa de recarregar (o "timer" do JS).
    Tentativa,
    /// Página estável por 60 s (o "stable" do JS).
    Estavel,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Estado {
    pub problem: bool,
    pub message: String,
    pub attempts: i64,
    pub next_retry: Option<i64>,
}

/// O estado da saúde, com a máquina do createHealth.
pub struct Saude {
    estado: Estado,
    timer: Option<u64>,
    stable: Option<u64>,
    stopped: bool,
    incident: bool,
    can_retry: bool,
    reported: String,
}

impl Default for Saude {
    fn default() -> Self {
        Self::nova()
    }
}

impl Saude {
    pub fn nova() -> Self {
        Saude {
            estado: Estado {
                problem: false,
                message: "Aguardando página".into(),
                attempts: 0,
                next_retry: None,
            },
            timer: None,
            stable: None,
            stopped: false,
            incident: false,
            can_retry: false,
            reported: String::new(),
        }
    }

    /// state() do JS.
    pub fn estado(&self) -> Estado {
        self.estado.clone()
    }

    fn clear_retry(&mut self, ctx: &mut dyn Ctx) {
        if let Some(id) = self.timer.take() {
            ctx.cancelar(id);
        }
        self.estado.next_retry = None;
    }

    fn clear_stable(&mut self, ctx: &mut dyn Ctx) {
        if let Some(id) = self.stable.take() {
            ctx.cancelar(id);
        }
    }

    fn schedule(&mut self, ctx: &mut dyn Ctx) {
        self.clear_retry(ctx);
        if self.stopped
            || !self.estado.problem
            || !self.can_retry
            || !ctx.auto_recuperar()
            || self.estado.attempts >= 3
        {
            return;
        }
        let delay = [15000i64, 30000, 60000][self.estado.attempts.clamp(0, 2) as usize];
        self.estado.next_retry = Some(ctx.agora() + delay);
        self.timer = Some(ctx.agendar(TimerAcao::Tentativa, delay));
    }

    /// Disparo do temporizador de tentativa (o corpo do later do JS).
    pub fn disparo_tentativa(&mut self, ctx: &mut dyn Ctx) {
        self.timer = None;
        self.estado.next_retry = None;
        if self.stopped || !ctx.auto_recuperar() || !self.estado.problem {
            return;
        }
        if !ctx.online() {
            self.schedule(ctx);
            ctx.mudou();
            return;
        }
        self.estado.attempts += 1;
        ctx.mudou();
        ctx.recarregar();
        // Uma carga que não termina também tem limite de tentativas.
        self.schedule(ctx);
        ctx.mudou();
    }

    /// Disparo do temporizador de estabilidade (o "stable" do JS).
    pub fn disparo_estavel(&mut self, ctx: &mut dyn Ctx) {
        self.incident = false;
        self.estado.attempts = 0;
        self.stable = None;
        ctx.mudou();
    }

    /// fail(message, recoverable, detail).
    pub fn falha(&mut self, ctx: &mut dyn Ctx, mensagem: &str, recuperavel: bool, detalhe: Option<&str>) {
        if self.stopped {
            return;
        }
        if self.stable.is_some() {
            self.clear_stable(ctx);
        }
        self.stable = None;
        let primeiro = !self.incident;
        self.incident = true;
        self.estado.problem = true;
        self.estado.message = mensagem.to_string();
        self.can_retry = recuperavel;
        if self.reported != mensagem {
            self.reported = mensagem.to_string();
            ctx.registrar("falha", mensagem, detalhe); // Uma linha por problema.
        }
        if primeiro && ctx.alertas() {
            ctx.notificar(mensagem);
        }
        if self.timer.is_none() {
            self.schedule(ctx);
        }
        if !recuperavel {
            self.clear_retry(ctx);
        }
        ctx.mudou();
    }

    /// loaded().
    pub fn carregada(&mut self, ctx: &mut dyn Ctx) {
        if self.stopped {
            return;
        }
        self.clear_retry(ctx);
        self.estado.problem = false;
        self.estado.message = "Página carregada (caça não verificada)".into();
        if !self.reported.is_empty() {
            self.reported = String::new();
            ctx.registrar("volta", &self.estado.message, None);
        }
        if self.stable.is_some() {
            self.clear_stable(ctx);
        }
        self.stable = Some(ctx.agendar(TimerAcao::Estavel, 60000));
        ctx.mudou();
    }

    /// manual().
    pub fn manual(&mut self, ctx: &mut dyn Ctx) {
        self.clear_retry(ctx);
        if self.stable.is_some() {
            self.clear_stable(ctx);
        }
        self.stable = None;
        self.incident = false;
        self.estado.attempts = 0;
        self.estado.problem = false;
        self.estado.message = "Recarregando…".into();
        ctx.mudou();
    }

    /// configure().
    pub fn configurar(&mut self, ctx: &mut dyn Ctx) {
        self.schedule(ctx);
        ctx.mudou();
    }

    /// stop().
    pub fn parar(&mut self, ctx: &mut dyn Ctx) {
        self.stopped = true;
        self.clear_retry(ctx);
        self.clear_stable(ctx);
    }
}
