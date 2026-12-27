//! Copia as telas atuais de src/ (sem alterar) para telas/, que o Tauri embute no programa, e declara o único comando.
use std::collections::BTreeSet;
use std::fs;
use std::path::Path;

/// As telas desta etapa. Mesma lista de crates/ponte/src/telas.rs; um teste da ponte confere.
const PAGINAS: [&str; 8] = ["rail.html", "status.html", "index.html", "toggle.html", "grid-shortcut.html", "cards.html", "report.html",
  "unlock.html"];

/// Os arquivos que a página pede em src="…" e href="…". Só nomes simples: nada fora da pasta.
fn pedidos(html: &str) -> impl Iterator<Item = &str> {
  ["src=\"", "href=\""].into_iter().flat_map(move |marca| html.split(marca).skip(1)).filter_map(|resto| resto.split('"').next())
}

fn main() {
  let (origem, destino) = (Path::new("../../src"), Path::new("telas"));
  println!("cargo:rerun-if-changed=../../src");
  println!("cargo:rerun-if-changed=ponte.js");
  let mut arquivos: BTreeSet<String> = PAGINAS.iter().map(|p| p.to_string()).collect();
  for p in PAGINAS {
    let html = fs::read_to_string(origem.join(p)).unwrap_or_else(|e| panic!("{p}: {e}"));
    for a in pedidos(&html) {
      assert!(a.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'.') && (a.ends_with(".js") || a.ends_with(".css")), "{p} pede {a}");
      arquivos.insert(a.to_string());
    }
  }
  for e in fs::read_dir(origem.join("assets/fonts")).expect("fontes").flatten() {
    arquivos.insert(format!("assets/fonts/{}", e.file_name().to_string_lossy()));
  }
  let _ = fs::remove_dir_all(destino);
  fs::create_dir_all(destino.join("assets/fonts")).expect("pasta telas");
  for a in &arquivos {
    fs::copy(origem.join(a), destino.join(a)).unwrap_or_else(|e| panic!("{a}: {e}"));
  }

  let comandos = tauri_build::AppManifest::new().commands(&["comando"]);
  tauri_build::try_build(tauri_build::Attributes::new().app_manifest(comandos)).expect("tauri-build");
}
