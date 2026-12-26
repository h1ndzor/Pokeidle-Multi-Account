//! Aviso `ProcessFailed` do WebView2: qual processo caiu e o que isso quer dizer para a conta.
//!
//! O WebView2 manda esse aviso para qualquer processo, e a queda da placa de vídeo (a mais comum) chega a TODAS as
//! páginas. Só a página principal da conta vira "Página interrompida", como no `render-process-gone` de `src/main.js`.
//! Processo auxiliar só vai para o registro, como no `child-process-gone`.

/// O que a conta faz com o aviso.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Queda {
    /// A página do jogo parou: cartão "Página interrompida" e a leitura começa do zero.
    Pagina,
    /// A página do jogo travou: "Página sem responder", que sai quando ela volta a responder.
    SemResponder,
    /// Outro processo: a página continua. Só o registro.
    SoRegistro,
}

// Os números de `COREWEBVIEW2_PROCESS_FAILED_KIND` (webview2-com-sys 0.39.1).
const NAVEGADOR: i32 = 0;
const PAGINA: i32 = 1;
const PAGINA_SEM_RESPONDER: i32 = 2;
const QUADRO: i32 = 3;

/// Decisão para cada tipo. Tipo desconhecido (9) ou que o WebView2 venha a criar: só registro, de propósito.
/// A página principal tem tipos próprios; se ela tiver mesmo parado, a conexão do jogo some e o cartão
/// "Sem sinal" vem pela leitura. Cobrir um jogo que funciona é o defeito que isto corrige.
pub fn queda(tipo: i32) -> Queda {
    match tipo {
        // O navegador inteiro levou a página junto.
        NAVEGADOR | PAGINA => Queda::Pagina,
        PAGINA_SEM_RESPONDER => Queda::SemResponder,
        _ => Queda::SoRegistro,
    }
}

/// O quadro interno é de uma página só; os outros auxiliares são de todas.
pub fn e_de_uma_conta(tipo: i32) -> bool {
    tipo == QUADRO
}

fn nome_do_tipo(tipo: i32) -> &'static str {
    match tipo {
        NAVEGADOR => "navegador",
        PAGINA => "pagina",
        PAGINA_SEM_RESPONDER => "pagina-sem-responder",
        QUADRO => "quadro",
        4 => "utilitario",
        5 => "isolamento",
        6 => "gpu",
        7 => "ppapi-plugin",
        8 => "ppapi-broker",
        _ => "desconhecido",
    }
}

/// `COREWEBVIEW2_PROCESS_FAILED_REASON`, com os nomes do Electron quando há um igual.
fn nome_do_motivo(motivo: Option<i32>) -> &'static str {
    match motivo {
        Some(0) => "unexpected",
        Some(1) => "unresponsive",
        Some(2) => "terminated",
        Some(3) => "crashed",
        Some(4) => "launch-failed",
        Some(5) => "oom",
        Some(6) => "profile-deleted",
        _ => "desconhecido",
    }
}

/// Os motivos que o app atual anota como erro; os outros, como aviso.
pub fn grave(motivo: Option<i32>) -> bool {
    matches!(motivo, Some(3..=5))
}

/// O `gone()` de `src/app-log.js`: só tipo, motivo e código. Nenhum caminho, endereço ou conteúdo de página.
pub fn detalhe(tipo: i32, motivo: Option<i32>, codigo: Option<i32>) -> String {
    let codigo = codigo.map_or_else(|| "desconhecido".to_string(), |c| c.to_string());
    format!("tipo: {}, motivo: {}, código: {codigo}", nome_do_tipo(tipo), nome_do_motivo(motivo))
}
