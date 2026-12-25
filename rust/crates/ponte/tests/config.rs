//! Paridade com o trecho de `src/main.js` que carrega as preferências (fixture de `gerar-config.cjs`).
use ponte::config;
use serde_json::Value;

/// 1.0 e 1 são o mesmo número no JavaScript.
fn igualar(v: &Value) -> Value {
    ponte::js::para_valor(&ponte::js::para_js(v))
}

fn diferencas(caminho: &str, a: &Value, b: &Value, saida: &mut Vec<String>) {
    match (a, b) {
        (Value::Object(x), Value::Object(y)) => {
            for k in x.keys().chain(y.keys().filter(|k| !x.contains_key(*k))) {
                diferencas(&format!("{caminho}.{k}"), x.get(k).unwrap_or(&Value::Null), y.get(k).unwrap_or(&Value::Null), saida);
            }
        }
        _ if a == b => {}
        _ => saida.push(format!("{caminho}: Rust {a} | JS {b}")),
    }
}

/// Refaz o objeto a partir da diferença gravada na fixture.
fn aplicar(base: &Value, d: &Value) -> Value {
    let mut v = base.clone();
    let o = v.as_object_mut().unwrap();
    for (k, x) in d["muda"].as_object().unwrap() {
        o.insert(k.clone(), x.clone());
    }
    for k in d["fora"].as_array().unwrap() {
        o.remove(k.as_str().unwrap());
    }
    v
}

#[test]
fn carga_e_arquivo_iguais_aos_do_main_js() {
    let f: Value = serde_json::from_str(include_str!("fixtures/config.json")).unwrap();
    let agora = f["agora"].as_f64().unwrap();
    assert_eq!(igualar(&config::padrao(true)), igualar(&f["padraoExiste"]));
    let casos = f["casos"].as_array().unwrap();
    assert!(casos.len() > 800, "{}", casos.len());
    let mut erros = Vec::new();
    for (i, c) in casos.iter().enumerate() {
        let montada = if c["salvo"].is_null() { config::padrao(false) } else { config::montar(&igualar(&c["salvo"]), agora) };
        let mut d = Vec::new();
        let esperada = aplicar(&f["padraoExiste"], &c["config"]);
        diferencas("", &igualar(&montada), &igualar(&esperada), &mut d);
        let arquivo: Value = serde_json::from_str(&config::texto(&montada)).unwrap();
        diferencas("arquivo", &igualar(&arquivo), &igualar(&aplicar(&esperada, &c["arquivo"])), &mut d);
        erros.extend(d.into_iter().map(|e| format!("caso {i}: {e} | salvo {}", c["salvo"].to_string().chars().take(300).collect::<String>())));
    }
    assert!(erros.is_empty(), "{} diferenças:\n{}", erros.len(), erros[..erros.len().min(25)].join("\n"));
}

/// O que foi gravado volta igual: abrir e salvar não muda as preferências.
#[test]
fn gravar_e_ler_de_novo_nao_muda_nada() {
    let f: Value = serde_json::from_str(include_str!("fixtures/config.json")).unwrap();
    let agora = f["agora"].as_f64().unwrap();
    for c in f["casos"].as_array().unwrap().iter().filter(|c| !c["salvo"].is_null()) {
        let primeira = config::texto(&config::montar(&igualar(&c["salvo"]), agora));
        let segunda = config::texto(&config::montar(&serde_json::from_str(&primeira).unwrap(), agora));
        assert_eq!(primeira, segunda);
    }
}
