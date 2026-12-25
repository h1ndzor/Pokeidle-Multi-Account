//! Janela, menu, contas e extensões.
use crate::navegador::{self, Avisos, Contagem};
use crate::sistema::{self, Abertura, Dona};
use crate::{autoteste, porta, teste};
use nucleo_real::bloqueios::{self, Bloqueados, Vigia};
use nucleo_real::extensao::{self, Qual};
use nucleo_real::navegacao::{self, Politica, JOGO};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::menu::{Menu, MenuBuilder, SubmenuBuilder};
use tauri::webview::WebviewBuilder;
use tauri::window::WindowBuilder;
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, Rect, RunEvent, Webview, WebviewUrl, WebviewWindowBuilder, Window, WindowEvent};

pub const CONTAS: usize = 4;
const VER_TODAS: usize = CONTAS;
const SOBRE: &str = "Este é um programa de TESTE. Ele não substitui o PokeIdle Multi e não mexe nos dados dele.\n\n\
  O que ele faz: abre o jogo em 4 contas separadas, carrega as extensões que você escolher e mede se tudo continua \
  funcionando com a janela escondida e quanta memória gasta.\n\n\
  O que ele não faz: não clica, não compra, não caça e não envia nada ao jogo. As extensões que você carregar, \
  porém, fazem o que VOCÊ configurar nelas: não crie regras de compra só para testar.\n\n\
  Antes de entrar nas contas, feche o PokeIdle Multi: a mesma conta aberta em dois lugares pode derrubar uma delas.";

// O fechamento normal leva até uns 13 s (navegador.rs e fechar()); a segunda abertura espera um pouco mais.
const PRAZO_DA_TRAVA: Duration = Duration::from_secs(20);

pub enum Pedido {
  Menu(String),
  AbrirAqui(usize, String),
  Carregou(usize),
}

#[derive(Default)]
pub struct Conta {
  pub politica: Arc<Mutex<Politica>>,
  pub contagem: Arc<Contagem>,
  pub quedas: AtomicU64,
  pub bloqueados: Mutex<Bloqueados>,
  pub extensoes: Mutex<Vec<String>>,
  pub pronta: AtomicBool,
}

/// Janela, contas e estado, compartilhados entre as threads de trabalho.
pub struct Contexto {
  pub app: AppHandle,
  pub janela: Window,
  pub webviews: Vec<Webview>,
  pub contas: Arc<Vec<Conta>>,
  pub base: PathBuf,
  pub testando: AtomicBool,
  fechando: AtomicBool,
  /// Conta em tela cheia, ou VER_TODAS.
  foco: AtomicUsize,
}

impl Contexto {
  pub fn dona(&self) -> Dona {
    Dona(self.janela.hwnd().map(|h| h.0 as isize).unwrap_or(0))
  }
  fn bloqueados(&self) -> Vec<Bloqueados> {
    self.contas.iter().map(|c| c.bloqueados.lock().map(|b| b.clone()).unwrap_or_default()).collect()
  }
  fn pasta_extensao(&self, q: Qual) -> PathBuf {
    self.base.join("extensoes").join(q.pasta())
  }
}

/// O que as travas de uma webview contam para o resto do app.
struct AvisosDaConta {
  i: usize,
  contas: Arc<Vec<Conta>>,
  pedidos: Option<Sender<Pedido>>, // None na janela do painel.
  app: AppHandle,
}
impl Avisos for AvisosDaConta {
  fn bloqueou(&self, site: String) {
    if let Ok(mut b) = self.contas[self.i].bloqueados.lock() {
      bloqueios::registrar(&mut b, site); // vigiar() mostra em até 1 segundo.
    }
  }
  fn abrir_aqui(&self, endereco: String) {
    if let Some(p) = &self.pedidos {
      let _ = p.send(Pedido::AbrirAqui(self.i, endereco));
    }
  }
  fn carregou(&self) {
    if let Some(p) = &self.pedidos {
      let _ = p.send(Pedido::Carregou(self.i));
    }
  }
  fn caiu(&self) {
    self.contas[self.i].quedas.fetch_add(1, Ordering::Relaxed);
  }
  fn pediu_para_fechar(&self) {
    // A conta ignora (sistema::proteger_quadro). O painel fecha inteiro, em vez de sobrar uma janela vazia.
    if self.pedidos.is_none() {
      let (app, nome) = (self.app.clone(), format!("painel-{}", self.i));
      std::thread::spawn(move || app.get_webview_window(&nome).map(|j| j.destroy()));
    }
  }
}

// Os argumentos confirmados na prova sintética (cenário perfil-oculta), menos um: o wry também desliga por padrão o
// SmartScreen (msSmartScreenProtection), e aqui ele fica LIGADO porque há login de verdade. Todas as webviews precisam de argumentos iguais para usar um só navegador.
const ARGUMENTOS: &str = "--disable-features=msWebOOUI,msPdfOOUI,CalculateNativeWinOcclusion,IntensiveWakeUpThrottling \
  --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows";

macro_rules! configurar {
  ($b:expr, $base:expr, $i:expr, $politica:expr) => {{
    let politica: Arc<Mutex<Politica>> = $politica;
    // Um perfil do WebView2 por conta: cookies, armazenamento e extensões separados.
    let mut perfil = [0u8; 16];
    perfil[0] = 0xA0;
    perfil[15] = $i as u8 + 1;
    $b.browser_extensions_enabled(true)
      .additional_browser_args(ARGUMENTOS)
      .data_directory($base.join("navegador"))
      .profile_identifier(perfil)
      .devtools(false)
      // Sem isto o Tauri toma o arrastar-e-soltar e a página não consegue arrastar os próprios itens. O que vem de
      // fora do programa é recusado em navegador::proteger (AllowExternalDrop) e porta.rs.
      .disable_drag_drop_handler()
      // Mesma regra das travas de navegador.rs. O Tauri sempre registra um ouvinte de navegação que grava
      // "pode" ou "não pode"; com a mesma regra nos dois, a ordem entre eles não muda o resultado.
      .on_navigation(move |u| politica.lock().is_ok_and(|p| navegacao::permite(&p, u.as_str())))
  }};
}

fn pagina_vazia() -> WebviewUrl {
  WebviewUrl::External("about:blank".parse().expect("endereço fixo"))
}

fn menu(app: &tauri::App) -> tauri::Result<Menu<tauri::Wry>> {
  let mut contas = SubmenuBuilder::new(app, "Contas").text("ver-todas", "Ver as 4 juntas").separator();
  for i in 0..CONTAS {
    let conta = SubmenuBuilder::new(app, format!("Conta {}", i + 1))
      .text(format!("ver-{i}"), "Ver só esta conta (melhor para fazer login)")
      .text(format!("recarregar-{i}"), "Recarregar")
      .text(format!("inicio-{i}"), "Voltar para o começo do jogo")
      .text(format!("painel-{i}"), "Abrir o painel do Rotom Sniper")
      .build()?;
    contas = contas.item(&conta);
  }
  let extensoes = SubmenuBuilder::new(app, "Extensões")
    .text("ext-rotom", "Escolher a pasta do Rotom Sniper…")
    .text("ext-hunt", "Escolher a pasta da /hunt…")
    .separator()
    .text("ext-remover", "Tirar as extensões deste teste…")
    .build()?;
  let testes = SubmenuBuilder::new(app, "Testes")
    .text("testar-2", "Esconder por 2 minutos (ensaio)")
    .text("testar-10", "Esconder por 10 minutos")
    .text("testar-30", "Esconder por 30 minutos")
    .separator()
    .text("memoria", "Medir a memória agora")
    .text("relatorios", "Abrir a pasta dos relatórios")
    .build()?;
  let ajuda = SubmenuBuilder::new(app, "Ajuda").text("sobre", "O que este teste faz")
    .text("bloqueados", "Ver sites bloqueados")
    .text("dados", "Abrir a pasta de dados do teste (tem os seus logins: não envie)").build()?;
  MenuBuilder::new(app).items(&[&contas.build()?, &extensoes, &testes, &ajuda]).build()
}

/// Divide a janela em 2x2 ou põe uma conta em tela cheia. As outras vão para fora da área visível em vez de
/// serem escondidas: esconder uma webview faria o navegador reduzir o ritmo dela.
fn organizar(ctx: &Contexto) {
  let Ok(t) = ctx.janela.inner_size() else { return };
  if t.width < 2 || t.height < 2 {
    return; // Minimizada.
  }
  let foco = ctx.foco.load(Ordering::Relaxed);
  let (l, a) = (t.width / 2, t.height / 2);
  for (i, wv) in ctx.webviews.iter().enumerate() {
    let (x, y, l, a) = match foco {
      VER_TODAS => ((i as u32 % 2) * l, (i as u32 / 2) * a, l, a),
      f if f == i => (0, 0, t.width, t.height),
      _ => (t.width + 50, 0, l, a),
    };
    let _ = wv.set_bounds(Rect { position: PhysicalPosition::new(x as i32, y as i32).into(), size: PhysicalSize::new(l, a).into() });
  }
}

/// Põe a extensão (a cópia deste app) na conta, se ainda não estiver lá.
fn garantir_extensao(ctx: &Contexto, i: usize, q: Qual) -> Result<(), String> {
  let pasta = ctx.pasta_extensao(q);
  if !pasta.exists() {
    return Ok(());
  }
  let m = extensao::ler(&pasta)?;
  let wv = &ctx.webviews[i];
  let mut atual = navegador::extensoes(wv)?.into_iter().find(|e| q.nome_confere(&e.nome));
  if let Some(velha) = atual.take_if(|e| !e.ligada) {
    navegador::desinstalar(wv, &velha.id)?;
  }
  if atual.is_none() {
    let nova = navegador::instalar(wv, &pasta)?;
    if !nova.ligada {
      return Err("o navegador instalou, mas deixou desligada".into());
    }
  }
  if let Ok(mut e) = ctx.contas[i].extensoes.lock() {
    e.retain(|t| !t.starts_with(q.titulo()));
    e.push(format!("{} {}", q.titulo(), m.versao));
  }
  Ok(())
}

/// Travas, contagem e extensões ANTES de o jogo abrir. Sem as travas a conta não abre.
fn preparar_conta(ctx: &Contexto, i: usize, pedidos: &Sender<Pedido>) -> Vec<String> {
  let mut problemas = Vec::new();
  let (conta, wv) = (&ctx.contas[i], &ctx.webviews[i]);
  let avisos = Arc::new(AvisosDaConta { i, contas: ctx.contas.clone(), pedidos: Some(pedidos.clone()), app: ctx.app.clone() });
  if let Err(e) = navegador::proteger(wv, conta.politica.clone(), avisos) {
    return vec![format!("Conta {}: não abri o jogo porque as proteções não ligaram ({e}). Atualize o Windows e o WebView2.", i + 1)];
  }
  if let Err(e) = navegador::impedir_fechamento(wv) {
    problemas.push(format!("Conta {}: se a página pedir para fechar, a conta some até você reabrir o programa ({e}).", i + 1));
  }
  if let Err(e) = porta::permitir_arraste_interno(wv) {
    problemas.push(format!("Conta {}: arrastar itens dentro do jogo não vai funcionar ({e}). Arquivos de fora continuam recusados.", i + 1));
  }
  if let Err(e) = navegador::contar_mensagens(wv, conta.contagem.clone()) {
    problemas.push(format!("Conta {}: a contagem de mensagens não ligou ({e}); o teste escondido não vai conseguir avaliar.", i + 1));
  }
  for q in Qual::TODAS {
    if let Err(e) = garantir_extensao(ctx, i, q) {
      problemas.push(format!("Conta {}: {} não carregou ({e}).", i + 1, q.titulo()));
    }
  }
  conta.pronta.store(true, Ordering::Relaxed);
  problemas
}

fn liberar_politica(conta: &Conta) {
  if let Ok(mut p) = conta.politica.lock() {
    *p = Politica::Conta;
  }
}

fn abrir_endereco(wv: &Webview, endereco: &str) {
  if let Ok(u) = tauri::Url::parse(endereco) {
    let _ = wv.navigate(u); // As travas conferem de novo.
  }
}

fn raizes_dos_navegadores() -> Vec<PathBuf> {
  let pasta = |v: &str| std::env::var_os(v).map(PathBuf::from);
  extensao::raizes_dos_navegadores(pasta("LOCALAPPDATA").as_deref(), pasta("APPDATA").as_deref())
}

/// Onde a janela de escolha começa: a pasta de extensões do primeiro navegador encontrado.
fn comeco_da_escolha(raizes: &[PathBuf]) -> Option<PathBuf> {
  raizes.iter().flat_map(|r| [r.join("Default").join("Extensions"), r.join("Extensions")]).find(|p| p.is_dir())
}

fn importar_extensao(ctx: &Contexto, q: Qual) -> Result<Option<String>, String> {
  let raizes = raizes_dos_navegadores();
  let titulo = format!("Escolha a pasta Extensions do navegador onde está a extensão {}", q.titulo());
  let Some(escolhida) = sistema::escolher_pasta(ctx.dona(), &titulo, comeco_da_escolha(&raizes).as_deref())? else { return Ok(None) };
  let origem = extensao::achar(&escolhida, q, &raizes)?;
  let preparada = extensao::preparar(&origem, &ctx.pasta_extensao(q), q, &raizes)?;
  let versao = preparada.manifesto.versao.clone();
  // O que aparece aqui é lido da cópia já conferida, a mesma que será instalada.
  let pergunta = format!(
    "Confira antes de instalar nas 4 contas deste teste.\n\n{}\n\nPasta: {}\n\n\
     A extensão terá esses poderes sobre as contas logadas aqui.\n\nInstalar?",
    preparada.manifesto.resumo(),
    origem.display()
  );
  if !sistema::confirmar_com_cuidado(ctx.dona(), &pergunta) {
    preparada.desistir();
    return Ok(Some("Nada foi instalado.".into()));
  }
  // Tira a versão antiga das contas antes de trocar os arquivos. Se algo falhar, a antiga volta logo abaixo.
  let troca = tirar_das_contas(ctx, &[q]).and_then(|_| preparada.trocar());
  let mut falhas: Vec<String> = troca.err().into_iter().collect();
  for i in (0..CONTAS).filter(|&i| ctx.contas[i].pronta.load(Ordering::Relaxed)) {
    match garantir_extensao(ctx, i, q) {
      // A extensão só entra em páginas carregadas depois dela.
      Ok(()) => drop(ctx.webviews[i].reload()),
      Err(e) => falhas.push(format!("Conta {}: não carregou ({e}).", i + 1)),
    }
  }
  if falhas.is_empty() {
    Ok(Some(format!("{} {versao} carregada nas contas. As páginas do jogo foram recarregadas.", q.titulo())))
  } else {
    Err(format!("Nem tudo deu certo com {} {versao}:\n{}", q.titulo(), falhas.join("\n")))
  }
}

/// Tira estas extensões das contas (sem recarregar as páginas) e fecha os painéis abertos.
fn tirar_das_contas(ctx: &Contexto, quais: &[Qual]) -> Result<(), String> {
  for (i, wv) in ctx.webviews.iter().enumerate() {
    if let Some(j) = ctx.app.get_webview_window(&format!("painel-{i}")) {
      let _ = j.destroy();
    }
    if !ctx.contas[i].pronta.load(Ordering::Relaxed) {
      continue;
    }
    for e in navegador::extensoes(wv)?.iter().filter(|e| quais.iter().any(|q| q.nome_confere(&e.nome))) {
      navegador::desinstalar(wv, &e.id)?;
    }
    if let Ok(mut l) = ctx.contas[i].extensoes.lock() {
      l.retain(|t| !quais.iter().any(|q| t.starts_with(q.titulo())));
    }
  }
  Ok(())
}

fn remover_extensoes(ctx: &Contexto) -> Result<(), String> {
  tirar_das_contas(ctx, &Qual::TODAS)?;
  for wv in &ctx.webviews {
    let _ = wv.reload();
  }
  match std::fs::remove_dir_all(ctx.base.join("extensoes")) {
    Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(format!("não consegui apagar as cópias ({})", e.kind())),
    _ => Ok(()),
  }
}

/// Abre a página da extensão numa janela própria, na mesma conta, presa às páginas da extensão.
pub fn abrir_painel(ctx: &Contexto, i: usize, id: &str, pagina: &str) -> Result<tauri::WebviewWindow, String> {
  let nome = format!("painel-{i}");
  if let Some(j) = ctx.app.get_webview_window(&nome) {
    let _ = j.unminimize().and_then(|_| j.show()).and_then(|_| j.set_focus());
    return Ok(j);
  }
  let b = WebviewWindowBuilder::new(&ctx.app, nome, pagina_vazia()).title(format!("Painel da extensão - Conta {}", i + 1)).inner_size(1160.0, 760.0);
  let politica = Arc::new(Mutex::new(Politica::Painel(id.into())));
  let j = configurar!(b, ctx.base, i, politica.clone()).build().map_err(|_| "a janela do painel não abriu".to_string())?;
  let endereco = format!("chrome-extension://{id}/{pagina}");
  let avisos = Arc::new(AvisosDaConta { i, contas: ctx.contas.clone(), pedidos: None, app: ctx.app.clone() });
  let r = navegador::proteger(&j, politica, avisos)
    .and_then(|_| tauri::Url::parse(&endereco).map_err(|_| "endereço do painel inválido".to_string()))
    .and_then(|u| j.navigate(u).map_err(|_| "o painel não carregou".to_string()));
  if let Err(e) = r {
    let _ = j.destroy();
    return Err(e);
  }
  // Se falhar, o painel abre com a trava fechada: só não dá para arrastar itens dentro dele.
  let _ = porta::permitir_arraste_interno(&j);
  Ok(j)
}

fn painel_do_rotom(ctx: &Contexto, i: usize) -> Result<(), String> {
  let pasta = ctx.pasta_extensao(Qual::Rotom);
  if !pasta.exists() {
    return Err("Primeiro escolha a pasta do Rotom Sniper no menu Extensões.".into());
  }
  let m = extensao::ler(&pasta)?;
  let pagina = extensao::pagina_do_painel(&pasta, &m).ok_or("Esta versão do Rotom Sniper não tem painel próprio; use os controles dentro do jogo.")?;
  let instalada = navegador::extensoes(&ctx.webviews[i])?
    .into_iter()
    .find(|e| e.ligada && Qual::Rotom.nome_confere(&e.nome))
    .ok_or(format!("O Rotom Sniper não está carregado na Conta {}.", i + 1))?;
  abrir_painel(ctx, i, &instalada.id, &pagina).map(|_| ())
}

fn atender_menu(ctx: &Arc<Contexto>, id: &str) {
  let dona = ctx.dona();
  let (acao, i) = match id.rsplit_once('-') {
    Some((a, n)) => (a, n.parse::<usize>().ok()),
    None => (id, None),
  };
  let conta = i.filter(|&i| i < CONTAS);
  let mostrar = |r: Result<Option<String>, String>| match r {
    Ok(Some(t)) => sistema::avisar(dona, &t),
    Ok(None) => {}
    Err(e) => sistema::alertar(dona, &e),
  };
  match (acao, i, conta) {
    ("ver", _, alvo) => {
      ctx.foco.store(alvo.unwrap_or(VER_TODAS), Ordering::Relaxed);
      organizar(ctx);
    }
    ("recarregar", _, Some(i)) => drop(ctx.webviews[i].reload()),
    ("inicio", _, Some(i)) => abrir_endereco(&ctx.webviews[i], JOGO),
    ("painel", _, Some(i)) => mostrar(painel_do_rotom(ctx, i).map(|_| None)),
    ("ext", ..) if id == "ext-remover" => {
      if sistema::confirmar(dona, "Tirar o Rotom Sniper e a /hunt das 4 contas DESTE teste?\n\nAs regras criadas aqui dentro podem ser apagadas. O seu navegador e o PokeIdle Multi não mudam.") {
        mostrar(remover_extensoes(ctx).map(|_| Some("As extensões saíram deste teste.".into())));
      }
    }
    ("ext", ..) => mostrar(importar_extensao(ctx, if id == "ext-hunt" { Qual::Hunt } else { Qual::Rotom })),
    ("testar", Some(minutos), _) => teste::comecar(ctx.clone(), minutos as u64),
    ("memoria", ..) => mostrar(teste::memoria(ctx).map(|m| {
      Some(format!("Memória do teste inteiro (programa + navegador embutido + 4 contas):\n\n{}\n\n\"Em uso\" é o número parecido com o da coluna Memória do Gerenciador de Tarefas.", m.texto()))
    })),
    ("relatorios", ..) => sistema::abrir_no_explorador(&teste::pasta_dos_relatorios(ctx)),
    ("bloqueados", ..) => sistema::avisar(dona, &bloqueios::lista(&ctx.bloqueados())),
    ("sobre", ..) => sistema::avisar(dona, SOBRE),
    ("dados", ..) => sistema::abrir_no_explorador(&ctx.base),
    _ => {}
  }
}

/// Thread de trabalho: tudo que espera resposta do navegador roda aqui, nunca na thread da janela.
fn trabalhar(ctx: Arc<Contexto>, pedidos: Sender<Pedido>, fila: Receiver<Pedido>, primeira_vez: bool) {
  if primeira_vez {
    sistema::avisar(ctx.dona(), SOBRE);
  }
  let mut problemas = Vec::new();
  for i in 0..CONTAS {
    problemas.extend(preparar_conta(&ctx, i, &pedidos));
    if ctx.contas[i].pronta.load(Ordering::Relaxed) {
      liberar_politica(&ctx.contas[i]);
      abrir_endereco(&ctx.webviews[i], JOGO);
    }
  }
  if !problemas.is_empty() {
    sistema::alertar(ctx.dona(), &problemas.join("\n\n"));
  }
  for pedido in fila {
    match pedido {
      Pedido::Menu(id) => atender_menu(&ctx, &id),
      Pedido::AbrirAqui(i, endereco) => abrir_endereco(&ctx.webviews[i], &endereco),
      Pedido::Carregou(i) => drop(navegador::ligar_rede(&ctx.webviews[i])),
    }
  }
}

/// A cada segundo: mostra bloqueios novos (título e aviso), atualiza o ritmo de cada conta e traz a janela de
/// volta quando o programa é aberto de novo.
fn vigiar(ctx: Arc<Contexto>, com_avisos: bool) {
  let marca = ctx.base.join("mostrar");
  let mut antes = [0u64; CONTAS];
  let mut ritmo = String::from("abrindo as contas");
  let mut titulo = String::new();
  let mut vigia = Vigia::default();
  let na_tela = Arc::new(AtomicBool::new(false));
  let mut segundo = 0u64;
  while !ctx.fechando.load(Ordering::SeqCst) {
    std::thread::sleep(Duration::from_secs(1));
    segundo += 1;
    if marca.exists() && !ctx.fechando.load(Ordering::SeqCst) {
      let apareceu = ctx.janela.show().and_then(|_| ctx.janela.unminimize()).and_then(|_| ctx.janela.set_focus()).is_ok();
      // Fechando, a marca fica: é assim que a segunda abertura sabe que precisa esperar.
      if apareceu && !ctx.fechando.load(Ordering::SeqCst) {
        let _ = std::fs::remove_file(&marca);
      }
    }
    if segundo.is_multiple_of(10) {
      let partes: Vec<String> = (0..CONTAS)
        .map(|i| {
          let agora = ctx.contas[i].contagem.recebidas.load(Ordering::Relaxed);
          let n = agora - std::mem::replace(&mut antes[i], agora);
          format!("Conta {}: {}", i + 1, if n == 0 { "sem mensagens".into() } else { format!("{n} msg/10s") })
        })
        .collect();
      ritmo = partes.join(" | ");
    }
    vigia.olhar(ctx.bloqueados());
    let novo = vigia.titulo(&ritmo);
    if novo != titulo && ctx.janela.set_title(&novo).is_ok() {
      titulo = novo;
    }
    // Um aviso por vez, e nunca durante o teste escondido: os pendentes esperam.
    if com_avisos && !ctx.testando.load(Ordering::SeqCst) && !na_tela.load(Ordering::SeqCst) {
      if let Some(texto) = vigia.aviso() {
        na_tela.store(true, Ordering::SeqCst);
        let (dona, na_tela) = (ctx.dona(), na_tela.clone());
        std::thread::spawn(move || {
          sistema::alertar(dona, &texto);
          na_tela.store(false, Ordering::SeqCst);
        });
      }
    }
  }
}

/// Fecha as contas e espera o navegador gravar os cookies e sair. O WebView2 não tem um "gravar agora".
pub fn fechar(ctx: &Contexto) {
  if ctx.fechando.swap(true, Ordering::SeqCst) {
    return;
  }
  sistema::liberar_quadros();
  let espera = navegador::processo_do_navegador(&ctx.webviews[0]).ok().and_then(sistema::Espera::de);
  for j in ctx.app.webview_windows().values() {
    let _ = j.destroy();
  }
  let _ = ctx.janela.destroy();
  match espera {
    Some(e) => e.sair(10_000),
    None => std::thread::sleep(Duration::from_secs(5)),
  }
  ctx.app.exit(0);
}

fn abrir(app: &tauri::App, base: &Path) -> tauri::Result<Contexto> {
  let janela = WindowBuilder::new(app, "principal")
    .title("TESTE em Rust")
    .inner_size(1280.0, 800.0)
    .min_inner_size(640.0, 480.0)
    .maximized(true)
    .menu(menu(app)?)
    .build()?;
  let t = janela.inner_size()?;
  let contas: Vec<Conta> = (0..CONTAS).map(|_| Conta::default()).collect();
  let mut webviews = Vec::new();
  for (i, conta) in contas.iter().enumerate() {
    let b = configurar!(WebviewBuilder::new(format!("conta-{i}"), pagina_vazia()), base, i, conta.politica.clone());
    webviews.push(janela.add_child(b, PhysicalPosition::new(0, 0), PhysicalSize::new(t.width / 2, t.height / 2))?);
  }
  let ctx = Contexto {
    app: app.handle().clone(),
    janela,
    webviews,
    contas: Arc::new(contas),
    base: base.to_path_buf(),
    testando: AtomicBool::new(false),
    fechando: AtomicBool::new(false),
    foco: AtomicUsize::new(VER_TODAS),
  };
  organizar(&ctx);
  Ok(ctx)
}

pub fn rodar() {
  // Estas variáveis mudariam a pasta de dados ou abririam depuração no navegador embutido.
  for v in ["ADDITIONAL_BROWSER_ARGUMENTS", "USER_DATA_FOLDER", "BROWSER_EXECUTABLE_FOLDER", "RELEASE_CHANNEL_PREFERENCE", "CHANNEL_SEARCH_KIND",
    "RELEASE_CHANNELS", "PIPE_FOR_SCRIPT_DEBUGGER", "WAIT_FOR_SCRIPT_DEBUGGER"] {
    std::env::remove_var(format!("WEBVIEW2_{v}"));
  }
  let auto = autoteste::pedido();
  if let Some(saida) = autoteste::segunda_abertura() {
    return autoteste::rodar_segunda(&saida, PRAZO_DA_TRAVA);
  }
  let base = match (&auto, std::env::var_os("LOCALAPPDATA")) {
    (Some(a), _) => a.saida.join("dados"),
    (None, Some(p)) => PathBuf::from(p).join("PokeIdleMultiTesteRust"),
    (None, None) => return sistema::alertar(Dona(0), "Não achei a pasta de dados do Windows (LOCALAPPDATA)."),
  };
  let primeira_vez = !base.join("navegador").exists();
  if std::fs::create_dir_all(&base).is_err() {
    return sistema::alertar(Dona(0), "Não consegui criar a pasta de dados do teste.");
  }
  let trava = if auto.is_some() { autoteste::TRAVA } else { "Local\\PokeIdleMultiTesteRust" };
  match sistema::abrir_ou_mostrar(trava, &base.join("mostrar"), PRAZO_DA_TRAVA) {
    Abertura::Livre => {}
    Abertura::Mostrada => return,
    Abertura::Presa => {
      if auto.is_none() {
        sistema::alertar(Dona(0), "O programa de teste já está aberto, mas não respondeu. Ele pode estar terminando de fechar.\n\n\
          Espere 1 minuto e abra de novo. Se continuar assim, reinicie o computador. Os seus logins não se perdem por causa deste aviso.");
      }
      return;
    }
  }
  let _ = std::fs::remove_file(base.join("mostrar"));

  let (pedidos, fila) = mpsc::channel();
  let (redesenhar, desenhos) = mpsc::channel::<()>();
  let (do_menu, de_dentro) = (pedidos.clone(), pedidos);
  let ctx_eventos: Arc<Mutex<Option<Arc<Contexto>>>> = Arc::default();
  let ctx_janela = ctx_eventos.clone();
  let feito = tauri::Builder::default()
    .on_menu_event(move |_, e| {
      let _ = do_menu.send(Pedido::Menu(e.id().0.clone()));
    })
    .on_window_event(move |janela, evento| {
      if janela.label() != "principal" {
        return;
      }
      match evento {
        WindowEvent::Resized(_) => drop(redesenhar.send(())),
        WindowEvent::CloseRequested { api, .. } => {
          if let Some(ctx) = ctx_janela.lock().ok().and_then(|c| c.clone()) {
            api.prevent_close();
            std::thread::spawn(move || fechar(&ctx));
          }
        }
        _ => {}
      }
    })
    .setup(move |app| {
      let ctx = match abrir(app, &base) {
        Ok(c) => Arc::new(c),
        Err(_) => {
          if auto.is_none() {
            sistema::alertar(Dona(0), "O navegador embutido do Windows (WebView2) não abriu. Instale o \"WebView2 Runtime\" no site da Microsoft e tente de novo.");
          }
          std::process::exit(1);
        }
      };
      if let Ok(mut c) = ctx_eventos.lock() {
        *c = Some(ctx.clone());
      }
      let c = ctx.clone();
      std::thread::spawn(move || {
        while desenhos.recv().is_ok() {
          while desenhos.try_recv().is_ok() {} // Arrastar a borda gera dezenas de avisos: vale o último.
          organizar(&c);
        }
      });
      let (c, com_avisos) = (ctx.clone(), auto.is_none());
      std::thread::spawn(move || vigiar(c, com_avisos));
      match auto {
        Some(a) => drop(std::thread::spawn(move || autoteste::rodar(&ctx, &a, |i| preparar_conta(&ctx, i, &de_dentro), liberar_politica))),
        None => {
          std::thread::spawn(move || trabalhar(ctx, de_dentro, fila, primeira_vez));
        }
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
    Err(_) => sistema::alertar(Dona(0), "O programa de teste não conseguiu abrir."),
  }
}
