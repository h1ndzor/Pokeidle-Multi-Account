//! CPU e memória: as contas de `src/process-usage.js`, quando medir (`updateMetrics` de `src/main.js`) e onde aparece.
use ponte::nucleo::{Efeito, Mundo, Nucleo};
use ponte::telas::Tela;
use ponte::uso::{Processo, Processos, Tempo};
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};
use std::sync::Arc;

const MB: u64 = 1_048_576;

struct Relogio(Arc<AtomicU64>);
impl Mundo for Relogio {
    fn agora(&self) -> f64 {
        1_766_600_000_000.0 + self.mono()
    }
    fn mono(&self) -> f64 {
        self.0.load(Ordering::SeqCst) as f64
    }
    fn fuso(&self) -> i32 {
        -180
    }
    fn sorteio(&mut self, n: usize) -> String {
        "0".repeat(n * 2)
    }
}

struct App {
    n: Nucleo,
    pasta: PathBuf,
    passou: Arc<AtomicU64>,
}
impl App {
    fn novo() -> App {
        static PASTAS: AtomicU32 = AtomicU32::new(0);
        let pasta = std::env::temp_dir().join(format!("ponte-uso-{}-{}", std::process::id(), PASTAS.fetch_add(1, Ordering::SeqCst)));
        std::fs::create_dir_all(&pasta).unwrap();
        let passou = Arc::new(AtomicU64::new(1_000));
        let mut n = Nucleo::abrir(&pasta, "0.1.0", Box::new(Relogio(passou.clone())));
        n.janela_medida(1360.0, 900.0);
        for i in 0..4 {
            n.conta_pronta(i);
            n.pagina_abriu(i, 200);
        }
        n.tomar_efeitos();
        App { n, pasta, passou }
    }
    /// Adianta o relógio e devolve quantas medidas o núcleo pediu.
    fn passar(&mut self, ms: u64) -> usize {
        self.passou.fetch_add(ms, Ordering::SeqCst);
        self.n.bater();
        self.efeitos().iter().filter(|e| **e == Efeito::Medir).count()
    }
    fn efeitos(&mut self) -> Vec<Efeito> {
        let mut e = self.n.tomar_efeitos();
        e.retain(|x| !matches!(x, Efeito::Consultar { .. }));
        e
    }
    fn medir(&mut self, todos: &[Processo], contas: [Option<u32>; 4]) -> Value {
        self.n.medida(Ok(Processos { todos: todos.to_vec(), contas }), 4);
        self.n.estado()["usage"].clone()
    }
    fn rodape(&self) -> Value {
        self.n.publicacao(Tela::Rodape)["total"].clone()
    }
}
impl Drop for App {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.pasta);
    }
}
fn p(pid: u32, cpu_ms: f64, mb: impl Into<Option<u64>>) -> Processo {
    Processo { pid, tempo: Some(Tempo { criado: 7, cpu_ms }), memoria: mb.into().map(|m| m * MB) }
}
/// O Windows não deixou ler o tempo de processador deste.
fn sem_cpu(pid: u32, mb: impl Into<Option<u64>>) -> Processo {
    Processo { tempo: None, ..p(pid, 0.0, mb) }
}

#[test]
fn cpu_e_a_parte_da_maquina_e_a_memoria_soma_todos_os_processos() {
    let mut a = App::novo();
    assert_eq!(a.passar(0), 1, "a primeira medida não espera");
    let u = a.medir(&[p(1, 5_000.0, 40), p(2, 100.0, 60), p(3, 0.0, 250)], [Some(3), None, Some(99), Some(2)]);
    // Primeira leitura: ainda não há intervalo de CPU. Conta sem processo, ou com um que já saiu, fica nula.
    assert_eq!(u["total"], json!({ "cpu": 0, "memory": 350 }));
    assert_eq!(u["accounts"], json!([{ "cpu": 0, "memory": 250 }, null, null, { "cpu": 0, "memory": 60 }]));
    assert_eq!(u["measuredAt"], 1_766_600_001_000_i64);

    // Em 3 s: um processo ocupou um núcleo inteiro (25% de 4 núcleos), outro a metade disso. O 4 acabou de nascer.
    a.passar(3_000);
    let u = a.medir(&[p(1, 5_000.0, 40), p(2, 3_100.0, 60), p(3, 1_500.0, 250), p(4, 900.0, 10)], [Some(3), None, None, Some(2)]);
    assert_eq!((&u["total"], &u["accounts"][0], &u["accounts"][3]["cpu"]), (&json!({ "cpu": 37.5, "memory": 360 }), &json!({ "cpu": 12.5, "memory": 250 }), &json!(25)));
    assert_eq!(a.rodape(), u["total"]);

    // O número 2 foi reaproveitado por outro processo: o tempo do antigo não conta, e nunca fica negativo.
    a.passar(3_000);
    let novo = Processo { tempo: Some(Tempo { criado: 8, cpu_ms: 9_000.0 }), ..p(2, 0.0, 5) };
    assert_eq!(a.medir(&[novo, p(3, 1_400.0, 250)], [None; 4])["total"], json!({ "cpu": 0, "memory": 255 }));
}

#[test]
fn memoria_sem_dado_nao_vira_zero_nem_total_menor() {
    let mut a = App::novo();
    let u = a.medir(&[p(1, 0.0, 40), p(2, 0.0, None), p(3, 0.0, 30)], [Some(2), Some(3), None, None]);
    assert_eq!((&u["total"]["memory"], &u["accounts"][0]["memory"], &u["accounts"][1]["memory"]), (&Value::Null, &Value::Null, &json!(30)));
    assert_eq!(a.n.publicacao(Tela::Relatorio)["totalMb"], Value::Null);
    let fracao = Processo { memoria: Some(MB * 3 / 2), ..p(1, 0.0, 0) };
    a.medir(&[fracao], [None; 4]);
    assert_eq!((a.rodape()["memory"].clone(), a.n.publicacao(Tela::Relatorio)["totalMb"].clone()), (json!(1.5), json!(2)));
}

/// O caso da revisão: quatro núcleos, 3 s, um processo ocupando um núcleo e outro que o Windows não deixou medir.
#[test]
fn cpu_que_o_windows_nao_informou_nao_vira_zero_nem_total_menor() {
    let mut a = App::novo();
    a.medir(&[p(1, 0.0, 250), p(2, 100.0, 60)], [Some(2), Some(1), None, None]);
    a.passar(3_000);
    let u = a.medir(&[p(1, 3_000.0, 250), sem_cpu(2, 60)], [Some(2), Some(1), None, None]);
    assert_eq!((&u["accounts"][0], &u["accounts"][1]), (&json!({ "cpu": null, "memory": 60 }), &json!({ "cpu": 25, "memory": 250 })));
    assert_eq!((&u["total"], a.rodape()), (&json!({ "cpu": null, "memory": 310 }), u["total"].clone()));
    // De volta, conta desde a última leitura boa: 1500 ms em 6 s são 6,25% de quatro núcleos.
    a.passar(3_000);
    let u = a.medir(&[p(1, 3_000.0, 250), p(2, 1_600.0, 60)], [Some(2), Some(1), None, None]);
    assert_eq!((&u["accounts"][0]["cpu"], &u["total"]["cpu"]), (&json!(6.25), &json!(6.25)));
}

#[test]
fn cpu_sem_dado_desde_o_comeco_e_diferente_da_primeira_leitura() {
    let mut a = App::novo();
    let u = a.medir(&[p(1, 900.0, 40), sem_cpu(2, None)], [Some(1), Some(2), None, None]);
    assert_eq!(u["accounts"], json!([{ "cpu": 0, "memory": 40 }, { "cpu": null, "memory": null }, null, null]));
    assert_eq!(u["total"], json!({ "cpu": null, "memory": null }));
    // A primeira que der certo é uma primeira leitura.
    a.passar(3_000);
    assert_eq!(a.medir(&[p(2, 5_000.0, 60)], [None; 4])["total"], json!({ "cpu": 0, "memory": 60 }));
    // Número reaproveitado durante a falha: o tempo do processo antigo não conta para o novo.
    a.passar(3_000);
    a.medir(&[sem_cpu(2, 60)], [None; 4]);
    a.passar(3_000);
    let outro = Processo { tempo: Some(Tempo { criado: 8, cpu_ms: 9_000.0 }), ..p(2, 0.0, 60) };
    assert_eq!(a.medir(&[outro], [None; 4])["total"]["cpu"], 0);
}

#[test]
fn so_mede_a_cada_3_segundos_e_com_alguem_podendo_ver() {
    let mut a = App::novo();
    // Sem a recarga por memória: com ela ligada, a memória continua sendo lida com a janela escondida.
    a.n.comando(Tela::Principal, "memory-options", Some(&json!({ "enabled": false, "limitMb": 500, "hours": 0 }))).unwrap();
    a.n.tomar_efeitos();
    assert_eq!((a.passar(0), a.passar(2_999), a.passar(1), a.passar(1_000)), (1, 0, 1, 0));
    let mede = |a: &mut App| a.passar(3_000) == 1;
    a.medir(&[p(1, 0.0, 40)], [None; 4]);
    a.n.janela_visivel(false);
    assert!(!mede(&mut a));
    assert_eq!((a.n.estado()["usage"].clone(), a.rodape()), (Value::Null, Value::Null), "número velho não fica na tela");
    // Uma resposta atrasada não volta a mostrar.
    assert_eq!(a.medir(&[p(1, 0.0, 40)], [None; 4]), Value::Null);
    // Minimizado com o relatório aberto: alguém está vendo.
    a.n.comando(Tela::Trilho, "report-toggle", None).unwrap();
    assert!(mede(&mut a));
    a.n.fechar_relatorio();
    assert!(!mede(&mut a));
    a.n.janela_visivel(true);
    assert_eq!(a.passar(0), 1, "de volta à tela, mede na hora");
    a.n.comando(Tela::Controles, "toggle-header", None).unwrap();
    assert!(!mede(&mut a), "sem barra não há rodapé");
}

#[test]
fn conta_desligada_nao_tem_uso_proprio() {
    let mut a = App::novo();
    a.n.comando(Tela::Principal, "enabled", Some(&json!({ "id": 1, "enabled": false }))).unwrap();
    let u = a.medir(&[p(1, 0.0, 40), p(2, 0.0, 9)], [Some(1), Some(2), None, None]);
    assert_eq!((&u["accounts"][0]["memory"], &u["accounts"][1], &u["total"]["memory"]), (&json!(40), &Value::Null, &json!(49)));
}

/// Na página Contas, a medida nova só vai para o rodapé e o relatório: mandar tudo a cada 3 s pesaria à toa.
#[test]
fn medida_nova_manda_o_estado_inteiro_so_com_painel_aberto() {
    let mut a = App::novo();
    a.medir(&[p(1, 0.0, 40)], [None; 4]);
    assert_eq!(a.efeitos(), [Efeito::PublicarMedida]);
    a.n.comando(Tela::Trilho, "open-section", Some(&json!("summary"))).unwrap();
    a.efeitos();
    a.medir(&[p(1, 0.0, 41)], [None; 4]);
    assert_eq!(a.efeitos(), [Efeito::Publicar]);
}

#[test]
fn falha_ao_medir_vai_uma_vez_para_o_registro_e_a_tela_volta_a_esperar() {
    let mut a = App::novo();
    a.medir(&[p(1, 0.0, 40)], [None; 4]);
    for _ in 0..3 {
        a.n.medida(Err("código 0x1".into()), 4);
        assert_eq!(a.n.estado()["usage"], Value::Null);
    }
    let vezes = |a: &mut App| a.n.comando(Tela::Principal, "log-read", None).unwrap().as_str().unwrap().matches("Não foi possível medir CPU e memória (código 0x1)").count();
    assert_eq!(vezes(&mut a), 1);
    a.medir(&[p(1, 0.0, 40)], [None; 4]);
    a.n.medida(Err("código 0x1".into()), 4);
    assert_eq!(vezes(&mut a), 2, "voltou e falhou de novo");
}

/// A memória da conta aparece nos cartões e no relatório, com o limite do app atual: o escolhido ou 1,6 vez a de base.
#[test]
fn memoria_da_conta_aparece_com_o_limite_do_app_atual() {
    let mut a = App::novo();
    // Uma consulta respondida: antes dela o jogo é "sem dado".
    a.passou.fetch_add(1, Ordering::SeqCst);
    a.n.comando(Tela::Trilho, "open-section", Some(&json!("summary"))).unwrap();
    for e in a.n.tomar_efeitos() {
        if let Efeito::Consultar { conta, ficha } = e {
            a.n.consulta(conta, ficha, Some(r#"{"inGame":true,"nick":"Ana","session":null,"purchases":[]}"#));
        }
    }
    let ver = |a: &App| { let j = a.n.estado()["accounts"][0]["game"].clone(); (j["memory"].clone(), j["memoryLimit"].clone()) };
    assert_eq!(ver(&a), (Value::Null, json!(500)));
    a.medir(&[p(3, 0.0, 400)], [Some(3), None, None, None]);
    assert_eq!(ver(&a), (json!(400), json!(500)));
    // Relatório: só a conta medida tem número.
    let r = a.n.publicacao(Tela::Relatorio);
    assert_eq!((&r["accounts"][0]["memoryMb"], &r["accounts"][1]["memoryMb"], &r["totalMb"]), (&json!(400), &Value::Null, &json!(400)));
    // Depois de 5 min aberta, a medida vira a base e não muda mais; recarregar a página recomeça.
    a.passou.fetch_add(300_000, Ordering::SeqCst);
    a.medir(&[p(3, 0.0, 401)], [Some(3), None, None, None]);
    a.medir(&[p(3, 0.0, 900)], [Some(3), None, None, None]);
    assert_eq!(ver(&a), (json!(900), json!(642)));
    a.n.pagina_abriu(0, 200);
    assert_eq!(ver(&a).1, json!(500));
    a.n.tomar_efeitos();
    // Passar do limite não recarrega sozinho: isso não existe nesta versão.
    a.medir(&[p(3, 0.0, 5_000)], [Some(3), None, None, None]);
    assert!(!a.efeitos().iter().any(|e| matches!(e, Efeito::Recarregar { .. })));
}
