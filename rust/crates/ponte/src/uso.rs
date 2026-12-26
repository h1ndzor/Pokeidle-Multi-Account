//! Uso de CPU e memória do programa e de cada conta (`measureUsage` de `src/main.js` e `src/process-usage.js`). Quem lê os
//! contadores do Windows é `rust/app`; aqui ficam só as contas. Nenhum nome de processo entra.
use crate::js::numero;
use serde_json::{json, Value};
use std::collections::HashMap;

/// O que o Windows conta de um processo agora.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Processo {
    pub pid: u32,
    /// Quando ele nasceu: o Windows reaproveita o número de um processo que saiu.
    pub criado: u64,
    /// Tempo de processador gasto desde que nasceu, em milissegundos.
    pub cpu_ms: f64,
    /// Memória só dele que está na RAM, em bytes. None: o Windows não informou.
    pub memoria: Option<u64>,
}

/// Processos do programa e qual deles mostra a página de cada conta.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Processos {
    pub todos: Vec<Processo>,
    pub contas: [Option<u32>; crate::nucleo::CONTAS],
}

/// Guarda a leitura anterior: o Windows só informa o tempo acumulado de processador.
#[derive(Default)]
pub(crate) struct Medidor {
    antes: HashMap<(u32, u64), f64>,
    quando: f64,
}

impl Medidor {
    /// `usage` das telas. A CPU é a parte da máquina inteira gasta desde a leitura anterior; na primeira de um processo é 0,
    /// como no Electron. Se faltar a memória de um processo, o total fica sem dado em vez de sair menor.
    pub fn medir(&mut self, p: &Processos, nucleos: usize, mono: f64, agora: f64) -> Value {
        let passou = mono - self.quando;
        let mut vistos: HashMap<u32, (f64, Option<f64>)> = HashMap::new();
        let mut atuais = HashMap::new();
        for x in &p.todos {
            let chave = (x.pid, x.criado);
            let gastou = self.antes.get(&chave).map_or(0.0, |antes| (x.cpu_ms - antes).max(0.0));
            let cpu = if passou > 0.0 { gastou / passou * 100.0 / nucleos.max(1) as f64 } else { 0.0 };
            atuais.insert(chave, x.cpu_ms);
            vistos.insert(x.pid, (cpu, x.memoria.map(|b| b as f64 / 1_048_576.0)));
        }
        (self.antes, self.quando) = (atuais, mono);
        let linha = |cpu: f64, memoria: Option<f64>| json!({ "cpu": numero(cpu), "memory": memoria.map(numero) });
        let total = linha(vistos.values().map(|(cpu, _)| cpu).sum(), vistos.values().map(|(_, mb)| *mb).sum::<Option<f64>>());
        let conta = |pid: &Option<u32>| pid.and_then(|pid| vistos.get(&pid)).map(|&(cpu, mb)| linha(cpu, mb));
        json!({ "measuredAt": numero(agora), "total": total, "accounts": p.contas.iter().map(conta).collect::<Vec<_>>() })
    }
}
