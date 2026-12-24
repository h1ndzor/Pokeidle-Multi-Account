mod comum;
use comum::*;
use preferencias::backup::{export_of, merge_into, parse_backup, validate_preferences};
use preferencias::validadores::game_url;
use registro::js::Js;

fn dados() -> Js {
    fixture(include_str!("fixtures/backup.json"))
}

fn exportar_igual(dados: &Js) {
    for c in lista(dados, "exportar") {
        let saida = export_of(c.get("salvo"), c.get("versao"), relogio(c, "agora"));
        assert_eq!(saida.arquivo.stringify(), texto(c, "saida"), "{}", c.stringify());
        assert_eq!(saida.descartadas as f64, num(c, "descartadas"), "{}", c.stringify());
        if let Some(bonito) = c.get("bonito").and_then(Js::as_str) {
            assert_eq!(saida.arquivo.stringify_indentado(), bonito);
        }
    }
}

fn ler_igual(dados: &Js) {
    for c in lista(dados, "ler") {
        let lido = parse_backup(Some(texto(c, "texto")), booleano(c, "estrito"));
        assert_eq!(lido.como_js().stringify(), texto(c, "saida"), "{}", c.stringify());
    }
}

fn validar_igual(dados: &Js) {
    for c in lista(dados, "validar") {
        assert_eq!(validate_preferences(campo(c, "preferencias")), texto(c, "saida"), "{}", c.stringify());
    }
}

fn misturar_igual(dados: &Js) {
    for c in lista(dados, "misturar") {
        let saida = merge_into(c.get("salvo"), c.get("preferencias"));
        assert_eq!(saida.stringify(), texto(c, "saida"), "{}", c.stringify());
    }
}

/// Endereços canônicos: iguais ao original. Os demais: a porta nunca aceita o que o JS recusa.
fn enderecos_nunca_mais_frouxos(dados: &Js) {
    for c in lista(dados, "enderecos") {
        let rust = campo(c, "u").as_str().is_some_and(game_url);
        let js = booleano(c, "js");
        if booleano(c, "canonico") {
            assert_eq!(rust, js, "{}", c.stringify());
        } else {
            assert!(js || !rust, "Rust aceitou o que o JS recusa: {}", c.stringify());
        }
    }
}

#[test]
fn exportacao_igual_ao_original() {
    let d = dados();
    assert!(lista(&d, "exportar").len() >= 240);
    exportar_igual(&d);
}

#[test]
fn leitura_igual_ao_original() {
    let d = dados();
    assert!(lista(&d, "ler").len() >= 290);
    // A fixture precisa exercitar aceitação e recusa.
    let aceitas = lista(&d, "ler").iter().filter(|c| texto(c, "saida").starts_with("{\"ok\":true")).count();
    assert!(aceitas >= 60, "{aceitas}");
    ler_igual(&d);
    assert!(!parse_backup(None, false).ok);
    for g in lista(&d, "gigantes") {
        let entrada = format!("{}{}{}", texto(g, "antes"), texto(g, "rep").repeat(num(g, "n") as usize), texto(g, "depois"));
        let saida: String = parse_backup(Some(&entrada), false).como_js().stringify().chars().take(200).collect();
        assert_eq!(saida, texto(g, "saida"));
    }
}

#[test]
fn validacao_igual_ao_original() {
    let d = dados();
    let validos = lista(&d, "validar").iter().filter(|c| texto(c, "saida").is_empty()).count();
    assert!(validos >= 100, "{validos}");
    validar_igual(&d);
}

#[test]
fn mistura_igual_ao_original() {
    misturar_igual(&dados());
}

#[test]
fn enderecos() {
    enderecos_nunca_mais_frouxos(&dados());
}

/// O que o `serde_json` não lê igual ao `JSON.parse` é recusado, nunca aproximado.
#[test]
fn na_duvida_recusa() {
    let com = |v: &str| format!("{{\"app\":\"pokeidle-multi\",\"formato\":1,\"preferencias\":{{\"x\":{v}}}}}");
    for v in ["\"\\ud800\"", "1e400", &format!("{}1{}", "[".repeat(200), "]".repeat(200))] {
        let lido = parse_backup(Some(&com(v)), false);
        assert!(!lido.ok && lido.erro.contains("corrompido"), "{v}: {}", lido.erro);
    }
}

/// Decimais são lidos como no Node (`float_roundtrip`).
#[test]
fn numeros_como_no_node() {
    for t in ["0.1000000000000000055511151231257827021181583404541015625", "1.0000000000000002", "2.2250738585072011e-308", "9007199254740993", "0.30000000000000004"] {
        let n = Js::parse(t).unwrap().as_num().unwrap();
        assert_eq!(n, t.parse::<f64>().unwrap(), "{t}");
    }
}

/// Conferência pesada com um arquivo gerado fora do repositório (`BACKUP_CASOS=<arquivo>`).
#[test]
fn arquivo_extra() {
    if let Ok(caminho) = std::env::var("BACKUP_CASOS") {
        let d = fixture(&std::fs::read_to_string(caminho).expect("arquivo"));
        exportar_igual(&d);
        ler_igual(&d);
        validar_igual(&d);
        misturar_igual(&d);
        enderecos_nunca_mais_frouxos(&d);
    }
}
