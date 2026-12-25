//! O que a caça precisa do lado de fora. Quem implementa é a casca do app (ou o teste).
use serde_json::Value;

/// Uma operação do lado de fora falhou (o `throw`/rejeição do JS), sem levar o texto do erro.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Falha;

impl From<hunt::auto_hunt::ErroDecidir> for Falha {
    fn from(_: hunt::auto_hunt::ErroDecidir) -> Self {
        Falha
    }
}

/// Retrato síncrono de uma página viva (`webContents`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Pagina {
    /// `getURL()`; `None` se não deu para ler.
    pub url: Option<String>,
    /// Identidade de `mainFrame` (muda quando o quadro é trocado).
    pub quadro: String,
    /// `isLoadingMainFrame()`.
    pub carregando: bool,
}

/// Scripts pedidos à página, sempre no mundo isolado 1. O código continua em JavaScript; aqui vai
/// só qual deles e com quais dados. O contrato de cada um está no README.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Roteiro {
    /// `coletar(CAMPOS)` de `src/hunt-leitor.js`: só lê.
    Coletar,
    /// Marca o documento atual com o carimbo da tentativa.
    Marcar { carimbo: String },
    /// Tira `?hunt=` do endereço SE o carimbo e o `href` ainda forem estes. Responde `true` se tirou.
    Limpar { carimbo: String, href: String },
}

/// Temporizadores. Não há cancelamento: um alarme velho é reconhecido e ignorado.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Alarme {
    /// Prazo de confirmação da navegação ou do XP → `Executor::vigia_venceu`.
    Vigia { ficha: u64, prazo: i64 },
    /// Dez segundos de espera pela leitura → `Motor::leitura_expirou`.
    Leitura { pedido: u64 },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Diagnostico {
    /// Leitura nula; leva o total da conta.
    Nula(u64),
    Limite,
    Falha,
}

/// Ambiente de `hunt_executor`, `hunt_leitor` e `hunt_v2`.
///
/// As chamadas saem na mesma ordem do original. Quem implementa não consegue chamar o executor de
/// volta no meio de uma operação (ele está emprestado): se um aviso precisa gerar nova observação,
/// guarde e observe depois.
pub trait Mundo {
    fn agora(&self) -> i64;
    /// `huntSample(id)`: retrato da conta. `wc`, `document` e `connection` são textos opacos, novos a
    /// cada página, documento e conexão. `dono` é a conta com a reserva de navegação neste instante:
    /// o `huntSample` do app só conta "carregando" como ocupada quando a conta não é a dona.
    fn ler(&mut self, id: usize, dono: Option<usize>) -> Result<Value, Falha>;
    /// Grava as tentativas da conta. `Ok` só depois de estar no disco.
    fn gravar_tentativas(&mut self, id: usize, tentativas: &Value) -> Result<(), Falha>;
    /// Grava as linhas do Auto-hunt V2 (preferência, intervalo e cotas de cada conta).
    fn gravar_linhas(&mut self, linhas: &[Value]) -> Result<(), Falha>;
    fn anotar(&mut self, id: usize, texto: &str);
    fn pausou(&mut self, id: usize, motivo: &str);
    fn diagnosticar(&mut self, id: usize, o_que: Diagnostico);
    fn alertar(&mut self, id: usize, texto: &str);
    fn agendar(&mut self, ms: i64, alarme: Alarme);
    /// Carimbo imprevisível e único da tentativa (`randomUUID`).
    fn carimbo(&mut self) -> Result<String, Falha>;
    /// `None` quando a página não existe mais.
    fn pagina(&self, wc: &str) -> Option<Pagina>;
    /// `loadURL`. O fim volta por `Executor::navegacao_terminou` com o mesmo número, sempre depois
    /// de esta chamada retornar.
    fn navegar(&mut self, wc: &str, url: &str, navegacao: u64) -> Result<(), Falha>;
    /// `executeJavaScriptInIsolatedWorld(1, …)`. A resposta volta depois, uma única vez:
    /// `Coletar` para `Motor::leitura_respondeu`; os outros para `Executor::script_respondeu`.
    fn executar(&mut self, wc: &str, roteiro: Roteiro, pedido: u64) -> Result<(), Falha>;
}

/// Uma conta aberta e a página dela, para o Passe e o ULTRA. `wc` é opaco e novo a cada página.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ContaAberta {
    pub id: usize,
    pub wc: String,
}
