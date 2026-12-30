//! Pedidos das telas, estado e desenho, com disco de verdade numa pasta temporária.
use ponte::catalogo::{FALTAM, FUNCIONAM, NAO_DISPONIVEL, PROIBIDO, PROIBIDOS};
use ponte::desenho::Area;
use ponte::navegacao;
use ponte::nucleo::{Efeito, Mundo, Nucleo};
use ponte::telas::Tela;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};
use std::sync::Arc;

const AGORA: f64 = 1_766_600_000_000.0;
static PASTAS: AtomicU32 = AtomicU32::new(0);

struct Fixo(u32);
impl Mundo for Fixo {
    fn agora(&self) -> f64 {
        AGORA
    }
    fn mono(&self) -> f64 {
        self.agora()
    }
    fn fuso(&self) -> i32 {
        -180
    }
    fn sorteio(&mut self, n: usize) -> String {
        self.0 += 1;
        format!("{:0>1$}", self.0, n * 2)
    }
}

struct Pasta(PathBuf);
impl Pasta {
    fn nova() -> Pasta {
        let p = std::env::temp_dir().join(format!("ponte-{}-{}", std::process::id(), PASTAS.fetch_add(1, Ordering::SeqCst)));
        std::fs::create_dir_all(&p).unwrap();
        Pasta(p)
    }
    fn arquivo(&self) -> PathBuf {
        self.0.join("preferences.json")
    }
    fn salvo(&self) -> Value {
        serde_json::from_str(&std::fs::read_to_string(self.arquivo()).unwrap()).unwrap()
    }
    fn nomes(&self) -> Vec<String> {
        let mut v: Vec<String> = std::fs::read_dir(&self.0).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
        v.sort();
        v
    }
}
impl Drop for Pasta {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn abrir(p: &Path) -> Nucleo {
    let mut n = Nucleo::abrir(p, "0.1.0", Box::new(Fixo(0)));
    n.janela_medida(1360.0, 900.0);
    for i in 0..4 {
        n.conta_pronta(i);
    }
    n
}

/// App aberto com o assistente inicial já concluído e nenhum efeito pendente.
fn pronto(p: &Path) -> Nucleo {
    let mut n = abrir(p);
    ui(&mut n, "setup-finish", None).unwrap();
    n.tomar_efeitos();
    n
}

fn ui(n: &mut Nucleo, nome: &str, valor: Option<Value>) -> Result<Value, String> {
    n.comando(Tela::Principal, nome, valor.as_ref())
}

/// Mesmas chaves e mesmos tipos. Onde o JS tem nulo, o Rust pode ter qualquer coisa, e vice-versa: nulo é "sem dado".
fn contrato(caminho: &str, js: &Value, rust: &Value, erros: &mut Vec<String>) {
    match (js, rust) {
        (Value::Null, _) | (_, Value::Null) => {}
        (Value::Object(a), Value::Object(b)) => {
            for k in a.keys().filter(|k| !b.contains_key(*k)) {
                erros.push(format!("falta {caminho}.{k}"));
            }
            for (k, v) in b {
                match a.get(k) {
                    Some(x) => contrato(&format!("{caminho}.{k}"), x, v, erros),
                    // O app em Rust acrescenta no livesApp o modo de troca e os favoritos manuais, e mantém a opção de memória.
                    None if caminho == ".livesApp" && matches!(k.as_str(), "swap" | "favorites") => {}
                    None if caminho.is_empty() && k == "memory" => {}
                    None => erros.push(format!("sobra {caminho}.{k}")),
                }
            }
        }
        (Value::Array(a), Value::Array(b)) => {
            for (i, (x, y)) in a.iter().zip(b).enumerate() {
                contrato(&format!("{caminho}[{i}]"), x, y, erros);
            }
        }
        _ if std::mem::discriminant(js) == std::mem::discriminant(rust) => {}
        _ => erros.push(format!("tipo {caminho}: JS {js} Rust {rust}")),
    }
}

#[test]
fn estado_tem_o_formato_do_main_js() {
    let f: Value = serde_json::from_str(include_str!("fixtures/estado.json")).unwrap();
    let p = Pasta::nova();
    let estado = pronto(&p.0).estado();
    let mut erros = Vec::new();
    contrato("", &f["estado"], &estado, &mut erros);
    assert!(erros.is_empty(), "{}", erros.join("\n"));
    assert_eq!(estado["game"]["nextDaily"], f["estado"]["game"]["nextDaily"]);
    assert_eq!(estado["accounts"].as_array().unwrap().len(), 4);
}

/// O REGISTRO FINAL (log-read), com o modo privado ligado e desligado, só diz categorias fixas:
/// nenhum valor livre do endereço (IP, domínio com identificador, esquema, credenciais, consulta,
/// fragmento, porta) pode aparecer. Responde ao achado de privacidade da revisão de 30/12.
#[test]
fn registro_de_site_bloqueado_diz_so_a_categoria_sem_valor_livre() {
    let casos = [
        ("https://192.0.2.9/x?token=abc", "site de outro tipo (https, endereço IP)"),
        ("http://[2001:db8::1]:8080/y", "site de outro tipo (http, endereço IP)"),
        ("https://tokabc123.exemplo.invalid/a", "site de outro tipo (https)"),
        ("tokabc123:pasta/x", "endereço de outro tipo (esquema externo)"),
        ("https://user:pass@exemplo.invalid/?t=1#frag", "site de outro tipo (https)"),
        ("https://pokeidle.io/x?seed=2", "site do jogo (https)"),
        ("https://accounts.google.com/o?code=abc", "site de login (https)"),
        ("http://exemplo.invalid/", "site de outro tipo (http)"),
        ("data:text/html,oi", "endereço de outro tipo (esquema externo)"),
        // O site da conferência automática do .exe (autoteste.rs): a CI exige exatamente esta linha, sem o domínio.
        ("https://fora.invalid/a?t=SEGREDO", "site de outro tipo (https)"),
    ];
    for privado in [false, true] {
        let p = Pasta::nova();
        if privado {
            std::fs::write(p.0.join("preferences.json"), r#"{"privateAlerts": true}"#).unwrap();
        }
        let mut n = abrir(&p.0);
        ui(&mut n, "setup-finish", None).unwrap();
        for (i, (url, _categoria)) in casos.iter().enumerate() {
            n.site_bloqueado(i % 4, &navegacao::nome_do_site(url), &navegacao::tipo_do_site(url));
        }
        let texto = ui(&mut n, "log-read", None).unwrap().as_str().unwrap_or_default().to_string();
        for proibido in ["192.0.2.9", "2001:db8", "tokabc123", "exemplo.invalid", "fora.invalid", "SEGREDO", "user:pass", "token=", ":8080", "#frag", "data:", "://"] {
            assert!(!texto.contains(proibido), "privado={privado}: {proibido} vazou no registro");
        }
        for (_, categoria) in casos.iter() {
            assert!(texto.contains(&format!("site bloqueado ({categoria})")), "privado={privado}: faltou {categoria}\n{texto}");
        }
        n.tomar_efeitos();
    }
}

/// O catálogo cobre tudo que `src/main.js` atende e o plano cita cada pedido.
#[test]
fn catalogo_cobre_o_main_js_e_o_plano() {
    let main = include_str!("../../../../src/main.js");
    let plano = include_str!("../../../montagem-plano.md");
    let todos: Vec<&str> = FUNCIONAM.iter().copied().chain(FALTAM.iter().flat_map(|(_, l)| l.iter().copied())).collect();
    let mut unicos = todos.clone();
    unicos.sort();
    unicos.dedup();
    // 86 já feitos: os 84 da limpeza (sem extensões, sem automações e sem ações do celular, com o lembrete das
    // diárias e as lives em Rust, e SEM os 4 pedidos da senha, que saíram do app com a senha) mais os 2 só deste
    // app (relatório de memória); os 17 de FALTAM ainda não estão feitos (o resto que a limpeza retirou virou
    // PROIBIDOS e não entra nesta conta).
    assert_eq!((unicos.len(), todos.len()), (103, 103));
    for t in &todos {
        assert!(plano.contains(&format!("`{t}`")), "{t} não está no plano");
    }
    // Os 4 pedidos da senha existem no main.js do app atual, mas saíram DESTE app junto com a trava (pedido do dono,
    // 29/12): sem entrada no catálogo, viram "Comando inválido", como qualquer nome desconhecido.
    const SEM_SENHA: [&str; 4] = ["password-save", "password-remove", "password-now", "password-unlock"];
    for pedaco in main.split("command === '").skip(1).chain(main.split("command !== '").skip(1)) {
        let nome = pedaco.split('\'').next().unwrap();
        assert!(nome == "string" || todos.contains(&nome) || SEM_SENHA.contains(&nome), "{nome} não está no catálogo");
    }
}

/// Um pedido que não existe é recusado com o aviso, não muda o estado e não grava nada.
#[test]
fn o_que_nao_existe_diz_que_nao_existe() {
    let p = Pasta::nova();
    let mut n = pronto(&p.0);
    let (antes, arquivo) = (n.estado(), p.salvo());
    for nome in FALTAM.iter().flat_map(|(_, l)| l.iter()) {
        for valor in [None, Some(json!(true)), Some(json!({ "id": 0, "enabled": true })), Some(json!("download"))] {
            for tela in Tela::todas() {
                assert_eq!(n.comando(tela, nome, valor.as_ref()), Err(NAO_DISPONIVEL.into()), "{tela:?} {nome}");
            }
        }
    }
    assert!(n.tomar_efeitos().is_empty());
    assert_eq!((n.estado(), p.salvo()), (antes, arquivo));
}

/// Os pedidos que a regra do jogo proíbe não existem no catálogo e são recusados com o motivo, sem gravar nada.
#[test]
fn pedidos_proibidos_sao_recusados_e_nao_estao_no_catalogo() {
    let p = Pasta::nova();
    let mut n = pronto(&p.0);
    let (antes, arquivo) = (n.estado(), p.salvo());
    for nome in PROIBIDOS {
        assert!(!FUNCIONAM.contains(&nome) && !FALTAM.iter().any(|(_, l)| l.contains(&nome)), "{nome} está no catálogo");
        for valor in [None, Some(json!(true)), Some(json!({ "id": 0, "enabled": true })), Some(json!("x"))] {
            for tela in Tela::todas() {
                assert_eq!(n.comando(tela, nome, valor.as_ref()), Err(PROIBIDO.into()), "{tela:?} {nome}");
            }
        }
    }
    assert!(n.tomar_efeitos().is_empty());
    assert_eq!((n.estado(), p.salvo()), (antes, arquivo));
}

/// Mesmo que o arquivo diga "ligado", a tela mostra desligado, e o valor do arquivo é preservado ao salvar.
#[test]
fn automacao_ligada_no_arquivo_aparece_desligada_e_nao_se_perde() {
    let p = Pasta::nova();
    let ligado = [true, true, true, true];
    std::fs::write(p.arquivo(), json!({
        "torreAuto": { "enabled": ligado }, "torreSwap": { "enabled": ligado }, "torreEscolha": ligado, "passeAuto": ligado, "autoHunt": ligado,
        "autoRecover": true, "alerts": true, "economy": true, "keepAwake": true, "trayMode": true, "startWithWindows": true, "hiddenEconomy": true,
        "memory": { "enabled": true },
        "privateAlerts": true, "quietHours": { "enabled": true, "start": "22:00", "end": "07:00" }, "remote": { "channel": "ntfy", "secret": "enc:QUJD", "chat": "123" },
        "kick": { "enabled": true }, "twitch": { "enabled": true, "acceptedRisk": true, "channel": "canal" }, "estritoSites": false, "opcaoNova": { "a": 1 },
        "schedules": [{ "enabled": true, "ranges": [{ "days": [1], "start": "08:00", "end": "09:00" }] }, { "enabled": false, "ranges": [] }, { "enabled": false, "ranges": [] }, { "enabled": false, "ranges": [] }],
    }).to_string()).unwrap();
    let mut n = abrir(&p.0);
    let e = n.estado();
    // Opções antigas de automação não aparecem mais na tela, e a leitura não quebra.
    for a in e["accounts"].as_array().unwrap() {
        for campo in ["torreAuto", "torre", "torreEscolha", "passeAuto", "autoHunt", "ultra", "sniper", "hunt"] {
            assert!(a.get(campo).is_none(), "{campo} ainda na tela");
        }
        assert_eq!(a["torreLembrete"], json!({ "remind": true, "remindHour": 16 }));
        assert_eq!(a["passeRemind"], json!(true));
    }
    for campo in ["/notify/kick", "/remote/hasSecret", "/remote/types/kick", "/remote/types/torre-dia", "/kick/enabled", "/twitch/enabled", "/livesApp/enabled", "/mobileAccess/available", "/memory/enabled"] {
        assert_eq!(e.pointer(campo), Some(&json!(false)), "{campo}");
    }
    for campo in ["schedules", "autoRecover", "sniper", "hunt", "ultra", "passe"] {
        assert!(e.get(campo).is_none(), "{campo} ainda na tela");
    }
    assert!(e["notify"].get("sniper").is_none() && e["remote"]["types"].get("sniper").is_none() && e["shortcuts"].get("ultra").is_none());
    // As opções do app já valem; o que não é automação aparece como está no arquivo.
    for campo in ["/economy", "/keepAwake", "/trayMode", "/startWithWindows", "/hiddenEconomy"] {
        assert_eq!(e.pointer(campo), Some(&json!(true)), "{campo}");
    }
    // Os avisos já existem: valem como estão no arquivo. O segredo de outro Windows não abre aqui, e a tela pede outro.
    for campo in ["/alerts", "/privateAlerts", "/quietHours/enabled", "/notify/shiny", "/accounts/0/alerts/windows", "/accounts/0/alerts/remote", "/remote/types/shiny"] {
        assert_eq!(e.pointer(campo), Some(&json!(true)), "{campo}");
    }
    assert_eq!((&e["remote"]["channel"], &e["estritoSites"]), (&json!("ntfy"), &json!(true)));
    assert!(!e.to_string().contains("QUJD") && e["profile"].is_null());

    ui(&mut n, "set-palette", Some(json!("brasa"))).unwrap();
    let s = p.salvo();
    assert_eq!(s["appearance"]["palette"], "brasa");
    for (campo, valor) in [("/torreAuto/enabled/0", json!(true)), ("/passeAuto/3", json!(true)), ("/remote/secret", json!("enc:QUJD")), ("/kick/enabled", json!(true)),
        ("/estritoSites", json!(false)), ("/quietHours/enabled", json!(true)), ("/opcaoNova/a", json!(1)), ("/schedules/0/enabled", json!(true))] {
        assert_eq!(s.pointer(campo), Some(&valor), "{campo}");
    }
    assert!(s.get("autoHunt").is_none());
}

/// O lembrete lê a chave nova (torreDia) e grava como lembrete; não confunde com automação.
#[test]
fn lembrete_das_diarias_le_torre_dia_e_guarda_sem_agir_no_jogo() {
    let p = Pasta::nova();
    std::fs::write(p.arquivo(), json!({
        "setupDone": true, "torreDia": { "done": ["2026-12-28", "", "", ""], "remind": [false, true, true, true], "remindHour": [9, 15, 16, 17] },
        "passeRemind": [true, false, true, false]
    }).to_string()).unwrap();
    let mut n = abrir(&p.0);
    let e = n.estado();
    assert_eq!(e["accounts"][0]["torreLembrete"], json!({ "remind": false, "remindHour": 9 }));
    assert_eq!(e["accounts"][1]["torreLembrete"], json!({ "remind": true, "remindHour": 15 }));
    assert_eq!(e["accounts"][0]["passeRemind"], json!(true));
    assert_eq!(e["accounts"][1]["passeRemind"], json!(false));
    ui(&mut n, "daily-reminder", Some(json!({ "id": 0, "item": "torre", "remind": true, "hour": 10 }))).unwrap();
    ui(&mut n, "daily-reminder", Some(json!({ "id": 1, "item": "passe", "remind": true }))).unwrap();
    let e = n.estado();
    assert_eq!(e["accounts"][0]["torreLembrete"], json!({ "remind": true, "remindHour": 10 }));
    assert_eq!(e["accounts"][1]["passeRemind"], json!(true));
    assert_eq!(p.salvo()["passeRemind"], json!([true, true, true, false]));
    for (valor, msg) in [
        (json!({ "id": 0, "item": "torre", "hour": 24 }), "Opção inválida."),
        (json!({ "id": 0, "item": "passe", "hour": 10 }), "Opção inválida."),
        (json!({ "id": 0, "item": "outra", "remind": true }), "Opção inválida."),
        (json!({ "id": 4, "item": "passe", "remind": true }), "Opção inválida."),
    ] {
        assert_eq!(ui(&mut n, "daily-reminder", Some(valor)), Err(msg.into()));
    }
}

#[test]
fn preferencias_sao_gravadas_e_voltam_na_abertura_seguinte() {
    let p = Pasta::nova();
    let mut n = abrir(&p.0);
    assert_eq!(n.estado()["setupOpen"], true);
    ui(&mut n, "setup-finish", None).unwrap();
    ui(&mut n, "identity", Some(json!({ "id": 1, "name": "  Ana Çã ", "color": "#ABCDEF" }))).unwrap();
    ui(&mut n, "view-mode", Some(json!("colunas"))).unwrap();
    ui(&mut n, "mute", Some(json!({ "id": 2 }))).unwrap();
    ui(&mut n, "zoom", Some(json!({ "id": 0, "step": 1 }))).unwrap();
    ui(&mut n, "order", Some(json!({ "id": 3, "position": 0 }))).unwrap();
    ui(&mut n, "enabled", Some(json!({ "id": 0, "enabled": false }))).unwrap();
    ui(&mut n, "objective-add", Some(json!({ "text": "Votar", "period": "diaria" }))).unwrap();
    n.guardar_janela(Some([10, 20, 1200, 800]), true);
    drop(n);

    let n = abrir(&p.0);
    let e = n.estado();
    assert_eq!((&e["setupOpen"], &e["viewMode"], &e["order"]), (&json!(false), &json!("colunas"), &json!([3, 1, 2, 0])));
    assert_eq!((&e["accounts"][1]["name"], &e["accounts"][1]["color"]), (&json!("Ana Çã"), &json!("#ABCDEF")));
    assert_eq!((&e["accounts"][2]["muted"], &e["accounts"][0]["zoom"], &e["accounts"][0]["enabled"]), (&json!(true), &json!(1.1), &json!(false)));
    assert_eq!(e["objectives"]["diaria"]["items"][0]["text"], "Votar");
    let j = n.janela_salva(&[[0.0, 0.0, 1920.0, 1040.0]]);
    assert_eq!((j.posicao, j.tamanho, j.maximizada), (Some((10.0, 20.0)), Some((1200.0, 800.0)), true));
    // O monitor de antes foi desligado: vale só o tamanho.
    assert_eq!(n.janela_salva(&[[5000.0, 0.0, 1920.0, 1040.0]]).posicao, None);
    assert_eq!(p.nomes(), ["logs", "preferences.json"], "não pode sobrar temporário");
    #[cfg(unix)]
    assert_eq!(std::os::unix::fs::PermissionsExt::mode(&std::fs::metadata(p.arquivo()).unwrap().permissions()) & 0o777, 0o600);
}

#[test]
fn o_botao_do_som_publica_o_estado_na_hora() {
    let p = Pasta::nova();
    let mut n = pronto(&p.0);
    ui(&mut n, "mute", Some(json!({ "id": 2 }))).unwrap();
    let efeitos = n.tomar_efeitos();
    assert!(efeitos.iter().any(|e| matches!(e, Efeito::Som { conta: 2, mudo: true })), "o Rust manda silenciar a conta");
    assert!(efeitos.iter().any(|e| matches!(e, Efeito::Publicar)), "a tela vê o ícone novo na hora, como no app atual");
    assert_eq!(p.salvo()["muted"][2], json!(true));
    ui(&mut n, "mute", Some(json!({ "id": 2 }))).unwrap();
    let efeitos = n.tomar_efeitos();
    assert!(efeitos.iter().any(|e| matches!(e, Efeito::Som { conta: 2, mudo: false })));
    assert!(efeitos.iter().any(|e| matches!(e, Efeito::Publicar)));
    assert_eq!(p.salvo()["muted"][2], json!(false));
    // O zoom, na mesma linha do menu: o número novo também chega na hora.
    ui(&mut n, "zoom", Some(json!({ "id": 0, "step": 1 }))).unwrap();
    let efeitos = n.tomar_efeitos();
    assert!(efeitos.iter().any(|e| matches!(e, Efeito::Zoom { conta: 0, fator } if (*fator - 1.1).abs() < 1e-9)));
    assert!(efeitos.iter().any(|e| matches!(e, Efeito::Publicar)));
}

#[test]
fn a_recusa_do_windows_no_som_devolve_a_escolha_e_explica_no_registro() {
    let p = Pasta::nova();
    let mut n = pronto(&p.0);
    ui(&mut n, "mute", Some(json!({ "id": 2 }))).unwrap();
    let _ = n.tomar_efeitos();
    assert_eq!(n.estado()["accounts"][2]["muted"], json!(true));
    // O WebView2 recusou o silêncio pedido pelo clique: o botão volta ao que a página tinha, e o registro explica.
    n.som_resultado(2, true, Err("recusado".into()));
    let _ = n.tomar_efeitos();
    assert_eq!(n.estado()["accounts"][2]["muted"], json!(false));
    assert_eq!(p.salvo()["muted"][2], json!(false));
    let registro = ui(&mut n, "log-read", None).unwrap();
    assert!(registro.as_str().is_some_and(|t| t.contains("Não foi possível silenciar a conta 03")), "{registro}");
    // A confirmação do Windows consome o pedido do clique: nada fica pendente.
    ui(&mut n, "mute", Some(json!({ "id": 2 }))).unwrap();
    let _ = n.tomar_efeitos();
    n.som_resultado(2, true, Ok(()));
    ui(&mut n, "zoom", Some(json!({ "id": 1, "step": 1 }))).unwrap();
    assert_eq!(n.estado()["accounts"][2]["muted"], json!(true), "a confirmação não desfaz a escolha");
    // O silêncio do abrir da conta não nasce de um clique: recusado, ele não mexe na escolha da pessoa.
    let _ = n.tomar_efeitos();
    n.som_resultado(0, false, Err("recusado ao abrir".into()));
    let _ = n.tomar_efeitos();
    assert_eq!(p.salvo()["muted"][0], json!(false));
    assert_eq!(n.estado()["accounts"][0]["muted"], json!(false));
}

#[test]
fn arquivo_quebrado_e_preservado_e_nada_e_gravado_ate_a_pessoa_decidir() {
    for quebrado in ["{\"names\":[\"Ana\"", "[]", ""] {
        let p = Pasta::nova();
        std::fs::write(p.arquivo(), quebrado).unwrap();
        let mut n = abrir(&p.0);
        assert!(n.preferencias_suspensas());
        let copia = p.nomes().into_iter().find(|x| x.starts_with("preferences.quebrado-")).expect("cópia");
        assert_eq!(std::fs::read_to_string(p.0.join(&copia)).unwrap(), quebrado);
        let antes = n.estado();
        assert!(ui(&mut n, "set-palette", Some(json!("brasa"))).unwrap_err().contains("suspensas"));
        n.guardar_janela(Some([0, 0, 800, 600]), false);
        assert_eq!(n.estado()["appearance"], antes["appearance"], "a mudança recusada não fica na tela");
        assert_eq!(std::fs::read_to_string(p.arquivo()).unwrap(), quebrado);

        n.recriar_preferencias().unwrap();
        assert!(!n.preferencias_suspensas());
        assert_eq!(p.salvo()["names"][0], "Conta 1");
        assert!(p.nomes().iter().filter(|x| x.contains("quebrado")).count() == 2, "{:?}", p.nomes());
        ui(&mut n, "set-palette", Some(json!("brasa"))).unwrap();
        assert!(ui(&mut n, "log-read", None).unwrap().as_str().unwrap().contains("Preferências recriadas"));
    }
}

/// Uma pasta no lugar do arquivo não é "primeira execução" nem pode ser trocada.
#[test]
fn objeto_estranho_no_lugar_das_preferencias_nao_e_mexido() {
    let p = Pasta::nova();
    std::fs::create_dir(p.arquivo()).unwrap();
    let mut n = abrir(&p.0);
    assert!(n.preferencias_suspensas() && n.recriar_preferencias().is_err() && n.preferencias_suspensas());
    assert!(p.arquivo().is_dir());
}

/// Um atalho (link) no lugar do arquivo também não é trocado: o que ele aponta pode ser de outro programa.
#[cfg(unix)]
#[test]
fn atalho_no_lugar_das_preferencias_nao_e_trocado() {
    let p = Pasta::nova();
    std::fs::write(p.0.join("alheio.json"), "quebrado").unwrap();
    std::os::unix::fs::symlink(p.0.join("alheio.json"), p.arquivo()).unwrap();
    let mut n = abrir(&p.0);
    assert!(n.recriar_preferencias().is_err() && n.preferencias_suspensas());
    assert!(p.arquivo().is_symlink());
    assert_eq!(std::fs::read_to_string(p.0.join("alheio.json")).unwrap(), "quebrado");
}

#[test]
fn falha_ao_gravar_desfaz_a_mudanca() {
    let p = Pasta::nova();
    let mut n = pronto(&p.0);
    // O destino vira uma pasta com conteúdo: o temporário é escrito, mas a troca falha.
    std::fs::remove_file(p.arquivo()).unwrap();
    std::fs::create_dir(p.arquivo()).unwrap();
    std::fs::write(p.arquivo().join("x"), "").unwrap();
    let antes = n.estado();
    for (nome, valor) in [("mute", json!({ "id": 0 })), ("view-mode", json!("colunas")), ("enabled", json!({ "id": 1, "enabled": false })), ("account-count", json!(3)),
        ("order", json!({ "id": 0, "position": 2 })), ("light-mode", json!(true)), ("rail-collapse", json!(true)), ("url", json!("https://beta.pokeidle.io/"))] {
        assert!(ui(&mut n, nome, Some(valor)).unwrap_err().starts_with("Não foi possível salvar"), "{nome}");
        assert_eq!(n.estado(), antes, "{nome}");
    }
    assert!(n.tomar_efeitos().is_empty(), "nada acontece na janela se não gravou");
    assert_eq!(p.nomes(), ["logs", "preferences.json"], "o temporário é apagado");
}

#[test]
fn contas_abrem_fecham_e_recarregam_so_a_pedida() {
    let p = Pasta::nova();
    let mut n = abrir(&p.0);
    let abertas: Vec<Efeito> = n.tomar_efeitos().into_iter().filter(|e| matches!(e, Efeito::Abrir(_))).collect();
    assert_eq!(abertas, (0..4).map(Efeito::Abrir).collect::<Vec<_>>());
    ui(&mut n, "enabled", Some(json!({ "id": 2, "enabled": false }))).unwrap();
    let e = n.tomar_efeitos();
    assert!(e.contains(&Efeito::Fechar(2)) && !e.iter().any(|x| matches!(x, Efeito::Abrir(_) | Efeito::Recarregar { .. })), "{e:?}");
    assert_eq!(ui(&mut n, "refresh", Some(json!({ "id": 2 }))), Err("Ative esta conta em Configurações.".into()));
    ui(&mut n, "refresh", Some(json!({ "id": 1, "ignoreCache": true }))).unwrap();
    assert!(n.tomar_efeitos().contains(&Efeito::Recarregar { conta: 1, sem_cache: true }));
    ui(&mut n, "enabled", Some(json!({ "id": 2, "enabled": true }))).unwrap();
    assert!(n.tomar_efeitos().contains(&Efeito::Abrir(2)));
    ui(&mut n, "account-count", Some(json!(3))).unwrap();
    assert!(n.tomar_efeitos().contains(&Efeito::Fechar(3)));
    assert_eq!((n.estado()["order"].clone(), p.salvo()["enabled"].clone()), (json!([0, 1, 2]), json!([true, true, true, false])));
    assert!(ui(&mut n, "enabled", Some(json!({ "id": 3, "enabled": true }))).is_err());
    ui(&mut n, "url", Some(json!("https://beta.pokeidle.io/"))).unwrap();
    assert_eq!(n.tomar_efeitos().iter().filter(|e| matches!(e, Efeito::Abrir(_))).count(), 3);
    for ruim in ["https://google.com/", "http://pokeidle.io/", "javascript:1", "https://pokeidle.io.evil.com/"] {
        assert!(ui(&mut n, "url", Some(json!(ruim))).is_err(), "{ruim}");
    }
}

#[test]
fn valores_ruins_sao_recusados() {
    let p = Pasta::nova();
    let mut n = pronto(&p.0);
    let antes = n.estado();
    for (nome, valores) in [
        ("identity", vec![json!(null), json!({ "id": 4, "name": "a", "color": "#ffffff" }), json!({ "id": 0, "name": " ", "color": "#ffffff" }), json!({ "id": 0, "name": "a", "color": "red" }), json!({ "id": 0, "name": "a".repeat(25), "color": "#ffffff" }), json!({ "id": 0.5, "name": "a", "color": "#ffffff" })]),
        ("zoom", vec![json!({ "id": 0, "step": 2 }), json!({ "id": 0 }), json!({ "id": "0", "step": 1 })]),
        ("order", vec![json!({ "id": 0, "position": 4 }), json!({ "id": -1, "position": 0 }), json!({ "id": 0, "position": 1.5 })]),
        ("account-count", vec![json!(2), json!("3"), json!(null)]), ("light-mode", vec![json!(1), json!(null)]), ("view-mode", vec![json!("x"), json!(1)]),
        ("open-section", vec![json!("x"), json!(null)]), ("set-palette", vec![json!("rosa")]), ("rail-indicators", vec![json!({ "activity": -1 }), json!({ "activity": 1.5 }), json!(3)]),
        ("objective-add", vec![json!({ "text": "", "period": "diaria" }), json!({ "text": "a", "period": "anual" }), json!([])]), ("objective-remove", vec![json!({ "id": "../x" }), json!({ "id": "naoexiste" })]),
        ("command-overlay", vec![json!("true")]), ("account-menu", vec![json!(4), json!("0")]), ("shortcuts-save", vec![json!({}), json!(null)]), ("log-read", vec![json!(1)]),
        ("report-focus", vec![json!(9)]), ("address", vec![json!(1)]), ("light-pin", vec![json!({ "id": 0, "pinned": 1 })]), ("inventado", vec![json!(1)]), ("", vec![json!(1)]),
    ] {
        for v in valores {
            assert!(ui(&mut n, nome, Some(v.clone())).is_err(), "{nome} {v}");
        }
    }
    let mut global = antes["shortcuts"].clone();
    global["enabled"] = true.into();
    assert!(ui(&mut n, "shortcuts-save", Some(global)).unwrap_err().contains("ainda não disponível"));
    assert_eq!(n.estado(), antes);
}

/// Cada tela só faz o que é dela: as auxiliares não alcançam os pedidos da principal.
#[test]
fn telas_auxiliares_nao_fazem_o_que_e_da_principal() {
    let p = Pasta::nova();
    let mut n = pronto(&p.0);
    let dela: &[(Tela, &[&str])] = &[(Tela::Trilho, &["open-section", "close-panels", "report-focus", "rail-collapse", "report-toggle"]), (Tela::Rodape, &["report-toggle"]),
        (Tela::Controles, &["state", "toggle-header"]), (Tela::VoltarAoGrid, &["back-grid"]), (Tela::Cartao(0), &["focus-collapse", "focus-switch", "light-focus"])];
    let valores = [None, Some(json!(true)), Some(json!(0)), Some(json!("settings")), Some(json!({ "id": 0, "enabled": false }))];
    for (tela, pode) in dela {
        for nome in FUNCIONAM.iter().filter(|n| !pode.contains(n)) {
            for v in &valores {
                assert!(n.comando(*tela, nome, v.as_ref()).is_err(), "{tela:?} {nome} {v:?}");
            }
        }
    }
    // O cartão só vale quando está na tela.
    for v in &valores {
        assert!(n.comando(Tela::Cartao(0), "light-focus", v.as_ref()).is_err());
    }
}

fn areas(n: &Nucleo) -> [Option<Area>; 4] {
    n.desenho().contas
}
fn onde(n: &Nucleo, t: Tela) -> Option<Area> {
    n.desenho().telas.into_iter().find(|(x, _)| *x == t).unwrap().1
}
fn area(x: f64, y: f64, largura: f64, altura: f64) -> Option<Area> {
    Some(Area { x, y, largura, altura })
}

#[test]
fn desenho_da_grade_do_foco_do_painel_e_do_modo_leve() {
    let p = Pasta::nova();
    let mut n = pronto(&p.0);
    // 1360x900: trilho de 208, barra de 49, rodapé de 26; sobram 1152x825 para as contas.
    assert_eq!(areas(&n), [area(208.0, 49.0, 576.0, 412.0), area(784.0, 49.0, 576.0, 412.0), area(208.0, 461.0, 576.0, 413.0), area(784.0, 461.0, 576.0, 413.0)]);
    assert_eq!((onde(&n, Tela::Trilho), onde(&n, Tela::Rodape)), (area(0.0, 0.0, 208.0, 900.0), area(208.0, 874.0, 1152.0, 26.0)));
    assert_eq!((onde(&n, Tela::Principal), onde(&n, Tela::Controles)), (area(208.0, 0.0, 1152.0, 49.0), area(1324.0, 7.0, 30.0, 28.0)));
    assert_eq!((onde(&n, Tela::VoltarAoGrid), onde(&n, Tela::Cartao(0))), (None, None));

    // Abrir um painel não muda o tamanho do jogo: a tela principal cresce por cima.
    let antes = areas(&n);
    n.comando(Tela::Trilho, "open-section", Some(&json!("settings"))).unwrap();
    assert_eq!((areas(&n), onde(&n, Tela::Principal)), (antes, area(208.0, 0.0, 1152.0, 874.0)));
    assert_eq!(n.estado()["sectionRequest"], json!({ "section": "settings", "serial": 1 }));
    n.comando(Tela::Trilho, "close-panels", None).unwrap();
    assert_eq!(areas(&n), antes);

    // Foco: a conta ampliada com a coluna das outras ao lado.
    ui(&mut n, "focus", Some(json!({ "id": 1 }))).unwrap();
    let a = areas(&n);
    assert!(a[0].is_none() && a[2].is_none() && a[3].is_none());
    assert_eq!((a[1], onde(&n, Tela::Cartao(1))), (area(208.0, 49.0, 922.0, 825.0), area(1130.0, 49.0, 230.0, 825.0)));
    assert_eq!(n.publicacao(Tela::Cartao(1))["column"]["rows"].as_array().unwrap().len(), 3);
    n.comando(Tela::Cartao(1), "focus-switch", Some(&json!(2))).unwrap();
    assert_eq!(n.estado()["selected"], 2);
    // Sem os controles, a conta ocupa a janela inteira e aparece o botão de voltar.
    n.comando(Tela::Controles, "toggle-header", None).unwrap();
    assert_eq!((areas(&n)[2], onde(&n, Tela::VoltarAoGrid), onde(&n, Tela::Principal)), (area(0.0, 0.0, 1360.0, 900.0), area(0.0, 0.0, 36.0, 36.0), None));
    n.comando(Tela::VoltarAoGrid, "back-grid", None).unwrap();
    n.comando(Tela::Controles, "toggle-header", None).unwrap();
    assert_eq!(areas(&n), antes);

    // Modo leve: só a conta em foco mostra o jogo; as outras viram cartão no mesmo lugar.
    ui(&mut n, "light-mode", Some(json!(true))).unwrap();
    let a = areas(&n);
    assert_eq!((a[2], a[0], onde(&n, Tela::Cartao(0))), (antes[2], None, antes[0]));
    assert_eq!(n.publicacao(Tela::Cartao(0))["cards"][0]["name"], "Conta 1");
    n.comando(Tela::Cartao(0), "light-focus", Some(&json!(0))).unwrap();
    assert_eq!((areas(&n)[0], areas(&n)[2]), (antes[0], None));
    assert!(n.comando(Tela::Cartao(1), "light-focus", Some(&json!(0))).is_err(), "um cartão não fala por outro");
}

#[test]
fn problema_na_pagina_e_site_bloqueado_aparecem() {
    let p = Pasta::nova();
    let mut n = pronto(&p.0);
    n.pagina_abriu(0, 200);
    n.pagina_abriu(1, 503);
    n.pagina_falhou(2, 12);
    n.site_bloqueado(3, "exemplo.com", "site de outro tipo (http)");
    let e = n.estado();
    assert_eq!((&e["accounts"][0]["status"], &e["accounts"][0]["health"]["problem"]), (&json!("Pronta"), &json!(false)));
    assert_eq!((&e["accounts"][1]["health"]["problem"], &e["accounts"][2]["health"]["message"]), (&json!(true), &json!("A página não abriu")));
    assert_eq!(e["accounts"][3]["linkStatus"], "Site bloqueado nesta versão: exemplo.com");
    assert_eq!(e["accounts"][1]["health"]["nextRetry"], Value::Null, "nenhuma recarga automática é marcada");
    assert_eq!(n.publicacao(Tela::Trilho)["accounts"][1]["pulse"], "problem");
    let log = ui(&mut n, "log-read", None).unwrap();
    for t in ["Conta 02: Servidor respondeu HTTP 503", "Conta 03: A página não abriu (código 12)", "Conta 04: site bloqueado (site de outro tipo (http))"] {
        assert!(log.as_str().unwrap().contains(t), "{t}\n{log}");
    }
    assert!(!n.tomar_efeitos().iter().any(|e| matches!(e, Efeito::Recarregar { .. } | Efeito::Abrir(_))));
    ui(&mut n, "log-clear", None).unwrap();
    assert_eq!(ui(&mut n, "log-read", None).unwrap(), "");
}

/// Relógio que o teste adianta.
struct Andando(Arc<AtomicU64>);
impl Mundo for Andando {
    fn agora(&self) -> f64 {
        AGORA + self.0.load(Ordering::SeqCst) as f64
    }
    fn mono(&self) -> f64 {
        self.agora()
    }
    fn fuso(&self) -> i32 {
        -180
    }
    fn sorteio(&mut self, n: usize) -> String {
        "0".repeat(n * 2)
    }
}
fn com_relogio(p: &Path) -> (Nucleo, Arc<AtomicU64>) {
    let passou = Arc::new(AtomicU64::new(0));
    let mut n = Nucleo::abrir(p, "0.1.0", Box::new(Andando(passou.clone())));
    for i in 0..4 {
        n.conta_pronta(i);
        n.pagina_abriu(i, 200);
    }
    n.tomar_efeitos();
    (n, passou)
}
const APP: &str = "Nome do programa";

/// Os sites que a pré-revisão viu travar sem explicação: continuam bloqueados e aparecem no título e na mensagem.
#[test]
fn site_bloqueado_aparece_no_titulo_e_na_mensagem_so_com_o_nome() {
    use ponte::navegacao::{nome_do_site, permite, Politica};
    let p = Pasta::nova();
    let (mut n, _) = com_relogio(&p.0);
    assert_eq!((n.titulo(APP), n.tomar_mensagem()), (APP.to_string(), None));
    for u in ["https://id.kick.com/oauth/authorize?code=SEGREDO", "https://accounts.youtube.com/accounts/SetSID?ssdc=SEGREDO", "https://accounts.google.com.br/x?a=SEGREDO",
        "https://myaccount.google.com/?SEGREDO", "https://ptb.discord.com/SEGREDO"] {
        assert!(!permite(Politica::Conta, u), "{u}");
        let site = nome_do_site(u);
        n.site_bloqueado(1, &site, "tipo");
        let (titulo, mensagem) = (n.titulo(APP), n.tomar_mensagem().expect("mensagem"));
        assert_eq!(titulo, format!("SITE BLOQUEADO na Conta 2: {site} | {APP}"));
        assert!(mensagem.contains(&format!("\n\nConta 2: {site}\n\n")) && !mensagem.contains("SEGREDO"), "{mensagem}");
        // O mesmo site em outra conta volta ao título, sem repetir a mensagem.
        n.site_bloqueado(3, &site, "tipo");
        assert_eq!((n.titulo(APP), n.tomar_mensagem()), (format!("SITE BLOQUEADO na Conta 4: {site} | {APP}"), None));
    }
}

#[test]
fn aviso_de_site_some_com_o_tempo_ou_quando_outra_pagina_abre() {
    let p = Pasta::nova();
    let (mut n, passou) = com_relogio(&p.0);
    let dica = |n: &Nucleo, i: usize| n.estado()["accounts"][i]["linkStatus"].clone();
    n.site_bloqueado(0, "a.com", "tipo");
    n.site_bloqueado(1, "b.com", "tipo");
    n.pagina_comecou(0);
    n.pagina_abriu(0, 503);
    assert_eq!(dica(&n, 0), "Site bloqueado nesta versão: a.com", "página com erro não apaga o aviso");
    n.pagina_abriu(0, 200);
    assert_eq!((dica(&n, 0), dica(&n, 1)), (json!(""), json!("Site bloqueado nesta versão: b.com")));
    n.tomar_efeitos();
    passou.store(119_999, Ordering::SeqCst);
    n.vencer_avisos();
    assert!(n.titulo(APP).starts_with("SITE BLOQUEADO na Conta 2: b.com") && dica(&n, 1) != "" && n.tomar_efeitos().is_empty());
    passou.store(120_000, Ordering::SeqCst);
    n.vencer_avisos();
    assert_eq!((n.titulo(APP), dica(&n, 1), n.tomar_efeitos()), (APP.to_string(), json!(""), vec![Efeito::Publicar]));
    n.vencer_avisos();
    assert!(n.tomar_efeitos().is_empty(), "não publica à toa");
    assert!(n.tomar_mensagem().unwrap().contains("Conta 2: b.com"), "a mensagem que faltava mostrar não vence");
}

/// Um login que redireciona para um site bloqueado não fica "Carregando…" para sempre.
#[test]
fn pagina_barrada_no_caminho_nao_fica_carregando() {
    let p = Pasta::nova();
    let (mut n, _) = com_relogio(&p.0);
    let situacao = |n: &Nucleo| n.estado()["accounts"][0]["status"].as_str().unwrap().to_string();
    n.site_bloqueado(0, "a.com", "tipo");
    assert_eq!(situacao(&n), "Pronta");
    n.pagina_comecou(0);
    n.site_bloqueado(0, "a.com", "tipo");
    assert!(situacao(&n).starts_with("A página parou num site bloqueado"));
    n.pagina_abriu(0, 200);
    assert_eq!(situacao(&n), "Pronta");
}

#[test]
fn pagina_que_pede_sites_sem_parar_nao_abre_mensagens_sem_parar() {
    let p = Pasta::nova();
    let (mut n, _) = com_relogio(&p.0);
    for s in 0..60 {
        n.site_bloqueado(0, &format!("s{s}.com"), "tipo");
    }
    let m = n.tomar_mensagem().unwrap();
    assert!(m.contains("Conta 1: s9.com\ne mais 41\n") && !m.contains("s10.com"), "{m}");
    for s in 60..200 {
        n.site_bloqueado(0, &format!("s{s}.com"), "tipo");
        assert_eq!(n.tomar_mensagem(), None);
    }
    assert!(n.titulo(APP).contains("s199.com"), "o título continua mostrando o último");
}

#[test]
fn conta_sem_protecao_aparece_ate_a_pessoa_desligar() {
    let p = Pasta::nova();
    let (mut n, passou) = com_relogio(&p.0);
    n.conta_sem_protecao(1, "código 0x1");
    n.conta_sem_protecao(2, "código 0x1");
    let m = n.tomar_mensagem().unwrap();
    assert!(m.starts_with("Conta 2: o jogo não foi aberto\nConta 3: o jogo não foi aberto\n") && !m.contains("0x1"), "{m}");
    passou.store(9_000_000, Ordering::SeqCst);
    n.vencer_avisos();
    assert_eq!(n.titulo(APP), format!("JOGO NÃO ABERTO por falta de proteção: Conta 2, 3 | {APP}"));
    n.site_bloqueado(0, "a.com", "tipo");
    assert_eq!(n.titulo(APP), format!("SITE BLOQUEADO na Conta 1: a.com | JOGO NÃO ABERTO por falta de proteção: Conta 2, 3 | {APP}"));
    n.tomar_mensagem();

    ui(&mut n, "enabled", Some(json!({ "id": 1, "enabled": false }))).unwrap();
    assert_eq!(n.estado()["accounts"][1]["status"], "Desativada");
    assert!(n.titulo(APP).ends_with(&format!("Conta 3 | {APP}")));
    // Desligada, a falha fica só no registro. Ao ligar, o pedido de abrir falha de novo e a mensagem volta.
    n.conta_sem_protecao(1, "código 0x1");
    assert_eq!((n.tomar_mensagem(), n.estado()["accounts"][1]["status"].clone()), (None, json!("Desativada")));
    ui(&mut n, "enabled", Some(json!({ "id": 1, "enabled": true }))).unwrap();
    n.conta_sem_protecao(1, "código 0x1");
    assert!(n.tomar_mensagem().unwrap().starts_with("Conta 2: o jogo não foi aberto\n\n"));
}

/// No Tauri a permissão casa pela webview OU pela janela, e as contas moram na mesma janela das telas.
#[test]
fn permissao_do_tauri_cita_so_as_telas() {
    let c: Value = serde_json::from_str(include_str!("../../../app/capabilities/telas.json")).unwrap();
    let chaves: Vec<&String> = c.as_object().unwrap().keys().collect();
    assert_eq!(chaves, ["description", "identifier", "local", "permissions", "webviews"], "sem 'windows' e sem 'remote'");
    assert_eq!((&c["webviews"], &c["permissions"], &c["local"]), (&json!(["tela-*"]), &json!(["allow-comando"]), &json!(true)));
    for tela in Tela::todas() {
        assert!(include_str!("../../../app/build.rs").contains(&format!("\"{}\"", tela.arquivo())), "build.rs não embute {}", tela.arquivo());
    }
    let t: Value = serde_json::from_str(include_str!("../../../app/tauri.conf.json")).unwrap();
    assert_eq!((&t["app"]["security"]["capabilities"], &t["app"]["withGlobalTauri"]), (&json!(["telas"]), &json!(false)));
}

/// Abrir conta nunca leva consulta nem fragmento do endereço do jogo, nem o que estava salvo antes.
#[test]
fn url_do_jogo_abre_e_guarda_sem_consulta_nem_fragmento() {
    let p = Pasta::nova();
    let mut n = pronto(&p.0);
    ui(&mut n, "url", Some(json!("https://beta.pokeidle.io/x?a=1&hunt=2#frag"))).unwrap();
    assert_eq!(n.estado()["url"], json!("https://beta.pokeidle.io/x"));
    assert_eq!(p.salvo()["url"], json!("https://beta.pokeidle.io/x"));
    for (salvo, limpo) in [
        ("https://pokeidle.io/?hunt=1", "https://pokeidle.io/"),
        ("https://pokeidle.io/#hunt=1", "https://pokeidle.io/"),
        ("https://pokeidle.io?a=1#b", "https://pokeidle.io"),
    ] {
        ui(&mut n, "url", Some(json!(salvo))).unwrap();
        assert_eq!(n.estado()["url"], json!(limpo), "{salvo}");
        assert_eq!(p.salvo()["url"], json!(limpo), "{salvo}");
    }
    // Um arquivo antigo com consulta também abre limpo: o começo da conta é o mesmo cálculo do app.
    let velho = json!({ "url": "https://beta.pokeidle.io/x?hunt=1#frag", "setupDone": true });
    let p2 = Pasta::nova();
    std::fs::write(p2.arquivo(), velho.to_string()).unwrap();
    let mut n2 = abrir(&p2.0);
    let efeitos = n2.tomar_efeitos();
    assert!(efeitos.iter().any(|e| matches!(e, Efeito::Abrir(_))), "{efeitos:?}");
    assert_eq!(ponte::navegacao::inicio(n2.config()), "https://beta.pokeidle.io/x");
}
