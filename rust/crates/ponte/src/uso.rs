//! Uso de CPU e memória do programa e de cada conta (`measureUsage` de `src/main.js` e `src/process-usage.js`). Quem lê os
//! contadores do Windows é `rust/app`; aqui ficam só as contas. Nenhum nome de processo entra.
use crate::js::numero;
use serde_json::{json, Value};
use std::collections::HashMap;

/// O que o Windows conta de um processo agora.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Processo {
    pub pid: u32,
    /// None: o Windows não informou. Não é o mesmo que zero, nem que a primeira leitura.
    pub tempo: Option<Tempo>,
    /// Memória só dele que está na RAM, em bytes. None: o Windows não informou.
    pub memoria: Option<u64>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Tempo {
    /// Quando o processo nasceu: o Windows reaproveita o número de um que saiu.
    pub criado: u64,
    /// Tempo de processador gasto desde que nasceu, em milissegundos.
    pub cpu_ms: f64,
}

/// Processos do programa e qual deles mostra a página de cada conta.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Processos {
    pub todos: Vec<Processo>,
    pub contas: [Option<u32>; crate::nucleo::CONTAS],
}

/// Guarda a última leitura de cada processo e a hora dela: o Windows só informa o tempo acumulado de processador.
#[derive(Default)]
pub(crate) struct Medidor {
    antes: HashMap<u32, (Tempo, f64)>,
}

impl Medidor {
    /// `usage` das telas. A CPU é a parte da máquina inteira gasta desde a leitura anterior; na primeira de um processo é 0,
    /// como no Electron. Se faltar a CPU ou a memória de um processo, a dele e o total ficam sem dado em vez de saírem menores
    /// (`rust/app/ponte.js` diz isso nas telas atuais, que contam com um número na CPU).
    pub fn medir(&mut self, p: &Processos, nucleos: usize, mono: f64, agora: f64) -> Value {
        let mut vistos: HashMap<u32, (Option<f64>, Option<f64>)> = HashMap::new();
        let mut atuais = HashMap::new();
        for x in &p.todos {
            let antes = self.antes.get(&x.pid).copied();
            // Quando uma leitura falha, a anterior espera a próxima que der certo.
            if let Some(leitura) = x.tempo.map(|t| (t, mono)).or(antes) {
                atuais.insert(x.pid, leitura);
            }
            let cpu = x.tempo.map(|t| match antes {
                Some((a, quando)) if a.criado == t.criado && mono > quando => (t.cpu_ms - a.cpu_ms).max(0.0) / (mono - quando) * 100.0 / nucleos.max(1) as f64,
                _ => 0.0,
            });
            vistos.insert(x.pid, (cpu, x.memoria.map(|b| b as f64 / 1_048_576.0)));
        }
        self.antes = atuais;
        let linha = |cpu: Option<f64>, memoria: Option<f64>| json!({ "cpu": cpu.map(numero), "memory": memoria.map(numero) });
        let total = linha(vistos.values().map(|(cpu, _)| *cpu).sum(), vistos.values().map(|(_, mb)| *mb).sum());
        let conta = |pid: &Option<u32>| pid.and_then(|pid| vistos.get(&pid)).map(|&(cpu, mb)| linha(cpu, mb));
        json!({ "measuredAt": numero(agora), "total": total, "accounts": p.contas.iter().map(conta).collect::<Vec<_>>() })
    }
}
