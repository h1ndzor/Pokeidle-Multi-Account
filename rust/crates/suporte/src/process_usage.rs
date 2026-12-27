//! Porta de `src/process-usage.js`: soma de CPU e memória dos processos do app.

/// O que o app sabe de um processo (`app.getAppMetrics()`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Metrica {
    pub pid: i64,
    /// `creationTime`: distingue um PID reaproveitado pelo sistema.
    pub criacao: f64,
    /// `cpu.percentCPUUsage`.
    pub cpu: f64,
    /// `memory.workingSetSize`, em KB.
    pub memoria_kb: Option<f64>,
}

/// `memoryMb(metric, platform, privateSet)`: no Windows vale só o contador privado; sem leitura
/// confiável é `None`, nunca zero.
pub fn memory_mb(m: &Metrica, windows: bool, privado: &dyn Fn(&Metrica) -> Option<f64>) -> Option<f64> {
    let valor = if windows { privado(m) } else { m.memoria_kb.map(|kb| kb / 1024.0) };
    valor.filter(|v| v.is_finite() && *v >= 0.0)
}

/// `summarize(items, platform, privateSet)`: `(cpu, memória)`. Um processo sem leitura deixa a
/// memória toda sem valor (não um total parcial).
pub fn summarize(itens: &[Metrica], windows: bool, privado: &dyn Fn(&Metrica) -> Option<f64>) -> (f64, Option<f64>) {
    // Como o `Map` do JS: PID repetido fica na posição do primeiro, com o último valor.
    let mut unicos: Vec<Metrica> = Vec::new();
    for m in itens {
        match unicos.iter_mut().find(|u| u.pid == m.pid) {
            Some(u) => *u = *m,
            None => unicos.push(*m),
        }
    }
    let mut cpu = 0.0;
    let mut memoria = Some(0.0);
    for m in &unicos {
        cpu += m.cpu;
        memoria = memoria.zip(memory_mb(m, windows, privado)).map(|(a, b)| a + b);
    }
    (cpu, memoria)
}
