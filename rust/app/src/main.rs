#![allow(dead_code, unused_variables)]
// PokeIdle Multi em Rust + Tauri 2 + WebView2: janela, telas atuais, 4 contas isoladas, leitura do jogo e avisos.
// Não há automação: nada aqui clica, gasta, troca de caça ou mexe na Torre. O que falta está em ../montagem-plano.md.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(windows)]
mod app;
#[cfg(windows)]
mod autoteste;
#[cfg(windows)]
mod internet;
#[cfg(windows)]
mod navegador;
#[cfg(windows)]
mod notificacoes;
#[cfg(windows)]
mod queda;
#[cfg(windows)]
mod sistema;

#[cfg(not(windows))]
fn main() {
  eprintln!("pokeidle-multi-rust só roda no Windows (WebView2).");
  std::process::exit(2);
}

#[cfg(windows)]
fn main() {
  app::rodar();
}
