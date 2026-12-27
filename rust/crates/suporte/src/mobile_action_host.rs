//! Porta de `src/mobile-action-host.js`: ponte entre as ações do celular e o app.
//!
//! Ponto único de efetivação: a trava em memória (pausa do Auto-hunt ou silêncio de avisos). Falha
//! antes dela não deixa efeito. Falha depois dela é só registrada: o efeito já aconteceu e a
//! resposta continua sendo sucesso, sem virar recusa nem repetir a ação.

/// Uma chamada ao app que falhou (a exceção do JS).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Falha;

pub type Resultado<T> = Result<T, Falha>;

/// O que o host lê e aciona no app. `conta` vai de 0 a 3.
pub trait App {
    /// Há configuração carregada, sem bloqueio por senha e sem o app fechando.
    fn disponivel(&mut self) -> Resultado<bool>;
    /// A conta está no modo atual (`accountCount`) e ligada (`enabled`).
    fn ligada(&mut self, conta: u8) -> Resultado<bool>;
    /// A conta está abrindo ou fechando.
    fn mudando(&mut self, conta: u8) -> Resultado<bool>;
    /// A página da conta existe e não foi destruída.
    fn pagina_viva(&mut self, conta: u8) -> Resultado<bool>;
    /// `config.autoHunt[conta] === true`.
    fn auto_hunt(&mut self, conta: u8) -> Resultado<bool>;
    /// `getExecutor().busy(conta)`.
    fn executor_ocupado(&mut self, conta: u8) -> Resultado<bool>;

    // Travas (`createMobileHolds`): `true` se mudou.
    fn pausada(&mut self, conta: u8) -> Resultado<bool>;
    fn silenciada(&mut self, conta: u8) -> Resultado<bool>;
    fn pausar(&mut self, conta: u8) -> Resultado<bool>;
    fn retomar(&mut self, conta: u8) -> Resultado<bool>;
    fn silenciar(&mut self, conta: u8) -> Resultado<bool>;
    fn reativar(&mut self, conta: u8) -> Resultado<bool>;

    // Depois do efeito.
    fn interromper_motor(&mut self, conta: u8) -> Resultado<()>;
    fn observar(&mut self, conta: u8) -> Resultado<()>;
    fn publicar(&mut self) -> Resultado<()>;
    /// `report(error)`: algo falhou depois do efeito.
    fn relatar(&mut self) {}
}

fn conferir(app: &mut dyn App, acao: &str, conta: u8) -> Resultado<bool> {
    if conta >= 4 || !app.disponivel()? || !app.ligada(conta)? || app.mudando(conta)? || !app.pagina_viva(conta)? {
        return Ok(false);
    }
    match acao {
        "hunt.pause" => Ok(app.auto_hunt(conta)? && !app.pausada(conta)? && !app.executor_ocupado(conta)?),
        "hunt.resume" => app.pausada(conta),
        "alerts.mute" => Ok(!app.silenciada(conta)?),
        "alerts.unmute" => app.silenciada(conta),
        _ => Ok(false),
    }
}

/// `check(action, account)`. Uma leitura que falha é recusa (no JS a exceção chega a
/// `mobile-actions`, que também recusa).
pub fn check(app: &mut dyn App, acao: &str, conta: u8) -> bool {
    conferir(app, acao, conta).unwrap_or(false)
}

/// `apply(action, account)`: `true` só se a trava mudou.
pub fn apply(app: &mut dyn App, acao: &str, conta: u8) -> bool {
    if !check(app, acao, conta) {
        return false;
    }
    let trava = match acao {
        "hunt.pause" => app.pausar(conta),
        "hunt.resume" => app.retomar(conta),
        "alerts.mute" => app.silenciar(conta),
        _ => app.reativar(conta),
    };
    if trava != Ok(true) {
        return false;
    }
    // Daqui em diante o efeito está aplicado.
    let depois = match acao {
        "hunt.pause" => app.interromper_motor(conta),
        "hunt.resume" => app.observar(conta),
        _ => Ok(()),
    };
    if depois.is_err() {
        app.relatar();
    }
    if app.publicar().is_err() {
        app.relatar();
    }
    true
}
