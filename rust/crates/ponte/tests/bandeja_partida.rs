//! Início oculto e bandeja: a SEQUÊNCIA de chamadas que a janela do app faz ao núcleo (app.rs: `abrir`, `janela_mudou`,
//! `mudar_visibilidade`, `sincronizar_bandeja`), com a política "bandeja oculta o desenho sempre; minimizar só com
//! Ocultar jogos". A `Janela` abaixo repete a ordem do app (sem Windows): é o que a 2ª revisão de 30/12 reproduziu.
//! Achado: abrindo escondido, o núcleo recebia "fora da vista SEM bandeja" (o ícone só nasce depois da primeira
//! organização) e, com "Ocultar jogos" desligado, mantinha o desenho ativo; o evento seguinte, que corrigiria o motivo,
//! era ignorado por não mudar o booleano visível.
use ponte::nucleo::{Efeito, Mundo, Nucleo};
use ponte::telas::Tela;
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};

static PASTAS: AtomicU32 = AtomicU32::new(0);

struct Relogio;
impl Mundo for Relogio {
    fn agora(&self) -> f64 {
        1_766_600_000_000.0
    }
    fn mono(&self) -> f64 {
        0.0
    }
    fn fuso(&self) -> i32 {
        -180
    }
    fn sorteio(&mut self, n: usize) -> String {
        "0".repeat(n * 2)
    }
}

struct Pasta(PathBuf);
impl Drop for Pasta {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// A janela do app, só com o que importa aqui: o estado nativo e a ordem das chamadas ao núcleo.
struct Janela {
    n: Nucleo,
    _pasta: Pasta,
    visivel: bool,
    minimizada: bool,
    bandeja_ativa: bool,
    /// O que as contas estão fazendo AGORA: o resultado do último `organizar()` (true = desenho ativo).
    desenhando: bool,
    organizacoes: u32,
    fila: Vec<Efeito>,
}

impl Janela {
    /// `abrir` do app: com a bandeja ligada e o início pelo Windows, a janela nasce escondida e o motivo entra ANTES
    /// da primeira organização. `escondido` = `autostart::inicio_escondido(..)` (decidido fora do núcleo).
    fn abrir(ocultar_jogos: bool, bandeja: bool, escondido: bool) -> Janela {
        let dir = std::env::temp_dir().join(format!("ponte-bandeja-partida-{}-{}", std::process::id(), PASTAS.fetch_add(1, Ordering::SeqCst)));
        std::fs::create_dir_all(&dir).unwrap();
        let prefs = json!({ "setupDone": true, "trayMode": bandeja, "hiddenEconomy": ocultar_jogos });
        std::fs::write(dir.join("preferences.json"), prefs.to_string()).unwrap();
        let mut n = Nucleo::abrir(&dir, "0.1.0", Box::new(Relogio));
        n.janela_medida(1360.0, 900.0);
        assert_eq!(n.estado()["hiddenEconomy"], json!(ocultar_jogos), "a opção lida do arquivo");
        if escondido {
            n.partida_oculta();
        }
        let fila = n.tomar_efeitos();
        Janela { n, _pasta: Pasta(dir), visivel: !escondido, minimizada: false, bandeja_ativa: false, desenhando: true, organizacoes: 0, fila }
    }

    fn organizar(&mut self) {
        self.desenhando = self.n.mostrar_jogos();
        self.organizacoes += 1;
    }

    /// `janela_mudou` do app.
    fn janela_mudou(&mut self) {
        let visivel = self.visivel && !self.minimizada;
        if self.n.janela_estado(visivel, self.minimizada, self.bandeja_ativa) {
            self.organizar();
        }
    }

    /// `trabalhar` do app: lê a janela ANTES de aplicar os efeitos (é aí que o ícone da bandeja nasce).
    fn trabalhar(&mut self, icone_falha: Option<&str>) {
        self.janela_mudou();
        self.aplicar(icone_falha);
    }

    /// `sincronizar_bandeja` do app, para o efeito `Bandeja(true)`.
    fn aplicar(&mut self, icone_falha: Option<&str>) {
        let efeitos = std::mem::take(&mut self.fila);
        for e in efeitos {
            if let Efeito::Bandeja(true) = e {
                match icone_falha {
                    None => {
                        self.bandeja_ativa = true;
                        self.n.bandeja_resultado(true, Ok(()));
                    }
                    Some(erro) => {
                        self.bandeja_ativa = false;
                        self.n.bandeja_resultado(true, Err(erro.into()));
                        // Sem ícone, a janela escondida não teria como abrir: o app pede a janela de volta.
                        if !self.visivel {
                            self.n.pedir_janela();
                        }
                        let pediu = self.n.tomar_efeitos().iter().any(|e| matches!(e, Efeito::MostrarJanela));
                        if pediu {
                            self.mostrar_janela();
                        }
                        self.organizar();
                    }
                }
            }
        }
    }

    /// `Efeito::MostrarJanela` do app: mostra, desminimiza e reconcilia.
    fn mostrar_janela(&mut self) {
        self.visivel = true;
        self.minimizada = false;
        self.n.janela_visivel(true);
        self.organizar();
    }

    /// O X com o ícone ativo: `hide` + `Pedido::ConferirEscondida` → `mudar_visibilidade(false, true)`.
    fn fechar_pelo_x(&mut self) {
        assert!(self.bandeja_ativa, "o X só esconde com o ícone ativo");
        self.visivel = false;
        let _ = self.n.ocultado_pela_bandeja(true);
        self.n.janela_visivel(false);
        self.organizar();
    }

    /// O evento de tamanho/estado que o Windows manda sozinho (`WindowEvent::Resized` → `janela_mudou`).
    fn evento_da_janela(&mut self) {
        self.janela_mudou();
    }
}

const COMBINACOES: [bool; 2] = [false, true];

/// Início escondido, ícone nasce bem: o desenho para na PRIMEIRA organização, ligada ou não "Ocultar jogos".
#[test]
fn inicio_oculto_esconde_o_desenho_desde_a_primeira_organizacao() {
    for ocultar_jogos in COMBINACOES {
        let mut j = Janela::abrir(ocultar_jogos, true, true);
        j.trabalhar(None);
        assert!(!j.desenhando, "ocultar_jogos={ocultar_jogos}: início oculto na bandeja tem de parar o desenho já na 1ª organização");
        assert!(j.bandeja_ativa);
        // Um evento qualquer da janela (tamanho) não pode devolver o desenho nem exigir um empurrão.
        j.evento_da_janela();
        assert!(!j.desenhando, "ocultar_jogos={ocultar_jogos}: evento extra com o ícone já ativo");
        // Restaurar (Abrir da bandeja): desenha de novo; a janela volta à vista.
        j.mostrar_janela();
        assert!(j.desenhando && j.n.mostrar_jogos(), "ocultar_jogos={ocultar_jogos}: restaurada, desenho ativo");
        // Depois do início oculto o motivo some: minimizar só obedece "Ocultar jogos".
        j.minimizada = true;
        j.evento_da_janela();
        assert_eq!(j.desenhando, !ocultar_jogos, "ocultar_jogos={ocultar_jogos}: minimizada segue só a opção");
        j.minimizada = false;
        j.evento_da_janela();
        assert!(j.desenhando, "ocultar_jogos={ocultar_jogos}: restaurada do minimizar");
        // E o X com o ícone ativo esconde o desenho sempre.
        j.fechar_pelo_x();
        assert!(!j.desenhando, "ocultar_jogos={ocultar_jogos}: X com ícone ativo");
        j.mostrar_janela();
        assert!(j.desenhando, "ocultar_jogos={ocultar_jogos}: Abrir depois do X");
    }
}

/// O motivo muda sem o booleano visível mudar (escondida → escondida): a reorganização TEM de acontecer.
#[test]
fn mudanca_so_de_motivo_reorganiza_mesmo_sem_mudar_o_booleano_visivel() {
    let mut j = Janela::abrir(false, true, true);
    j.trabalhar(None);
    assert!(!j.desenhando);
    let antes = j.organizacoes;
    // Ainda fora da vista; agora o Windows informa minimizada (o motivo da bandeja cai, a opção está desligada).
    j.minimizada = true;
    j.evento_da_janela();
    assert!(j.organizacoes > antes, "mudou só o motivo: o núcleo tem de mandar reorganizar");
    assert!(j.desenhando, "minimizada com a opção desligada: o desenho segue a opção");
    // E de volta ao motivo da bandeja (visível segue falso).
    let antes = j.organizacoes;
    j.minimizada = false;
    j.visivel = false;
    j.evento_da_janela();
    assert!(j.organizacoes > antes, "motivo da bandeja de volta: reorganizar");
    assert!(!j.desenhando, "escondida com o ícone ativo: bandeja");
}

/// O ícone não nasce: sem bandeja não há motivo de bandeja, a janela volta e as contas voltam a seguir só a opção.
#[test]
fn falha_do_icone_na_partida_escondida_recupera_a_janela_e_o_desenho() {
    for ocultar_jogos in COMBINACOES {
        let mut j = Janela::abrir(ocultar_jogos, true, true);
        j.trabalhar(Some("sem espaço na bandeja"));
        assert!(!j.bandeja_ativa);
        assert!(j.visivel && j.desenhando, "ocultar_jogos={ocultar_jogos}: sem ícone a janela aparece e o desenho volta");
        assert_eq!(j.n.estado()["trayMode"], json!(false), "a opção volta a ficar desligada");
        let texto = registro(&mut j.n);
        assert!(texto.contains("Não foi possível criar o ícone da bandeja"), "{texto}");
        // Sem ícone, nenhum evento traz o motivo de volta: escondida por outro meio, segue só a opção.
        j.visivel = false;
        j.evento_da_janela();
        assert_eq!(j.desenhando, !ocultar_jogos, "ocultar_jogos={ocultar_jogos}: sem bandeja, só a opção manda");
    }
}

/// A falha chega ao núcleo com a janela AINDA escondida: o motivo da partida não pode ficar preso.
#[test]
fn falha_do_icone_com_a_janela_ainda_escondida_nao_prende_o_motivo_da_partida() {
    for ocultar_jogos in COMBINACOES {
        let mut j = Janela::abrir(ocultar_jogos, true, true);
        j.janela_mudou();
        assert!(!j.desenhando);
        j.n.bandeja_resultado(true, Err("falhou".into()));
        j.organizar();
        assert_eq!(j.desenhando, !ocultar_jogos, "ocultar_jogos={ocultar_jogos}: sem motivo da bandeja, escondida só obedece a opção");
        // Um novo evento da janela (ainda escondida, sem ícone) não revive o motivo.
        j.evento_da_janela();
        assert_eq!(j.desenhando, !ocultar_jogos, "ocultar_jogos={ocultar_jogos}: evento seguinte");
    }
}

/// Fluxo normal (sem início oculto): ligada/desligada × X × minimizar × restaurar. O núcleo em regime normal já estava certo.
#[test]
fn regime_normal_bandeja_e_minimizar_nas_duas_configuracoes() {
    for ocultar_jogos in COMBINACOES {
        let mut j = Janela::abrir(ocultar_jogos, true, false);
        j.trabalhar(None);
        assert!(j.desenhando, "ocultar_jogos={ocultar_jogos}: aberta à vista");
        j.minimizada = true;
        j.evento_da_janela();
        assert_eq!(j.desenhando, !ocultar_jogos);
        j.minimizada = false;
        j.evento_da_janela();
        assert!(j.desenhando);
        j.fechar_pelo_x();
        assert!(!j.desenhando, "ocultar_jogos={ocultar_jogos}: X esconde sempre");
        j.mostrar_janela();
        assert!(j.desenhando);
    }
}

/// Desligar a bandeja com a janela escondida (partida) larga o motivo: não fica desenho preso.
#[test]
fn desligar_a_bandeja_larga_o_motivo_da_partida() {
    let mut j = Janela::abrir(false, true, true);
    j.trabalhar(None);
    assert!(!j.desenhando);
    j.bandeja_ativa = false;
    j.n.bandeja_resultado(false, Ok(()));
    j.organizar();
    assert!(j.desenhando, "sem ícone e sem opção, o desenho segue a opção");
}

/// O autoteste reaproveita um núcleo JÁ inicializado (janela lida, contas à vista) e simula a partida escondida:
/// a primeira leitura depois de `partida_oculta` tem de mandar organizar, já sem ícone, nas duas configurações.
#[test]
fn partida_escondida_num_nucleo_ja_inicializado_organiza_na_primeira_leitura() {
    for ocultar_jogos in COMBINACOES {
        let mut j = Janela::abrir(ocultar_jogos, true, false);
        j.trabalhar(None); // Núcleo já leu a janela à vista; ícone ativo.
        j.evento_da_janela();
        assert!(j.desenhando && j.bandeja_ativa);
        // O que `ensaiar_partida_escondida` faz: flag do ícone falsa, motivo da partida, janela escondida.
        j.bandeja_ativa = false;
        j.n.partida_oculta();
        j.visivel = false;
        let antes = j.organizacoes;
        j.evento_da_janela(); // Pedido::Janela, tamanho igual, fila vazia.
        assert!(j.organizacoes > antes, "ocultar_jogos={ocultar_jogos}: a 1ª leitura da partida tem de organizar");
        assert!(!j.desenhando, "ocultar_jogos={ocultar_jogos}: desenho parado já sem ícone");
        // O ícone "nasce" depois; segue parado, e Abrir devolve o desenho.
        j.bandeja_ativa = true;
        j.evento_da_janela();
        assert!(!j.desenhando, "ocultar_jogos={ocultar_jogos}: com o ícone");
        j.mostrar_janela();
        assert!(j.desenhando, "ocultar_jogos={ocultar_jogos}: reaberta");
    }
}

fn registro(n: &mut Nucleo) -> String {
    let v: Value = n.comando(Tela::Principal, "log-read", None).unwrap();
    v.as_str().unwrap_or_default().to_string()
}
