//! Porta de `src/lives-memory.js`: uma amostra para todas as janelas; as carências sobrevivem a
//! reaberturas e ao liga/desliga do vigia.
pub const PERIODO_MS: f64 = 30_000.0;
pub const CARENCIA_MS: f64 = 600_000.0;
const LIMITE_MB: f64 = 500.0;

/// A chamada lançou.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Lancou;

/// `memoryMb` de `src/process-usage.js`: conjunto privado no Windows, `workingSetSize` (kB) nos outros.
pub fn memory_mb(windows: bool, privado_mb: Option<f64>, working_set_kb: Option<f64>) -> Option<f64> {
    let valor = if windows { privado_mb } else { working_set_kb.map(|kb| kb / 1024.0) };
    valor.filter(|v| v.is_finite() && *v >= 0.0)
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Metrica {
    pub pid: f64,
    /// Já convertido por [`memory_mb`].
    pub mb: Option<f64>,
}

pub trait AmbienteMemoria {
    /// `os.totalmem()` e `os.freemem()`.
    fn memoria_do_sistema(&mut self) -> Result<(f64, f64), Lancou>;
    fn metricas(&mut self) -> Result<Vec<Metrica>, Lancou>;
    fn pid(&mut self, janela: u64) -> Result<Option<f64>, Lancou>;
    fn recarregar(&mut self, janela: u64) -> Result<bool, Lancou>;
    fn avisar(&mut self, mensagem: &str) -> Result<(), Lancou>;
}

/// `createLivesMemory`.
#[derive(Clone, Debug, Default)]
pub struct LivesMemory {
    carencias: Vec<(String, f64)>,
    proxima: Option<f64>,
    proximo_aviso: f64,
    aviso: bool,
}

impl LivesMemory {
    pub fn warning(&self) -> bool {
        self.aviso
    }

    pub fn reset(&mut self) {
        self.proxima = None;
        self.aviso = false;
    }

    pub fn start(&mut self, agora: f64) {
        self.proxima.get_or_insert(agora + PERIODO_MS);
    }

    /// `ativas`: id da live e janela, na ordem de abertura. Devolve `true` se o aviso mudou.
    pub fn tick(&mut self, agora: f64, ativas: &[(String, Option<u64>)], amb: &mut dyn AmbienteMemoria) -> bool {
        if self.proxima.is_none_or(|p| agora < p) {
            return false;
        }
        self.proxima = Some(agora + PERIODO_MS);
        let antes = self.aviso;
        self.aviso = self.sistema(agora, amb).unwrap_or(false);
        self.carencias.retain(|(_, ate)| *ate > agora);
        if let Ok(metricas) = amb.metricas() {
            for (id, janela) in ativas {
                if self.carencias.iter().all(|(c, _)| c != id) {
                    // Processo encerrado ou em navegação: não fechar nem criar janela.
                    let _ = self.conferir(agora, id, *janela, &metricas, amb);
                }
            }
        }
        antes != self.aviso
    }

    fn sistema(&mut self, agora: f64, amb: &mut dyn AmbienteMemoria) -> Result<bool, Lancou> {
        let (total, livre) = amb.memoria_do_sistema()?;
        let cheia = total > 0.0 && livre >= 0.0 && total - livre > total * 0.85;
        if cheia && agora >= self.proximo_aviso {
            self.proximo_aviso = agora + CARENCIA_MS;
            amb.avisar("Uso de memória do sistema acima de 85%.")?;
        }
        Ok(cheia)
    }

    fn conferir(&mut self, agora: f64, id: &str, janela: Option<u64>, metricas: &[Metrica], amb: &mut dyn AmbienteMemoria) -> Result<(), Lancou> {
        let janela = janela.ok_or(Lancou)?;
        let Some(pid) = amb.pid(janela)?.filter(|p| monitor::js::f64_seguro(*p) && *p > 0.0) else { return Ok(()) };
        // PID repetido: vale a última linha, como no `Map` do original.
        let mb = metricas.iter().rev().find(|m| m.pid == pid).and_then(|m| m.mb);
        if mb.is_none_or(|mb| mb <= LIMITE_MB) || !amb.recarregar(janela)? {
            return Ok(());
        }
        self.carencias.push((id.to_string(), agora + CARENCIA_MS));
        amb.avisar("Recarga solicitada: processo de live acima de 500 MB.")
    }
}
