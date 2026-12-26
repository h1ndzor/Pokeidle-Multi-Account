//! Etapa 4: perfis, agenda, novidades e relatório de problema, um pedido por grupo, com disco de verdade.
use ponte::nucleo::{Efeito, Mundo, Nucleo};
use ponte::telas::Tela;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};

static PASTAS: AtomicU32 = AtomicU32::new(0);

struct Fixo(u32);
impl Mundo for Fixo {
    fn agora(&self) -> f64 {
        1_766_600_000_000.0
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
        let p = std::env::temp_dir().join(format!("ponte-estapa4-{}-{}", std::process::id(), PASTAS.fetch_add(1, Ordering::SeqCst)));
        std::fs::create_dir_all(&p).unwrap();
        Pasta(p)
    }
    fn arquivo(&self) -> PathBuf {
        self.0.join("preferences.json")
    }
    fn salvo(&self) -> Value {
        serde_json::from_str(&std::fs::read_to_string(self.arquivo()).unwrap()).unwrap()
    }
}
impl Drop for Pasta {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn abrir_com_notas(p: &Path, notas: Option<PathBuf>) -> Nucleo {
    let mut n = Nucleo::abrir_com_notas(p, "0.1.0", notas, Box::new(Fixo(0)));
    n.janela_medida(1360.0, 900.0);
    n.tomar_efeitos();
    n
}

fn abrir(p: &Path) -> Nucleo {
    abrir_com_notas(p, None)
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

// ---- perfis ----

#[test]
fn perfil_aplica_guarda_e_desfaz_devolve_o_que_estava() {
    let p = Pasta::nova();
    let mut n = pronto(&p.0);
    assert_eq!(n.estado()["canUndoProfile"], json!(false));
    ui(&mut n, "profile-apply", Some(json!("Noite"))).unwrap();
    let s = p.salvo();
    for campo in ["/lightMode", "/economy", "/keepAwake"] {
        assert_eq!(s.pointer(campo), Some(&json!(true)), "{campo}");
    }
    assert_eq!(s["memory"]["enabled"], json!(true));
    assert_eq!(s["performanceProfile"], json!("Noite"));
    assert_eq!(n.estado()["canUndoProfile"], json!(true));
    // `layout()` do original: o modo leve se reorganiza com os valores novos.
    assert!(n.tomar_efeitos().iter().any(|e| matches!(e, Efeito::Organizar)));
    ui(&mut n, "profile-undo", None).unwrap();
    let s = p.salvo();
    assert_eq!(s["lightMode"], json!(false));
    assert_eq!(s["economy"], json!(false));
    assert_eq!(s["memory"]["enabled"], json!(true), "Equilibrado deixa a recarga por memória ligada");
    assert_eq!(s["performanceProfile"], json!("Equilibrado"));
    assert_eq!(n.estado()["canUndoProfile"], json!(false));
    assert_eq!(ui(&mut n, "profile-undo", None), Err("Nenhum perfil para desfazer".into()));
    assert_eq!(ui(&mut n, "profile-apply", Some(json!("Xique"))), Err("Perfil inválido".into()));
}

/// Dois perfis seguidos: desfazer volta para o que estava antes do ÚLTIMO.
#[test]
fn perfil_segundo_desfaz_para_o_penultimo() {
    let p = Pasta::nova();
    let mut n = pronto(&p.0);
    ui(&mut n, "profile-apply", Some(json!("Noite"))).unwrap();
    ui(&mut n, "profile-apply", Some(json!("Jogando"))).unwrap();
    ui(&mut n, "profile-undo", None).unwrap();
    let s = p.salvo();
    assert_eq!(s["performanceProfile"], json!("Noite"));
    assert_eq!(s["lightMode"], json!(true));
    assert_eq!(s["keepAwake"], json!(true));
}

/// O que o perfil diz de ativo só quando as opções agem de verdade (economia e recarga ainda não agem).
#[test]
fn perfil_no_estado_e_honesto_com_o_que_ainda_nao_age() {
    let p = Pasta::nova();
    let mut n = pronto(&p.0);
    ui(&mut n, "profile-apply", Some(json!("Máximo"))).unwrap();
    assert_eq!(n.estado()["profile"], json!("Máximo"));
    ui(&mut n, "profile-apply", Some(json!("Noite"))).unwrap();
    // Noite precisaria de impedir suspensão, economia e recarga por memória: nada disso age nesta versão.
    assert_eq!(n.estado()["profile"], Value::Null);
    assert_eq!(ui(&mut n, "profile-apply", Some(json!("Jogando"))).unwrap()["profile"], json!("Jogando"));
}

// ---- agenda ----

#[test]
fn agenda_salva_e_nada_dispara_na_conta() {
    let p = Pasta::nova();
    let mut n = pronto(&p.0);
    let pref = json!({ "enabled": true, "ranges": [{ "days": [1, 3], "start": "08:00", "end": "09:30" }] });
    ui(&mut n, "schedule-save", Some(json!({ "id": 2, "pref": pref.clone() }))).unwrap();
    assert_eq!(p.salvo()["schedules"][2], pref);
    let efeitos = n.tomar_efeitos();
    assert!(efeitos.iter().all(|e| matches!(e, Efeito::Publicar | Efeito::Organizar)), "{efeitos:?}");
    assert!(n.conta_aberta(0) && n.conta_aberta(2), "a conta não liga nem desliga sozinha");
    // A agenda ainda não acorda nem dorme contas (etapa da bandeja): a tela vê tudo desligado.
    assert_eq!(n.estado()["schedules"][2]["enabled"], json!(false));
    ui(&mut n, "account-count", Some(json!(3))).unwrap();
    n.tomar_efeitos();
    assert_eq!(ui(&mut n, "schedule-save", Some(json!({ "id": 3, "pref": pref }))), Err("Agenda inválida.".into()));
    assert_eq!(
        ui(&mut n, "schedule-save", Some(json!({ "id": 0, "pref": { "enabled": true, "ranges": [] } }))),
        Err("Agenda inválida.".into())
    );
}

// ---- novidades da versão ----

#[test]
fn novidades_aparecem_uma_vez_e_dispensar_grava_a_versao() {
    let p = Pasta::nova();
    let notas = p.0.join("ATUALIZACOES.md");
    std::fs::write(&notas, "## 0.1.0 — teste\n\n- Primeira novidade\n- Segunda novidade\n\nTexto solto.\n").unwrap();
    std::fs::write(p.arquivo(), json!({ "setupDone": true, "seenVersion": "0.0.9" }).to_string()).unwrap();
    let mut n = abrir_com_notas(&p.0, Some(notas));
    let e = n.estado();
    assert_eq!(e["releaseNotes"]["version"], json!("0.1.0"));
    let linhas = e["releaseNotes"]["lines"].as_array().unwrap();
    assert_eq!(linhas.len(), 3);
    assert_eq!((&linhas[0]["bullet"], &linhas[0]["text"]), (&json!(true), &json!("Primeira novidade")));
    assert_eq!(linhas[2]["bullet"], json!(false));
    // A abertura não grava nada por conta própria.
    assert_eq!(p.salvo()["seenVersion"], json!("0.0.9"));
    ui(&mut n, "release-notes-dismiss", None).unwrap();
    assert_eq!(n.estado()["releaseNotes"], Value::Null);
    assert_eq!(p.salvo()["seenVersion"], json!("0.1.0"));
    ui(&mut n, "release-notes-dismiss", None).unwrap();
    assert_eq!(n.estado()["releaseNotes"], Value::Null);
}

/// Primeira execução não mostra novidade antiga; a versão vista sai no disco na próxima gravação.
#[test]
fn primeira_execucao_grava_a_versao_vista_na_proxima_gravacao() {
    let p = Pasta::nova();
    let notas = p.0.join("ATUALIZACOES.md");
    std::fs::write(&notas, "## 0.1.0 — teste\n\n- Novidade\n").unwrap();
    let mut n = abrir_com_notas(&p.0, Some(notas));
    assert_eq!(n.estado()["releaseNotes"], Value::Null);
    assert!(!p.arquivo().exists(), "abertura não grava");
    ui(&mut n, "mute", Some(json!({ "id": 0 }))).unwrap();
    assert_eq!(p.salvo()["seenVersion"], json!("0.1.0"));
}

#[test]
fn sem_arquivo_de_novidades_nada_aparece_e_dispensar_nao_muda_nada() {
    let p = Pasta::nova();
    let mut n = abrir(&p.0);
    assert_eq!(n.estado()["releaseNotes"], Value::Null);
    ui(&mut n, "release-notes-dismiss", None).unwrap();
    assert_eq!(n.estado()["releaseNotes"], Value::Null);
}

// ---- relatório de problema ----

#[test]
fn relatorio_de_problema_copia_sem_dado_pessoal_nem_acesso() {
    let p = Pasta::nova();
    let mut n = pronto(&p.0);
    ui(&mut n, "identity", Some(json!({ "id": 0, "name": "YuriSilva", "color": "#ABCDEF" }))).unwrap();
    n.tomar_efeitos();
    n.ram_total(Some(17_000_000_000.0));
    n.anotar(
        "erro",
        "teste",
        "Falha ao enviar em C:\\Users\\YuriSilva\\temp com token: SEGREDO123 e consulta https://pokeidle.io/x?user=YuriSilva; o jogador YuriSilva ganhou shiny",
    );
    n.tomar_efeitos();
    assert_eq!(ui(&mut n, "problem-report-copy", None).unwrap(), json!(true));
    let copiados: Vec<String> = n
        .tomar_efeitos()
        .into_iter()
        .filter_map(|e| if let Efeito::CopiarTexto(t) = e { Some(t) } else { None })
        .collect();
    assert_eq!(copiados.len(), 1, "o texto nunca volta para a tela");
    let t = &copiados[0];
    assert!(t.contains("Relatório de problema do PokeIdle Multi"), "{t}");
    assert!(t.contains("Contas configuradas: 4 (4 ligadas)"), "{t}");
    assert!(t.contains("Estado das contas"), "{t}");
    assert!(t.contains("Conta 1: "), "{t}");
    assert!(t.contains("RAM total: 15,8 GB"), "{t}");
    assert!(t.contains("Últimos eventos do Registro de erros (2)"), "{t}");
    assert!(t.contains("Fim do relatório."), "{t}");
    // Privacidade: sem nome de usuário do Windows, sem token, sem endereço com consulta.
    assert!(!t.contains("YuriSilva"), "{t}");
    assert!(!t.contains("SEGREDO"), "{t}");
    assert!(!t.contains("user="), "{t}");
    assert!(t.contains("%USERPROFILE%"), "{t}");
    assert!(t.contains("<conta>"), "{t}");
}

/// Conta fora do modo não aparece; sem leitura do jogo, a idade fica explícita.
#[test]
fn relatorio_mostra_s_o_modo_e_diz_quando_nao_ha_leitura() {
    let p = Pasta::nova();
    let mut n = pronto(&p.0);
    ui(&mut n, "account-count", Some(json!(3))).unwrap();
    n.tomar_efeitos();
    ui(&mut n, "problem-report-copy", None).unwrap();
    let texto = n
        .tomar_efeitos()
        .into_iter()
        .find_map(|e| if let Efeito::CopiarTexto(t) = e { Some(t) } else { None })
        .unwrap();
    assert!(texto.contains("Contas configuradas: 3 (3 ligadas)"), "{texto}");
    assert!(!texto.contains("Conta 4:"), "{texto}");
    assert!(texto.contains("nenhuma leitura até agora"), "{texto}");
}