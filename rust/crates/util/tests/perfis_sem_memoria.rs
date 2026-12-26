//! A recarga por memória não existe no app em Rust: ela não entra nas prévias nem na comparação do perfil ativo.
use serde_json::{json, Value};
use util::performance_profiles::{active_sem_memoria, describe_sem_memoria};

fn config(light: bool, economy: bool, awake: bool, perfil: Value) -> Value {
    json!({ "lightMode": light, "economy": economy, "keepAwake": awake, "memory": { "enabled": false }, "performanceProfile": perfil })
}

#[test]
fn previas_nao_prometem_a_recarga_por_memoria() {
    let c = config(false, false, false, Value::Null);
    let lista = describe_sem_memoria(&c).unwrap();
    for perfil in lista.as_array().unwrap() {
        for mudo in perfil["changes"].as_array().unwrap() {
            assert!(!mudo.as_str().unwrap().contains("Recarga por memória"), "{mudo}");
        }
    }
    // Equilibrado só ligaria a recarga por memória, que não entra: a prévia dele fica vazia.
    let equilibrado = lista.as_array().unwrap().iter().find(|p| p["id"] == json!("Equilibrado")).unwrap();
    assert_eq!(equilibrado["changes"], json!([]));
    // Noite: modo leve, economia e impedir suspensão — e nada de memória.
    let noite = lista.as_array().unwrap().iter().find(|p| p["id"] == json!("Noite")).unwrap();
    assert_eq!(noite["changes"], json!(["Ligar: Modo leve", "Ligar: Modo econômico", "Ligar: Impedir suspensão"]));
}

#[test]
fn perfil_ativo_vale_sem_a_memoria() {
    // Noite com a memória desligada: no crate original não seria ativo; aqui os três valores que agem bastam.
    let c = config(true, true, true, json!("Noite"));
    assert_eq!(active_sem_memoria(&c).unwrap(), Some("Noite".into()));
    // Um valor fora do preset e o perfil sai.
    let mut c = c.clone();
    c["economy"] = json!(false);
    assert_eq!(active_sem_memoria(&c).unwrap(), None);
    // Sem o nome do perfil, nada.
    let mut c = c.clone();
    c["performanceProfile"] = Value::Null;
    assert_eq!(active_sem_memoria(&c).unwrap(), None);
    // Nome que não existe, nada.
    c["performanceProfile"] = json!("Xique");
    assert_eq!(active_sem_memoria(&c).unwrap(), None);
}

#[test]
fn sem_memoria_no_config_e_typeerror_como_no_js() {
    let mut c = config(true, true, true, json!("Noite"));
    c.as_object_mut().unwrap().remove("memory");
    assert_eq!(describe_sem_memoria(&c), Err("TypeError".into()));
    assert_eq!(active_sem_memoria(&c), Err("TypeError".into()));
}
