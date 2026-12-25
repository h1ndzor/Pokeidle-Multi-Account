//! Acesso ao WebView2 de cada conta: travas, extensões, contagem de mensagens e processos.
//!
//! As travas vão direto no WebView2, além do on_navigation do Tauri: lá, um endereço que o Tauri não
//! consegue ler é LIBERADO (tauri-runtime-wry, `unwrap_or(true)`). Aqui o padrão é bloquear.
use nucleo_real::navegacao::{self, Politica};
use std::cell::RefCell;
use std::collections::HashSet;
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::webview::PlatformWebview;
use tauri::{Webview, WebviewWindow};
use webview2_com::Microsoft::Web::WebView2::Win32::*;
use webview2_com::{
  take_pwstr, BrowserExtensionRemoveCompletedHandler, CallDevToolsProtocolMethodCompletedHandler, DevToolsProtocolEventReceivedEventHandler,
  DownloadStartingEventHandler, LaunchingExternalUriSchemeEventHandler, NavigationCompletedEventHandler, NavigationStartingEventHandler,
  NewWindowRequestedEventHandler, PermissionRequestedEventHandler, ProcessFailedEventHandler, ProfileAddBrowserExtensionCompletedHandler,
  ProfileGetBrowserExtensionsCompletedHandler, ScreenCaptureStartingEventHandler, ServerCertificateErrorDetectedEventHandler,
  WindowCloseRequestedEventHandler,
};
use windows::Win32::Foundation::{HWND, RECT};
use windows::Win32::UI::WindowsAndMessaging::GetWindowRect;
use windows::core::{Error, IUnknown, Interface, Result as Com, HRESULT, HSTRING, PWSTR};

const PRAZO: Duration = Duration::from_secs(20);
/// Ao fechar, um navegador travado não pode segurar o programa por muito tempo.
const PRAZO_AO_FECHAR: Duration = Duration::from_secs(3);

thread_local! {
  // Os receptores do protocolo DevTools precisam ficar vivos até o fim (só na thread principal).
  static GUARDA: RefCell<Vec<IUnknown>> = const { RefCell::new(Vec::new()) };
}

/// Conta e janela do painel expõem o mesmo acesso ao WebView2 nativo.
pub trait Nativa {
  fn nativa<F: FnOnce(PlatformWebview) + Send + 'static>(&self, f: F) -> tauri::Result<()>;
}
impl Nativa for Webview {
  fn nativa<F: FnOnce(PlatformWebview) + Send + 'static>(&self, f: F) -> tauri::Result<()> {
    self.with_webview(f)
  }
}
impl Nativa for WebviewWindow {
  fn nativa<F: FnOnce(PlatformWebview) + Send + 'static>(&self, f: F) -> tauri::Result<()> {
    self.with_webview(f)
  }
}

/// O que as travas avisam: um bloqueio (só o nome do site), um pedido de abrir na própria conta, página
/// carregada e queda do processo da página.
pub trait Avisos: Send + Sync + 'static {
  fn bloqueou(&self, site: String);
  fn abrir_aqui(&self, endereco: String);
  fn carregou(&self);
  fn caiu(&self);
  /// A página pediu window.close().
  fn pediu_para_fechar(&self);
}

type Resposta<T> = Sender<Result<T, String>>;

fn erro(e: Error) -> String {
  format!("código {:#010x}", e.code().0)
}

fn texto(ler: impl FnOnce(*mut PWSTR) -> Com<()>) -> Com<String> {
  let mut p = PWSTR::null();
  ler(&mut p)?;
  Ok(take_pwstr(p))
}

/// Roda na thread principal e espera a resposta. Nunca chamar da própria thread principal.
fn pedir<T: Send + 'static>(wv: &impl Nativa, f: impl FnOnce(&PlatformWebview, Resposta<T>) -> Com<()> + Send + 'static) -> Result<T, String> {
  pedir_em(wv, PRAZO, f)
}

fn pedir_em<T: Send + 'static>(wv: &impl Nativa, prazo: Duration, f: impl FnOnce(&PlatformWebview, Resposta<T>) -> Com<()> + Send + 'static) -> Result<T, String> {
  let (tx, rx) = mpsc::channel();
  wv.nativa(move |pw| {
    if let Err(e) = f(&pw, tx.clone()) {
      let _ = tx.send(Err(erro(e)));
    }
  })
  .map_err(|_| "a página não existe mais".to_string())?;
  rx.recv_timeout(prazo).map_err(|_| "tempo esgotado".to_string())?
}

fn nucleo(pw: &PlatformWebview) -> Com<ICoreWebView2> {
  unsafe { pw.controller().CoreWebView2() }
}

/// Liga todas as travas. Se qualquer uma falhar, devolve erro e quem chamou não abre a página.
pub fn proteger(wv: &impl Nativa, politica: Arc<Mutex<Politica>>, avisos: Arc<dyn Avisos>) -> Result<(), String> {
  pedir(wv, move |pw, tx| {
    let core = nucleo(pw)?;
    let mut token = 0i64;
    // Se a trava da política estiver indisponível, vale a mais fechada.
    let atual = move || politica.lock().map(|p| p.clone()).unwrap_or(Politica::Preparando);
    // SAFETY: chamadas COM na thread dona do WebView2; os ouvintes pertencem ao próprio WebView2.
    unsafe {
      // Arquivos e textos arrastados de fora não entram: a página poderia ler um arquivo solto nela sem navegar.
      // Isto recusa também os itens da própria página; quem abre a exceção para eles é porta.rs.
      let controle = pw.controller().cast::<ICoreWebView2Controller4>()?;
      controle.SetAllowExternalDrop(false)?;
      let mut aceita = Default::default();
      controle.AllowExternalDrop(&mut aceita)?;
      if aceita.as_bool() {
        return Err(Error::from_hresult(HRESULT(0x80004005u32 as i32)));
      }
      let ajustes = core.Settings()?;
      ajustes.SetAreDevToolsEnabled(false)?;
      ajustes.SetAreDefaultScriptDialogsEnabled(false)?; // Como o disableDialogs do app atual.
      ajustes.cast::<ICoreWebView2Settings8>()?.SetIsReputationCheckingRequired(true)?; // SmartScreen.
      let ajustes4 = ajustes.cast::<ICoreWebView2Settings4>()?;
      ajustes4.SetIsPasswordAutosaveEnabled(false)?;
      ajustes4.SetIsGeneralAutofillEnabled(false)?;

      let (p, a) = (atual.clone(), avisos.clone());
      core.add_NavigationStarting(
        &NavigationStartingEventHandler::create(Box::new(move |_, args| {
          let Some(args) = args else { return Ok(()) };
          args.SetCancel(true)?; // Bloqueado até prova em contrário.
          let uri = texto(|t| args.Uri(t))?;
          if navegacao::permite(&p(), &uri) {
            args.SetCancel(false)?;
          } else if uri != "about:blank" {
            a.bloqueou(navegacao::site_para_relatorio(&uri));
          }
          Ok(())
        })),
        &mut token,
      )?;
      let (p, a) = (atual, avisos.clone());
      core.add_NewWindowRequested(
        &NewWindowRequestedEventHandler::create(Box::new(move |_, args| {
          let Some(args) = args else { return Ok(()) };
          args.SetHandled(true)?; // Nunca abre outra janela.
          let uri = texto(|t| args.Uri(t))?;
          if navegacao::janela_vira_navegacao(&p(), &uri) {
            a.abrir_aqui(uri);
          } else {
            a.bloqueou(navegacao::site_para_relatorio(&uri));
          }
          Ok(())
        })),
        &mut token,
      )?;
      // Câmera, microfone, local, notificações, leitura da área de transferência…: tudo negado, sem perguntar.
      core.add_PermissionRequested(
        &PermissionRequestedEventHandler::create(Box::new(|_, args| match args {
          Some(args) => args.SetState(COREWEBVIEW2_PERMISSION_STATE_DENY),
          None => Ok(()),
        })),
        &mut token,
      )?;
      core.cast::<ICoreWebView2_4>()?.add_DownloadStarting(
        &DownloadStartingEventHandler::create(Box::new(|_, args| match args {
          Some(args) => args.SetCancel(true),
          None => Ok(()),
        })),
        &mut token,
      )?;
      // Links que abririam outro programa do computador (discord://, mailto:…).
      core.cast::<ICoreWebView2_18>()?.add_LaunchingExternalUriScheme(
        &LaunchingExternalUriSchemeEventHandler::create(Box::new(|_, args| match args {
          Some(args) => args.SetCancel(true),
          None => Ok(()),
        })),
        &mut token,
      )?;
      // Certificado inválido: não deixa "continuar mesmo assim".
      core.cast::<ICoreWebView2_14>()?.add_ServerCertificateErrorDetected(
        &ServerCertificateErrorDetectedEventHandler::create(Box::new(|_, args| match args {
          Some(args) => args.SetAction(COREWEBVIEW2_SERVER_CERTIFICATE_ERROR_ACTION_CANCEL),
          None => Ok(()),
        })),
        &mut token,
      )?;
      core.cast::<ICoreWebView2_27>()?.add_ScreenCaptureStarting(
        &ScreenCaptureStartingEventHandler::create(Box::new(|_, args| match args {
          Some(args) => args.SetCancel(true),
          None => Ok(()),
        })),
        &mut token,
      )?;
      let a = avisos.clone();
      core.add_NavigationCompleted(
        &NavigationCompletedEventHandler::create(Box::new(move |_, _| {
          a.carregou();
          Ok(())
        })),
        &mut token,
      )?;
      let a = avisos.clone();
      core.add_ProcessFailed(
        &ProcessFailedEventHandler::create(Box::new(move |_, _| {
          a.caiu();
          Ok(())
        })),
        &mut token,
      )?;
      core.add_WindowCloseRequested(
        &WindowCloseRequestedEventHandler::create(Box::new(move |_, _| {
          avisos.pediu_para_fechar();
          Ok(())
        })),
        &mut token,
      )?;
    }
    let _ = tx.send(Ok(()));
    Ok(())
  })
}

/// A conta continua aberta mesmo que a página peça window.close().
pub fn impedir_fechamento(wv: &impl Nativa) -> Result<(), String> {
  pedir(wv, |pw, tx| {
    let mut quadro = Default::default();
    unsafe { pw.controller().ParentWindow(&mut quadro)? };
    crate::sistema::proteger_quadro(quadro)?;
    let _ = tx.send(Ok(()));
    Ok(())
  })
}

/// A página aceita coisas arrastadas de fora do programa?
pub fn aceita_arraste_de_fora(wv: &impl Nativa) -> Result<bool, String> {
  pedir(wv, |pw, tx| {
    let mut aceita = Default::default();
    unsafe { pw.controller().cast::<ICoreWebView2Controller4>()?.AllowExternalDrop(&mut aceita)? };
    let _ = tx.send(Ok(aceita.as_bool()));
    Ok(())
  })
}

/// Põe a trava de arraste como `aberta` manda NA HORA em que a thread principal atende, sem esperar por ela.
/// Se a trava não puder ser confirmada fechada, a página é encerrada: antes sem a conta do que aceitando arquivos.
pub fn acertar_arraste(wv: &impl Nativa, aberta: impl Fn() -> bool + Send + 'static) {
  let _ = wv.nativa(move |pw| {
    let controle = pw.controller();
    let por = |aceitar: bool| -> Com<bool> {
      let c = controle.cast::<ICoreWebView2Controller4>()?;
      let mut aceita = Default::default();
      unsafe {
        c.SetAllowExternalDrop(aceitar)?;
        c.AllowExternalDrop(&mut aceita)?;
      }
      Ok(aceita.as_bool())
    };
    if aberta() && por(true).is_ok() {
      return;
    }
    if !matches!(por(false), Ok(false)) {
      let _ = unsafe { controle.Close() };
    }
  });
}

/// SÓ para os arrastes de controle do autoteste, na página sintética. O uso normal nunca chama isto.
pub fn trocar_arraste_de_fora_no_autoteste(wv: &impl Nativa, aceitar: bool) -> Result<(), String> {
  pedir(wv, move |pw, tx| {
    unsafe { pw.controller().cast::<ICoreWebView2Controller4>()?.SetAllowExternalDrop(aceitar)? };
    let _ = tx.send(Ok(()));
    Ok(())
  })
}

/// A janela do Windows que contém a página.
pub fn quadro(wv: &impl Nativa) -> Result<isize, String> {
  pedir(wv, |pw, tx| {
    let mut quadro = HWND::default();
    unsafe { pw.controller().ParentWindow(&mut quadro)? };
    let _ = tx.send(Ok(quadro.0 as isize));
    Ok(())
  })
}

/// Onde o quadro da página está na tela.
pub fn lugar_na_tela(wv: &impl Nativa) -> Result<RECT, String> {
  pedir(wv, |pw, tx| {
    let (mut quadro, mut r) = (HWND::default(), RECT::default());
    unsafe {
      pw.controller().ParentWindow(&mut quadro)?;
      GetWindowRect(quadro, &mut r)?;
    }
    let _ = tx.send(Ok(r));
    Ok(())
  })
}

/// Páginas abertas no navegador embutido inteiro, segundo ele mesmo.
pub fn paginas_abertas(wv: &impl Nativa) -> Option<u64> {
  let r: serde_json::Value = serde_json::from_str(&protocolo(wv, "Target.getTargets", "{}").ok()?).ok()?;
  Some(r["targetInfos"].as_array()?.iter().filter(|t| t["type"] == "page" || t["type"] == "tab").count() as u64)
}

/// Mensagens de WebSocket da página. Só somas: o conteúdo e o endereço nem são pedidos ao WebView2.
#[derive(Default)]
pub struct Contagem {
  pub recebidas: AtomicU64,
  pub enviadas: AtomicU64,
  pub fechadas: AtomicU64,
}

pub fn contar_mensagens(wv: &impl Nativa, contagem: Arc<Contagem>) -> Result<(), String> {
  pedir(wv, move |pw, tx| {
    let core = nucleo(pw)?;
    for evento in ["Network.webSocketFrameReceived", "Network.webSocketFrameSent", "Network.webSocketClosed"] {
      // SAFETY: como em proteger(); o receptor fica guardado para os eventos continuarem chegando.
      unsafe {
        let receptor = core.GetDevToolsProtocolEventReceiver(&HSTRING::from(evento))?;
        let c = contagem.clone();
        let mut token = 0i64;
        receptor.add_DevToolsProtocolEventReceived(
          &DevToolsProtocolEventReceivedEventHandler::create(Box::new(move |_, _| {
            let campo = match evento {
              "Network.webSocketFrameReceived" => &c.recebidas,
              "Network.webSocketFrameSent" => &c.enviadas,
              _ => &c.fechadas,
            };
            campo.fetch_add(1, Ordering::Relaxed);
            Ok(())
          })),
          &mut token,
        )?;
        let receptor: IUnknown = receptor.cast()?;
        GUARDA.with(|g| g.borrow_mut().push(receptor));
      }
    }
    let _ = tx.send(Ok(()));
    Ok(())
  })?;
  ligar_rede(wv)
}

/// Liga os avisos de rede com os menores buffers (como src/monitor.js). Repetir não faz mal.
pub fn ligar_rede(wv: &impl Nativa) -> Result<(), String> {
  protocolo(wv, "Network.enable", r#"{"maxTotalBufferSize":1048576,"maxResourceBufferSize":262144,"maxPostDataSize":0}"#).map(|_| ())
}

/// Protocolo DevTools por chamada interna do WebView2: não existe porta de depuração.
pub fn protocolo(wv: &impl Nativa, metodo: &'static str, parametros: &str) -> Result<String, String> {
  let parametros = HSTRING::from(parametros);
  pedir(wv, move |pw, tx| {
    let fim = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |r, json| {
      let _ = tx.send(r.map(|_| json).map_err(erro));
      Ok(())
    }));
    unsafe { nucleo(pw)?.CallDevToolsProtocolMethod(&HSTRING::from(metodo), &parametros, &fim) }
  })
}

pub fn versao_do_motor(wv: &impl Nativa) -> Result<String, String> {
  pedir(wv, |pw, tx| {
    let v = texto(|t| unsafe { pw.environment().BrowserVersionString(t) })?;
    let _ = tx.send(Ok(v));
    Ok(())
  })
}

pub fn processo_do_navegador(wv: &impl Nativa) -> Result<u32, String> {
  pedir_em(wv, PRAZO_AO_FECHAR, |pw, tx| {
    let mut pid = 0u32;
    unsafe { nucleo(pw)?.BrowserProcessId(&mut pid)? };
    let _ = tx.send(Ok(pid));
    Ok(())
  })
}

/// Processos que o WebView2 diz usar, somando todas as contas sem repetir.
pub fn processos(contas: &[Webview]) -> Result<HashSet<u32>, String> {
  let mut todos = HashSet::new();
  for wv in contas {
    todos.extend(pedir(wv, |pw, tx| {
      let mut v = Vec::new();
      unsafe {
        let lista = pw.environment().cast::<ICoreWebView2Environment8>()?.GetProcessInfos()?;
        let mut n = 0u32;
        lista.Count(&mut n)?;
        for k in 0..n {
          let mut pid = 0i32;
          lista.GetValueAtIndex(k)?.ProcessId(&mut pid)?;
          v.push(pid as u32);
        }
      }
      let _ = tx.send(Ok(v));
      Ok(())
    })?);
  }
  Ok(todos)
}

#[derive(Debug, Clone)]
pub struct Instalada {
  pub id: String,
  pub nome: String,
  pub ligada: bool,
}

fn perfil(pw: &PlatformWebview) -> Com<ICoreWebView2Profile7> {
  unsafe { nucleo(pw)?.cast::<ICoreWebView2_13>()?.Profile()?.cast() }
}

fn dados(ext: &ICoreWebView2BrowserExtension) -> Com<Instalada> {
  let mut ligada = Default::default();
  unsafe {
    ext.IsEnabled(&mut ligada)?;
    Ok(Instalada { id: texto(|t| ext.Id(t))?, nome: texto(|t| ext.Name(t))?, ligada: ligada.as_bool() })
  }
}

fn itens(lista: Option<ICoreWebView2BrowserExtensionList>) -> Com<Vec<ICoreWebView2BrowserExtension>> {
  let Some(lista) = lista else { return Ok(Vec::new()) };
  let mut n = 0u32;
  unsafe {
    lista.Count(&mut n)?;
    (0..n).map(|k| lista.GetValueAtIndex(k)).collect()
  }
}

/// Extensões do perfil desta conta (inclui as internas do navegador).
pub fn extensoes(wv: &impl Nativa) -> Result<Vec<Instalada>, String> {
  pedir(wv, |pw, tx| {
    let fim = ProfileGetBrowserExtensionsCompletedHandler::create(Box::new(move |r, lista| {
      let v = r.and_then(|_| itens(lista)?.iter().map(dados).collect());
      let _ = tx.send(v.map_err(erro));
      Ok(())
    }));
    unsafe { perfil(pw)?.GetBrowserExtensions(&fim) }
  })
}

pub fn instalar(wv: &impl Nativa, pasta: &Path) -> Result<Instalada, String> {
  let pasta = HSTRING::from(pasta);
  pedir(wv, move |pw, tx| {
    let fim = ProfileAddBrowserExtensionCompletedHandler::create(Box::new(move |r, ext| {
      let v = r.and_then(|_| dados(&ext.ok_or_else(|| Error::from_hresult(HRESULT(0x80004005u32 as i32)))?));
      let _ = tx.send(v.map_err(erro));
      Ok(())
    }));
    unsafe { perfil(pw)?.AddBrowserExtension(&pasta, &fim) }
  })
}

/// Remove do perfil a extensão com este ID. Não existir já é o resultado pedido.
pub fn desinstalar(wv: &impl Nativa, id: &str) -> Result<(), String> {
  let id = id.to_string();
  pedir(wv, move |pw, tx| {
    let fim = ProfileGetBrowserExtensionsCompletedHandler::create(Box::new(move |r, lista| {
      let pedido = r.and_then(|_| {
        for ext in itens(lista)? {
          if dados(&ext)?.id == id {
            let tx = tx.clone();
            let removida = BrowserExtensionRemoveCompletedHandler::create(Box::new(move |r| {
              let _ = tx.send(r.map_err(erro));
              Ok(())
            }));
            return unsafe { ext.Remove(&removida) }.map(|_| true);
          }
        }
        Ok(false)
      });
      match pedido {
        Ok(true) => {}
        Ok(false) => drop(tx.send(Ok(()))),
        Err(e) => drop(tx.send(Err(erro(e)))),
      }
      Ok(())
    }));
    unsafe { perfil(pw)?.GetBrowserExtensions(&fim) }
  })
}
