//! Janela, webviews e a fila que junta tudo: pedidos das telas, avisos das páginas e mudanças da janela passam por uma
//! thread só, na ordem em que chegam. As decisões são do crate `ponte`; aqui só se executa.
use crate::navegador::{self, Fato, Ouvinte};
use crate::sistema::{self, Abertura, Dona, MundoReal};
use crate::internet::Internet;
use crate::notificacoes;
use crate::autoteste;
use ponte::autostart;
use ponte::bandeja::{self, AcaoDaBandeja};
use ponte::catalogo::NAO_DISPONIVEL;
use ponte::celular::RespostaLeitura;
use ponte::desenho::{Area, JanelaSalva};
use ponte::extensoes::{self, Origem, Pronta, Qual};
use ponte::js::sim;
use ponte::live::{self, Aberta, Carga, Licenca, Passo, Quadro, Quadros, Saindo};
use ponte::memoria::{self, Amostra, Dono, LiveMedida, Nivel, Origem as DeOnde, Peca, Tipo};
use ponte::monitores::{self, Monitores};
use ponte::navegacao::{self, EmCurso, JanelaDeLive, Politica};
use ponte::nucleo::{Dialogo, Efeito, Escolha, Nucleo, CONTAS, NOVIDADES};
pub use ponte::nucleo::Fechamento as FechamentoDeLive;
use ponte::prazo;
use ponte::processo::Queda;
use ponte::relatorio::{self, Lugar};
use ponte::telas::Tela;
use ponte::trava::{Ordem, Promessa, Retorno, Trava};
use ponte::uso::Processos;
use ponte::vaga::Vaga;
use serde_json::Value;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::time::{Duration, Instant};
use tauri::webview::{Color, PageLoadEvent, WebviewBuilder};
use tauri::window::WindowBuilder;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, Monitor, PhysicalPosition, Rect, RunEvent, State, Webview, WebviewUrl, Window, WindowEvent};

const TITULO: &str = "PokeIdle Multi em Rust (em montagem)";
/// O nome do programa nas notificações do Windows.
const ID_DO_PROGRAMA: &str = "PokeIdleMultiRust";
/// Arquivo com que uma segunda abertura pede para a janela aparecer.
pub const MARCA: &str = "mostrar";
/// Nome da janela do relatório flutuante. A principal se chama "principal".
const RELATORIO: &str = "relatorio";
/// Nome da janela principal.
const PRINCIPAL: &str = "principal";
/// Fundo das telas enquanto carregam (o mesmo do app atual).
const FUNDO: Color = Color(0x10, 0x17, 0x22, 0xff);
// O fechamento normal leva até uns 15 s (navegador.rs e fechar()); a segunda abertura espera um pouco mais.
const PRAZO_DA_TRAVA: Duration = Duration::from_secs(20);
/// Ao travar, quanto esperar uma chamada de envio que já estava dentro do Windows antes de esconder as contas mesmo assim.
const PRAZO_DO_CORTE: Duration = Duration::from_secs(2);
/// Quanto esperar a janela confirmar que escondeu as contas. Depois disto conta como falha, e o pedido se repete.
const PRAZO_DE_ESCONDER: Duration = Duration::from_secs(3);
/// Quanto esperar o Windows destruir uma janela de live antes de escondê-la e insistir.
const PRAZO_DE_DESTRUIR: Duration = Duration::from_secs(2);
/// Ao sair da Twitch e da Kick, quanto insistir para as janelas fecharem antes de dizer que não deu.
const PRAZO_DE_SAIR: Duration = Duration::from_secs(10);
/// Quanto esperar o navegador das lives terminar de sair antes de abrir outro.
const PRAZO_DO_NAVEGADOR_DAS_LIVES: u32 = 5_000;
/// Ao fechar com senha, quanto esperar os avisos saírem da central do Windows.
const PRAZO_DE_RECOLHER: Duration = Duration::from_secs(2);

type Resposta = Sender<Result<Value, String>>;
/// Processos do navegador das lives, o que mostra cada janela pronta e, de cada processo, o tipo e as janelas que ele mostra.
type MedidaLives = (Vec<u32>, Vec<(u64, Option<u32>)>, Vec<(u32, Option<i32>, Vec<u64>)>);

/// Pedidos que dependem da pessoa ou de outro programa: a resposta sai de outra thread, quando eles terminam. Na fila,
/// vencem como os outros.
const DEMORADOS: [&str; 4] = ["history-export", "backup-export", "backup-preview", "recovery-browser"];
/// Pedidos que esperam o Windows ou a internet: o núcleo diz quando responder (`Efeito::Responder`).
const ESPERAM: [&str; 10] = ["notify-test", "remote-test", "remote-discover", "period-test", "problem-report-copy", "lives-app-logout",
  // Copiar a /hunt, ou trocá-la nas 4 contas, pode passar do prazo comum.
  "hunt-import", "hunt-folder", "hunt-enabled", "hunt-remove"];
/// Perfil do WebView2 só das Lives: cookies e armazenamento separados das contas do jogo.
const PERFIL_LIVES: u8 = 5;
/// As janelas de limpeza usam fichas acima desta, para não se confundirem com as do núcleo.
const FICHA_DE_LIMPEZA: u64 = 1 << 32;

pub enum Pedido {
  Comando { tela: Tela, nome: String, valor: Option<Value>, feito_em: Instant, resposta: Resposta },
  TelaCarregou(Tela),
  Pagina(usize, Fato),
  /// Processos do navegador embutido, para medir CPU e memória.
  Processos(Result<navegador::Processos, String>),
  /// O mesmo, do navegador das lives.
  ProcessosDasLives(MedidaLives),
  /// A janela mudou de tamanho, lugar ou visibilidade.
  Janela,
  /// A pessoa respondeu à janela de salvar desta operação.
  Escolheu(u64, Result<Escolha, String>, Resposta),
  /// A pessoa respondeu à janela de salvar ou de abrir do backup desta operação.
  EscolheuBackup(u64, Result<Escolha, String>, Resposta),
  Notificacao(Retorno),
  /// O serviço de avisos respondeu, ou o prazo acabou.
  Enviado(u64, RespostaLeitura),
  /// O Windows aceitou, ou não, o texto para a área de transferência.
  Copiou(u64, Result<(), String>),
  /// A cópia da /hunt ficou pronta, falhou, ou a pessoa desistiu de escolher a pasta (`Ok(None)`).
  ExtensaoPreparada(u64, Result<Option<Box<Pronta>>, String>),
  /// A janela do relatório mudou de tamanho ou lugar.
  RelatorioMudou,
  /// A pessoa fechou o relatório pelo X.
  FecharRelatorio,
  /// A pessoa confirmou que quer recriar as preferências, numa pergunta feita nesta geração da trava.
  RecriarPreferencias(u64),
  /// A pessoa pediu para abrir a janela pelo ícone da bandeja.
  MostrarJanela,
  /// O programa foi aberto de novo e deixou a marca que pede para a janela aparecer.
  SegundaAbertura,
  /// O Windows não deixou esconder a janela na bandeja: só registrar, sem mudar a visibilidade.
  JanelaNaoEscondeu(String),
  /// O pedido de esconder a janela foi aceito, o que ainda não prova que ela saiu de vista.
  ConferirEscondida,
  /// Fato de uma janela de live (navegação, processo). O número é a ficha do núcleo.
  Live(u64, Fato),
  /// A janela de uma live não existe mais (a pessoa a fechou, o Windows, ou o próprio app).
  LiveFechou(u64),
  /// Resposta de um script na página da live, pelo número da operação.
  LiveRespondeu(u64, u64, Option<String>),
  /// A limpeza dos dados de login das Lives terminou.
  LivesLimpas(Result<(), String>),
  /// A pessoa respondeu à janela de sair da Twitch e da Kick.
  SaidaLives(u64, bool),
}

/// Uma janela de live (ou de entrada). Quem decide o que ela faz é `aberta`.
pub struct Live {
  pub janela: Window,
  pub vista: Vista,
  /// A janela inteira, com a moldura, e não só o quadro da página.
  pub quadro: Quadro,
  aberta: Aberta,
  poupar_dados: Arc<AtomicBool>,
  /// "twitch", "kick" ou "outra": só isto da live sai no relatório de memória. Nunca o canal.
  plataforma: &'static str,
  /// Janela de entrada (login): aparece para a pessoa e fica no nível normal de memória.
  entrada: bool,
  /// O nível de memória que o WebView2 aceitou para ela (None: não aceitou, ou ainda não foi pedido).
  nivel: Option<Nivel>,
}

impl Live {
  pub fn pronta(&self) -> bool {
    self.aberta.pronta()
  }
}

/// Faz, na thread da janela, o que `ponte::live` pede. Nunca usar da própria thread da janela.
#[derive(Clone)]
pub struct JanelasDoWindows(AppHandle);

impl JanelasDoWindows {
  fn na_janela<T: Send + 'static>(&self, f: impl FnOnce() -> T + Send + 'static) -> Option<T> {
    let (tx, rx) = mpsc::channel();
    self.0.run_on_main_thread(move || drop(tx.send(f()))).ok()?;
    rx.recv_timeout(PRAZO_DE_ESCONDER).ok()
  }
}

impl Quadros for JanelasDoWindows {
  fn existe(&self, q: Quadro) -> bool {
    sistema::live_existe(q)
  }
  fn destruir(&self, q: Quadro) {
    self.na_janela(move || sistema::destruir_live(q));
  }
  fn esconder(&self, q: Quadro) -> bool {
    self.na_janela(move || !sistema::live_existe(q) || sistema::esconder(&[q.janela], true).is_ok()) == Some(true)
  }
}

/// Só na conferência automática: põe as páginas sintéticas na webview da live, antes de qualquer trava.
pub type Ensaio = Arc<dyn Fn(&Webview) -> Result<(), String> + Send + Sync>;

/// Uma conta ou uma tela, com a regra do que pode abrir e o que já foi mandado para ela.
pub struct Vista {
  pub webview: Webview,
  politica: Arc<Mutex<Politica>>,
  /// A navegação da página que ainda não terminou.
  em_curso: Arc<EmCurso>,
  /// As travas estão ligadas. Sem isto a página não abre.
  pub protegida: AtomicBool,
  /// A página caiu desde a última vez que abriu.
  caiu: AtomicBool,
  /// A webview está aparecendo (o modo econômico visual esconde as contas com a janela fora de vista).
  aparecendo: AtomicBool,
  area: Mutex<Option<Area>>,
  ultimo_estado: Mutex<String>,
  /// A janela do Windows que contém a página. É a mesma até o app fechar.
  quadro: OnceLock<isize>,
  /// O nível de memória que o WebView2 aceitou por último (None: ainda não pedido, ou recusado).
  nivel: Mutex<Option<Nivel>>,
  /// Na última organização, a página estava na área visível de uma janela à vista.
  a_vista: AtomicBool,
}

/// O relatório flutuante: a única tela com janela própria. Cada abertura cria uma nova.
pub struct Relatorio {
  pub janela: Window,
  pub vista: Vista,
  /// `janela`, para o Windows.
  quadro: isize,
}

pub struct Contexto {
  pub app: AppHandle,
  pub janela: Window,
  pub contas: Vec<Vista>,
  pub telas: Vec<(Tela, Vista)>,
  pub base: PathBuf,
  argumentos: String,
  relatorio: Vaga<Arc<Relatorio>>,
  nucleo: Mutex<Nucleo>,
  /// Para onde vão as respostas das consultas às páginas.
  pedidos: Mutex<Sender<Pedido>>,
  /// Último tamanho com a janela normal (nem maximizada, nem minimizada).
  normal: Mutex<Option<[i64; 4]>>,
  fechando: AtomicBool,
  janela_na_fila: AtomicBool,
  relatorio_na_fila: AtomicBool,
  /// Resposta de um pedido demorado, a caminho da thread que vai atendê-lo.
  adiada: Mutex<Option<Resposta>>,
  /// Telas esperando um `Efeito::Responder`.
  esperas: Mutex<HashMap<u64, Resposta>>,
  notificacoes: Sender<Ordem>,
  internet: Arc<Internet>,
  trava: Arc<Trava>,
  bandeja: Mutex<Option<TrayIcon>>,
  bandeja_ativa: AtomicBool,
  maximizar_ao_mostrar: AtomicBool,
  /// A segunda abertura já está na fila.
  marca_na_fila: AtomicBool,
  titulo: Mutex<String>,
  /// Relatórios que o app mandou fechar e não obedeceram. Ao travar, precisam sumir como o resto.
  relatorios_presos: Mutex<Vec<(Window, isize)>>,
  /// As janelas das lives, pela ficha do núcleo.
  pub lives: Mutex<HashMap<u64, Live>>,
  /// As que o app mandou fechar e o Windows ainda não confirmou.
  pub saindo: Saindo,
  /// O navegador das lives tem a pasta e os argumentos dele.
  argumentos_lives: String,
  /// O processo principal do navegador das lives, da última janela criada.
  processo_lives: Mutex<Option<sistema::Espera>>,
  limpezas: AtomicU64,
  /// A última medida do navegador das lives, e quando chegou.
  medida_lives: Mutex<Option<(Instant, MedidaLives)>>,
  ensaio: Option<Ensaio>,
  /// Só na conferência automática: onde procurar os navegadores instalados, no lugar das pastas da pessoa.
  navegadores: Option<PathBuf>,
  /// A pasta do navegador das telas (e do relatório): a das contas, ou uma só delas se as contas aceitam extensões.
  pasta_telas: &'static str,
  /// As alavancas de memória valem nesta abertura (`ponte::memoria`; desligadas por `POKEIDLE_RAM=padrao`).
  alavancas: bool,
  /// O WebView2 já recusou um nível de memória: o registro avisa uma vez só.
  nivel_recusado: AtomicBool,
  inicio: Instant,
}

struct Fila(Mutex<Sender<Pedido>>);

/// O único comando que existe. Três conferências independentes: a permissão do Tauri (capabilities/telas.json), o nome
/// da webview e o endereço que ela tem agora. A página do jogo não passa em nenhuma.
#[tauri::command]
async fn comando(webview: Webview, fila: State<'_, Fila>, nome: String, valor: Value, tem_valor: bool) -> Result<Value, String> {
  let tela = Tela::de_rotulo(webview.label()).filter(|t| webview.url().is_ok_and(|u| t.endereco_confere(u.as_str())));
  let tela = tela.ok_or("Origem inválida")?;
  let (resposta, chegou) = mpsc::channel();
  let sem_prazo = DEMORADOS.contains(&nome.as_str()) || ESPERAM.contains(&nome.as_str());
  let pedido = Pedido::Comando { tela, nome, valor: tem_valor.then_some(valor), feito_em: Instant::now(), resposta };
  let enviado = fila.0.lock().map(|f| f.send(pedido).is_ok()).unwrap_or(false);
  if !enviado {
    return Err("O app está fechando.".into());
  }
  let esperar = move || if sem_prazo { chegou.recv().ok() } else { chegou.recv_timeout(prazo::RESPOSTA).ok() };
  tauri::async_runtime::spawn_blocking(esperar).await.ok().flatten().ok_or(prazo::VENCIDO)?
}

impl Vista {
  fn nova(webview: Webview, politica: Arc<Mutex<Politica>>) -> Vista {
    Vista {
      webview,
      politica,
      em_curso: Arc::default(),
      protegida: AtomicBool::new(false),
      caiu: AtomicBool::new(false),
      aparecendo: AtomicBool::new(true),
      area: Mutex::default(),
      ultimo_estado: Mutex::default(),
      quadro: OnceLock::new(),
      nivel: Mutex::default(),
      a_vista: AtomicBool::new(false),
    }
  }

  /// Pede o nível de memória só quando muda. Devolve o erro do WebView2, se ele recusou; aí o próximo pedido tenta de novo.
  fn pedir_nivel(&self, nivel: Nivel) -> Result<(), String> {
    let Ok(mut atual) = self.nivel.lock() else { return Ok(()) };
    if *atual == Some(nivel) {
      return Ok(());
    }
    let r = navegador::nivel_de_memoria(&self.webview, nivel == Nivel::Baixo);
    *atual = r.is_ok().then_some(nivel);
    r
  }

  fn nivel(&self) -> Option<Nivel> {
    self.nivel.lock().ok().and_then(|n| *n)
  }

  /// Mostra ou esconde a webview; só chama o WebView2 quando muda, para não mexer no que já está certo.
  fn definir_visivel(&self, visivel: bool) -> Result<(), String> {
    if self.aparecendo.swap(visivel, Ordering::SeqCst) == visivel {
      return Ok(());
    }
    let r = if visivel { self.webview.show() } else { self.webview.hide() };
    if let Err(e) = r {
      self.aparecendo.store(!visivel, Ordering::SeqCst);
      return Err(e.to_string());
    }
    Ok(())
  }

  fn regra(&self, p: Politica) {
    if let Ok(mut atual) = self.politica.lock() {
      *atual = p;
    }
  }

  pub fn quadro(&self) -> Result<isize, String> {
    if let Some(q) = self.quadro.get() {
      return Ok(*q);
    }
    navegador::quadro(&self.webview).map(|(q, _)| *self.quadro.get_or_init(|| q))
  }

  /// Manda o estado para a tela, se mudou desde o último envio.
  fn receber(&self, estado: String) {
    if estado == "null" {
      return; // Nada para esta tela agora (ver Nucleo::publicacao).
    }
    let Ok(mut ultimo) = self.ultimo_estado.lock() else { return };
    if *ultimo != estado && self.webview.eval(format!("window.__pokeReceber?.('state', {estado})")).is_ok() {
      *ultimo = estado;
    }
  }

  fn navegar(&self, endereco: &str) -> Result<(), String> {
    let u = tauri::Url::parse(endereco).map_err(|e| e.to_string())?;
    self.webview.navigate(u).map_err(|e| e.to_string()) // As travas conferem de novo.
  }

  /// Fora da área visível, mantém o tamanho: o jogo não se reorganiza à toa.
  fn colocar(&self, area: Option<Area>, fora: f64) {
    let Ok(mut ultima) = self.area.lock() else { return };
    let tamanho = area.or(*ultima).unwrap_or(Area { x: 0.0, y: 0.0, largura: 400.0, altura: 300.0 });
    let nova = area.unwrap_or(Area { x: fora, y: 0.0, ..tamanho });
    if *ultima != Some(nova) {
      let lugar = Rect { position: LogicalPosition::new(nova.x, nova.y).into(), size: LogicalSize::new(nova.largura, nova.altura).into() };
      if self.webview.set_bounds(lugar).is_ok() {
        *ultima = Some(nova);
      }
    }
  }
}

impl Contexto {
  pub fn dona(&self) -> Dona {
    Dona(self.janela.hwnd().map(|h| h.0 as isize).unwrap_or(0))
  }

  /// Põe um pedido na fila sem esperar resposta (eventos da janela e da bandeja).
  fn avisar(&self, pedido: Pedido) {
    if let Ok(fila) = self.pedidos.lock() {
      let _ = fila.send(pedido);
    }
  }

  pub fn nucleo(&self) -> MutexGuard<'_, Nucleo> {
    self.nucleo.lock().unwrap_or_else(|e| e.into_inner())
  }

  pub fn tela(&self, t: Tela) -> &Vista {
    &self.telas.iter().find(|(x, _)| *x == t).expect("as telas da janela são criadas em abrir()").1
  }

  /// O relatório flutuante, se estiver aberto.
  pub fn relatorio(&self) -> Option<Arc<Relatorio>> {
    self.relatorio.ver()
  }

  /// Põe na fila o que a página da conta contar.
  fn ouvinte(&self, i: usize) -> Ouvinte {
    let fila = Mutex::new(self.pedidos.lock().unwrap_or_else(|e| e.into_inner()).clone());
    Arc::new(move |fato| {
      let _ = fila.lock().map(|f| f.send(Pedido::Pagina(i, fato)));
    })
  }

  /// Abre a janela de salvar fora da fila: o app continua funcionando com ela aberta.
  fn escolher_arquivo(&self, operacao: u64, d: Dialogo) {
    let (dona, fila) = (self.dona(), self.pedidos.lock().unwrap_or_else(|e| e.into_inner()).clone());
    let (Some(resposta), promessa) = (self.tomar_adiada(), self.trava.prometer()) else { return };
    std::thread::spawn(move || {
      let escolha = promessa.as_ref().and_then(|p| sistema::cumprir(p, || sistema::escolher_arquivo(dona, &d)));
      let _ = fila.send(Pedido::Escolheu(operacao, escolha.unwrap_or_else(|| Err("o app foi bloqueado antes".into())), resposta));
    });
  }

  /// Abre a janela de salvar ou de abrir do backup fora da fila: o app continua funcionando com ela aberta.
  fn escolher_arquivo_backup(&self, operacao: u64, abrir: bool, d: Dialogo) {
    let (dona, fila) = (self.dona(), self.pedidos.lock().unwrap_or_else(|e| e.into_inner()).clone());
    let (Some(resposta), promessa) = (self.tomar_adiada(), self.trava.prometer()) else { return };
    std::thread::spawn(move || {
      let escolha = promessa.as_ref().and_then(|p| {
        sistema::cumprir(p, || if abrir { sistema::abrir_arquivo(dona, &d) } else { sistema::escolher_arquivo(dona, &d) })
      });
      let _ = fila.send(Pedido::EscolheuBackup(operacao, escolha.unwrap_or_else(|| Err("o app foi bloqueado antes".into())), resposta));
    });
  }

  /// "Reiniciar agora" depois de aplicar um backup: como fechar, espera o WebView2 gravar os cookies e sair, e abre de
  /// novo. Sem gravar a posição da janela nem as preferências: o backup aplicado já está no disco.
  fn reiniciar_para_backup(&self) {
    if self.fechando.swap(true, Ordering::SeqCst) {
      return;
    }
    if let Ok(mut b) = self.bandeja.lock() {
      *b = None;
    }
    let _ = self.app.remove_tray_by_id("bandeja");
    self.bandeja_ativa.store(false, Ordering::SeqCst);
    {
      let mut n = self.nucleo();
      n.encerrar();
      if n.protegido() {
        self.trava.encerrar();
        let _ = self.notificacoes.send(Ordem::Recolher);
      }
    }
    soltar_janelas(self);
    self.app.restart();
  }

  fn abrir_navegador(&self, endereco: String) {
    let Some(resposta) = self.tomar_adiada() else { return };
    if self.nucleo().bloqueado() {
      let _ = resposta.send(Err("Aplicativo bloqueado.".into()));
      return;
    }
    std::thread::spawn(move || resposta.send(sistema::abrir_no_navegador(&endereco).map(|_| Value::Null)));
  }

  fn tomar_adiada(&self) -> Option<Resposta> {
    self.adiada.lock().ok().and_then(|mut a| a.take())
  }

  /// Escolhe a pasta, se for o caso, e copia a /hunt, fora da fila: o app continua funcionando.
  fn preparar_extensao(&self, operacao: u64, qual: Qual, escolher: bool) {
    let (dona, trava, base, navegadores) = (self.dona(), self.trava.clone(), self.base.clone(), self.navegadores.clone());
    let fila = self.pedidos.lock().unwrap_or_else(|e| e.into_inner()).clone();
    std::thread::spawn(move || {
      let env = |nome: &str| match &navegadores {
        Some(p) => Some(p.join(nome).to_string_lossy().into_owned()),
        None => std::env::var(nome).ok(),
      };
      let titulo = format!("Pasta da extensão {} (com manifest.json)", qual.titulo());
      let origem = if escolher {
        // Travado, ou com a janela fechada pelo bloqueio, é como desistir.
        let escolha = trava.prometer().and_then(|p| sistema::cumprir(&p, || sistema::escolher_pasta(dona, &titulo)));
        escolha.unwrap_or(Ok(None)).map(|p| p.map(Origem::Pasta))
      } else {
        Ok(Some(Origem::Navegador))
      };
      let r = origem.and_then(|o| o.map(|o| extensoes::preparar(&base, qual, o, &env, sistema::nomes_do_arquivo).map(Box::new)).transpose());
      let _ = fila.send(Pedido::ExtensaoPreparada(operacao, r));
    });
  }

  /// Executa o que o núcleo decidiu. Só a thread de trabalho chama.
  fn aplicar(&self) {
    let mut de_novo = false;
    let (efeitos, travado) = {
      let mut n = self.nucleo();
      (n.tomar_efeitos(), n.bloqueado())
    };
    for e in efeitos {
      match e {
        // Ao travar, vem antes de todos os outros (ver Nucleo::tomar_efeitos). A autorização já caiu em Trava::travar.
        Efeito::CancelarEnvios(fichas) if travado => {
          if !self.internet.cancelar_ate(&fichas, PRAZO_DO_CORTE) {
            self.nucleo().anotar("aviso", "bloqueio", "Um envio ao celular já estava dentro do Windows ao bloquear, e a chamada não voltou em 2 s.");
          }
        }
        Efeito::Esconder(esconder) => {
          if esconder {
            self.por_titulo(TITULO); // O de antes pode ter o número de uma conta e um site.
          }
          let r = self.esconder(esconder);
          let minimizar = {
            let mut n = self.nucleo();
            n.escondeu(esconder, r);
            n.tomar_minimizar()
          };
          if minimizar {
            self.minimizar();
          }
        }
        Efeito::Minimizar => self.minimizar(),
        Efeito::Organizar => self.organizar(),
        Efeito::Publicar => self.publicar(),
        Efeito::Abrir(i) if self.contas[i].protegida.load(Ordering::SeqCst) => {
          let inicio = navegacao::inicio(self.nucleo().config());
          self.contas[i].regra(Politica::Conta);
          let _ = self.contas[i].navegar(&inicio);
        }
        // Sem as travas a conta não abre, nem quando a pessoa a desliga e liga de novo.
        Efeito::Abrir(i) => {
          self.nucleo().conta_sem_protecao(i, "não ligaram ao abrir o app");
          self.publicar();
        }
        Efeito::Fechar(i) => {
          self.contas[i].regra(Politica::Vazia);
          let _ = self.contas[i].navegar("about:blank");
        }
        Efeito::Recarregar { conta, sem_cache } => {
          if let Err(e) = self.recarregar(conta, sem_cache) {
            self.nucleo().recarga_falhou(conta, &e);
          }
        }
        Efeito::Som { conta, mudo } => self.anotar_falha("som", navegador::definir_som(&self.contas[conta].webview, mudo)),
        Efeito::Zoom { conta, fator } => drop(self.contas[conta].webview.set_zoom(fator)),
        Efeito::FocarConta(i) => drop(self.contas[i].webview.set_focus()),
        Efeito::FocarTela(t) => drop(self.tela(t).webview.set_focus()),
        Efeito::Consultar { conta, ficha } => navegador::consultar(&self.contas[conta].webview, ficha, self.contas[conta].em_curso.clone(), self.ouvinte(conta)),
        Efeito::MostrarJanela => {
          if self.mostrar() {
            self.mudar_visibilidade(true);
          }
        }
        Efeito::AbrirPasta(p) => sistema::abrir_no_explorador(&p),
        Efeito::AbrirRelatorio => {
          if let Err(e) = self.abrir_relatorio() {
            self.fechar_relatorio();
            self.nucleo().relatorio_nao_abriu(&e);
            self.publicar();
          }
        }
        Efeito::FecharRelatorio => self.fechar_relatorio(),
        Efeito::Medir => self.medir(),
        Efeito::Notificar(n) => {
          let _ = self.notificacoes.send(Ordem::Mostrar(n));
        }
        Efeito::RecolherNotificacoes => drop(self.notificacoes.send(Ordem::Recolher)),
        Efeito::FecharDialogos => sistema::fechar_dialogos(self.trava.clone()),
        Efeito::LimparSenhas => {
          for t in [Tela::Principal, Tela::Bloqueio] {
            let _ = self.tela(t).webview.eval("window.__pokeReceber?.('senhas')");
          }
        }
        Efeito::Enviar(d) => {
          let (ficha, fila) = (d.ficha, self.pedidos.lock().unwrap_or_else(|e| e.into_inner()).clone());
          self.internet.enviar(d, move |r| drop(fila.send(Pedido::Enviado(ficha, r))));
        }
        Efeito::CancelarEnvios(fichas) => self.internet.cancelar(&fichas),
        // Fora da fila: outro programa pode estar segurando a área de transferência.
        Efeito::CopiarTexto { espera, texto, geracao } => {
          let (dona, fila, trava) = (self.dona(), self.pedidos.lock().unwrap_or_else(|e| e.into_inner()).clone(), self.trava.clone());
          std::thread::spawn(move || drop(fila.send(Pedido::Copiou(espera, sistema::copiar_para_area(dona, &texto, || trava.vale(geracao))))));
        }
        Efeito::Responder { espera, resposta } => {
          if let Some(quem) = self.esperas.lock().ok().and_then(|mut e| e.remove(&espera)) {
            let _ = quem.send(resposta);
          }
        }
        Efeito::EscolherArquivo { operacao, dialogo } => self.escolher_arquivo(operacao, dialogo),
        Efeito::EscolherArquivoBackup { operacao, abrir, dialogo } => self.escolher_arquivo_backup(operacao, abrir, dialogo),
        Efeito::Reiniciar => self.reiniciar_para_backup(),
        Efeito::AbrirNavegador(endereco) => self.abrir_navegador(endereco),
        Efeito::PublicarMedida => self.publicar_em(|t| matches!(t, Tela::Rodape | Tela::Relatorio)),
        Efeito::ManterAcordado(ligado) => {
          let r = sistema::manter_acordado(ligado);
          self.nucleo().manter_acordado_resultado(ligado, r);
        }
        Efeito::Bandeja(ligada) => self.sincronizar_bandeja(ligada),
        Efeito::AbrirLive { ficha, alvo, url, entrada, quality160, opcoes } => {
          if let Err(e) = self.abrir_live(ficha, &alvo, &url, entrada, quality160, opcoes.as_ref()) {
            self.nucleo().lives_fechou(ficha, FechamentoDeLive { failed: true, ..Default::default() });
            self.anotar_falha("abrir a janela da live", Err(e));
          }
        }
        Efeito::FecharLive(janela) => self.fechar_live(janela),
        Efeito::OpcoesLive { janela, config } => self.na_live(janela, |l, agora| {
          l.poupar_dados.store(config["saveData"] == true, Ordering::SeqCst); // Só as lives recebem opções; a entrada, não.
          l.aberta.opcoes(&config, agora)
        }),
        Efeito::LerLive { janela, pedido } => self.na_live(janela, |l, agora| l.aberta.ler(pedido, agora)),
        Efeito::SeguirLive { janela, pedido } => self.na_live(janela, |l, agora| l.aberta.seguir(pedido, agora)),
        Efeito::SaldoLive { janela, pedido, ate } => self.na_live(janela, |l, agora| l.aberta.saldo(pedido, ate, agora)),
        Efeito::RecarregarLive(janela) => self.na_live(janela, |l, agora| l.aberta.recarregar(agora)),
        Efeito::PerguntarSaidaLives { espera } => self.perguntar_saida_lives(espera),
        Efeito::LimparLives => self.limpar_lives(),
        Efeito::PrepararExtensao { operacao, qual, escolher } => self.preparar_extensao(operacao, qual, escolher),
        // Cada um destes decide o passo seguinte: a tela só recebe a resposta com todos feitos.
        Efeito::AcertarExtensoes { conta, pastas, recarregar } => {
          let (quais, pastas): (Vec<_>, Vec<_>) = pastas.into_iter().unzip();
          let r = navegador::acertar_extensoes(&self.contas[conta].webview, &pastas);
          self.nucleo().extensoes_acertadas(conta, &quais, recarregar, r);
          de_novo = true;
        }
        Efeito::TrocarExtensao(qual) => {
          self.nucleo().trocar_extensao(qual);
          de_novo = true;
        }
        Efeito::ConcluirExtensao(qual) => {
          self.nucleo().concluir_extensao(qual);
          de_novo = true;
        }
        Efeito::ApagarExtensao(qual) => {
          self.nucleo().apagar_extensao(qual);
          de_novo = true;
        }
      }
    }
    if de_novo {
      self.aplicar();
    }
  }

  pub fn windows(&self) -> JanelasDoWindows {
    JanelasDoWindows(self.app.clone())
  }

  fn agora(&self) -> f64 {
    self.inicio.elapsed().as_secs_f64() * 1000.0
  }

  pub fn lives(&self) -> MutexGuard<'_, HashMap<u64, Live>> {
    self.lives.lock().unwrap_or_else(|e| e.into_inner())
  }

  /// Uma janela escondida no navegador das lives, com a página VAZIA. Só volta com sucesso depois de o WebView2 confirmar todas
  /// as travas, o silêncio e a própria página vazia. Até aqui nada pôde ir à rede; em qualquer falha a janela sai.
  /// Os fatos da página só vão para `ouvinte` depois que `escutar` for ligado.
  fn janela_de_live(&self, ficha: u64, titulo: &str, barra: bool, poupar_dados: Arc<AtomicBool>, escutar: Arc<AtomicBool>, ouvinte: Ouvinte) -> Result<(Window, Vista, Quadro), String> {
    let e = |e: tauri::Error| e.to_string();
    if self.fechando.load(Ordering::SeqCst) {
      return Err("o app está fechando".into());
    }
    // Sem nenhuma janela, o navegador das lives está saindo. Uma nova que nascesse no meio disso falharia (medido na CI).
    if self.lives().is_empty() {
      if let Some(saindo) = self.processo_lives.lock().ok().and_then(|mut p| p.take()) {
        saindo.sair(PRAZO_DO_NAVEGADOR_DAS_LIVES);
      }
    }
    let tamanho = LogicalSize::new(800.0, 600.0);
    let rotulo = if ficha < FICHA_DE_LIMPEZA { format!("live-janela-{ficha}") } else { format!("lives-limpeza-{ficha}") };
    let janela = WindowBuilder::new(&self.app, rotulo).title(titulo).inner_size(tamanho.width, tamanho.height).visible(false).skip_taskbar(!barra).build().map_err(e)?;
    let quadro = janela.hwnd().map(|h| Quadro { janela: h.0 as isize, ficha }).map_err(e).and_then(|q| sistema::marcar_live(q).map(|_| q));
    let quadro = quadro.inspect_err(|_| drop(janela.destroy()))?;
    let montar = || -> Result<Vista, String> {
      let molde = Molde { janela: &janela, base: &self.base, pasta: PASTA_LIVES, extensoes: false, argumentos: &self.argumentos_lives, tamanho };
      let vista = molde.vista(&format!("live-{ficha}"), vazia(), PERFIL_LIVES, Politica::Vazia, |b| b).map_err(e)?;
      if let Ok(mut p) = self.processo_lives.lock() {
        *p = navegador::processo_do_navegador(&vista.webview).ok().and_then(sistema::Espera::de);
      }
      if let Some(ensaio) = &self.ensaio {
        ensaio(&vista.webview)?;
      }
      let (terminou, vazia) = mpsc::channel();
      let na_pagina: Ouvinte = Arc::new(move |fato| {
        if escutar.load(Ordering::SeqCst) {
          ouvinte(fato);
        } else if let Fato::Terminou { carga, endereco } = fato {
          let _ = terminou.send(matches!(carga, Carga::Abriu { .. }) && endereco == VAZIA);
        }
      });
      navegador::proteger(&vista.webview, vista.politica.clone(), vista.em_curso.clone(), na_pagina.clone())?;
      navegador::proteger_live(&vista.webview, vista.politica.clone(), poupar_dados, na_pagina)?;
      // Abrir a página vazia de novo prova que os avisos de navegação já chegam, e encerra a que nasceu com a webview.
      vista.navegar(VAZIA)?;
      if vazia.recv_timeout(PRAZO_DA_TRAVA) != Ok(true) {
        return Err("a página vazia não confirmou as travas".into());
      }
      if !navegador::sem_som(&vista.webview)? {
        return Err("o WebView2 não confirmou a janela sem som".into());
      }
      vista.protegida.store(true, Ordering::SeqCst);
      Ok(vista)
    };
    let vista = montar().inspect_err(|_| self.destruir_janela(&janela, quadro))?;
    Ok((janela, vista, quadro))
  }

  /// Cria a janela da live escondida (ou de entrada, visível). O endereço só abre no fim, com tudo confirmado.
  fn abrir_live(&self, ficha: u64, alvo: &Value, url: &str, entrada: bool, quality160: bool, opcoes: Option<&Value>) -> Result<(), String> {
    if self.nucleo().bloqueado() {
      return Err("o app foi bloqueado antes".into());
    }
    Aberta::nova(alvo, quality160, opcoes, 0.0)?; // Destino que não vale nem cria janela.
    let titulo = format!("{} · Lives", navegacao::nome_do_site(url));
    let poupar_dados = Arc::new(AtomicBool::new(opcoes.is_some_and(|o| o["saveData"] == true)));
    let escutar = Arc::new(AtomicBool::new(false));
    let fila = self.pedidos.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let ouvinte: Ouvinte = Arc::new(move |fato| drop(fila.send(Pedido::Live(ficha, fato))));
    let (janela, vista, quadro) = self.janela_de_live(ficha, &titulo, entrada, poupar_dados.clone(), escutar.clone(), ouvinte)?;
    // Só agora o prazo da página começa a contar.
    let (aberta, passos) = Aberta::nova(alvo, quality160, opcoes, self.agora()).inspect_err(|_| self.destruir_janela(&janela, quadro))?;
    vista.regra(Politica::Live(JanelaDeLive::nova(alvo.clone())));
    // Antes de abrir o endereço: a live escondida já nasce pedindo pouca memória. A entrada aparece e fica no normal.
    let pedido = memoria::nivel_da_live(self.alavancas, entrada);
    let r = vista.pedir_nivel(pedido);
    let nivel = r.is_ok().then_some(pedido);
    self.nivel_recusado(r);
    escutar.store(true, Ordering::SeqCst);
    // Já na lista antes de aparecer ou abrir: travar, sair e fechar o app a encontram.
    self.lives().insert(ficha, Live { janela, vista, quadro, aberta, poupar_dados, plataforma: memoria::plataforma(alvo), entrada, nivel });
    self.passos_da_live(ficha, passos);
    Ok(())
  }

  /// Conta um fato à live e faz o que ela responder. Uma que já fechou não ouve mais nada.
  fn na_live(&self, ficha: u64, f: impl FnOnce(&mut Live, f64) -> Vec<Passo>) {
    let agora = self.agora();
    let passos = self.lives().get_mut(&ficha).map(|l| f(l, agora)).unwrap_or_default();
    self.passos_da_live(ficha, passos);
  }

  fn passos_da_live(&self, ficha: u64, passos: Vec<Passo>) {
    for p in passos {
      let feito = match p {
        Passo::Fechou(f) => {
          self.fechar_live(ficha);
          self.nucleo().lives_fechou(ficha, f);
          Ok(())
        }
        Passo::Leu { pedido, resposta } => {
          self.nucleo().lives_leu(pedido, resposta);
          Ok(())
        }
        Passo::Premiou { pedido, resposta } => {
          self.nucleo().lives_premiou(pedido, resposta);
          Ok(())
        }
        Passo::Seguiu { pedido, resposta } => {
          self.nucleo().lives_seguiu(pedido, resposta);
          Ok(())
        }
        Passo::Pronta => {
          self.nucleo().lives_pronta(ficha);
          Ok(())
        }
        Passo::Destruir => {
          self.fechar_live(ficha);
          Ok(())
        }
        outro => {
          let geracao = self.trava.geracao();
          let travado = self.nucleo().bloqueado();
          let lives = self.lives();
          let Some(l) = lives.get(&ficha) else { return };
          match outro {
            Passo::Executar { .. } if travado => Ok(()), // A janela já vai fechar.
            Passo::Mostrar if travado => Err("o app foi bloqueado antes".into()),
            Passo::Mostrar => l.janela.show().map_err(|e| e.to_string()),
            Passo::Titulo(t) => {
              let _ = l.janela.set_title(&format!("{t} · Lives"));
              Ok(())
            }
            Passo::Navegar(url) => l.vista.navegar(&url),
            Passo::Recarregar => l.vista.webview.reload().map_err(|e| e.to_string()),
            Passo::Executar { op, script, licenca } => {
              let fila = self.pedidos.lock().unwrap_or_else(|e| e.into_inner()).clone();
              let trava = self.trava.clone();
              navegador::script_da_live(&l.vista.webview, script, move || trava.vale(geracao) && licenca.as_ref().is_none_or(Licenca::vale), Box::new(move |r| drop(fila.send(Pedido::LiveRespondeu(ficha, op, r)))));
              Ok(())
            }
            _ => Ok(()),
          }
        }
      };
      if let Err(e) = feito {
        // Uma parte não obedeceu: a janela fecha e a falha chega à tela, em vez de ficar pela metade.
        self.anotar_falha("a janela da live", Err(e));
        return self.na_live(ficha, |l, agora| l.aberta.caiu(agora));
      }
    }
  }

  /// Tira a live da lista e destrói a janela dela.
  fn fechar_live(&self, ficha: u64) {
    let saiu = self.lives().remove(&ficha);
    if let Some(l) = saiu {
      self.destruir_janela(&l.janela, l.quadro);
    }
  }

  /// O Tauri só confirma que recebeu o pedido. Quem diz que a janela acabou é o Windows; a que ele não destruir some da tela
  /// e continua em `saindo`, onde o app insiste.
  fn destruir_janela(&self, janela: &Window, quadro: Quadro) {
    self.saindo.entrou(quadro);
    let _ = janela.destroy();
    let fim = Instant::now() + PRAZO_DE_DESTRUIR;
    while sistema::live_existe(quadro) && Instant::now() < fim {
      std::thread::sleep(Duration::from_millis(10));
    }
    if self.saindo.conferir(&self.windows()) > 0 {
      self.anotar_falha("fechar uma janela das lives", Err("ela ficou escondida, e o app continua tentando".into()));
    }
  }

  /// Uma vez por volta da fila: prazos das páginas e janelas que faltam sair.
  fn vigiar_lives(&self) {
    let fichas: Vec<u64> = self.lives().keys().copied().collect();
    for ficha in fichas {
      self.na_live(ficha, |l, agora| l.aberta.venceu(agora));
    }
    if !self.saindo.quais().is_empty() {
      self.saindo.conferir(&self.windows());
    }
  }

  /// A pergunta de sair das plataformas, fora da fila: o app segue até a pessoa responder.
  fn perguntar_saida_lives(&self, espera: u64) {
    let (dona, fila, trava) = (self.dona(), self.pedidos.lock().unwrap_or_else(|erro| erro.into_inner()).clone(), self.trava.clone());
    std::thread::spawn(move || {
      let saiu = trava
        .prometer()
        .and_then(|promessa| {
          sistema::cumprir(&promessa, || {
            sistema::confirmar_com_cuidado(
              dona,
              "Sair da Twitch e da Kick nas Lives do app?\n\nAs lives serão fechadas e os dados locais de login das duas plataformas serão apagados. As contas do jogo não serão alteradas.",
            )
          })
        })
        .unwrap_or(false);
      let _ = fila.send(Pedido::SaidaLives(espera, saiu));
    });
  }

  /// Fora da fila: apaga os dados do perfil das Lives; o fim volta por [`Pedido::LivesLimpas`].
  fn limpar_lives(&self) {
    let Some(ctx) = self.app.try_state::<Arc<Contexto>>().map(|c| c.inner().clone()) else { return };
    std::thread::spawn(move || {
      let fim = Instant::now() + PRAZO_DE_SAIR;
      let faltam = || ctx.lives().len() + ctx.saindo.conferir(&ctx.windows());
      let esperar = || {
        std::thread::sleep(Duration::from_millis(200));
        Instant::now() < fim
      };
      let r = live::sair(faltam, esperar, || ctx.apagar_dados_das_lives());
      ctx.avisar(Pedido::LivesLimpas(r));
    });
  }

  /// Uma janela vazia e escondida, só para alcançar o perfil. Nada abre nela.
  fn apagar_dados_das_lives(&self) -> Result<(), String> {
    let ficha = FICHA_DE_LIMPEZA + self.limpezas.fetch_add(1, Ordering::SeqCst);
    let (janela, vista, quadro) = self.janela_de_live(ficha, "Lives", false, Arc::default(), Arc::default(), Arc::new(|_| {}))?;
    let r = navegador::limpar_dados_lives(&vista.webview);
    self.destruir_janela(&janela, quadro);
    r
  }

  /// Esconde do Windows, e não só da área visível, todas as páginas fora a da senha e o relatório, que fecha em seguida.
  /// `Ok` só depois de a janela conferir cada uma: não depende do tamanho nem do lugar delas, que mudam sem confirmação.
  fn esconder(&self, esconder: bool) -> Result<(), String> {
    let (mut quadros, mut falhou) = (Vec::new(), None);
    for v in self.contas.iter().chain(self.telas.iter().filter(|(t, _)| *t != Tela::Bloqueio).map(|(_, v)| v)) {
      match v.quadro() {
        Ok(q) => quadros.push(q),
        Err(e) => falhou = Some(e),
      }
    }
    if let Some(r) = self.relatorio().filter(|_| esconder) {
      quadros.push(r.quadro);
    }
    if let (true, Ok(mut presos)) = (esconder, self.relatorios_presos.lock()) {
      quadros.extend(presos.iter().map(|(_, q)| *q));
      presos.retain(|(janela, _)| janela.destroy().is_err());
    }
    // As janelas das lives e as que ainda não saíram também somem ao travar. Só as que ainda são nossas: o Windows
    // reaproveita os números.
    if esconder {
      let abertas: Vec<Quadro> = self.lives().values().map(|l| l.quadro).collect();
      quadros.extend(abertas.into_iter().chain(self.saindo.quais()).filter(|q| sistema::live_existe(*q)).map(|q| q.janela));
    }
    let (tx, rx) = mpsc::channel();
    // Se a janela só atender depois do prazo, ainda atende na ordem: esconder nunca passa na frente de um mostrar mais novo.
    self.app.run_on_main_thread(move || drop(tx.send(sistema::esconder(&quadros, esconder)))).map_err(|e| e.to_string())?;
    rx.recv_timeout(PRAZO_DE_ESCONDER).map_err(|_| "a janela não respondeu a tempo".to_string())??;
    falhou.map_or(Ok(()), Err)
  }

  /// Escondida na bandeja, a janela já está fora da tela: minimizar a traria para a barra de tarefas.
  fn minimizar(&self) {
    if self.janela.is_visible().unwrap_or(true) {
      let _ = self.janela.minimize();
    }
  }

  fn por_titulo(&self, titulo: &str) {
    let Ok(mut atual) = self.titulo.lock() else { return };
    if *atual != titulo && self.janela.set_title(titulo).is_ok() {
      *atual = titulo.into();
    }
  }

  /// Traz a janela para quem a pediu por fora das telas. Travado o app, primeiro as contas somem. Devolve se ela apareceu
  /// POR CAUSA DESTE pedido: com o travar incompleto (esconder e minimizar falharam), a janela pode já estar à vista sem
  /// autorização, e isso não conta como "atendida" — a marca fica e a segunda abertura espera o prazo (revisão de 26/12).
  fn abrir_janela(&self) -> bool {
    let autorizado = self.nucleo().pode_mostrar();
    self.nucleo().pedir_janela();
    self.aplicar();
    self.aplicar(); // O pedido que esperava as contas sumirem.
    autorizado && self.janela.is_visible().unwrap_or(false) && !self.janela.is_minimized().unwrap_or(true)
  }

  fn anotar_falha(&self, o_que: &str, r: Result<(), String>) {
    if let Err(e) = r {
      self.nucleo().anotar("aviso", "janela", &format!("Não foi possível mudar: {o_que} ({e})"));
    }
  }

  fn recarregar(&self, i: usize, sem_cache: bool) -> Result<(), String> {
    let v = &self.contas[i];
    // Página de erro ou vazia não tem o que recarregar: abre o começo do jogo.
    if !v.webview.url().is_ok_and(|u| navegacao::permite(Politica::Conta, u.as_str())) {
      let inicio = navegacao::inicio(self.nucleo().config());
      return v.navegar(&inicio);
    }
    if sem_cache {
      if let Err(e) = navegador::recarregar_sem_cache(&v.webview) {
        return v.webview.reload().map_err(|_| e);
      }
      return Ok(());
    }
    v.webview.reload().map_err(|e| e.to_string())
  }

  fn mostrar(&self) -> bool {
    // Travado e com as contas ainda à vista, a janela espera (ver Nucleo::pedir_janela).
    if !self.nucleo().pode_mostrar() {
      return false;
    }
    if self.maximizar_ao_mostrar.swap(false, Ordering::SeqCst) {
      let _ = self.janela.maximize();
    }
    let apareceu = self.janela.show().and_then(|_| self.janela.unminimize()).and_then(|_| self.janela.set_focus()).is_ok();
    if self.nucleo().bloqueado() {
      let _ = self.tela(Tela::Bloqueio).webview.set_focus();
    }
    apareceu
  }

  fn mudar_visibilidade(&self, visivel: bool) {
    if self.nucleo().janela_visivel(visivel) {
      self.organizar();
      self.publicar();
    }
  }

  fn organizar(&self) {
    let (d, jogos, travado) = {
      let n = self.nucleo();
      (n.desenho(), n.mostrar_jogos(), n.bloqueado())
    };
    // Travado, bem longe, além de escondidas (ver esconder): são duas proteções, e uma não depende da outra.
    let fora = self.medida().filter(|_| !travado).map_or(10_000.0, |(l, _)| l + 50.0);
    // Na dúvida, a janela conta como à vista: memória baixa numa conta que a pessoa está olhando a deixaria lenta.
    let janela_a_vista = self.janela.is_visible().unwrap_or(true) && !self.janela.is_minimized().unwrap_or(false);
    for (v, area) in self.contas.iter().zip(d.contas) {
      let na_tela = area.is_some();
      v.colocar(area, fora);
      if let Some(Err(e)) = jogos.map(|mostrar| v.definir_visivel(mostrar)) {
        self.nucleo().anotar("aviso", "janela", &format!("Não foi possível mostrar ou esconder uma conta ({e})"));
      }
      let a_vista = janela_a_vista && na_tela && !travado && v.aparecendo.load(Ordering::SeqCst);
      v.a_vista.store(a_vista, Ordering::SeqCst);
      self.nivel_recusado(v.pedir_nivel(memoria::nivel_da_conta(self.alavancas, a_vista)));
    }
    for (t, area) in d.telas {
      self.tela(t).colocar(area, fora);
    }
  }

  /// Só a primeira recusa do nível de memória vai para o registro: um WebView2 antigo recusaria todas.
  fn nivel_recusado(&self, r: Result<(), String>) {
    if let Err(e) = r {
      if !self.nivel_recusado.swap(true, Ordering::SeqCst) {
        self.nucleo().anotar("aviso", "memoria", &format!("O WebView2 não aceitou o nível de memória de uma página ({e})"));
      }
    }
  }

  /// Cria ou tira o ícone da bandeja (`trayControl.sync`). Chamado na thread de trabalho.
  fn sincronizar_bandeja(&self, ligada: bool) {
    if ligada {
      let ja_tem = self.bandeja.lock().is_ok_and(|b| b.is_some());
      if ja_tem {
        self.bandeja_ativa.store(true, Ordering::SeqCst);
        return;
      }
      match self.criar_bandeja() {
        Ok(icone) => {
          if let Ok(mut b) = self.bandeja.lock() {
            *b = Some(icone);
          }
          self.bandeja_ativa.store(true, Ordering::SeqCst);
          self.nucleo().bandeja_resultado(true, Ok(()));
        }
        Err(e) => {
          self.bandeja_ativa.store(false, Ordering::SeqCst);
          self.nucleo().bandeja_resultado(true, Err(e));
          // Sem ícone, fechar esconderia a janela sem jeito de abrir de novo: ela aparece.
          if !self.janela.is_visible().unwrap_or(true) {
            self.nucleo().pedir_janela();
          }
        }
      }
    } else {
      if let Ok(mut b) = self.bandeja.lock() {
        *b = None;
      }
      // O Tauri também guarda uma cópia dele: sem tirar de lá, o ícone ficaria até fechar o app.
      let _ = self.app.remove_tray_by_id("bandeja");
      self.bandeja_ativa.store(false, Ordering::SeqCst);
    }
  }

  fn criar_bandeja(&self) -> Result<TrayIcon, String> {
    let e = |e: tauri::Error| e.to_string();
    let abrir = MenuItem::with_id(&self.app, "abrir", "Abrir janela", true, None::<&str>).map_err(e)?;
    let sair = MenuItem::with_id(&self.app, "sair", "Sair", true, None::<&str>).map_err(e)?;
    let menu = Menu::with_items(&self.app, &[&abrir, &sair]).map_err(e)?;
    let mut construtor = TrayIconBuilder::with_id("bandeja")
      .tooltip("PokeIdle Multi em Rust")
      .menu(&menu)
      .show_menu_on_left_click(false)
      .on_tray_icon_event(|icone, evento| {
        let abrir = match evento {
          TrayIconEvent::Click { button, button_state, .. } => button == MouseButton::Left && button_state == MouseButtonState::Up,
          TrayIconEvent::DoubleClick { button, .. } => button == MouseButton::Left,
          _ => false,
        };
        if abrir {
          if let Some(ctx) = icone.app_handle().try_state::<Arc<Contexto>>() {
            ctx.avisar(Pedido::MostrarJanela);
          }
        }
      });
    if let Some(icone) = self.app.default_window_icon() {
      construtor = construtor.icon(icone.clone());
    } else if let Ok(icone) = tauri::image::Image::from_app_icon_resource(32) {
      construtor = construtor.icon(icone);
    }
    construtor.build(&self.app).map_err(e)
  }

  /// Manda o estado para cada tela, se mudou desde o último envio.
  fn publicar(&self) {
    self.publicar_em(|_| true);
  }

  fn publicar_em(&self, quais: impl Fn(Tela) -> bool) {
    let telas: Vec<&(Tela, Vista)> = self.telas.iter().filter(|(t, _)| quais(*t)).collect();
    let estados: Vec<String> = {
      let n = self.nucleo();
      telas.iter().map(|(t, _)| n.publicacao(*t).to_string()).collect()
    };
    for ((_, v), estado) in telas.into_iter().zip(estados) {
      v.receber(estado);
    }
    if let Some(r) = self.relatorio().filter(|_| quais(Tela::Relatorio)) {
      let estado = self.nucleo().publicacao(Tela::Relatorio).to_string();
      r.vista.receber(estado);
    }
  }

  /// Pergunta quais são os processos; a resposta volta pela fila e os contadores são lidos fora da thread da janela.
  fn medir(&self) {
    let fila = || Mutex::new(self.pedidos.lock().unwrap_or_else(|e| e.into_inner()).clone());
    // As contas primeiro (a medida por conta usa as 4 primeiras), depois as telas e o relatório: assim cada processo ganha dono.
    let relatorio = self.relatorio();
    let paginas: Vec<&Webview> = self.contas.iter().chain(self.telas.iter().map(|(_, v)| v)).chain(relatorio.as_ref().map(|r| &r.vista)).map(|v| &v.webview).collect();
    let da_janela = fila();
    if self.pasta_telas == PASTA {
      navegador::processos(&paginas, &self.tela(Tela::Principal).webview, move |r| {
        let _ = da_janela.lock().map(|f| f.send(Pedido::Processos(r)));
      });
    } else {
      // Contas e telas em navegadores separados (a /hunt nas contas): cada um diz os dele, e a medida junta os dois, na
      // ordem de sempre (contas primeiro).
      let (contas, telas) = paginas.split_at(CONTAS);
      let juntar = Arc::new(Mutex::new(Juntar::default()));
      let (j, f) = (juntar.clone(), Arc::new(da_janela));
      let f2 = f.clone();
      navegador::processos(contas, &self.contas[0].webview, move |r| {
        if let Some(m) = j.lock().ok().and_then(|mut j| j.chegou(0, r)) {
          let _ = f.lock().map(|f| f.send(Pedido::Processos(m)));
        }
      });
      navegador::processos(telas, &self.tela(Tela::Principal).webview, move |r| {
        if let Some(m) = juntar.lock().ok().and_then(|mut j| j.chegou(1, r)) {
          let _ = f2.lock().map(|f| f.send(Pedido::Processos(m)));
        }
      });
    }
    // As lives têm um navegador só delas. A resposta entra na próxima medida.
    let lives = self.lives();
    let Some(quem) = lives.values().next() else { return };
    let prontas: Vec<(u64, &Webview)> = lives.iter().filter(|(_, l)| l.aberta.pronta()).map(|(f, l)| (*f, &l.vista.webview)).collect();
    let (paginas, fichas): (Vec<&Webview>, Vec<u64>) = (prontas.iter().map(|p| p.1).collect(), prontas.iter().map(|p| p.0).collect());
    let das_lives = fila();
    navegador::processos(&paginas, &quem.vista.webview, move |r| {
      if let Ok((todos, pids, detalhes)) = r {
        let detalhes = detalhes.into_iter().map(|d| (d.pid, d.tipo, d.paginas.iter().filter_map(|i| fichas.get(*i).copied()).collect())).collect();
        let _ = das_lives.lock().map(|f| f.send(Pedido::ProcessosDasLives((todos, fichas.iter().copied().zip(pids).collect(), detalhes))));
      }
    });
  }

  fn monitores(&self) -> Monitores {
    monitores(self.app.available_monitors().unwrap_or_default(), self.app.primary_monitor().ok().flatten())
  }

  /// Cria a janela do relatório e só a mostra com as travas ligadas e no tamanho certo.
  fn abrir_relatorio(&self) -> Result<(), String> {
    let e = |e: tauri::Error| e.to_string();
    if self.fechando.load(Ordering::SeqCst) {
      return Err("o app está fechando".into());
    }
    // Na troca de modo, a janela anterior ainda pode estar saindo, e o nome é o mesmo.
    let fim = Instant::now() + Duration::from_secs(5);
    while self.app.get_window(RELATORIO).is_some() {
      if Instant::now() > fim {
        return Err("a janela anterior não fechou".into());
      }
      std::thread::sleep(Duration::from_millis(10));
    }
    let monitores = self.monitores();
    let (lugar, mini) = self.nucleo().lugar_do_relatorio(&monitores.areas());
    let janela = WindowBuilder::new(&self.app, RELATORIO)
      .title(if mini { "Relatório mini · PokeIdle Multi" } else { "Relatório · PokeIdle Multi" })
      .inner_size(lugar.largura, lugar.altura)
      .decorations(!mini)
      .shadow(!mini)
      .resizable(!mini)
      .minimizable(false)
      .maximizable(false)
      .always_on_top(true)
      .skip_taskbar(true)
      .background_color(FUNDO)
      .visible(false)
      .build()
      .map_err(e)?;
    let vista = self.montar_relatorio(&janela, lugar, monitores.na_tela(&lugar), mini).inspect_err(|_| drop(janela.destroy()))?;
    let quadro = janela.hwnd().map_err(e).inspect_err(|_| drop(janela.destroy()))?.0 as isize;
    if self.relatorio.guardar(Arc::new(Relatorio { janela: janela.clone(), vista, quadro })).is_err() {
      // A pessoa fechou o app durante a criação: esta janela ficaria sozinha na tela, segurando o navegador.
      let _ = janela.destroy();
      return Ok(());
    }
    janela.show().map_err(e)?;
    self.relatorio_mudou();
    self.publicar();
    Ok(())
  }

  /// Tamanho, página e travas do relatório, com a janela ainda escondida.
  fn montar_relatorio(&self, janela: &Window, lugar: Lugar, canto: Option<(i32, i32)>, mini: bool) -> Result<Vista, String> {
    let e = |e: tauri::Error| e.to_string();
    // Primeiro o monitor: a escala dele vale para as medidas abaixo.
    por_no_canto(janela, canto).map_err(e)?;
    // O lugar guardado inclui a moldura, que só se conhece com a janela criada. O Tauri mede só a parte de dentro.
    let (escala, fora, dentro) = (janela.scale_factor().map_err(e)?, janela.outer_size().map_err(e)?, janela.inner_size().map_err(e)?);
    let moldura = if mini { (0.0, 0.0) } else { ((fora.width as f64 - dentro.width as f64) / escala, (fora.height as f64 - dentro.height as f64) / escala) };
    let por_dentro = |(l, a): (f64, f64)| LogicalSize::new((l - moldura.0).max(1.0), (a - moldura.1).max(1.0));
    let tamanho = (lugar.largura, lugar.altura);
    let (menor, maior) = if mini { (tamanho, tamanho) } else { (relatorio::MENOR, relatorio::MAIOR) };
    janela.set_min_size(Some(por_dentro(menor))).and_then(|_| janela.set_max_size(Some(por_dentro(maior)))).and_then(|_| janela.set_size(por_dentro(tamanho))).map_err(e)?;
    por_no_canto(janela, canto).map_err(e)?; // Trocar de escala pode ter mexido no canto.

    let fila = self.pedidos.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let dentro = janela.inner_size().map_err(e)?.to_logical(escala);
    let vista = Molde { janela, base: &self.base, pasta: self.pasta_telas, extensoes: false, argumentos: &self.argumentos, tamanho: dentro }.tela(Tela::Relatorio, &fila).map_err(e)?;
    navegador::proteger(&vista.webview, vista.politica.clone(), vista.em_curso.clone(), Arc::new(|_| {}))?;
    vista.protegida.store(true, Ordering::SeqCst);
    Ok(vista)
  }

  fn fechar_relatorio(&self) {
    if let Some(r) = self.relatorio.tirar() {
      if let (Err(_), Ok(mut presos)) = (r.janela.destroy(), self.relatorios_presos.lock()) {
        presos.push((r.janela.clone(), r.quadro));
      }
    }
  }

  /// Conta ao núcleo onde está a janela do relatório.
  fn relatorio_mudou(&self) {
    self.relatorio_na_fila.store(false, Ordering::SeqCst);
    let Some(r) = self.relatorio() else { return };
    if !matches!(r.janela.is_minimized(), Ok(false)) {
      return;
    }
    if let Some((lugar, areas)) = na_tela(&r.janela).and_then(|l| self.monitores().guardar(&l)) {
      self.nucleo().relatorio_movido(lugar, &areas);
    }
  }

  /// Área útil em pixels independentes da escala; None com a janela minimizada.
  fn medida(&self) -> Option<(f64, f64)> {
    let t = self.janela.inner_size().ok()?.to_logical::<f64>(self.janela.scale_factor().ok()?);
    (t.width >= 2.0 && t.height >= 2.0).then_some((t.width, t.height))
  }

  fn janela_mudou(&self) {
    self.janela_na_fila.store(false, Ordering::SeqCst);
    let visivel = self.janela.is_visible().unwrap_or(true) && !self.janela.is_minimized().unwrap_or(false);
    if self.nucleo().janela_visivel(visivel) {
      self.organizar();
      self.publicar();
    }
    let Some((largura, altura)) = self.medida() else { return };
    let normal = !self.janela.is_maximized().unwrap_or(true) && !self.janela.is_minimized().unwrap_or(true);
    if let (true, Some((p, _))) = (normal, na_tela(&self.janela).and_then(|l| self.monitores().guardar(&l))) {
      if let Ok(mut n) = self.normal.lock() {
        *n = Some([p.x.round() as i64, p.y.round() as i64, largura.round() as i64, altura.round() as i64]);
      }
    }
    self.nucleo().janela_medida(largura, altura);
  }

  fn atender(&self, pedido: Pedido) {
    match pedido {
      // A tela já desistiu, ou está para desistir, deste pedido: fazê-lo agora seria uma surpresa.
      Pedido::Comando { feito_em, resposta, .. } if !prazo::ainda_vale(feito_em.elapsed()) => {
        let _ = resposta.send(Err(prazo::VENCIDO.into()));
      }
      Pedido::Comando { tela, nome, valor, resposta, .. } => {
        // Trocar o modo do relatório guarda o lugar de agora, e o último movimento pode estar mais atrás na fila.
        if self.relatorio_na_fila.load(Ordering::SeqCst) {
          self.relatorio_mudou();
        }
        let (r, espera) = {
          let mut n = self.nucleo();
          let r = n.comando(tela, &nome, valor.as_ref());
          (r, n.tomar_espera())
        };
        if let (Some(espera), Ok(mut esperas)) = (espera, self.esperas.lock()) {
          esperas.insert(espera, resposta);
          drop(esperas);
          return self.aplicar();
        }
        // A janela muda antes de a tela receber a resposta, como no app atual.
        if let (true, Ok(mut adiada)) = (r.is_ok() && DEMORADOS.contains(&nome.as_str()), self.adiada.lock()) {
          *adiada = Some(resposta);
          drop(adiada);
          return self.aplicar();
        }
        self.aplicar();
        let r = {
          let mut n = self.nucleo();
          let r = n.resposta_depois_dos_efeitos(r);
          if nome == "password-now" { n.resposta_do_bloqueio(r) } else { r }
        };
        let _ = resposta.send(r);
      }
      Pedido::Escolheu(operacao, escolha, resposta) => {
        let r = self.nucleo().exportar(operacao, escolha);
        let _ = resposta.send(r);
        self.aplicar();
      }
      Pedido::EscolheuBackup(operacao, escolha, resposta) => {
        let r = self.nucleo().backup_escolheu(operacao, escolha);
        let _ = resposta.send(r);
        self.aplicar();
      }
      Pedido::Notificacao(retorno) => {
        match retorno {
          Retorno::Mostrada { espera, resultado } => self.nucleo().notificacao_mostrada(espera, resultado),
          Retorno::Clicada(conta) => self.nucleo().notificacao_clicada(conta),
          Retorno::Acao(argumento) => self.nucleo().notificacao_acao(&argumento),
          Retorno::NaoRecolheu(motivo) => self.nucleo().notificacoes_ficaram(&motivo),
        }
        self.aplicar();
      }
      Pedido::Enviado(ficha, r) => {
        self.nucleo().envio_respondido(ficha, r);
        self.aplicar();
      }
      Pedido::Copiou(espera, r) => {
        self.nucleo().texto_copiado(espera, r);
        self.aplicar();
      }
      Pedido::TelaCarregou(t) => {
        let relatorio = self.relatorio();
        let vista = if t == Tela::Relatorio { relatorio.as_ref().map(|r| &r.vista) } else { Some(self.tela(t)) };
        if let Some(Ok(mut u)) = vista.map(|v| v.ultimo_estado.lock()) {
          u.clear();
        }
        self.publicar();
        if t == Tela::Bloqueio && self.nucleo().bloqueado() {
          let _ = self.tela(t).webview.set_focus();
        }
      }
      Pedido::Pagina(i, fato) => {
        if matches!(fato, Fato::Abriu { .. }) && self.contas[i].caiu.swap(false, Ordering::SeqCst) {
          navegador::escutar_de_novo(&self.contas[i].webview);
        }
        {
          let mut n = self.nucleo();
          match fato {
            Fato::Comecou => n.pagina_comecou(i),
            Fato::Abriu { http } => n.pagina_abriu(i, http),
            Fato::Falhou { codigo } => n.pagina_falhou(i, codigo),
            Fato::Processo { tipo, motivo, codigo } => {
              // Só a queda da própria página leva a escuta da rede junto; placa de vídeo e auxiliares, não.
              if n.processo_falhou(i, tipo, motivo, codigo) == Queda::Pagina {
                self.contas[i].caiu.store(true, Ordering::SeqCst);
              }
            }
            Fato::Bloqueou(site) => n.site_bloqueado(i, &site),
            Fato::Foco => n.conta_em_foco(i),
            Fato::Rede { metodo, dados } => n.rede(i, metodo, &dados),
            Fato::Consulta { ficha, texto } => n.consulta(i, ficha, texto.as_deref()),
            Fato::ConsultaForaDoJogo { ficha } => n.consulta_fora_do_jogo(i, ficha),
            Fato::ConsultaAdiada { ficha } => n.consulta_adiada(i, ficha),
            Fato::Terminou { .. } | Fato::Mudou(_) => {} // Das lives.
            Fato::AbrirAqui(endereco) => {
              drop(n);
              let _ = self.contas[i].navegar(&endereco);
            }
          }
        }
        self.aplicar();
      }
      Pedido::Janela => {
        self.janela_mudou();
        self.aplicar();
      }
      Pedido::Processos(r) => {
        // Uma medida velha, ou de lives que já fecharam, não vale.
        let (das_lives, vidas, detalhes_lives, janelas) = {
          let guardada = self.medida_lives.lock().ok().and_then(|m| m.clone());
          let lives = self.lives();
          let vale = guardada.filter(|(quando, _)| !lives.is_empty() && quando.elapsed() < Duration::from_secs(10)).map(|(_, m)| m).unwrap_or_default();
          let janelas: Vec<LiveMedida> = lives.iter().map(|(f, l)| LiveMedida { ficha: *f, plataforma: l.plataforma, entrada: l.entrada, nivel: l.nivel }).collect();
          (vale.0, vale.1.into_iter().filter(|(f, _)| lives.contains_key(f)).collect::<Vec<_>>(), vale.2, janelas)
        };
        let livre = sistema::ram_livre();
        // O próprio programa não está na lista do navegador.
        let r = r.map(|(pids, paginas, detalhes)| {
          let mut contas = [None; CONTAS];
          contas.iter_mut().zip(paginas).for_each(|(c, p)| *c = p);
          let das_contas: std::collections::HashSet<u32> = pids.iter().copied().collect();
          let mut vistos = std::collections::HashSet::new();
          let todos: Vec<_> = pids.into_iter().chain(das_lives).chain([std::process::id()]).filter(|p| vistos.insert(*p)).map(|p| (p, sistema::medir(p))).collect();
          // A mesma leitura vai para a medida por grupo: um número só por processo.
          let tipo = |d: Option<&navegador::Detalhe>| d.and_then(|d| d.tipo).map(Tipo::do_webview2);
          let pecas = todos.iter().filter_map(|(pid, medido)| {
            let medido = medido.as_ref()?; // Já saiu: não é mais do programa.
            let (origem, tipo, donos) = if *pid == std::process::id() {
              (DeOnde::Programa, None, Vec::new())
            } else if das_contas.contains(pid) {
              let d = detalhes.iter().find(|d| d.pid == *pid);
              let donos = d.map(|d| d.paginas.iter().map(|i| if *i < CONTAS { Dono::Conta(*i) } else { Dono::Tela }).collect()).unwrap_or_default();
              (DeOnde::Contas, tipo(d), donos)
            } else {
              let d = detalhes_lives.iter().find(|d| d.0 == *pid);
              (DeOnde::Lives, d.and_then(|d| d.1).map(Tipo::do_webview2), d.map(|d| d.2.iter().map(|f| Dono::Live(*f)).collect()).unwrap_or_default())
            };
            Some(Peca { pid: *pid, origem, tipo, donos, memoria: medido.memoria })
          });
          let amostra = Amostra {
            pecas: pecas.collect(),
            niveis: std::array::from_fn(|i| self.contas[i].nivel()),
            a_vista: std::array::from_fn(|i| self.contas[i].a_vista.load(Ordering::SeqCst)),
            lives: janelas,
            livre,
          };
          self.nucleo().amostra_de_memoria(amostra);
          let todos = todos.into_iter().filter_map(|(_, m)| m).collect();
          (Processos { todos, contas }, vidas, livre)
        });
        let nucleos = std::thread::available_parallelism().map_or(1, |n| n.get());
        self.nucleo().medida(r, nucleos);
        self.aplicar();
      }
      Pedido::ProcessosDasLives(m) => {
        // Só o que o navegador das lives informou; quem soma é a próxima medida das contas.
        if let Ok(mut guardada) = self.medida_lives.lock() {
          *guardada = Some((Instant::now(), m));
        }
      }
      Pedido::ExtensaoPreparada(operacao, r) => {
        self.nucleo().extensao_preparada(operacao, r);
        self.aplicar();
      }
      Pedido::RelatorioMudou => self.relatorio_mudou(),
      Pedido::FecharRelatorio => {
        self.relatorio_mudou();
        self.nucleo().fechar_relatorio();
        self.aplicar();
      }
      Pedido::RecriarPreferencias(geracao) => {
        let r = self.nucleo().recriar_preferencias(geracao);
        self.aplicar();
        // Uma resposta de antes de travar não muda nada, e a pessoa já não espera por ela.
        if let Some(promessa) = self.trava.prometer().filter(|p| r.is_err() && p.geracao == geracao) {
          let dona = self.dona();
          std::thread::spawn(move || {
            sistema::cumprir(&promessa, || sistema::alertar(dona, "Não deu para começar com os padrões. O arquivo continua como estava. O motivo está em Ajustes > Registro de erros."));
          });
        }
      }
      Pedido::MostrarJanela => {
        self.abrir_janela();
      }
      Pedido::SegundaAbertura => {
        // A marca só sai com a janela à vista: é assim que a segunda abertura sabe que foi atendida.
        if self.abrir_janela() && !self.fechando.load(Ordering::SeqCst) {
          let _ = std::fs::remove_file(self.base.join(MARCA));
        }
        self.marca_na_fila.store(false, Ordering::SeqCst);
      }
      Pedido::ConferirEscondida => {
        // Na dúvida, a janela conta como à vista: esconder os jogos numa janela aberta é pior que não economizar.
        if matches!(self.janela.is_visible(), Ok(false)) {
          self.mudar_visibilidade(false);
        } else {
          self.nucleo().janela_nao_escondeu("ela ainda aparece");
        }
        self.aplicar();
      }
      Pedido::JanelaNaoEscondeu(motivo) => {
        self.nucleo().janela_nao_escondeu(&motivo);
        self.aplicar();
      }
      Pedido::Live(ficha, fato) => {
        // Para saber por que uma live não abriu. Só números: o endereço de um login pode ter segredo.
        let motivo = match &fato {
          Fato::Falhou { codigo } => Some(format!("a página não abriu, erro {codigo} do WebView2")),
          Fato::Abriu { http } if *http >= 400 => Some(format!("o site respondeu com erro HTTP {http}")),
          Fato::Processo { tipo, motivo, codigo } if ponte::processo::queda(*tipo) != Queda::SoRegistro => Some(ponte::processo::detalhe(*tipo, *motivo, *codigo)),
          _ => None,
        };
        if let Some(m) = motivo.filter(|_| self.lives().contains_key(&ficha)) {
          self.nucleo().anotar("aviso", "lives", &format!("Janela das lives: {m}"));
        }
        self.na_live(ficha, |l, agora| match fato {
          Fato::Comecou => {
            l.aberta.comecou();
            Vec::new()
          }
          Fato::Mudou(endereco) => l.aberta.mudou(&endereco, agora),
          Fato::Terminou { carga, endereco } => l.aberta.terminou(carga, &endereco, agora),
          Fato::Processo { tipo, .. } => match ponte::processo::queda(tipo) {
            Queda::Pagina => l.aberta.caiu(agora),
            Queda::SemResponder => l.aberta.sem_resposta(agora),
            Queda::SoRegistro => Vec::new(),
          },
          // O bloqueio pelas travas é o esperado, e os outros fatos são das contas.
          _ => Vec::new(),
        });
        self.aplicar();
      }
      Pedido::LiveFechou(ficha) => {
        // Se foi o app que fechou, ela já saiu da lista e nada acontece.
        self.na_live(ficha, |l, agora| l.aberta.fechou(agora));
        self.aplicar();
      }
      Pedido::LiveRespondeu(ficha, op, resposta) => {
        self.na_live(ficha, |l, agora| l.aberta.respondeu(op, resposta.as_deref(), agora));
        self.aplicar();
      }
      Pedido::LivesLimpas(r) => {
        if let Err(e) = &r {
          self.nucleo().anotar("aviso", "lives", &format!("A limpeza dos dados das Lives não terminou ({e})"));
        }
        self.nucleo().lives_limpo(r.is_ok());
        self.aplicar();
      }
      Pedido::SaidaLives(espera, saiu) => {
        self.nucleo().confirmou_saida_lives(espera, saiu);
        self.aplicar();
      }
    }
  }
}

/// As duas metades da medida quando contas e telas estão em navegadores diferentes. A primeira falha vale pelas duas.
#[derive(Default)]
struct Juntar {
  partes: [Option<Result<navegador::Processos, String>>; 2],
}

impl Juntar {
  /// Guarda a metade `qual` (0 = contas, 1 = telas). Com as duas, devolve a medida inteira, uma vez só.
  fn chegou(&mut self, qual: usize, r: Result<navegador::Processos, String>) -> Option<Result<navegador::Processos, String>> {
    self.partes[qual] = Some(r);
    if self.partes.iter().any(Option::is_none) {
      return None;
    }
    let [Some(a), Some(b)] = std::mem::take(&mut self.partes) else {
      return None;
    };
    Some(a.and_then(|(mut pids, mut paginas, mut detalhes)| {
      let (outros, mais, deles) = b?;
      let antes = paginas.len();
      let novos: Vec<u32> = outros.into_iter().filter(|p| !pids.contains(p)).collect();
      pids.extend(novos);
      paginas.extend(mais);
      detalhes.extend(deles.into_iter().map(|mut d| {
        d.paginas.iter_mut().for_each(|i| *i += antes);
        d
      }));
      Ok((pids, paginas, detalhes))
    }))
  }
}

// Os argumentos confirmados na prova sintética, menos um: o wry também desliga por padrão o SmartScreen, e aqui ele fica
// LIGADO porque há login de verdade. Todas as webviews precisam de argumentos iguais para usar um só navegador.
const ARGUMENTOS: &str = "--disable-features=msWebOOUI,msPdfOOUI,CalculateNativeWinOcclusion,IntensiveWakeUpThrottling \
  --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows";
/// Com o modo econômico ligado, as páginas podem ser freadas pelo navegador quando a janela some (como o
/// `backgroundThrottling: true` do app atual). O WebView2 só aceita isto na abertura: a troca vale ao reabrir.
const ARGUMENTOS_ECONOMICO: &str = "--disable-features=msWebOOUI,msPdfOOUI";

/// As lives têm um navegador só delas, em outra pasta. Assim a regra de servidores e a de tocar sem clique valem para elas
/// sem mexer no jogo, e o filtro dos trabalhadores delas não alcança os das contas. O modo econômico não as freia, como no
/// app atual.
fn argumentos_das_lives(servidores: &str) -> String {
  format!("{ARGUMENTOS} --autoplay-policy=no-user-gesture-required {servidores}")
}
const PASTA: &str = "navegador";
const PASTA_LIVES: &str = "navegador-lives";
/// Com as contas aceitando extensões (a /hunt importada), as telas e o relatório ficam num navegador só deles, que nunca
/// aceita extensões: o WebView2 exige as mesmas opções em todas as páginas da mesma pasta.
const PASTA_TELAS: &str = "navegador-telas";

/// Onde ficam as telas: no navegador das contas, como sempre, ou num só delas quando as contas aceitam extensões.
fn pasta_das_telas(extensoes: bool) -> &'static str {
  if extensoes { PASTA_TELAS } else { PASTA }
}
const VAZIA: &str = "about:blank";

fn vazia() -> WebviewUrl {
  WebviewUrl::External(VAZIA.parse().expect("endereço fixo"))
}

type Construtor = WebviewBuilder<tauri::Wry>;

/// O que todas as webviews têm em comum.
struct Molde<'a> {
  janela: &'a Window,
  base: &'a Path,
  /// Pasta do navegador, dentro da base. Toda webview da mesma pasta precisa dos mesmos argumentos.
  pasta: &'a str,
  /// O navegador aceita extensões? Sem isto, nem as já instaladas no perfil funcionam. Igual para toda webview da mesma pasta, e
  /// verdadeiro só no das contas, com a /hunt conferida (`Nucleo::extensoes_ligadas`).
  extensoes: bool,
  argumentos: &'a str,
  tamanho: LogicalSize<f64>,
}

impl Molde<'_> {
  /// Uma webview com a regra dela. `perfil`: cookies e armazenamento separados por conta (1 a 4); as telas usam o 0.
  fn vista(&self, rotulo: &str, endereco: WebviewUrl, perfil: u8, politica: Politica, extra: impl FnOnce(Construtor) -> Construtor) -> tauri::Result<Vista> {
    let regra = Arc::new(Mutex::new(politica));
    let na_navegacao = regra.clone();
    let mut id = [0u8; 16];
    id[0] = 0xB0;
    id[15] = perfil;
    let b = WebviewBuilder::new(rotulo, endereco)
      .additional_browser_args(self.argumentos)
      .data_directory(self.base.join(self.pasta))
      .profile_identifier(id)
      .devtools(false)
      // Ligar aqui não instala nenhuma: quem faz isso é navegador::acertar_extensoes, e só com as contas.
      .browser_extensions_enabled(self.extensoes)
      .background_color(FUNDO)
      // O Tauri não recebe o que for arrastado. Quem recusa é o WebView2, em navegador::proteger (AllowExternalDrop).
      .disable_drag_drop_handler()
      // Mesma regra das travas de navegador.rs. O Tauri sempre registra um ouvinte de navegação que grava
      // "pode" ou "não pode"; com a mesma regra nos dois, a ordem entre eles não muda o resultado.
      .on_navigation(move |u| na_navegacao.lock().is_ok_and(|p| navegacao::permite(p.clone(), u.as_str())));
    let webview = self.janela.add_child(extra(b), LogicalPosition::new(0.0, 0.0), self.tamanho)?;
    Ok(Vista::nova(webview, regra))
  }

  /// Uma tela do app, com a ponte. O relatório ocupa a janela dele inteira; as outras, o lugar dado por organizar().
  fn tela(&self, t: Tela, fila: &Sender<Pedido>) -> tauri::Result<Vista> {
    let script = include_str!("../ponte.js").replace("__NAO_DISPONIVEL__", &Value::from(NAO_DISPONIVEL).to_string());
    let fila = fila.clone();
    self.vista(t.rotulo(), WebviewUrl::App(t.arquivo().into()), 0, Politica::Tela(t), |b| {
      let b = b.initialization_script(script).on_page_load(move |_, p| {
        if p.event() == PageLoadEvent::Finished {
          let _ = fila.send(Pedido::TelaCarregou(t));
        }
      });
      if t == Tela::Relatorio { b.auto_resize() } else { b }
    })
  }
}

/// Os monitores ligados, com o principal na frente.
fn monitores(mut lista: Vec<Monitor>, principal: Option<Monitor>) -> Monitores {
  lista.sort_by_key(|m| principal.as_ref().is_none_or(|p| p.position() != m.position()));
  let ler = |m: &Monitor| {
    let (p, t, a) = (m.position(), m.size(), m.work_area());
    monitores::Monitor {
      origem: (p.x.into(), p.y.into()),
      tamanho: (t.width.into(), t.height.into()),
      trabalho: [a.position.x.into(), a.position.y.into(), a.size.width.into(), a.size.height.into()],
      escala: m.scale_factor(),
    }
  };
  Monitores(lista.iter().map(ler).collect())
}

/// A janela inteira, com a moldura, em pixels da tela.
fn na_tela(janela: &Window) -> Option<Lugar> {
  let (p, t) = (janela.outer_position().ok()?, janela.outer_size().ok()?);
  Some(Lugar { x: p.x.into(), y: p.y.into(), largura: t.width.into(), altura: t.height.into() })
}

/// Em pixels da tela, e não pela posição do construtor: ela depende da escala, e com monitores de escalas diferentes o Tauri
/// pode escolher o errado. Sem monitor conhecido, fica onde o Windows pôs.
fn por_no_canto(janela: &Window, canto: Option<(i32, i32)>) -> tauri::Result<()> {
  canto.map_or(Ok(()), |(x, y)| janela.set_position(PhysicalPosition::new(x, y)))
}

fn abrir(app: &tauri::App, base: &Path, argumentos: &str, (id, internet): (&'static str, Internet), fila: &Sender<Pedido>, mundo: MundoReal) -> tauri::Result<Contexto> {
  let (pode_iniciar, ram) = (mundo.inicio_windows, mundo.ram);
  let mut nucleo = Nucleo::abrir_com_novidades(base, env!("CARGO_PKG_VERSION"), NOVIDADES, Box::new(mundo));
  nucleo.ram_total(sistema::ram_total());
  let iniciado_pelo_windows = std::env::args_os().any(|a| a == std::ffi::OsStr::new(autostart::FLAG));
  let escondido = autostart::inicio_escondido(pode_iniciar, sim(&nucleo.config()["trayMode"]), iniciado_pelo_windows);
  let argumentos = if sim(&nucleo.config()["economy"]) { argumentos.replacen(ARGUMENTOS, ARGUMENTOS_ECONOMICO, 1) } else { argumentos.to_string() };
  // Com as alavancas, as telas do app dividem um processo (as contas não: cada uma é um perfil). Ver `ponte::memoria`.
  let alavancas = ram;
  let argumentos = if alavancas { format!("{argumentos} {}", memoria::ARGUMENTO_DAS_CONTAS) } else { argumentos };
  let argumentos = argumentos.as_str();
  let monitores = monitores(app.available_monitors()?, app.primary_monitor()?);
  let JanelaSalva { posicao, tamanho, maximizada } = nucleo.janela_salva(&monitores.areas());
  let (largura, altura) = tamanho.unwrap_or((1360.0, 900.0));
  let janela = WindowBuilder::new(app, PRINCIPAL).title(TITULO).inner_size(largura, altura).min_inner_size(620.0, 480.0).background_color(FUNDO).visible(false).build()?;
  if let Some(canto) = posicao.and_then(|(x, y)| monitores.na_tela(&Lugar { x, y, largura, altura })) {
    // De novo depois do tamanho: trocar de escala pode ter mexido no canto.
    por_no_canto(&janela, Some(canto))?;
    janela.set_size(LogicalSize::new(largura, altura))?;
    por_no_canto(&janela, Some(canto))?;
  }
  if maximizada && !escondido {
    janela.maximize()?;
  }
  if !escondido {
    janela.show()?;
  }

  // O navegador das contas só aceita extensões com a /hunt conferida ao abrir (ver `ponte::extensoes`). As telas nunca.
  let extensoes = nucleo.extensoes_ligadas();
  let pasta_telas = pasta_das_telas(extensoes);
  let das_contas = Molde { janela: &janela, base, pasta: PASTA, extensoes: nucleo.extensoes_ligadas(), argumentos, tamanho: LogicalSize::new(400.0, 300.0) };
  let das_telas = Molde { janela: &janela, base, pasta: pasta_telas, extensoes: false, argumentos, tamanho: LogicalSize::new(400.0, 300.0) };
  // A ordem de criação é a de empilhamento: as contas embaixo e as telas por cima.
  let mut contas = Vec::new();
  for i in 0..CONTAS {
    contas.push(das_contas.vista(&format!("conta-{i}"), vazia(), i as u8 + 1, Politica::Vazia, |b| b)?);
  }
  let mut telas = Vec::new();
  for t in Tela::DA_JANELA {
    telas.push((t, das_telas.tela(t, fila)?));
  }
  let para_a_fila = fila.clone();
  let (trava, internet) = (nucleo.trava().clone(), Arc::new(internet));
  let revogar = internet.clone();
  trava.ao_travar(move || revogar.desistir_de_todos());
  let notificacoes = notificacoes::ligar(id, trava.clone(), move |r| drop(para_a_fila.send(Pedido::Notificacao(r))));
  Ok(Contexto {
    app: app.handle().clone(),
    janela,
    contas,
    telas,
    base: base.to_path_buf(),
    argumentos: argumentos.to_string(),
    relatorio: Vaga::default(),
    nucleo: Mutex::new(nucleo),
    pedidos: Mutex::new(fila.clone()),
    normal: Mutex::default(),
    fechando: AtomicBool::new(false),
    janela_na_fila: AtomicBool::new(false),
    relatorio_na_fila: AtomicBool::new(false),
    adiada: Mutex::default(),
    esperas: Mutex::default(),
    notificacoes,
    internet,
    bandeja: Mutex::default(),
    bandeja_ativa: AtomicBool::new(false),
    maximizar_ao_mostrar: AtomicBool::new(escondido && maximizada),
    trava,
    marca_na_fila: AtomicBool::new(false),
    titulo: Mutex::new(TITULO.into()),
    relatorios_presos: Mutex::default(),
    lives: Mutex::default(),
    saindo: Saindo::default(),
    argumentos_lives: argumentos_das_lives(&navegacao::regra_de_servidores(None)),
    processo_lives: Mutex::default(),
    limpezas: AtomicU64::default(),
    medida_lives: Mutex::default(),
    ensaio: None,
    navegadores: None,
    pasta_telas,
    alavancas,
    nivel_recusado: AtomicBool::new(false),
    inicio: Instant::now(),
  })
}

/// Mostra o que o núcleo tem para a pessoa ver: o título da janela e uma mensagem por vez (as outras esperam).
#[derive(Default)]
struct Mostrador {
  na_tela: Arc<AtomicBool>,
}

impl Mostrador {
  fn olhar(&mut self, ctx: &Contexto) {
    // Travado, não há promessa, e a mensagem espera a senha.
    let livre = (!self.na_tela.load(Ordering::SeqCst)).then(|| ctx.trava.prometer()).flatten();
    let mensagem = {
      let mut n = ctx.nucleo();
      n.vencer_avisos();
      n.bater();
      livre.and_then(|promessa| Some((promessa, n.tomar_mensagem()?)))
    };
    ctx.aplicar();
    // Depois dos efeitos: ao travar, o título diz se as contas foram mesmo escondidas.
    let titulo = ctx.nucleo().titulo(TITULO);
    ctx.por_titulo(&titulo);
    if let Some((promessa, texto)) = mensagem {
      self.na_tela.store(true, Ordering::SeqCst);
      let (dona, na_tela) = (ctx.dona(), self.na_tela.clone());
      std::thread::spawn(move || {
        sistema::cumprir(&promessa, || sistema::alertar(dona, &texto));
        na_tela.store(false, Ordering::SeqCst);
      });
    }
  }
}

fn oferecer_padroes(dona: Dona, promessa: Promessa, pedidos: Sender<Pedido>) {
  std::thread::spawn(move || {
    let sim = sistema::cumprir(&promessa, || sistema::confirmar_com_cuidado(dona, "As preferências não puderam ser lidas. O app está sem gravar mudanças, para não substituir o arquivo.\n\n\
      OK: começar com os padrões. O arquivo atual fica guardado numa cópia ao lado, e os logins não são tocados.\n\nCancelar: deixar como está."));
    if sim == Some(true) {
      let _ = pedidos.send(Pedido::RecriarPreferencias(promessa.geracao));
    }
  });
}

/// Travas de cada webview, contas e depois a fila. Tudo que espera o navegador roda aqui, nunca na thread da janela.
fn trabalhar(ctx: Arc<Contexto>, fila: Receiver<Pedido>, pedidos: Sender<Pedido>, auto: Option<Arc<autoteste::Auto>>) {
  ctx.janela_mudou();
  ctx.aplicar();
  for (t, v) in &ctx.telas {
    let mudo: Ouvinte = Arc::new(|_| {});
    if let Err(e) = navegador::proteger(&v.webview, v.politica.clone(), v.em_curso.clone(), mudo) {
      // A regra do Tauri continua valendo na tela, mas sem todas as travas o app não segue.
      ctx.nucleo().anotar("erro", "janela", &format!("As proteções da tela {} não ligaram ({e})", t.rotulo()));
      if auto.is_none() {
        sistema::alertar(ctx.dona(), "As proteções das telas não ligaram. Atualize o Windows e o WebView2 e abra de novo.");
      }
      return fechar(&ctx, 1);
    }
    v.protegida.store(true, Ordering::SeqCst);
    let _ = v.quadro(); // Já fica guardado para a hora de travar. Se não deu, esconder() pergunta de novo.
  }
  if let Ok(v) = navegador::versao_do_motor(&ctx.telas[0].1.webview) {
    ctx.nucleo().motor_conhecido(&v);
  }
  for (i, v) in ctx.contas.iter().enumerate() {
    let _ = v.quadro();
    let ouvinte = ctx.ouvinte(i);
    // Na conferência automática, a página sintética precisa estar no lugar ANTES de a conta poder abrir.
    let pronta = auto.as_ref().map_or(Ok(()), |a| a.preparar_conta(&v.webview)).and_then(|_| navegador::proteger(&v.webview, v.politica.clone(), v.em_curso.clone(), ouvinte.clone()));
    match pronta {
      Ok(()) => {
        v.protegida.store(true, Ordering::SeqCst);
        if let Err(e) = navegador::impedir_fechamento(&v.webview) {
          ctx.nucleo().anotar("aviso", "conta", &format!("Conta {:02}: se a página pedir para fechar, ela some até reabrir o app ({e})", i + 1));
        }
        // Antes de o jogo abrir: a leitura precisa ver a conexão nascer.
        let leitura = navegador::escutar_rede(&v.webview, ouvinte);
        ctx.nucleo().leitura_ligada(i, leitura);
        ctx.nucleo().conta_pronta(i);
      }
      Err(e) => ctx.nucleo().conta_sem_protecao(i, &e),
    }
    ctx.aplicar();
  }
  let mut perguntar = (auto.is_none() && ctx.nucleo().preferencias_suspensas()).then_some(pedidos);
  let mut mostrador = Mostrador::default();
  loop {
    // Travado o app, a pergunta espera a senha.
    if perguntar.is_some() {
      if let Some((promessa, pedidos)) = ctx.trava.prometer().and_then(|p| Some((p, perguntar.take()?))) {
        oferecer_padroes(ctx.dona(), promessa, pedidos);
      }
    }
    // Sem pedidos, olha uma vez por segundo: os avisos vencem e a mensagem seguinte espera a anterior fechar.
    match fila.recv_timeout(Duration::from_secs(1)) {
      Ok(pedido) => {
        // Antes do pedido: o que chega quando o computador acorda já encontra o app travado.
        ctx.nucleo().conferir_ociosidade();
        ctx.aplicar();
        ctx.atender(pedido);
      }
      Err(RecvTimeoutError::Timeout) => {}
      Err(RecvTimeoutError::Disconnected) => return,
    }
    ctx.vigiar_lives();
    mostrador.olhar(&ctx);
  }
}

/// Vê a marca da segunda abertura do programa. Quem mostra a janela é a fila, como nos outros caminhos: ela confere antes o
/// tempo sem mexer e a senha.
fn vigiar(ctx: Arc<Contexto>) {
  let marca = ctx.base.join(MARCA);
  while !ctx.fechando.load(Ordering::SeqCst) {
    std::thread::sleep(Duration::from_secs(1));
    // Fechando, a marca fica: é assim que a segunda abertura sabe que precisa esperar.
    if marca.exists() && !ctx.fechando.load(Ordering::SeqCst) && !ctx.marca_na_fila.swap(true, Ordering::SeqCst) {
      ctx.avisar(Pedido::SegundaAbertura);
    }
  }
}

/// Fecha as contas e espera o navegador gravar os cookies e sair. O WebView2 não tem um "gravar agora".
pub fn fechar(ctx: &Contexto, codigo: i32) {
  if ctx.fechando.swap(true, Ordering::SeqCst) {
    return;
  }
  let (normal, maximizada) = (ctx.normal.lock().ok().and_then(|n| *n), ctx.janela.is_maximized().unwrap_or(false));
  if let Ok(mut b) = ctx.bandeja.lock() {
    *b = None;
  }
  let _ = ctx.app.remove_tray_by_id("bandeja");
  ctx.bandeja_ativa.store(false, Ordering::SeqCst);
  {
    let mut n = ctx.nucleo();
    n.guardar_janela(normal, maximizada);
    n.encerrar();
    // Com senha, fechar é como travar: um aviso com nome ou número não pode ficar na central à vista de quem passar.
    if n.protegido() {
      ctx.trava.encerrar();
      let _ = ctx.notificacoes.send(Ordem::Recolher);
    }
  }
  soltar_janelas(ctx);
  ctx.trava.esperar_recolher(PRAZO_DE_RECOLHER);
  ctx.app.exit(codigo);
}

/// Libera as webviews e espera o navegador das contas e o das lives saírem, para os cookies chegarem ao disco.
fn soltar_janelas(ctx: &Contexto) {
  sistema::liberar_quadros();
  let espera = navegador::processo_do_navegador(&ctx.contas[0].webview).ok().and_then(sistema::Espera::de);
  // Com a /hunt nas contas, as telas têm um navegador só delas.
  let espera_telas = if ctx.pasta_telas == PASTA { None } else { navegador::processo_do_navegador(&ctx.tela(Tela::Principal).webview).ok().and_then(sistema::Espera::de) };
  let lives: Vec<Live> = ctx.lives().drain().map(|(_, l)| l).collect();
  let espera_lives = ctx.processo_lives.lock().ok().and_then(|mut p| p.take());
  // Aberto, ele seguraria o navegador. Um que ainda está sendo criado não entra mais: abrir_relatorio() o destrói.
  if let Some(r) = ctx.relatorio.encerrar() {
    let _ = r.janela.destroy();
  }
  let _ = ctx.janela.destroy();
  // As janelas das lives fecham com o app.
  for l in lives {
    let _ = l.janela.destroy();
  }
  match espera {
    Some(e) => drop(e.sair(10_000)),
    None => std::thread::sleep(Duration::from_secs(5)),
  }
  if let Some(e) = espera_lives {
    e.sair(5_000);
  }
  if let Some(e) = espera_telas {
    e.sair(5_000);
  }
}

pub fn rodar() {
  // Estas variáveis mudariam a pasta de dados ou abririam depuração no navegador embutido.
  for v in ["ADDITIONAL_BROWSER_ARGUMENTS", "USER_DATA_FOLDER", "BROWSER_EXECUTABLE_FOLDER", "RELEASE_CHANNEL_PREFERENCE", "CHANNEL_SEARCH_KIND",
    "RELEASE_CHANNELS", "PIPE_FOR_SCRIPT_DEBUGGER", "WAIT_FOR_SCRIPT_DEBUGGER"] {
    std::env::remove_var(format!("WEBVIEW2_{v}"));
  }
  let auto = autoteste::pedido().map(Arc::new);
  // Pasta própria. O app atual usa %APPDATA%\PokeIdleMulti, e nada aqui a lê nem escreve.
  let base = match (&auto, std::env::var_os("LOCALAPPDATA")) {
    (Some(a), _) => a.dados(),
    (None, Some(p)) => PathBuf::from(p).join("PokeIdleMultiRust"),
    (None, None) => return sistema::alertar(Dona(0), "Não achei a pasta de dados do Windows (LOCALAPPDATA)."),
  };
  if std::fs::create_dir_all(&base).is_err() {
    return sistema::alertar(Dona(0), "Não consegui criar a pasta de dados do app.");
  }
  let trava = if auto.is_some() { "Local\\PokeIdleMultiRustAutoteste" } else { "Local\\PokeIdleMultiRust" };
  match sistema::abrir_ou_mostrar(trava, &base.join(MARCA), PRAZO_DA_TRAVA) {
    Abertura::Livre => {}
    Abertura::Mostrada => return,
    Abertura::Presa => {
      if auto.is_none() {
        sistema::alertar(Dona(0), "O app já está aberto, mas não respondeu. Ele pode estar terminando de fechar.\n\n\
          Espere 1 minuto e abra de novo. Se continuar assim, reinicie o computador.");
      }
      return;
    }
  }
  let _ = std::fs::remove_file(base.join(MARCA));
  if let Some(a) = &auto {
    a.anotar_queda();
  }

  let (pedidos, fila) = mpsc::channel();
  let argumentos = auto.as_ref().map_or_else(|| ARGUMENTOS.to_string(), |_| format!("{ARGUMENTOS} {}", autoteste::SEM_INTERNET));
  let ctx_eventos: Arc<Mutex<Option<Arc<Contexto>>>> = Arc::default();
  let ctx_janela = ctx_eventos.clone();
  let (da_janela, do_setup) = (pedidos.clone(), pedidos.clone());
  let feito = tauri::Builder::default()
    .manage(Fila(Mutex::new(pedidos)))
    .invoke_handler(tauri::generate_handler![comando])
    .on_window_event(move |janela, evento| {
      let Some(ctx) = ctx_janela.lock().ok().and_then(|c| c.clone()) else { return };
      if janela.label() == RELATORIO {
        match evento {
          WindowEvent::Resized(_) | WindowEvent::Moved(_) | WindowEvent::ScaleFactorChanged { .. } if !ctx.relatorio_na_fila.swap(true, Ordering::SeqCst) => {
            let _ = da_janela.send(Pedido::RelatorioMudou);
          }
          WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close(); // Quem fecha é a fila, depois de guardar o lugar.
            let _ = da_janela.send(Pedido::FecharRelatorio);
          }
          _ => {}
        }
        return;
      }
      if janela.label() != PRINCIPAL {
        // Janelas das lives: só o fechamento delas chega à fila; o resto o núcleo decide.
        if matches!(evento, WindowEvent::Destroyed) {
          if let Some(ficha) = janela.label().strip_prefix("live-janela-").and_then(|r| r.parse().ok()) {
            let _ = da_janela.send(Pedido::LiveFechou(ficha));
          }
        }
        return;
      }
      match evento {
        WindowEvent::Resized(_) | WindowEvent::Moved(_) | WindowEvent::ScaleFactorChanged { .. } => {
          // Arrastar a borda gera dezenas de avisos: um na fila basta, porque o tamanho é lido na hora de atender.
          if !ctx.janela_na_fila.swap(true, Ordering::SeqCst) {
            let _ = da_janela.send(Pedido::Janela);
          }
        }
        WindowEvent::CloseRequested { api, .. } => {
          api.prevent_close();
          if ctx.fechando.load(Ordering::SeqCst) {
            return;
          }
          // "Fechar = esconder na bandeja": as contas continuam caçando. Sair de verdade é pelo ícone.
          if ctx.bandeja_ativa.load(Ordering::SeqCst) {
            match ctx.janela.hide() {
              Ok(()) => ctx.avisar(Pedido::ConferirEscondida),
              // A janela continua à vista: nada de avisar o núcleo que ela saiu de vista.
              Err(e) => ctx.avisar(Pedido::JanelaNaoEscondeu(e.to_string())),
            }
          } else {
            std::thread::spawn(move || fechar(&ctx, 0));
          }
        }
        _ => {}
      }
    })
    .setup(move |app| {
      // As alavancas de memória valem, a menos que POKEIDLE_RAM=padrao. Na conferência, quem decide é a fase.
      let ligadas = memoria::alavancas_ligadas(std::env::var(memoria::VARIAVEL).ok().as_deref());
      let (ram, ram_lives) = auto.as_ref().map_or((ligadas, ligadas), |a| a.alavancas());
      // A porta desde o início só se abre na primeira fase da conferência automática, com páginas sintéticas e sem internet.
      let mundo = MundoReal { inicio_windows: auto.is_none() && !cfg!(debug_assertions), extensoes: auto.as_ref().is_some_and(|a| a.com_extensoes()), ram, ram_lives };
      let para_fora = auto.as_ref().map_or_else(|| (ID_DO_PROGRAMA, Internet::nova(None)), |a| (autoteste::ID, Internet::nova(Some(a.servico.porta))));
      let ctx = match abrir(app, &base, &argumentos, para_fora, &do_setup, mundo) {
        Ok(mut c) => {
          if let Some(a) = &auto {
            (c.argumentos_lives, c.ensaio) = (argumentos_das_lives(&a.servidores_das_lives()), Some(a.ensaio_das_lives()));
            c.navegadores = Some(a.navegadores());
          }
          Arc::new(c)
        }
        Err(e) => {
          if auto.is_none() {
            sistema::alertar(Dona(0), "O navegador embutido do Windows (WebView2) não abriu. Instale o \"WebView2 Runtime\" no site da Microsoft e tente de novo.");
          } else {
            eprintln!("abrir: {e}");
          }
          std::process::exit(1);
        }
      };
      app.manage(ctx.clone());
      if let Ok(mut c) = ctx_eventos.lock() {
        *c = Some(ctx.clone());
      }
      // Um único ouvinte global do menu da bandeja: recriar o ícone (ligar/desligar/ligar) não acumula ações.
      let c_menu = ctx.clone();
      app.on_menu_event(move |_app, evento| match bandeja::acao_do_menu(evento.id().as_ref()) {
        Some(AcaoDaBandeja::Abrir) => c_menu.avisar(Pedido::MostrarJanela),
        Some(AcaoDaBandeja::Sair) => {
          let ctx = c_menu.clone();
          std::thread::spawn(move || fechar(&ctx, 0));
        }
        None => {}
      });
      let c = ctx.clone();
      std::thread::spawn(move || vigiar(c));
      let (c, a) = (ctx.clone(), auto.clone());
      std::thread::spawn(move || trabalhar(c, fila, do_setup, a));
      if let Some(a) = auto {
        std::thread::spawn(move || autoteste::rodar(&ctx, &a));
      }
      Ok(())
    })
    .build(tauri::generate_context!());
  match feito {
    // Sem janelas o Tauri sairia na hora; fechar() ainda espera o navegador gravar e então sai com código.
    Ok(app) => app.run(|_, evento| {
      if let RunEvent::ExitRequested { code: None, api, .. } = evento {
        api.prevent_exit();
      }
    }),
    Err(_) => sistema::alertar(Dona(0), "O app não conseguiu abrir."),
  }
}
