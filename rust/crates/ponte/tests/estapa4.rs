//! Etapa 4: perfis, agenda, novidades e relatório de problema, um pedido por grupo, com disco de verdade.
use ponte::nucleo::{Efeito, Mundo, Nucleo, NOVIDADES};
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

fn abrir_com_novidades(p: &Path, versao: &str, novidades: &str) -> Nucleo {
    let mut n = Nucleo::abrir_com_novidades(p, versao, novidades, Box::new(Fixo(0)));
    n.janela_medida(1360.0, 900.0);
    n.tomar_efeitos();
    n
}

fn abrir(p: &Path) -> Nucleo {
    abrir_com_novidades(p, "0.1.0", "")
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
    // A recarga por memória não existe em Rust: nem o perfil liga.
    assert_eq!(s["memory"]["enabled"], json!(false));
    // Na tela o nome é Noite; no arquivo não, porque o app atual recalcula o nome com a memória na conta
    // (`profiles.active` no salvar do main.js) e aqui ela está sempre desligada.
    assert_eq!(s["performanceProfile"], json!(null));
    assert_eq!(n.estado()["profile"], json!("Noite"));
    assert_eq!(n.estado()["canUndoProfile"], json!(true));
    let efeitos = n.tomar_efeitos();
    // `layout()` do original: o modo leve se reorganiza com os valores novos; impedir a suspensão liga na hora.
    assert!(efeitos.iter().any(|e| matches!(e, Efeito::Organizar)), "{efeitos:?}");
    assert!(efeitos.iter().any(|e| matches!(e, Efeito::ManterAcordado(true))), "{efeitos:?}");
    ui(&mut n, "profile-undo", None).unwrap();
    let s = p.salvo();
    assert_eq!(s["lightMode"], json!(false));
    assert_eq!(s["economy"], json!(false));
    assert_eq!(s["memory"]["enabled"], json!(false), "o desfazer não traz recarga por memória");
    // O retrato devolve o nome de antes na sessão (o padrão de fábrica é Equilibrado, pelos valores que agem); o
    // arquivo segue sem nome, pelo mesmo motivo de cima.
    assert_eq!(n.estado()["profile"], json!("Equilibrado"));
    assert_eq!(s["performanceProfile"], json!(null));
    assert!(n.tomar_efeitos().iter().any(|e| matches!(e, Efeito::ManterAcordado(false))));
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
    // Na sessão o nome volta para Noite; no arquivo o nome não fica (a memória entra na conta dele lá).
    assert_eq!(n.estado()["profile"], json!("Noite"));
    let s = p.salvo();
    assert_eq!(s["lightMode"], json!(true));
    assert_eq!(s["keepAwake"], json!(true));
}

/// O estado diz o perfil quando as opções que agem de verdade batem com o preset; a memória não entra na conta.
#[test]
fn perfil_no_estado_mostra_o_que_age_de_verdade() {
    let p = Pasta::nova();
    let mut n = pronto(&p.0);
    ui(&mut n, "profile-apply", Some(json!("Máximo"))).unwrap();
    assert_eq!(n.estado()["profile"], json!("Máximo"));
    n.tomar_efeitos();
    ui(&mut n, "profile-apply", Some(json!("Noite"))).unwrap();
    assert_eq!(n.estado()["profile"], json!("Noite"));
    n.tomar_efeitos();
    // Um valor fora do preset (a caixa desmarcada na mão) e o perfil sai do estado.
    ui(&mut n, "keep-awake", Some(json!(false))).unwrap();
    assert_eq!(n.estado()["profile"], Value::Null);
    n.tomar_efeitos();
    // As prévias da tela nunca prometem a recarga por memória.
    let previa = serde_json::to_string(&n.estado()["performanceProfiles"]).unwrap();
    assert!(!previa.contains("Recarga por memória"), "{previa}");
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
    // A agenda antiga não aparece mais na tela; o valor continua guardado no arquivo sem agir.
    assert!(n.estado().get("schedules").is_none());
    assert_eq!(p.salvo()["schedules"][2], pref);
    assert!(abrir(&p.0).estado().get("schedules").is_none());
    ui(&mut n, "account-count", Some(json!(3))).unwrap();
    n.tomar_efeitos();
    assert_eq!(ui(&mut n, "schedule-save", Some(json!({ "id": 3, "pref": pref }))), Err("Agenda inválida.".into()));
    assert_eq!(
        ui(&mut n, "schedule-save", Some(json!({ "id": 0, "pref": { "enabled": true, "ranges": [] } }))),
        Err("Agenda inválida.".into())
    );
}

// ---- novidades da versão ----

const TEXTO: &str = "## 0.1.0 — teste\n\n- Primeira novidade\n- Segunda novidade\n\nTexto solto.\n";

#[test]
fn novidades_aparecem_uma_vez_e_dispensar_grava_a_versao() {
    let p = Pasta::nova();
    std::fs::write(p.arquivo(), json!({ "setupDone": true, "seenVersion": "0.0.9" }).to_string()).unwrap();
    let mut n = abrir_com_novidades(&p.0, "0.1.0", TEXTO);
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
    assert_eq!(abrir_com_novidades(&p.0, "0.1.0", TEXTO).estado()["releaseNotes"], Value::Null);
}

/// Outra gravação qualquer não conta como "vista": só dispensar conta. Vale também na primeira abertura.
#[test]
fn versao_nao_e_marcada_vista_sem_dispensar() {
    let p = Pasta::nova();
    let mut n = abrir_com_novidades(&p.0, "0.1.0", TEXTO);
    assert!(!p.arquivo().exists(), "abertura não grava");
    ui(&mut n, "mute", Some(json!({ "id": 0 }))).unwrap();
    assert_eq!(p.salvo()["seenVersion"], json!(""));
    assert_eq!(abrir_com_novidades(&p.0, "0.1.0", TEXTO).estado()["releaseNotes"]["version"], json!("0.1.0"));
}

#[test]
fn versao_sem_texto_nao_mostra_nada_e_nao_e_marcada() {
    let p = Pasta::nova();
    for versao in ["0.1.0", "0.2.0"] {
        let mut n = abrir_com_novidades(&p.0, versao, if versao == "0.1.0" { "" } else { TEXTO });
        assert_eq!(n.estado()["releaseNotes"], Value::Null);
        ui(&mut n, "release-notes-dismiss", None).unwrap();
        ui(&mut n, "mute", Some(json!({ "id": 0 }))).unwrap();
        assert_eq!(p.salvo()["seenVersion"], json!(""), "{versao}");
    }
}

/// Se o disco falhar ao dispensar, a tela recebe o erro e as novidades continuam lá.
#[test]
fn novidades_continuam_se_nao_der_para_gravar() {
    let p = Pasta::nova();
    std::fs::write(p.arquivo(), "{ quebrado").unwrap(); // Preferências ilegíveis suspendem as gravações.
    let mut n = abrir_com_novidades(&p.0, "0.1.0", TEXTO);
    assert!(ui(&mut n, "release-notes-dismiss", None).is_err());
    assert_eq!(n.estado()["releaseNotes"]["version"], json!("0.1.0"));
    assert_eq!(n.config()["seenVersion"], json!(""));
}

/// O texto que vai dentro do programa tem a seção da versão que o programa diz ter.
#[test]
fn novidades_embutidas_tem_a_versao_do_programa() {
    let p = Pasta::nova();
    let do_app = include_str!("../../../app/Cargo.toml").lines().find_map(|l| l.strip_prefix("version = \"")?.strip_suffix('"')).unwrap();
    let e = abrir_com_novidades(&p.0, do_app, NOVIDADES).estado();
    assert_eq!(e["releaseNotes"]["version"], json!(do_app));
    assert_eq!(e["appVersion"], json!(do_app));
}

// ---- relatório de problema ----

/// Pede a cópia pela tela: o número do pedido que ficou esperando e o texto que iria para a área de transferência.
fn pedir_relatorio(n: &mut Nucleo) -> (u64, String) {
    n.tomar_efeitos();
    let resposta = ui(n, "problem-report-copy", None).unwrap();
    assert_eq!(resposta, Value::Null, "o texto nunca volta para a tela");
    let esperado = n.tomar_espera().expect("a tela espera o resultado da cópia");
    let mut efeitos = n.tomar_efeitos();
    let Some(Efeito::CopiarTexto { espera, texto, .. }) = efeitos.pop() else { panic!("{efeitos:?}") };
    assert!(efeitos.is_empty() && espera == esperado, "{efeitos:?}");
    (espera, texto)
}

fn relatorio(n: &mut Nucleo) -> String {
    pedir_relatorio(n).1
}

/// A tela só recebe "deu certo" depois de o Windows aceitar; se ele recusar, recebe o erro.
#[test]
fn tela_so_confirma_o_que_foi_copiado() {
    let p = Pasta::nova();
    let mut n = pronto(&p.0);
    let respostas = |n: &mut Nucleo| n.tomar_efeitos().into_iter().filter_map(|e| if let Efeito::Responder { espera, resposta } = e { Some((espera, resposta)) } else { None }).collect::<Vec<_>>();
    let (certo, _) = pedir_relatorio(&mut n);
    let (errado, _) = pedir_relatorio(&mut n);
    assert!(respostas(&mut n).is_empty());
    n.texto_copiado(errado, Err("ocupada".into()));
    let r = respostas(&mut n);
    assert_eq!(r, [(errado, Err("Não foi possível copiar o relatório para a área de transferência. Tente de novo.".into()))]);
    n.texto_copiado(certo, Ok(()));
    let r = respostas(&mut n);
    assert!(r.len() == 1 && r[0].0 == certo && r[0].1.is_ok(), "{r:?}");
    assert!(relatorio(&mut n).contains("[aviso] janela: o relatório de problema não foi copiado"));
}

/// "İ" vira dois caracteres em minúsculas: com uma conta nomeada, isso parava o programa.
#[test]
fn relatorio_aguenta_letra_que_muda_de_tamanho() {
    for (nome, texto) in [("YuriSilva", "İ teste"), ("İstanbul", "İ teste İstanbul"), ("ß", "İİİ")] {
        let p = Pasta::nova();
        let mut n = pronto(&p.0);
        ui(&mut n, "identity", Some(json!({ "id": 0, "name": nome, "color": "#ABCDEF" }))).unwrap();
        n.anotar("erro", "teste", texto);
        let t = relatorio(&mut n);
        assert!(!t.contains('İ') && t.contains("[erro] outra parte: detalhe omitido"), "{t}");
    }
}

/// O que a revisão de 26/12 fez passar, mais variações. Tudo fictício. Cada linha: o evento e o que não pode sair.
const HOSTIS: [(&str, &[&str]); 16] = [
    ("Falha em C:\\Users\\Ana Lima\\Documents\\reservado.txt de Ana Lima", &["Ana", "Lima", "reservado", "Documents"]),
    ("Falha em D:\\Dados\\Ana Lima\\obra.txt", &["Ana", "Lima", "Dados", "obra"]),
    ("Falha em \\\\srv-demo\\partilha\\nome.txt", &["srv-demo", "partilha", "nome.txt"]),
    ("login=ContaTeste user=Demo 192.0.2.12 fulano@exemplo.invalid", &["ContaTeste", "Demo", "192.0.2", "fulano", "exemplo.invalid"]),
    ("Abriu https://example.invalid e wss://example.invalid/x?user=abc123", &["example", "http", "wss", "abc123"]),
    ("Falha em C:/Users/WinNome/privado de WinNome, usuario=abc123", &["WinNome", "privado", "abc123"]),
    ("Falha em D:\\Perfis\\WinNome\\arquivo.txt", &["Perfis", "WinNome", "arquivo"]),
    ("Authorization: Bearer SEGREDO789", &["SEGREDO", "Bearer"]),
    ("Falhou com token SEGREDO123 no meio", &["SEGREDO", "token"]),
    ("Falhou com token=\"SEGREDO456 sem fechar", &["SEGREDO", "token"]),
    ("O jogador YuriSilva ganhou shiny; NickFalso viu", &["YuriSilva", "NickFalso", "shiny"]),
    ("İ teste", &["İ", "teste"]),
    ("İİİ YuriSilva ẞß ŉ ﬁ 👩‍👩‍👧 e\u{301} \u{202e}oirártnoc", &["İ", "YuriSilva", "ẞ", "👩", "oir"]),
    // Um evento que o app conhece não abre caminho para o resto da linha.
    ("Conta 01: site bloqueado (ana-lima.example.invalid)", &["ana-lima", "example"]),
    ("Conta 02: site bloqueado (x) em C:\\Users\\Ana Lima\\y", &["Ana", "Lima", "Users"]),
    ("Conta 77 é o telefone 5511999990000", &["77", "5511"]),
];

/// Lista de permissão: do registro só saem hora, nível, origem, número da conta e frases fixas do programa.
#[test]
fn relatorio_nao_leva_nenhum_texto_livre_do_registro() {
    for (texto, proibidos) in HOSTIS {
        for origem in ["teste", "sites", "app", "AnaLima"] {
            let p = Pasta::nova();
            let mut n = pronto(&p.0);
            ui(&mut n, "identity", Some(json!({ "id": 0, "name": "YuriSilva", "color": "#ABCDEF" }))).unwrap();
            n.anotar("erro", origem, texto);
            let t = relatorio(&mut n);
            for x in proibidos.iter().chain(&["AnaLima", "Yuri"]) {
                assert!(!t.contains(x), "{x:?} de {texto:?} ({origem}) saiu em:\n{t}");
            }
            assert!(t.contains("[erro]"), "o evento continua contado:\n{t}");
        }
    }
}

/// O arquivo do registro pode ter linhas que este programa não escreveu: elas também não saem.
#[test]
fn relatorio_nao_confia_no_arquivo_do_registro() {
    let p = Pasta::nova();
    std::fs::create_dir_all(p.0.join("logs")).unwrap();
    let linhas = [
        "Ana Lima 192.0.2.12 linha solta",
        "2026-12-26T10:00:00.000-03:00 [Ana Lima] [app] Fim",
        "2026-12-26T10:00:00.000-03:00Ana [erro] [app] Fim",
        "Ana6-12-26T10:00:00.000-03:00 [erro] [app] Fim",
        "２026-12-26T10:00:00.000-03:00 [erro] [app] Fim",
        "2026-12-26T10:00:00.000-03:00 [erro] [Ana Lima] C:\\Dados\\Ana",
        "2026-12-26T10:00:00.000-03:00 [erro] [bloqueio] senha errada de Ana",
        "[] [] İ",
        "2026-12-26T10:00:00.000-03:00 [erro",
    ];
    std::fs::write(p.0.join("logs/app.log"), linhas.join("\n") + "\n").unwrap();
    let mut n = pronto(&p.0);
    let t = relatorio(&mut n);
    for x in ["Ana", "Lima", "192.0.2", "Dados", "bloqueio", "senha", "İ", "２"] {
        assert!(!t.contains(x), "{x:?} saiu em:\n{t}");
    }
}

/// O que sobra ainda ajuda: quando, a gravidade, a parte do app, a conta e o que houve.
#[test]
fn relatorio_diz_o_que_aconteceu_com_frases_fixas() {
    let p = Pasta::nova();
    let mut n = pronto(&p.0);
    n.ram_total(Some(17_000_000_000.0));
    n.site_bloqueado(1, "ana-lima.invalid", "tipo");
    n.anotar("erro", "novidade", "algo que o relatório não conhece");
    n.anotar("aviso", "bandeja", "Não foi possível criar o ícone da bandeja (sem espaço). A opção Fechar = esconder na bandeja voltou a ficar desligada.");
    n.anotar("aviso", "windows", "Falha ao sincronizar início com o Windows: recusado");
    n.anotar("info", "desempenho", "Modo econômico: a mudança vale ao reabrir o programa nesta versão.");
    let t = relatorio(&mut n);
    for x in [
        "Relatório de problema do PokeIdle Multi",
        "Versão do app: 0.1.0",
        "RAM total: 15,8 GB",
        "Contas configuradas: 4 (4 ligadas)",
        "Estado das contas",
        "Conta 1: ",
        "Últimos eventos do Registro de erros (6)",
        "[info] app: o app abriu",
        "2025-12-24T15:13:20.000-03:00 [aviso] sites: conta 2: site bloqueado",
        "[aviso] bandeja: o Windows não criou o ícone da bandeja; a opção de esconder na bandeja voltou a ficar desligada",
        "[aviso] windows: o início com o Windows não pôde ser conferido no registro do Windows",
        "[info] desempenho: o modo econômico mudou; vale ao reabrir o programa",
        "[erro] outra parte: detalhe omitido",
        "Fim do relatório.",
    ] {
        assert!(t.contains(x), "faltou {x:?} em:\n{t}");
    }
}

#[test]
fn relatorio_leva_so_os_ultimos_50_eventos() {
    let p = Pasta::nova();
    let mut n = pronto(&p.0);
    for _ in 0..70 {
        n.anotar("info", "app", "Fim");
    }
    let t = relatorio(&mut n);
    assert!(t.contains("Registro de erros (50)"), "{t}");
    assert!(!t.contains("o app abriu"), "{t}");
}

/// Conta fora do modo não aparece; sem leitura do jogo, a idade fica explícita.
#[test]
fn relatorio_mostra_so_o_modo_e_diz_quando_nao_ha_leitura() {
    let p = Pasta::nova();
    let mut n = pronto(&p.0);
    ui(&mut n, "account-count", Some(json!(3))).unwrap();
    let texto = relatorio(&mut n);
    assert!(texto.contains("Contas configuradas: 3 (3 ligadas)"), "{texto}");
    assert!(!texto.contains("Conta 4:"), "{texto}");
    assert!(texto.contains("nenhuma leitura até agora"), "{texto}");
}
