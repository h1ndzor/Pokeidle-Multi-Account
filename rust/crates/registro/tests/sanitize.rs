use registro::app_log::{sanitize, sanitize_ate};
use registro::js::Js;

fn conferir(texto: &str) -> usize {
    let dados = Js::parse(texto).expect("fixture válida");
    let casos = dados.get("casos").and_then(Js::as_arr).expect("casos");
    let mut diferencas = Vec::new();
    for c in casos {
        let entrada = c.get("t").and_then(Js::as_str).expect("t");
        let saida = match c.get("l").and_then(Js::as_num) {
            Some(l) => sanitize_ate(entrada, l as usize),
            None => sanitize(entrada),
        };
        if Some(saida.as_str()) != c.get("s").and_then(Js::as_str) {
            diferencas.push(format!("{entrada:?}\n  rust {saida:?}\n  js   {:?}", c.get("s")));
        }
    }
    assert!(diferencas.is_empty(), "{} diferenças:\n{}", diferencas.len(), diferencas[..diferencas.len().min(8)].join("\n"));
    casos.len()
}

#[test]
fn igual_ao_original() {
    assert!(conferir(include_str!("fixtures/sanitize.json")) >= 3000);
}

/// Conferência pesada com um arquivo gerado fora do repositório (`SANITIZE_CASOS=<arquivo>`).
#[test]
fn arquivo_extra() {
    if let Ok(caminho) = std::env::var("SANITIZE_CASOS") {
        println!("{} casos conferidos", conferir(&std::fs::read_to_string(caminho).expect("arquivo")));
    }
}
