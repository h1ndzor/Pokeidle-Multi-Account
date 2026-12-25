// App de TESTE (experimental): o jogo real em 4 contas isoladas, com Rust + Tauri 2 + WebView2.
// Serve só para o Yuri conferir no Windows o que a prova sintética (../../rust-fase0) não prova:
// login, extensões reais, funcionamento com a janela escondida e memória.
//
// Não há página própria: tudo é menu do Windows. O Tauri põe a ponte dele (window.__TAURI_INTERNALS__) em toda
// página, inclusive na do jogo, mas este app não registra comandos nem libera os do Tauri, e todos são recusados
// (o autoteste da CI confere). O app só LÊ contagens
// (quantas mensagens de WebSocket passaram), nunca o conteúdo, e nunca clica nem envia nada ao jogo.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(windows)]
mod app;
#[cfg(windows)]
mod arraste;
#[cfg(windows)]
mod autoteste;
#[cfg(windows)]
mod navegador;
#[cfg(windows)]
mod porta;
#[cfg(windows)]
mod sistema;
#[cfg(windows)]
mod teste;

#[cfg(not(windows))]
fn main() {
  eprintln!("teste-rust-real só roda no Windows (WebView2).");
  std::process::exit(2);
}

#[cfg(windows)]
fn main() {
  app::rodar();
}
