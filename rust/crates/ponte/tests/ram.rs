//! Memória: o relatório por grupo (`memory-report`, `memory-report-copy`) e as lives escondidas no mínimo com as alavancas.
//! O que lê o Windows e o WebView2 é do `rust/app`; aqui, o núcleo com a medida falsa.
mod apoio;
use apoio::App;
use ponte::memoria::{Amostra, Dono, LiveMedida, Nivel, Origem, Peca, Tipo};
use ponte::nucleo::Efeito;
use ponte::telas::Tela;
use serde_json::{json, Value};
use std::sync::atomic::Ordering;

const MB: u64 = 1_048_576;

fn config(on: bool) -> Value {
    json!({
        "acceptedRisk": on, "enabled": on, "autoBau": false, "mostrarPontos": false, "dailyKick": false,
        "maxTwitch": 1, "maxKick": 1, "quality160": false, "saveData": false, "hideChat": false, "memoryGuard": false
    })
}

fn ui(a: &mut App, nome: &str, valor: Value) -> Result<Value, String> {
    let r = a.n.comando(Tela::Principal, nome, (!valor.is_null()).then_some(&valor));
    a.colher();
    r
}

/// Um app com nomes, nick e canal que nunca podem sair no relatório.
fn com_dados_pessoais(ram: bool) -> App {
    let a = App::novo(json!({ "setupDone": true, "names": ["Fulano Pessoal", "Beltrana", "c3", "c4"] }));
    a.mundo.ram.store(ram, Ordering::SeqCst);
    a
}

fn abrir_canal(a: &mut App, canal: &str) {
    ui(a, "lives-app-config", config(true)).unwrap();
    a.conectar(0, json!({ "nick": "NickSecreto" }));
    a.quadro(0, json!({ "t": "estado", "estado": { "twitch": { "oficiais": [{ "login": canal, "ativo": true, "aoVivo": true, "espectadores": 9 }] } } }));
    ui(a, "lives-app-open", Value::Null).unwrap();
}

fn aberturas(a: &[Efeito]) -> Vec<(bool, bool, Option<Value>)> {
    a.iter()
        .filter_map(|e| if let Efeito::AbrirLive { entrada, quality160, opcoes, .. } = e { Some((*entrada, *quality160, opcoes.clone())) } else { None })
        .collect()
}

fn amostra() -> Amostra {
    let p = |pid, origem, tipo, donos: &[Dono], mb: u64| Peca { pid, origem, tipo: Some(tipo), donos: donos.to_vec(), memoria: Some(mb * MB) };
    Amostra {
        pecas: vec![
            p(1, Origem::Contas, Tipo::Principal, &[], 90),
            p(10, Origem::Contas, Tipo::Pagina, &[Dono::Conta(0)], 310),
            p(11, Origem::Contas, Tipo::Pagina, &[Dono::Conta(1)], 280),
            p(20, Origem::Contas, Tipo::Pagina, &[Dono::Tela], 70),
            p(30, Origem::Lives, Tipo::Principal, &[], 60),
            p(31, Origem::Lives, Tipo::Pagina, &[Dono::Live(1)], 190),
            p(40, Origem::Programa, Tipo::Outro, &[], 20),
        ],
        niveis: [Some(Nivel::Normal), Some(Nivel::Baixo), Some(Nivel::Normal), Some(Nivel::Normal)],
        a_vista: [true, false, true, true],
        lives: vec![LiveMedida { ficha: 1, plataforma: "twitch", entrada: false, nivel: Some(Nivel::Baixo) }],
        livre: Some(4.0 * 1_073_741_824.0),
    }
}

#[test]
fn relatorio_de_memoria_mostra_os_grupos_sem_dado_pessoal() {
    let mut a = com_dados_pessoais(true);
    abrir_canal(&mut a, "CanalSecreto");
    let antes = ui(&mut a, "memory-report", Value::Null).unwrap();
    let antes = antes.as_str().unwrap();
    assert!(antes.contains("Ainda não há medida"), "{antes}");
    assert!(antes.contains("Economia de memória: ligada"), "{antes}");

    a.n.ram_total(Some(16.0 * 1_073_741_824.0));
    a.n.amostra_de_memoria(amostra());
    a.passar(3_000);
    let t = ui(&mut a, "memory-report", Value::Null).unwrap();
    let t = t.as_str().unwrap().to_string();
    for trecho in [
        "Medido há 3 s.",
        "RAM do computador: 16.0 GB, livre agora: 4.0 GB.",
        "Total do programa: 1020 MB em 7 processos.",
        "- Contas do jogo: 590 MB em 2 processos.",
        "  - Conta 1: à vista, memória normal: 310 MB em 1 processo.",
        "  - Conta 2: fora de vista, memória baixa pedida: 280 MB em 1 processo.",
        "- Telas do app (barra, painéis, cartões, relatório): 70 MB em 1 processo.",
        "- Lives: 250 MB em 2 processos.",
        "  - Live 1 (twitch, escondida, memória baixa pedida): 190 MB em 1 processo.",
        // As opções que VALEM, e não as da tela: a pessoa deixou 160p, imagens e chat desligados.
        "Valendo agora: qualidade 160p sim, imagens bloqueadas sim, chat escondido sim.",
        "- O próprio programa: 20 MB em 1 processo.",
    ] {
        assert!(t.contains(trecho), "faltou {trecho:?} em\n{t}");
    }
    for proibido in ["Fulano", "Beltrana", "NickSecreto", "CanalSecreto", "canalsecreto", "twitch.tv", "ponte-avisos", "\\", "/"] {
        assert!(!t.contains(proibido), "{proibido} saiu em\n{t}");
    }
    // Pedido com valor não é deste formato.
    assert!(ui(&mut a, "memory-report", json!(1)).is_err());
    assert!(ui(&mut a, "memory-report-copy", json!("x")).is_err());
    // Só a tela principal pede.
    assert!(a.n.comando(Tela::Rodape, "memory-report", None).is_err());
}

#[test]
fn copiar_o_relatorio_de_memoria_so_confirma_o_que_o_windows_aceitou() {
    let mut a = com_dados_pessoais(false);
    a.n.amostra_de_memoria(amostra());
    a.n.tomar_efeitos();
    assert_eq!(a.n.comando(Tela::Principal, "memory-report-copy", None), Ok(Value::Null), "o texto vai para a área, não para a tela");
    let espera = a.n.tomar_espera().expect("a tela espera a cópia");
    let mut efeitos = a.n.tomar_efeitos();
    let Some(Efeito::CopiarTexto { espera: e, texto, .. }) = efeitos.pop() else { panic!("{efeitos:?}") };
    assert_eq!(e, espera);
    assert!(texto.starts_with("Relatório de memória") && texto.contains("DESLIGADA por POKEIDLE_RAM=padrao"), "{texto}");
    assert!(texto.contains("Total do programa: 1020 MB"), "{texto}");
    a.n.texto_copiado(espera, Err("ocupada".into()));
    let resposta = a.respostas();
    assert_eq!(resposta, [(espera, Err("Não foi possível copiar o relatório para a área de transferência. Tente de novo.".to_string()))]);
    assert!(a.registro().contains("O relatório de memória não foi copiado"), "o registro diz qual relatório falhou");
    // O de problema continua dizendo o dele.
    a.n.comando(Tela::Principal, "problem-report-copy", None).unwrap();
    let outra = a.n.tomar_espera().unwrap();
    a.n.texto_copiado(outra, Err("ocupada".into()));
    assert!(a.registro().contains("O relatório de problema não foi copiado"));
}

#[test]
fn com_alavancas_a_live_escondida_abre_no_minimo_e_a_entrada_como_esta() {
    let mut a = com_dados_pessoais(true);
    abrir_canal(&mut a, "canala");
    let abertas = aberturas(&a.feitos);
    assert_eq!(abertas.len(), 1, "{abertas:?}");
    let (entrada, q160, opcoes) = &abertas[0];
    let o = opcoes.as_ref().unwrap();
    assert!(!entrada && *q160);
    assert_eq!((&o["saveData"], &o["hideChat"]), (&json!(true), &json!(true)));
    // A tela continua mostrando o que a pessoa escolheu: nada foi gravado por cima.
    let e = ui(&mut a, "state", Value::Null).unwrap();
    assert_eq!((&e["livesApp"]["quality160"], &e["livesApp"]["saveData"], &e["livesApp"]["hideChat"]), (&json!(false), &json!(false), &json!(false)));
    // Mudar as opções com a live aberta manda o mesmo mínimo.
    a.feitos.clear();
    let mut c = config(true);
    c["memoryGuard"] = json!(true);
    ui(&mut a, "lives-app-config", c).unwrap();
    let novas: Vec<Value> = a.feitos.iter().filter_map(|e| if let Efeito::OpcoesLive { config, .. } = e { Some(config.clone()) } else { None }).collect();
    assert!(!novas.is_empty() && novas.iter().all(|c| c["saveData"] == true && c["hideChat"] == true), "{novas:?}");
    // A entrada (login) não ganha opção nenhuma.
    a.feitos.clear();
    ui(&mut a, "lives-app-login", json!("kick")).unwrap();
    let entrada: Vec<_> = aberturas(&a.feitos).into_iter().filter(|x| x.0).collect();
    assert_eq!(entrada.len(), 1);
    assert_eq!(entrada[0].2, None, "a entrada não recebe opções");
}

#[test]
fn com_o_saldo_ligado_o_chat_fica_como_a_pessoa_escolheu() {
    let mut a = com_dados_pessoais(true);
    let mut c = config(true);
    c["mostrarPontos"] = json!(true);
    ui(&mut a, "lives-app-config", c).unwrap();
    a.conectar(0, json!({ "nick": "x" }));
    a.quadro(0, json!({ "t": "estado", "estado": { "twitch": { "oficiais": [{ "login": "canala", "ativo": true, "aoVivo": true, "espectadores": 9 }] } } }));
    ui(&mut a, "lives-app-open", Value::Null).unwrap();
    let abertas = aberturas(&a.feitos);
    let o = abertas[0].2.as_ref().unwrap();
    assert_eq!((abertas[0].1, &o["saveData"], &o["hideChat"]), (true, &json!(true), &json!(false)));
}

#[test]
fn sem_alavancas_as_lives_abrem_como_a_pessoa_escolheu() {
    let mut a = com_dados_pessoais(false);
    abrir_canal(&mut a, "canala");
    let abertas = aberturas(&a.feitos);
    let o = abertas[0].2.as_ref().unwrap();
    assert_eq!((abertas[0].1, &o["saveData"], &o["hideChat"]), (false, &json!(false), &json!(false)));
}
