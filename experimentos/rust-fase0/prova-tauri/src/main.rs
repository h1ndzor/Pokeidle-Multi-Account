// Prova fase 0 (experimental): o PokeIdle Multi pode ser refeito em Rust + Tauri 2 no Windows?
// Só páginas e extensão sintéticas servidas em 127.0.0.1; nunca o jogo nem contas reais.
//
// Roteiro (mesmo do Electron de referência em ../electron-ref/main.cjs):
//  1. Uma janela com 4 webviews filhas (uma por conta), cada conta com armazenamento isolado:
//     FASE0_ISOLAMENTO=perfil    -> uma pasta de dados e um perfil WebView2 por conta (um só processo de navegador)
//     FASE0_ISOLAMENTO=diretorio -> uma pasta de dados por conta (um ambiente WebView2 por conta)
//  2. Extensão Manifest V3 sintética adicionada em cada conta ANTES de navegar (AddBrowserExtension),
//     com ID devolvido; depois a página chrome-extension://ID/cockpit.html é aberta numa janela oculta
//     da mesma conta e o chrome.storage.local dela é lido (como o cockpit do Rotom Sniper).
//  3. Script injetado em todo documento (initialization_script_for_all_frames) e leitura dos quadros de
//     WebSocket pelo protocolo DevTools do WebView2 (Network.webSocketFrameReceived/Sent), além de
//     Runtime.evaluate com awaitPromise/userGesture (equivalente ao executeJavaScript(código, true)).
//  4. A janela é escondida (FASE0_MODO=oculta) ou minimizada (FASE0_MODO=minimizada) por
//     FASE0_SEGUNDOS_OCULTA segundos e as contas seguem contando timers e quadros.
//  5. Marcadores medir-visivel / medir-oculta na pasta de saída para o PowerShell medir a memória, com a
//     lista de processos que o próprio WebView2 informa (processos-*.json) para conferir a cobertura.
//     Marcadores ocultou / reexibir delimitam o trecho em que o PowerShell confere o estado NATIVO da janela.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(not(windows))]
fn main() {
  eprintln!("prova-fase0 só roda no Windows (WebView2).");
  std::process::exit(2);
}

#[cfg(windows)]
fn main() {
  prova::rodar();
}

#[cfg(windows)]
mod prova {
  use serde_json::{json, Value};
  use std::cell::RefCell;
  use std::collections::{HashMap, HashSet};
  use std::path::{Path, PathBuf};
  use std::sync::{mpsc, Arc, Mutex, OnceLock};
  use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
  use tauri::webview::{PlatformWebview, WebviewBuilder};
  use tauri::window::WindowBuilder;
  use tauri::{AppHandle, LogicalPosition, LogicalSize, Webview, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Window};
  use webview2_com::Microsoft::Web::WebView2::Win32::{
    ICoreWebView2, ICoreWebView2BrowserExtension, ICoreWebView2BrowserExtensionList, ICoreWebView2Environment8, ICoreWebView2Profile7,
    ICoreWebView2_13, COREWEBVIEW2_PROCESS_KIND,
  };
  use webview2_com::{
    take_pwstr, CallDevToolsProtocolMethodCompletedHandler, DevToolsProtocolEventReceivedEventHandler,
    ProfileAddBrowserExtensionCompletedHandler, ProfileGetBrowserExtensionsCompletedHandler,
  };
  use windows::core::{IUnknown, Interface, HSTRING, PWSTR};

  const NOME_EXTENSAO: &str = "PokeIdle Fase0 Sintetica";
  // Roda antes dos scripts da página, em todos os quadros (equivale ao Page.addScriptToEvaluateOnNewDocument do Electron).
  const INJETADO: &str = "window.__fase0Injetado = { em: Date.now(), principal: window === window.top };";
  // A promessa só resolve depois de um setTimeout real (esperouMs prova que awaitPromise esperou). O gesto é lido
  // antes da espera; GESTO é o controle negativo, avaliado sem userGesture antes da primeira foto.
  const RELATORIO: &str = "(async () => { const gesto = navigator.userActivation ? navigator.userActivation.isActive : null; \
    const t0 = performance.now(); await new Promise(ok => setTimeout(ok, 200)); \
    const r = typeof window.__fase0Relatorio === 'function' ? window.__fase0Relatorio() : null; \
    return { relatorio: r, gesto, esperouMs: performance.now() - t0 }; })()";
  const GESTO: &str = "navigator.userActivation ? navigator.userActivation.isActive : null";
  const PRONTA: &str = "document.readyState === 'complete' && typeof window.__fase0Relatorio === 'function'";
  const COCKPIT_PRONTO: &str = "document.readyState === 'complete' && typeof chrome !== 'undefined' && !!(chrome.storage && chrome.storage.local)";
  const COCKPIT_LER: &str = "new Promise((ok, falha) => chrome.storage.local.get(['conta', 'nonce', 'em'], r => chrome.runtime.lastError ? falha(new Error(chrome.runtime.lastError.message)) : ok({ valor: r, id: chrome.runtime.id, url: location.href })))";

  thread_local! {
    // Os objetos COM dos receptores de eventos ficam vivos até o fim (só na thread principal).
    static GUARDA: RefCell<Vec<IUnknown>> = const { RefCell::new(Vec::new()) };
  }

  pub struct Cfg {
    url: String,
    saida: PathBuf,
    dados: PathBuf,
    ext: PathBuf,
    isolamento: String,
    modo: String,
    sem_throttle: bool,
    segundos_oculta: u64,
    rodada: u32,
    medir: bool,
    nonce: String,
  }

  impl Cfg {
    fn do_ambiente() -> Cfg {
      let v = |k: &str, padrao: &str| std::env::var(k).unwrap_or_else(|_| padrao.to_string());
      let base = std::env::current_dir().unwrap_or_default();
      Cfg {
        url: v("FASE0_URL", "http://127.0.0.1:47800"),
        saida: PathBuf::from(v("FASE0_SAIDA", &base.join("saida").to_string_lossy())),
        dados: PathBuf::from(v("FASE0_DADOS", &base.join("dados").to_string_lossy())),
        ext: PathBuf::from(v("FASE0_EXT", &base.join("extensao").to_string_lossy())),
        isolamento: v("FASE0_ISOLAMENTO", "perfil"),
        modo: v("FASE0_MODO", "oculta"),
        sem_throttle: v("FASE0_SEM_THROTTLE", "1") == "1",
        segundos_oculta: v("FASE0_SEGUNDOS_OCULTA", "60").parse().unwrap_or(60),
        rodada: v("FASE0_RODADA", "1").parse().unwrap_or(1),
        medir: v("FASE0_MEDIR", "0") == "1",
        nonce: v("FASE0_NONCE", &format!("{:x}{:x}", agora_ms(), std::process::id())),
      }
    }
    fn args(&self) -> String {
      // O wry põe estes três por padrão; ao passar argumentos próprios eles precisam ser repetidos.
      let mut recursos = String::from("msWebOOUI,msPdfOOUI,msSmartScreenProtection");
      let mut extra = String::new();
      if self.sem_throttle {
        recursos.push_str(",CalculateNativeWinOcclusion,IntensiveWakeUpThrottling");
        extra.push_str(" --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows");
      }
      format!("--disable-features={recursos}{extra}")
    }
    fn perfil(i: usize) -> [u8; 16] {
      let mut id = [0u8; 16];
      id[0] = 0xF0;
      id[15] = (i + 1) as u8;
      id
    }
  }

  // Mesmas opções para as webviews das contas e para a janela oculta do cockpit (mesmo armazenamento).
  macro_rules! aplicar {
    ($b:expr, $cfg:expr, $i:expr) => {{
      let b = $b.browser_extensions_enabled(true).additional_browser_args(&$cfg.args()).initialization_script_for_all_frames(INJETADO);
      if $cfg.isolamento == "diretorio" {
        b.data_directory($cfg.dados.join(format!("conta-{}", $i + 1)))
      } else {
        b.data_directory($cfg.dados.join("compartilhado")).profile_identifier(Cfg::perfil($i))
      }
    }};
  }

  // Última sequência vista em cada socket da conta (tick n do servidor, ping k da página).
  #[derive(Default, Clone)]
  struct Seq {
    tick: i64,
    ping: i64,
  }

  // Quadros da conta numa janela de 10 s do relógio monotônico do host.
  #[derive(Default, Clone)]
  struct Janela {
    r: u64,
    e: u64,
  }
  const JANELA_MS: u128 = 10_000;

  #[derive(Default, Clone)]
  struct Cdp {
    // Fim da URL do socket desta conta nesta rodada (/ws?n=RODADA&c=N).
    url_conta: String,
    criados: u64,
    recebidos: u64,
    recebidos_jogo: u64,
    enviados: u64,
    enviados_jogo: u64,
    // Quadros no socket da conta fora do contrato (outra conta, formato estranho) e sequências repetidas.
    fora: u64,
    duplicados: u64,
    fechados: u64,
    sockets: HashMap<String, Seq>,
    amostra: Option<String>,
    janelas: HashMap<u128, Janela>,
  }
  impl Cdp {
    fn json(&self) -> Value {
      let janelas: serde_json::Map<String, Value> = self.janelas.iter().map(|(k, j)| (k.to_string(), json!({ "r": j.r, "e": j.e }))).collect();
      json!({ "criados": self.criados, "recebidos": self.recebidos, "recebidosJogo": self.recebidos_jogo,
              "enviados": self.enviados, "enviadosJogo": self.enviados_jogo, "fora": self.fora, "duplicados": self.duplicados,
              "fechados": self.fechados, "socketsConta": self.sockets.len(), "amostra": self.amostra, "janelas": janelas,
              "agoraMs": agora_ms(), "monoMs": mono_ms() })
    }
  }
  type Estado = Arc<Mutex<Vec<Cdp>>>;

  fn agora_ms() -> u128 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0)
  }

  // Relógio monotônico do host (não volta nem pula com ajuste de hora).
  fn mono_ms() -> u128 {
    static INICIO: OnceLock<Instant> = OnceLock::new();
    INICIO.get_or_init(Instant::now).elapsed().as_millis()
  }

  // Webview da conta e janela do cockpit expõem o mesmo acesso ao WebView2 nativo.
  trait ComWebview {
    fn com<F: FnOnce(PlatformWebview) + Send + 'static>(&self, f: F) -> tauri::Result<()>;
  }
  impl ComWebview for Webview {
    fn com<F: FnOnce(PlatformWebview) + Send + 'static>(&self, f: F) -> tauri::Result<()> {
      self.with_webview(f)
    }
  }
  impl ComWebview for WebviewWindow {
    fn com<F: FnOnce(PlatformWebview) + Send + 'static>(&self, f: F) -> tauri::Result<()> {
      self.with_webview(f)
    }
  }

  fn core(pw: &PlatformWebview) -> windows::core::Result<ICoreWebView2> {
    unsafe { pw.controller().CoreWebView2() }
  }

  fn erro_com(e: windows::core::Error) -> String {
    format!("{:#010x} {}", e.code().0, e.message())
  }

  // Chama um método do protocolo DevTools e espera o JSON de resposta (o retorno chega na thread principal).
  fn cdp<W: ComWebview>(wv: &W, metodo: &str, params: Value, espera: Duration) -> Result<Value, String> {
    let (tx, rx) = mpsc::channel::<Result<String, String>>();
    let metodo = metodo.to_string();
    let params = params.to_string();
    wv.com(move |pw| {
      let tx_fim = tx.clone();
      let r = (|| -> windows::core::Result<()> {
        let core = core(&pw)?;
        let h = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |res, json| {
          let _ = tx_fim.send(res.map(|_| json).map_err(erro_com));
          Ok(())
        }));
        unsafe { core.CallDevToolsProtocolMethod(&HSTRING::from(metodo.as_str()), &HSTRING::from(params.as_str()), &h) }
      })();
      if let Err(e) = r {
        let _ = tx.send(Err(erro_com(e)));
      }
    })
    .map_err(|e| e.to_string())?;
    match rx.recv_timeout(espera) {
      Ok(Ok(s)) => serde_json::from_str(&s).map_err(|e| e.to_string()),
      Ok(Err(e)) => Err(e),
      Err(_) => Err("tempo esgotado".into()),
    }
  }

  fn avaliar<W: ComWebview>(wv: &W, expressao: &str, espera: Duration, gesto: bool) -> Result<Value, String> {
    let r = cdp(wv, "Runtime.evaluate",
      json!({ "expression": expressao, "awaitPromise": true, "returnByValue": true, "userGesture": gesto }), espera)?;
    if let Some(ex) = r.get("exceptionDetails") {
      let texto = ex.pointer("/exception/description").or_else(|| ex.get("text")).cloned().unwrap_or(Value::Null);
      return Err(format!("exceção: {}", texto));
    }
    Ok(r.pointer("/result/value").cloned().unwrap_or(Value::Null))
  }

  fn esperar<W: ComWebview>(wv: &W, condicao: &str, limite: Duration) -> Result<(), String> {
    let fim = Instant::now() + limite;
    let mut ultimo = String::from("nunca avaliou");
    while Instant::now() < fim {
      match avaliar(wv, condicao, Duration::from_secs(5), false) {
        Ok(Value::Bool(true)) => return Ok(()),
        Ok(v) => ultimo = format!("condição ainda {v}"),
        Err(e) => ultimo = e,
      }
      std::thread::sleep(Duration::from_millis(500));
    }
    Err(format!("tempo esgotado ({ultimo})"))
  }

  // Só conta quadros do socket desta conta (URL /ws?n=RODADA&c=N) cujo campo "c" é a própria conta; o resto vira "fora".
  // Sequência que não avança (n do tick ou k do ping) vira "duplicados".
  fn registrar(estado: &Estado, i: usize, evento: &str, json_txt: &str) {
    let Ok(p) = serde_json::from_str::<Value>(json_txt) else { return };
    let Ok(mut todos) = estado.lock() else { return };
    let c = &mut todos[i];
    let conta = (i + 1).to_string();
    let id = p.get("requestId").and_then(Value::as_str).unwrap_or("").to_string();
    match evento {
      "Network.webSocketCreated" => {
        c.criados += 1;
        if p.get("url").and_then(Value::as_str).is_some_and(|u| u.ends_with(&c.url_conta)) {
          c.sockets.entry(id).or_default();
        }
      }
      "Network.webSocketFrameReceived" | "Network.webSocketFrameSent" => {
        let recebido = evento.ends_with("Received");
        if recebido {
          c.recebidos += 1;
        } else {
          c.enviados += 1;
        }
        let Some(seq) = c.sockets.get_mut(&id) else { return };
        let carga = p.pointer("/response/payloadData").and_then(Value::as_str).unwrap_or("");
        let q: Value = serde_json::from_str(carga).unwrap_or(Value::Null);
        let n = if recebido {
          q.get("n").and_then(Value::as_i64).filter(|_| q.get("t").and_then(Value::as_str) == Some("tick"))
        } else {
          q.get("ping").and_then(Value::as_i64)
        };
        let (Some(n), Some(dono)) = (n, q.get("c").and_then(Value::as_str)) else {
          c.fora += 1;
          return;
        };
        if dono != conta {
          c.fora += 1;
          return;
        }
        let ultimo = if recebido { &mut seq.tick } else { &mut seq.ping };
        if n <= *ultimo {
          c.duplicados += 1;
          return;
        }
        *ultimo = n;
        let janela = c.janelas.entry(mono_ms() / JANELA_MS).or_default();
        if recebido {
          janela.r += 1;
          c.recebidos_jogo += 1;
          if c.amostra.is_none() {
            c.amostra = Some(carga.chars().take(60).collect());
          }
        } else {
          janela.e += 1;
          c.enviados_jogo += 1;
        }
      }
      "Network.webSocketClosed" => c.fechados += 1,
      _ => {}
    }
  }

  // Assina os eventos de WebSocket e devolve versão do motor e PID do navegador.
  fn preparar_cdp(wv: &Webview, i: usize, estado: Estado) -> Result<Value, String> {
    let (tx, rx) = mpsc::channel::<Result<Value, String>>();
    wv.com(move |pw| {
      let r = (|| -> windows::core::Result<Value> {
        let core = core(&pw)?;
        for evento in ["Network.webSocketCreated", "Network.webSocketFrameReceived", "Network.webSocketFrameSent", "Network.webSocketClosed"] {
          let receptor = unsafe { core.GetDevToolsProtocolEventReceiver(&HSTRING::from(evento))? };
          let estado = estado.clone();
          let nome = evento.to_string();
          let h = DevToolsProtocolEventReceivedEventHandler::create(Box::new(move |_wv, args| {
            if let Some(args) = args {
              let mut p = PWSTR::null();
              unsafe { args.ParameterObjectAsJson(&mut p)? };
              registrar(&estado, i, &nome, &take_pwstr(p));
            }
            Ok(())
          }));
          let mut token = 0i64;
          unsafe { receptor.add_DevToolsProtocolEventReceived(&h, &mut token)? };
          GUARDA.with(|g| {
            if let Ok(u) = receptor.cast::<IUnknown>() {
              g.borrow_mut().push(u);
            }
          });
        }
        let mut versao = PWSTR::null();
        unsafe { pw.environment().BrowserVersionString(&mut versao)? };
        let mut pid = 0u32;
        unsafe { core.BrowserProcessId(&mut pid)? };
        Ok(json!({ "versao": take_pwstr(versao), "pidNavegador": pid }))
      })();
      let _ = tx.send(r.map_err(erro_com));
    })
    .map_err(|e| e.to_string())?;
    rx.recv_timeout(Duration::from_secs(10)).map_err(|_| "tempo esgotado".to_string())?
  }

  fn perfil7(pw: &PlatformWebview) -> windows::core::Result<ICoreWebView2Profile7> {
    let core = core(pw)?;
    unsafe { core.cast::<ICoreWebView2_13>()?.Profile()?.cast::<ICoreWebView2Profile7>() }
  }

  fn dados_extensao(ext: &ICoreWebView2BrowserExtension) -> windows::core::Result<(String, String)> {
    let (mut id, mut nome) = (PWSTR::null(), PWSTR::null());
    unsafe {
      ext.Id(&mut id)?;
      ext.Name(&mut nome)?;
    }
    Ok((take_pwstr(id), take_pwstr(nome)))
  }

  // Lista as extensões do perfil (usada quando a extensão já estava instalada numa rodada anterior).
  fn listar_extensoes(wv: &Webview) -> Result<Vec<(String, String)>, String> {
    let (tx, rx) = mpsc::channel::<Result<Vec<(String, String)>, String>>();
    wv.com(move |pw| {
      let tx_fim = tx.clone();
      let r = (|| -> windows::core::Result<()> {
        let perfil = perfil7(&pw)?;
        let h = ProfileGetBrowserExtensionsCompletedHandler::create(Box::new(move |res, lista: Option<ICoreWebView2BrowserExtensionList>| {
          let saida = (|| -> windows::core::Result<Vec<(String, String)>> {
            res?;
            let mut v = Vec::new();
            if let Some(lista) = lista {
              let mut n = 0u32;
              unsafe { lista.Count(&mut n)? };
              for k in 0..n {
                let ext = unsafe { lista.GetValueAtIndex(k)? };
                v.push(dados_extensao(&ext)?);
              }
            }
            Ok(v)
          })();
          let _ = tx_fim.send(saida.map_err(erro_com));
          Ok(())
        }));
        unsafe { perfil.GetBrowserExtensions(&h) }
      })();
      if let Err(e) = r {
        let _ = tx.send(Err(erro_com(e)));
      }
    })
    .map_err(|e| e.to_string())?;
    rx.recv_timeout(Duration::from_secs(15)).map_err(|_| "tempo esgotado".to_string())?
  }

  fn adicionar_extensao(wv: &Webview, pasta: &Path) -> Value {
    let (tx, rx) = mpsc::channel::<Result<(String, String), String>>();
    let caminho = HSTRING::from(pasta);
    let envio = wv.com(move |pw| {
      let tx_fim = tx.clone();
      let r = (|| -> windows::core::Result<()> {
        let perfil = perfil7(&pw)?;
        let h = ProfileAddBrowserExtensionCompletedHandler::create(Box::new(move |res, ext: Option<ICoreWebView2BrowserExtension>| {
          let saida = res.and_then(|_| match ext {
            Some(e) => dados_extensao(&e),
            None => Err(windows::core::Error::from_hresult(windows::core::HRESULT(0x80004005u32 as i32))),
          });
          let _ = tx_fim.send(saida.map_err(erro_com));
          Ok(())
        }));
        unsafe { perfil.AddBrowserExtension(&caminho, &h) }
      })();
      if let Err(e) = r {
        let _ = tx.send(Err(erro_com(e)));
      }
    });
    if let Err(e) = envio {
      return json!({ "ok": false, "erro": e.to_string() });
    }
    match rx.recv_timeout(Duration::from_secs(20)) {
      Ok(Ok((id, nome))) => json!({ "ok": true, "id": id, "nome": nome, "via": "AddBrowserExtension" }),
      Ok(Err(erro)) => match listar_extensoes(wv) {
        Ok(lista) => match lista.into_iter().find(|(_, n)| n == NOME_EXTENSAO) {
          Some((id, nome)) => json!({ "ok": true, "id": id, "nome": nome, "via": "GetBrowserExtensions", "erroAdicionar": erro }),
          None => json!({ "ok": false, "erro": erro }),
        },
        Err(e2) => json!({ "ok": false, "erro": erro, "erroListar": e2 }),
      },
      Err(_) => json!({ "ok": false, "erro": "tempo esgotado ao adicionar" }),
    }
  }

  // Abre chrome-extension://ID/cockpit.html numa janela oculta da mesma conta e lê o chrome.storage.local.
  fn cockpit(app: &AppHandle, cfg: &Cfg, i: usize, id: &str) -> Value {
    let url = match format!("chrome-extension://{id}/cockpit.html").parse() {
      Ok(u) => u,
      Err(e) => return json!({ "ok": false, "erro": format!("url: {e}") }),
    };
    let b = WebviewWindowBuilder::new(app, format!("cockpit-{}", i + 1), WebviewUrl::External(url))
      .title(format!("Cockpit conta {}", i + 1))
      .inner_size(800.0, 600.0)
      .visible(false);
    let janela = match aplicar!(b, cfg, i).build() {
      Ok(j) => j,
      Err(e) => return json!({ "ok": false, "erro": format!("criar janela: {e}") }),
    };
    let r = match esperar(&janela, COCKPIT_PRONTO, Duration::from_secs(20)) {
      Err(e) => json!({ "ok": false, "erro": format!("cockpit não ficou pronto: {e}") }),
      Ok(()) => match avaliar(&janela, COCKPIT_LER, Duration::from_secs(10), false) {
        Ok(v) => json!({ "ok": true, "leitura": v }),
        Err(e) => json!({ "ok": false, "erro": e }),
      },
    };
    let _ = janela.destroy();
    r
  }

  fn foto(contas: &[Webview], estado: &Estado, por_conta: &mut [Value], nome: &str) {
    for (i, wv) in contas.iter().enumerate() {
      let rel = avaliar(wv, RELATORIO, Duration::from_secs(15), true).unwrap_or_else(|e| json!({ "erro": e }));
      por_conta[i][nome] = json!({ "hostMs": agora_ms(), "pagina": rel });
      let cdp = estado.lock().map(|t| t[i].json()).unwrap_or(Value::Null);
      por_conta[i]["cdp"][nome] = cdp;
    }
  }

  fn marcar(cfg: &Cfg, nome: &str) {
    let _ = std::fs::write(cfg.saida.join(nome), std::process::id().to_string());
  }

  // Processos que o WebView2 diz usar (todas as contas, sem repetir): o PowerShell soma a árvore do host e
  // confere se cada um destes entrou na medição.
  fn processos(contas: &[Webview]) -> Value {
    let mut pids: Vec<Value> = Vec::new();
    let mut vistos = HashSet::new();
    let mut erros: Vec<String> = Vec::new();
    for (i, wv) in contas.iter().enumerate() {
      let (tx, rx) = mpsc::channel::<Result<Vec<(i32, i32)>, String>>();
      let envio = wv.com(move |pw| {
        let r = (|| -> windows::core::Result<Vec<(i32, i32)>> {
          let env8 = pw.environment().cast::<ICoreWebView2Environment8>()?;
          let lista = unsafe { env8.GetProcessInfos()? };
          let mut n = 0u32;
          unsafe { lista.Count(&mut n)? };
          let mut v = Vec::new();
          for k in 0..n {
            let info = unsafe { lista.GetValueAtIndex(k)? };
            let (mut pid, mut tipo) = (0i32, COREWEBVIEW2_PROCESS_KIND(-1));
            unsafe {
              info.ProcessId(&mut pid)?;
              info.Kind(&mut tipo)?;
            }
            v.push((pid, tipo.0));
          }
          Ok(v)
        })();
        let _ = tx.send(r.map_err(erro_com));
      });
      if let Err(e) = envio {
        erros.push(format!("conta {}: {e}", i + 1));
        continue;
      }
      match rx.recv_timeout(Duration::from_secs(10)) {
        Ok(Ok(v)) => {
          for (pid, tipo) in v {
            if vistos.insert(pid) {
              pids.push(json!({ "pid": pid, "tipo": tipo, "conta": i + 1 }));
            }
          }
        }
        Ok(Err(e)) => erros.push(format!("conta {}: {e}", i + 1)),
        Err(_) => erros.push(format!("conta {}: tempo esgotado", i + 1)),
      }
    }
    json!({ "fonte": "ICoreWebView2Environment8.GetProcessInfos", "hostPid": std::process::id(), "pids": pids, "erros": erros })
  }

  fn gravar_processos(cfg: &Cfg, contas: &[Webview], fase: &str) {
    let v = processos(contas);
    let _ = std::fs::write(cfg.saida.join(format!("processos-{fase}.json")), serde_json::to_vec_pretty(&v).unwrap_or_default());
  }

  // Estado da janela segundo o Tauri (diagnóstico; o veredito usa o que o PowerShell lê do Windows).
  fn estado_janela(janela: &Window) -> Value {
    json!({ "visivel": janela.is_visible().ok(), "minimizada": janela.is_minimized().ok(), "monoMs": mono_ms() })
  }

  fn orquestrar(app: AppHandle, janela: Window, contas: Vec<Webview>, cfg: Arc<Cfg>, estado: Estado) {
    let mut erros: Vec<String> = Vec::new();
    let mut por_conta: Vec<Value> = (0..contas.len()).map(|i| json!({ "conta": i + 1, "cdp": {} })).collect();
    let inicio = agora_ms();
    let _ = mono_ms();

    for (i, wv) in contas.iter().enumerate() {
      por_conta[i]["motor"] = preparar_cdp(wv, i, estado.clone()).unwrap_or_else(|e| json!({ "erro": e }));
      // Buffers mínimos, como no app (monitor.js).
      por_conta[i]["networkEnable"] = match cdp(wv, "Network.enable",
        json!({ "maxTotalBufferSize": 1048576, "maxResourceBufferSize": 262144, "maxPostDataSize": 0 }), Duration::from_secs(10)) {
        Ok(_) => json!({ "ok": true }),
        Err(e) => json!({ "ok": false, "erro": e }),
      };
      por_conta[i]["extensao"] = adicionar_extensao(wv, &cfg.ext);
    }
    for (i, wv) in contas.iter().enumerate() {
      let url = format!("{}/conta.html?c={}&n={}", cfg.url, i + 1, cfg.nonce);
      if let Err(e) = tauri::Url::parse(&url).map_err(|e| e.to_string()).and_then(|u| wv.navigate(u).map_err(|e| e.to_string())) {
        erros.push(format!("conta {}: navegar: {e}", i + 1));
      }
    }
    for (i, wv) in contas.iter().enumerate() {
      if let Err(e) = esperar(wv, PRONTA, Duration::from_secs(40)) {
        erros.push(format!("conta {}: página não ficou pronta: {e}", i + 1));
      }
    }
    std::thread::sleep(Duration::from_secs(12));
    // Controle negativo do gesto: sem userGesture a página não pode ver ativação.
    for (i, wv) in contas.iter().enumerate() {
      por_conta[i]["controleGesto"] = avaliar(wv, GESTO, Duration::from_secs(10), false).unwrap_or_else(|e| json!({ "erro": e }));
    }
    foto(&contas, &estado, &mut por_conta, "visivel");

    for (i, conta) in por_conta.iter_mut().enumerate() {
      let id = conta.pointer("/extensao/id").and_then(Value::as_str).map(str::to_string);
      conta["cockpit"] = match id {
        Some(id) => cockpit(&app, &cfg, i, &id),
        None => json!({ "ok": false, "erro": "sem ID da extensão" }),
      };
    }

    std::thread::sleep(Duration::from_secs(3));
    if cfg.medir {
      gravar_processos(&cfg, &contas, "visivel");
      marcar(&cfg, "medir-visivel");
      std::thread::sleep(Duration::from_secs(15));
    }
    foto(&contas, &estado, &mut por_conta, "antesOcultar");
    let ocultou = agora_ms();
    let r = if cfg.modo == "minimizada" { janela.minimize() } else { janela.hide() };
    if let Err(e) = r {
      erros.push(format!("ocultar: {e}"));
    }
    marcar(&cfg, "ocultou");
    std::thread::sleep(Duration::from_secs(1));
    let janela_apos_ocultar = estado_janela(&janela);
    let total = cfg.segundos_oculta.saturating_sub(1);
    if cfg.medir && total > 30 {
      std::thread::sleep(Duration::from_secs(total - 25));
      gravar_processos(&cfg, &contas, "oculta");
      marcar(&cfg, "medir-oculta");
      std::thread::sleep(Duration::from_secs(25));
    } else {
      std::thread::sleep(Duration::from_secs(total));
    }
    foto(&contas, &estado, &mut por_conta, "oculta");
    let janela_antes_reexibir = estado_janela(&janela);
    // Dá tempo para o PowerShell ver o marcador antes de a janela voltar.
    marcar(&cfg, "reexibir");
    std::thread::sleep(Duration::from_secs(2));
    let _ = janela.unminimize();
    let _ = janela.show();

    let resultado = json!({
      "app": "tauri", "tauri": tauri::VERSION, "isolamento": cfg.isolamento, "modo": cfg.modo,
      "semThrottle": cfg.sem_throttle, "argumentos": cfg.args(), "segundosOculta": cfg.segundos_oculta,
      "rodada": cfg.rodada, "nonce": cfg.nonce, "pid": std::process::id(), "inicioMs": inicio, "ocultouMs": ocultou, "fimMs": agora_ms(),
      "janelaTauri": { "aposOcultar": janela_apos_ocultar, "antesReexibir": janela_antes_reexibir },
      "contas": por_conta, "erros": erros
    });
    let _ = std::fs::write(cfg.saida.join("resultado.json"), serde_json::to_vec_pretty(&resultado).unwrap_or_default());
    marcar(&cfg, "fim");
    // O WebView2 não tem flush de cookies: fecha as webviews e dá tempo para o navegador encerrar
    // em ordem e gravar o armazenamento (a rodada 2 confere a persistência).
    drop(contas);
    let _ = janela.destroy();
    std::thread::sleep(Duration::from_secs(5));
    app.exit(0);
  }

  pub fn rodar() {
    let cfg = Arc::new(Cfg::do_ambiente());
    let _ = std::fs::create_dir_all(&cfg.saida);
    let _ = std::fs::create_dir_all(&cfg.dados);
    // Vigia: se algo travar, encerra com código 3 para a CI não ficar presa.
    let limite = cfg.segundos_oculta + 300;
    let saida_vigia = cfg.saida.clone();
    std::thread::spawn(move || {
      std::thread::sleep(Duration::from_secs(limite));
      let _ = std::fs::write(saida_vigia.join("vigia-estourou"), "1");
      std::process::exit(3);
    });
    let estado: Estado = Arc::new(Mutex::new(
      (1..=4).map(|n| Cdp { url_conta: format!("/ws?n={}&c={n}", cfg.nonce), ..Default::default() }).collect(),
    ));
    let cfg_setup = cfg.clone();
    let resultado = tauri::Builder::default()
      .setup(move |app| {
        let cfg = cfg_setup;
        let janela = WindowBuilder::new(app, "principal").title("Prova fase 0 (sintética)").inner_size(1280.0, 800.0).visible(true).build()?;
        let mut contas = Vec::new();
        for i in 0..4usize {
          let (x, y) = ((i % 2) as f64 * 640.0, (i / 2) as f64 * 400.0);
          let b = WebviewBuilder::new(format!("conta-{}", i + 1), WebviewUrl::External("about:blank".parse().expect("about:blank")));
          let b = aplicar!(b, cfg, i);
          contas.push(janela.add_child(b, LogicalPosition::new(x, y), LogicalSize::new(640.0, 400.0))?);
        }
        let handle = app.handle().clone();
        std::thread::spawn(move || orquestrar(handle, janela, contas, cfg, estado));
        Ok(())
      })
      .run(tauri::generate_context!());
    if let Err(e) = resultado {
      let _ = std::fs::write(cfg.saida.join("erro-tauri.txt"), e.to_string());
      std::process::exit(4);
    }
  }
}
