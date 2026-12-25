//! Porta de `src/windows-memory.js`: memória privada dos processos do app, lida do contador do
//! Windows pelo PowerShell. Só números entram no comando e só contadores saem.
use crate::process_usage::Metrica;
use std::collections::HashMap;

pub const PERIODO: f64 = 20_000.0;
/// Prazo e teto de saída do processo.
pub const PRAZO_MS: u64 = 5000;
pub const MAX_SAIDA: usize = 65_536;

/// Um processo a executar sem terminal (`shell: false`, janela escondida).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Comando {
    pub executavel: String,
    pub argumentos: Vec<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Erro {
    PidInvalido,
    ContadorInvalido,
    LeituraIncompleta,
}

impl std::fmt::Display for Erro {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        f.write_str(match self {
            Erro::PidInvalido => "PID inválido",
            Erro::ContadorInvalido => "Contador inválido",
            Erro::LeituraIncompleta => "Leitura incompleta",
        })
    }
}

/// O comando de `readWorkingSet(pids)`. `raiz_do_sistema` é `%SystemRoot%`: tem de ser uma pasta
/// com unidade (`C:\Windows`), para o executável nunca ser procurado na pasta atual.
pub fn comando(raiz_do_sistema: &str, pids: &[i64]) -> Result<Comando, Erro> {
    if pids.is_empty() || !pids.iter().all(|n| (1..=9_007_199_254_740_991).contains(n)) {
        return Err(Erro::PidInvalido);
    }
    let executavel = crate::caminho::Estilo::Windows
        .juntar(raiz_do_sistema, &["System32/WindowsPowerShell/v1.0/powershell.exe"])
        .ok_or(Erro::LeituraIncompleta)?;
    let filtro = pids.iter().map(|n| format!("IDProcess={n}")).collect::<Vec<_>>().join(" OR ");
    let script = format!(
        "$ErrorActionPreference='Stop'; Get-CimInstance -ClassName Win32_PerfFormattedData_PerfProc_Process -Filter '{filtro}' -Property IDProcess,WorkingSetPrivate | ForEach-Object {{ if ($null -eq $_.WorkingSetPrivate) {{ throw 'counter' }}; '{{0}}:{{1}}' -f $_.IDProcess,$_.WorkingSetPrivate }}"
    );
    let argumentos = ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command"].iter().map(|s| s.to_string()).chain([script]).collect();
    Ok(Comando { executavel, argumentos })
}

fn numero(t: &str) -> Option<f64> {
    (!t.is_empty() && t.bytes().all(|b| b.is_ascii_digit())).then(|| t.parse().unwrap_or(f64::INFINITY))
}

/// `parse(stdout, pids)`: linhas `pid:bytes` estritas, em MB, com todos os PIDs e nenhum a mais.
pub fn parse(saida: &str, pids: &[i64]) -> Result<HashMap<i64, f64>, Erro> {
    let mut valores = HashMap::new();
    for linha in registro::js::trim(saida).split('\n') {
        let linha = linha.strip_suffix('\r').unwrap_or(linha);
        let par = linha.split_once(':').and_then(|(p, b)| Some((numero(p)?, numero(b)?)));
        let (pid, bytes) = par.ok_or(Erro::ContadorInvalido)?;
        let pid = pids.iter().copied().find(|p| *p as f64 == pid).ok_or(Erro::ContadorInvalido)?;
        if bytes > registro::js::MAX_SEGURO || valores.insert(pid, bytes / 1_048_576.0).is_some() {
            return Err(Erro::ContadorInvalido);
        }
    }
    let mut unicos = pids.to_vec();
    unicos.sort_unstable();
    unicos.dedup();
    // Como no JS: PID repetido no pedido nunca fecha a conta.
    if unicos.len() != pids.len() || valores.len() != pids.len() {
        return Err(Erro::LeituraIncompleta);
    }
    Ok(valores)
}

struct Amostra {
    identidades: HashMap<i64, f64>,
    valores: HashMap<i64, f64>,
    em: f64,
}

/// `sampler(metrics, failed, read, now)`. A leitura demora: [`Amostrador::iniciar`] devolve os PIDs,
/// quem integra executa o [`comando`] e entrega o resultado em [`Amostrador::concluir`].
#[derive(Default)]
pub struct Amostrador {
    amostra: Option<Amostra>,
    pendente: Option<HashMap<i64, f64>>,
}

impl Amostrador {
    pub fn new() -> Self {
        Self::default()
    }

    /// `None`: já há uma leitura em andamento.
    pub fn iniciar(&mut self, metricas: &[Metrica]) -> Option<Vec<i64>> {
        if self.pendente.is_some() {
            return None;
        }
        let mut pids: Vec<i64> = Vec::new();
        for m in metricas {
            if !pids.contains(&m.pid) {
                pids.push(m.pid);
            }
        }
        self.pendente = Some(metricas.iter().map(|m| (m.pid, m.criacao)).collect());
        Some(pids)
    }

    /// `true` se a leitura valeu. Falha apaga a amostra anterior: nunca reutiliza o valor.
    pub fn concluir(&mut self, valores: Result<HashMap<i64, f64>, Erro>, agora: f64) -> bool {
        let Some(identidades) = self.pendente.take() else { return false };
        self.amostra = valores.ok().map(|valores| Amostra { identidades, valores, em: agora });
        self.amostra.is_some()
    }

    /// Valor em MB, se a amostra ainda vale e o PID é do mesmo processo.
    pub fn get(&self, m: &Metrica, agora: f64) -> Option<f64> {
        let a = self.amostra.as_ref()?;
        if agora - a.em <= PERIODO + 5000.0 && a.identidades.get(&m.pid) == Some(&m.criacao) {
            return a.valores.get(&m.pid).copied();
        }
        None
    }
}
