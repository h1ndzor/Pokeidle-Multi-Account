//! Acesso ao WebView2 de cada conta e de cada tela. As travas são as do app de teste já revisado
//! (experimentos/rust-real, 9b39f8c), com duas a mais: os quadros do jogo não abrem as telas do app, e as telas não
//! têm menu nem atalhos de navegador.
//!
//! As travas vão direto no WebView2, além do on_navigation do Tauri: lá, um endereço que o Tauri não
//! consegue ler é LIBERADO (tauri-runtime-wry, `unwrap_or(true)`). Aqui o padrão é bloquear.
use ponte::extensoes::e_nossa;
use ponte::live::Carga;
use ponte::leitura::{como_consultar_com_extensoes, Consulta, AVISOS_DE_REDE};
use ponte::navegacao::{self, EmCurso, Politica};
use std::collections::BTreeSet;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::webview::PlatformWebview;
use tauri::Webview;
use webview2_com::Microsoft::Web::WebView2::Win32::*;
use webview2_com::{
  take_pwstr, BrowserExtensionEnableCompletedHandler, CallDevToolsProtocolMethodCompletedHandler, DevToolsProtocolEventReceivedEventHandler, DownloadStartingEventHandler, ExecuteScriptCompletedHandler, FocusChangedEventHandler, GetProcessExtendedInfosCompletedHandler, ClearBrowsingDataCompletedHandler, LaunchingExternalUriSchemeEventHandler,
  NavigationCompletedEventHandler, NavigationStartingEventHandler, NewWindowRequestedEventHandler, PermissionRequestedEventHandler, ProcessFailedEventHandler, ProfileAddBrowserExtensionCompletedHandler,
  ProfileGetBrowserExtensionsCompletedHandler,
  ScreenCaptureStartingEventHandler, ServerCertificateErrorDetectedEventHandler, SourceChangedEventHandler, WebResourceRequestedEventHandler,
};
use windows::core::{w, Error, Interface, Result as Com, HRESULT, HSTRING, PWSTR};
use windows::Win32::Foundation::{HWND, RECT};
use windows::Win32::UI::Shell::SHCreateMemStream;
use windows::Win32::UI::WindowsAndMessaging::GetWindowRect;

const PRAZO: Duration = Duration::from_secs(20);
/// Ao fechar, um navegador travado não pode segurar o programa por muito tempo.
const PRAZO_AO_FECHAR: Duration = Duration::from_secs(3);

/// O que uma página conta para o app. Do site bloqueado sai só o nome.
pub enum Fato {
  Comecou,
  Abriu { http: i32 },
  Falhou { codigo: i32 },
  /// A navegação atual da página principal terminou, de qualquer jeito, e o endereço que ficou. Só as lives usam. O endereço
  /// pode ter segredo de login: nunca vai para registro nem tela.
  Terminou { carga: Carga, endereco: String },
  /// O endereço da página mudou, inclusive sem documento novo. Só nas lives, com o mesmo cuidado.
  Mudou(String),
  /// Aviso `ProcessFailed`: o tipo de processo (`COREWEBVIEW2_PROCESS_FAILED_KIND`), o motivo e o código de saída.
  /// Chega também da placa de vídeo e de auxiliares, com a página funcionando: quem decide é `ponte::processo`.
  Processo { tipo: i32, motivo: Option<i32>, codigo: Option<i32> },
  Bloqueou(String),
  /// A página pediu outra janela para um endereço permitido: abre nela mesma.
  AbrirAqui(String),
  Foco,
  /// Aviso de rede do protocolo do navegador, para a leitura do jogo.
  Rede { metodo: &'static str, dados: String },
  /// Resposta da consulta à página; None = ela não respondeu.
  Consulta { ficha: u64, texto: Option<String> },
  /// A página não é do jogo: nada rodou nela.
  ConsultaForaDoJogo { ficha: u64 },
  /// A consulta não foi feita: outra página está abrindo.
  ConsultaAdiada { ficha: u64 },
}

/// Números dos processos de um navegador embutido, o que mostra cada página perguntada (na ordem) e o detalhe de cada processo.
pub type Processos = (Vec<u32>, Vec<Option<u32>>, Vec<Detalhe>);

/// Um processo do navegador: o tipo que o WebView2 informa (`COREWEBVIEW2_PROCESS_KIND`; None se ele não disse) e quais das
/// páginas perguntadas ele mostra, inclusive quadros de dentro delas (outro site num quadro tem processo próprio).
#[derive(Debug, Clone, Default)]
pub struct Detalhe {
  pub pid: u32,
  pub tipo: Option<i32>,
  pub paginas: Vec<usize>,
}

/// Quem ouve os fatos. Chamado na thread da janela: só pode guardar e voltar.
pub type Ouvinte = Arc<dyn Fn(Fato) + Send + Sync>;
type Resposta<T> = Sender<Result<T, String>>;

fn erro(e: Error) -> String {
  format!("código {:#010x}", e.code().0)
}

fn texto(ler: impl FnOnce(*mut PWSTR) -> Com<()>) -> Com<String> {
  let mut p = PWSTR::null();
  ler(&mut p)?;
  Ok(take_pwstr(p))
}

/// Roda na thread da janela e espera a resposta. Nunca chamar da própria thread da janela.
fn pedir<T: Send + 'static>(wv: &Webview, f: impl FnOnce(&PlatformWebview, Resposta<T>) -> Com<()> + Send + 'static) -> Result<T, String> {
  pedir_em(wv, PRAZO, f)
}

fn pedir_em<T: Send + 'static>(wv: &Webview, prazo: Duration, f: impl FnOnce(&PlatformWebview, Resposta<T>) -> Com<()> + Send + 'static) -> Result<T, String> {
  let (tx, rx) = mpsc::channel();
  wv.with_webview(move |pw| {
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

/// Fecha a entrada de coisas arrastadas de fora e relê. Se ela não ficou fechada, é erro.
fn recusar_arraste_de_fora(pw: &PlatformWebview) -> Com<()> {
  let mut aceita = Default::default();
  unsafe {
    let controle = pw.controller().cast::<ICoreWebView2Controller4>()?;
    controle.SetAllowExternalDrop(false)?;
    controle.AllowExternalDrop(&mut aceita)?;
  }
  if aceita.as_bool() { Err(Error::from_hresult(HRESULT(0x80004005u32 as i32))) } else { Ok(()) }
}

/// Liga todas as travas. Se qualquer uma falhar, devolve erro e quem chamou não abre a página.
/// `em_curso` recebe o começo e o fim de cada navegação da página principal.
pub fn proteger(wv: &Webview, politica: Arc<Mutex<Politica>>, em_curso: Arc<EmCurso>, ouvinte: Ouvinte) -> Result<(), String> {
  pedir(wv, move |pw, tx| {
    let core = nucleo(pw)?;
    let mut token = 0i64;
    // Se a trava da política estiver indisponível, vale a mais fechada.
    let atual = move || politica.lock().map(|p| p.clone()).unwrap_or(Politica::Vazia);
    let tela = matches!(atual(), Politica::Tela(_));
    // SAFETY: chamadas COM na thread dona do WebView2; os ouvintes pertencem ao próprio WebView2.
    unsafe {
      recusar_arraste_de_fora(pw)?;
      let ajustes = core.Settings()?;
      ajustes.SetAreDevToolsEnabled(false)?;
      ajustes.SetAreDefaultScriptDialogsEnabled(false)?; // Como o disableDialogs do app atual.
      ajustes.cast::<ICoreWebView2Settings8>()?.SetIsReputationCheckingRequired(true)?; // SmartScreen.
      let ajustes4 = ajustes.cast::<ICoreWebView2Settings4>()?;
      ajustes4.SetIsPasswordAutosaveEnabled(false)?;
      ajustes4.SetIsGeneralAutofillEnabled(false)?;
      if tela {
        // Recarregar, imprimir ou buscar no meio da barra do app não faz sentido.
        ajustes.SetAreDefaultContextMenusEnabled(false)?;
        ajustes.cast::<ICoreWebView2Settings3>()?.SetAreBrowserAcceleratorKeysEnabled(false)?;
      }

      let (p, o, curso) = (atual.clone(), ouvinte.clone(), em_curso.clone());
      core.add_NavigationStarting(
        &NavigationStartingEventHandler::create(Box::new(move |_, args| {
          let Some(args) = args else { return Ok(()) };
          args.SetCancel(true)?; // Bloqueado até prova em contrário.
          let uri = texto(|t| args.Uri(t))?;
          if navegacao::permite(p(), &uri) {
            let mut numero = 0u64;
            args.NavigationId(&mut numero)?; // Sem o número não daria para saber quando termina: continua bloqueado.
            curso.comecou(numero);
            args.SetCancel(false)?;
            o(Fato::Comecou);
          } else if uri != "about:blank" {
            o(Fato::Bloqueou(navegacao::nome_do_site(&uri)));
          }
          Ok(())
        })),
        &mut token,
      )?;
      // Um quadro dentro do jogo poderia abrir as telas do app, que o Tauri serve a qualquer webview.
      // Na janela de live, só as listas fechadas. O aviso vem também a cada redirecionamento e dos quadros de dentro de quadros.
      let (p, o) = (atual.clone(), ouvinte.clone());
      core.add_FrameNavigationStarting(
        &NavigationStartingEventHandler::create(Box::new(move |_, args| {
          let Some(args) = args else { return Ok(()) };
          args.SetCancel(true)?; // Bloqueado até prova em contrário.
          let uri = texto(|t| args.Uri(t))?;
          if navegacao::permite_quadro(&p(), &uri) {
            args.SetCancel(false)?;
          } else {
            o(Fato::Bloqueou(navegacao::nome_do_site(&uri)));
          }
          Ok(())
        })),
        &mut token,
      )?;
      let (p, o) = (atual, ouvinte.clone());
      core.add_NewWindowRequested(
        &NewWindowRequestedEventHandler::create(Box::new(move |_, args| {
          let Some(args) = args else { return Ok(()) };
          args.SetHandled(true)?; // Nunca abre outra janela.
          let uri = texto(|t| args.Uri(t))?;
          if navegacao::janela_vira_navegacao(p(), &uri) {
            o(Fato::AbrirAqui(uri));
          } else {
            o(Fato::Bloqueou(navegacao::nome_do_site(&uri)));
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
      let o = ouvinte.clone();
      core.add_NavigationCompleted(
        &NavigationCompletedEventHandler::create(Box::new(move |core, args| {
          let Some(args) = args else { return Ok(()) };
          let mut numero = 0u64;
          args.NavigationId(&mut numero)?;
          let atual = em_curso.terminou(numero); // Antes do resto: vale também para a que falhou ou foi cancelada.
          let (mut ok, mut motivo, mut http) = (Default::default(), COREWEBVIEW2_WEB_ERROR_STATUS::default(), 0i32);
          args.IsSuccess(&mut ok)?;
          args.WebErrorStatus(&mut motivo)?;
          args.cast::<ICoreWebView2NavigationCompletedEventArgs2>()?.HttpStatusCode(&mut http)?;
          let carga = match (ok.as_bool() || http >= 400, motivo == COREWEBVIEW2_WEB_ERROR_STATUS_OPERATION_CANCELED) {
            (true, _) => Carga::Abriu { http },
            (false, true) => Carga::Cancelada,
            (false, false) => Carga::Falhou,
          };
          if ok.as_bool() || http >= 400 {
            o(Fato::Abriu { http });
          } else if motivo != COREWEBVIEW2_WEB_ERROR_STATUS_OPERATION_CANCELED {
            o(Fato::Falhou { codigo: motivo.0 }); // Cancelada é a que uma trava barrou ou que outra substituiu.
          }
          // Por último: nas lives, é o que pode fechar a janela, e o motivo já foi dito.
          if let (true, Some(core)) = (atual, core) {
            o(Fato::Terminou { carga, endereco: texto(|t| core.Source(t)).unwrap_or_default() });
          }
          Ok(())
        })),
        &mut token,
      )?;
      let o = ouvinte.clone();
      core.add_ProcessFailed(
        &ProcessFailedEventHandler::create(Box::new(move |_, args| {
          let Some(args) = args else { return Ok(()) };
          let mut tipo = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
          // Sem o tipo não dá para saber qual processo foi: vale o "desconhecido", que só vai para o registro.
          if args.ProcessFailedKind(&mut tipo).is_err() {
            tipo = COREWEBVIEW2_PROCESS_FAILED_KIND_UNKNOWN_PROCESS_EXITED;
          }
          // Motivo e código vêm da versão 2 dos argumentos; um WebView2 antigo não tem: ficam "desconhecido".
          let (mut motivo, mut codigo) = (None, None);
          if let Ok(a2) = args.cast::<ICoreWebView2ProcessFailedEventArgs2>() {
            let (mut m, mut c) = (COREWEBVIEW2_PROCESS_FAILED_REASON::default(), 0i32);
            motivo = a2.Reason(&mut m).ok().map(|_| m.0);
            codigo = a2.ExitCode(&mut c).ok().map(|_| c);
          }
          o(Fato::Processo { tipo: tipo.0, motivo, codigo });
          Ok(())
        })),
        &mut token,
      )?;
      pw.controller().add_GotFocus(
        &FocusChangedEventHandler::create(Box::new(move |_, _| {
          ouvinte(Fato::Foco);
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
pub fn impedir_fechamento(wv: &Webview) -> Result<(), String> {
  pedir(wv, |pw, tx| {
    let mut quadro = Default::default();
    unsafe { pw.controller().ParentWindow(&mut quadro)? };
    crate::sistema::proteger_quadro(quadro)?;
    let _ = tx.send(Ok(()));
    Ok(())
  })
}

pub fn definir_som(wv: &Webview, mudo: bool) -> Result<(), String> {
  pedir(wv, move |pw, tx| {
    unsafe { nucleo(pw)?.cast::<ICoreWebView2_8>()?.SetIsMuted(mudo)? };
    let _ = tx.send(Ok(()));
    Ok(())
  })
}

pub fn recarregar_sem_cache(wv: &Webview) -> Result<(), String> {
  protocolo(wv, "Page.reload", r#"{"ignoreCache":true}"#).map(|_| ())
}

/// Protocolo DevTools por chamada interna do WebView2: não existe porta de depuração.
pub fn protocolo(wv: &Webview, metodo: &'static str, parametros: &str) -> Result<String, String> {
  let parametros = HSTRING::from(parametros);
  pedir(wv, move |pw, tx| {
    let fim = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |r, json| {
      let _ = tx.send(r.map(|_| json).map_err(erro));
      Ok(())
    }));
    unsafe { nucleo(pw)?.CallDevToolsProtocolMethod(&HSTRING::from(metodo), &parametros, &fim) }
  })
}

/// Liga a leitura das mensagens que a página recebe do servidor. Só escuta: nada é enviado nem alterado na conexão.
/// Chamado uma vez por conta, antes de o jogo abrir.
pub fn escutar_rede(wv: &Webview, ouvinte: Ouvinte) -> Result<(), String> {
  pedir(wv, move |pw, tx| {
    let core = nucleo(pw)?;
    for metodo in AVISOS_DE_REDE {
      let o = ouvinte.clone();
      let mut token = 0i64;
      // SAFETY: como em proteger().
      unsafe {
        core.GetDevToolsProtocolEventReceiver(&HSTRING::from(metodo))?.add_DevToolsProtocolEventReceived(
          &DevToolsProtocolEventReceivedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()) };
            o(Fato::Rede { metodo, dados: texto(|t| args.ParameterObjectAsJson(t))? });
            Ok(())
          })),
          &mut token,
        )?;
      }
    }
    let _ = tx.send(Ok(()));
    Ok(())
  })?;
  protocolo(wv, "Network.enable", REDE).map(drop)
}

/// Memória mínima, como no app atual: só interessam as mensagens, não o conteúdo das páginas.
const REDE: &str = r#"{"maxTotalBufferSize":1048576,"maxResourceBufferSize":262144,"maxPostDataSize":0}"#;

/// Pede de novo os avisos de rede, sem esperar: a parte do navegador que os mandava pode ter caído com a página.
pub fn escutar_de_novo(wv: &Webview) {
  let _ = wv.with_webview(|pw| {
    let fim = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(|_, _| Ok(())));
    let _ = nucleo(&pw).and_then(|core| unsafe { core.CallDevToolsProtocolMethod(w!("Network.enable"), &HSTRING::from(REDE), &fim) });
  });
}

/// Consulta a página sem esperar: a resposta chega ao ouvinte. Uma página travada não segura o app.
/// Fora do endereço do jogo (login do Google, por exemplo), ou com outra página abrindo, nada roda na página. A conferência
/// é aqui, na thread da janela, onde `em_curso` já sabe de toda navegação avisada; o texto que roda confere de novo.
pub fn consultar(wv: &Webview, ficha: u64, em_curso: Arc<EmCurso>, ouvinte: Ouvinte, extensoes: bool) {
  let falhou = ouvinte.clone();
  let r = wv.with_webview(move |pw| {
    let o = ouvinte.clone();
    let rodar = || -> Com<()> {
      let core = nucleo(&pw)?;
      let consulta = match como_consultar_com_extensoes(em_curso.pendente(), &texto(|t| unsafe { core.Source(t) })?, extensoes) {
        Consulta::Rodar(consulta) => consulta,
        Consulta::ForaDoJogo => {
          ouvinte(Fato::ConsultaForaDoJogo { ficha });
          return Ok(());
        }
        Consulta::Abrindo => {
          ouvinte(Fato::ConsultaAdiada { ficha });
          return Ok(());
        }
      };
      let o = ouvinte.clone();
      let fim = ExecuteScriptCompletedHandler::create(Box::new(move |r, json| {
        o(Fato::Consulta { ficha, texto: r.is_ok().then_some(json) });
        Ok(())
      }));
      unsafe { core.ExecuteScript(&HSTRING::from(consulta), &fim) }
    };
    if rodar().is_err() {
      o(Fato::Consulta { ficha, texto: None });
    }
  });
  if r.is_err() {
    falhou(Fato::Consulta { ficha, texto: None });
  }
}

pub fn versao_do_motor(wv: &Webview) -> Result<String, String> {
  pedir(wv, |pw, tx| {
    let v = texto(|t| unsafe { pw.environment().BrowserVersionString(t) })?;
    let _ = tx.send(Ok(v));
    Ok(())
  })
}

/// Pergunta ao WebView2 quais são os processos dele e qual mostra cada página, sem esperar: a resposta chega em `pronto`,
/// na thread da janela. `quem` é uma página qualquer do mesmo navegador; as lives têm um navegador só delas.
pub fn processos(paginas: &[&Webview], quem: &Webview, pronto: impl Fn(Result<Processos, String>) + Send + Sync + 'static) {
  let pronto = Arc::new(pronto);
  // Quadro principal de cada página (0 = nenhum). Os pedidos rodam na ordem, antes do último.
  let quadros: Arc<Vec<AtomicU32>> = Arc::new(paginas.iter().map(|_| AtomicU32::new(0)).collect());
  for (i, wv) in paginas.iter().enumerate() {
    let quadros = quadros.clone();
    let _ = wv.with_webview(move |pw| {
      let mut id = 0u32;
      if nucleo(&pw).and_then(|c| unsafe { c.cast::<ICoreWebView2_20>()?.FrameId(&mut id) }).is_ok() {
        quadros[i].store(id, Ordering::SeqCst);
      }
    });
  }
  let falhou = pronto.clone();
  let r = quem.with_webview(move |pw| {
    let p = pronto.clone();
    let fim = GetProcessExtendedInfosCompletedHandler::create(Box::new(move |r, lista| {
      let lista = lista.ok_or(Error::from_hresult(HRESULT(0x80004005u32 as i32)));
      p(r.and_then(|_| ler_processos(lista?, &quadros)).map_err(erro));
      Ok(())
    }));
    if let Err(e) = pw.environment().cast::<ICoreWebView2Environment13>().and_then(|a| unsafe { a.GetProcessExtendedInfos(&fim) }) {
      pronto(Err(erro(e)));
    }
  });
  if r.is_err() {
    falhou(Err("a página não existe mais".into()));
  }
}

/// O quadro principal da página de um quadro: sobe pelos pais. Quadro sem pai é o principal. Para no décimo sexto nível.
fn raiz(quadro: ICoreWebView2FrameInfo) -> Com<(u32, bool)> {
  let mut atual = quadro.cast::<ICoreWebView2FrameInfo2>()?;
  let mut principal = true;
  for _ in 0..16 {
    match unsafe { atual.ParentFrameInfo() }.and_then(|p| p.cast::<ICoreWebView2FrameInfo2>()) {
      Ok(pai) => {
        atual = pai;
        principal = false;
      }
      Err(_) => break,
    }
  }
  let mut id = 0u32;
  unsafe { atual.FrameId(&mut id)? };
  Ok((id, principal))
}

fn ler_processos(lista: ICoreWebView2ProcessExtendedInfoCollection, quadros: &[AtomicU32]) -> Com<Processos> {
  let quadros: Vec<u32> = quadros.iter().map(|q| q.load(Ordering::SeqCst)).collect();
  let (mut pids, mut paginas, mut detalhes) = (Vec::new(), vec![None; quadros.len()], Vec::new());
  // SAFETY: como em proteger().
  unsafe {
    let mut quantos = 0u32;
    lista.Count(&mut quantos)?;
    for n in 0..quantos {
      let item = lista.GetValueAtIndex(n)?;
      let mut pid = 0i32;
      let info = item.ProcessInfo()?;
      info.ProcessId(&mut pid)?;
      let pid = pid as u32;
      pids.push(pid);
      let mut tipo = COREWEBVIEW2_PROCESS_KIND::default();
      let mut detalhe = Detalhe { pid, tipo: info.Kind(&mut tipo).ok().map(|_| tipo.0), paginas: Vec::new() };
      // A lista precisa continuar viva até o fim do laço: quem a percorre não a segura, e GetCurrent leria memória já
      // liberada (o programa caía com 0xC0000005 na primeira medida).
      let quadros_dele = item.AssociatedFrameInfos()?;
      let quadro = quadros_dele.GetIterator()?;
      let mut tem = Default::default();
      quadro.HasCurrent(&mut tem)?;
      while tem.as_bool() {
        // Um quadro que some no meio da leitura não derruba a medida: ele só não ganha dono.
        if let Ok((id, principal)) = raiz(quadro.GetCurrent()?) {
          if let Some(i) = quadros.iter().position(|q| id != 0 && *q == id) {
            if principal {
              paginas[i] = Some(pid);
            }
            if !detalhe.paginas.contains(&i) {
              detalhe.paginas.push(i);
            }
          }
        }
        quadro.MoveNext(&mut tem)?;
      }
      detalhes.push(detalhe);
    }
  }
  Ok((pids, paginas, detalhes))
}

/// Pede ao WebView2 o nível de memória da página (`MemoryUsageTargetLevel`). Baixo não suspende nem congela: a página continua
/// rodando e o navegador devolve o que ela não está usando. Um WebView2 antigo, sem a opção, devolve erro e nada muda.
pub fn nivel_de_memoria(wv: &Webview, baixo: bool) -> Result<(), String> {
  let nivel = if baixo { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW } else { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL };
  pedir_em(wv, PRAZO_AO_FECHAR, move |pw, tx| {
    unsafe { nucleo(pw)?.cast::<ICoreWebView2_19>()?.SetMemoryUsageTargetLevel(nivel)? };
    let _ = tx.send(Ok(()));
    Ok(())
  })
}

pub fn processo_do_navegador(wv: &Webview) -> Result<u32, String> {
  pedir_em(wv, PRAZO_AO_FECHAR, |pw, tx| {
    let mut pid = 0u32;
    unsafe { nucleo(pw)?.BrowserProcessId(&mut pid)? };
    let _ = tx.send(Ok(pid));
    Ok(())
  })
}

// ---- extensões das contas (etapa 5) ----

/// Para tudo que uma conta precisa trocar de uma vez, como os 8 s do app atual.
const PRAZO_DAS_EXTENSOES: Duration = Duration::from_secs(8);

type Extensao = ICoreWebView2BrowserExtension;

/// Uma extensão instalada no perfil de uma página.
#[derive(Debug, Clone, PartialEq)]
pub struct Instalada {
  pub id: String,
  pub nome: String,
  pub ligada: bool,
}

fn perfil(pw: &PlatformWebview) -> Com<ICoreWebView2Profile7> {
  unsafe { nucleo(pw)?.cast::<ICoreWebView2_13>()?.Profile()?.cast() }
}

fn ligada(e: &Extensao) -> Com<bool> {
  let mut sim = Default::default();
  unsafe { e.IsEnabled(&mut sim)? };
  Ok(sim.as_bool())
}

fn listar(pw: &PlatformWebview, depois: impl FnOnce(Com<Vec<Extensao>>) + 'static) -> Com<()> {
  let fim = ProfileGetBrowserExtensionsCompletedHandler::create(Box::new(move |r, lista| {
    let ler = || -> Com<Vec<Extensao>> {
      r?;
      let (lista, mut n) = (lista.ok_or(Error::from_hresult(HRESULT(0x80004005u32 as i32)))?, 0u32);
      unsafe { lista.Count(&mut n)? };
      (0..n).map(|i| unsafe { lista.GetValueAtIndex(i) }).collect()
    };
    depois(ler());
    Ok(())
  }));
  unsafe { perfil(pw)?.GetBrowserExtensions(&fim) }
}

fn nome_da_extensao(e: &Extensao) -> Com<String> {
  texto(|t| unsafe { e.Name(t) })
}

/// Liga ou desliga, no perfil, cada extensão que `quais` escolher. Parte sempre de uma lista nova: medido na CI, o objeto que
/// o WebView2 devolve ao instalar, ou ao mudar, pode dizer "ligada" com ela desligada. Quem confirma é acertar_extensoes.
fn mudar_extensoes(wv: &Webview, prazo: Duration, ligar: bool, quais: impl Fn(&Extensao) -> Com<bool> + Send + 'static) -> Result<(), String> {
  pedir_em(wv, prazo, move |pw, tx| {
    listar(pw, move |r| {
      let escolher = |l: Vec<Extensao>| -> Com<Vec<Extensao>> {
        let mut mudam = Vec::new();
        for e in l {
          if quais(&e)? && ligada(&e)? != ligar {
            mudam.push(e);
          }
        }
        Ok(mudam)
      };
      let mudam = match r.and_then(escolher) {
        Ok(l) if !l.is_empty() => l,
        r => return drop(tx.send(r.map(drop).map_err(erro))),
      };
      // A primeira falha já responde; sem falha, responde a última que terminar.
      let faltam = std::rc::Rc::new(std::cell::Cell::new(mudam.len()));
      for e in &mudam {
        let (fim, faltam) = (tx.clone(), faltam.clone());
        let fim = BrowserExtensionEnableCompletedHandler::create(Box::new(move |r| {
          faltam.set(faltam.get() - 1);
          if r.is_err() || faltam.get() == 0 {
            let _ = fim.send(r.map_err(erro));
          }
          Ok(())
        }));
        if let Err(e) = unsafe { e.Enable(ligar, &fim) } {
          let _ = tx.send(Err(erro(e)));
        }
      }
    })
  })
}

/// Instala a pasta no perfil, ou lê de novo a que já estava instalada, e devolve o ID. Uma que estava desligada continua assim.
fn instalar_extensao(wv: &Webview, pasta: &str, prazo: Duration) -> Result<String, String> {
  let pasta = HSTRING::from(pasta);
  pedir_em(wv, prazo, move |pw, tx| {
    let fim = ProfileAddBrowserExtensionCompletedHandler::create(Box::new(move |r, e: Option<Extensao>| {
      let id = r.and_then(|_| texto(|t| unsafe { e.ok_or(Error::from_hresult(HRESULT(0x80004005u32 as i32)))?.Id(t) }));
      let _ = tx.send(id.map_err(erro));
      Ok(())
    }));
    unsafe { perfil(pw)?.AddBrowserExtension(&pasta, &fim) }
  })
}

fn extensoes_em(wv: &Webview, prazo: Duration) -> Result<Vec<Instalada>, String> {
  pedir_em(wv, prazo, |pw, tx| {
    listar(pw, move |r| {
      let ler = |e: &Extensao| Ok(Instalada { id: texto(|t| unsafe { e.Id(t) })?, nome: nome_da_extensao(e)?, ligada: ligada(e)? });
      let _ = tx.send(r.and_then(|l| l.iter().map(ler).collect()).map_err(erro));
    })
  })
}

/// As nossas no perfil desta página, ligadas ou não. Só para a conferência automática.
pub fn extensoes(wv: &Webview) -> Result<Vec<Instalada>, String> {
  Ok(extensoes_em(wv, PRAZO)?.into_iter().filter(|e| e_nossa(&e.nome)).collect())
}

/// Deixa ligadas no perfil desta conta só as extensões destas pastas. `Err`: não se sabe o que ficou, inclusive quando um passo
/// passou do prazo e ainda pode terminar depois. `Ok`: o navegador confirmou exatamente as que deviam, com uma resposta por pasta.
/// Nunca chamar com uma página das lives nem com uma tela.
pub fn acertar_extensoes(wv: &Webview, pastas: &[String]) -> Result<Vec<Result<(), String>>, String> {
  let fim = Instant::now() + PRAZO_DAS_EXTENSOES;
  let falta = || fim.saturating_duration_since(Instant::now()).max(Duration::from_millis(1));
  // As internas do navegador ficam como estão. Desligar, e não desinstalar: a documentação não garante que as regras da pessoa
  // sobrevivam a uma desinstalação.
  mudar_extensoes(wv, falta(), false, |e| Ok(e_nossa(&nome_da_extensao(e)?)))?;
  let mut deviam = BTreeSet::new();
  let mut por = |pasta: &String| {
    let id = instalar_extensao(wv, pasta, falta())?;
    let esta = id.clone();
    mudar_extensoes(wv, falta(), true, move |e| Ok(texto(|t| unsafe { e.Id(t) })? == esta))?;
    deviam.insert(id);
    Ok(())
  };
  let r: Vec<_> = pastas.iter().map(&mut por).collect();
  let ha: BTreeSet<_> = extensoes_em(wv, falta())?.into_iter().filter(|e| e.ligada && (e_nossa(&e.nome) || deviam.contains(&e.id))).map(|e| e.id).collect();
  if Instant::now() >= fim {
    return Err("tempo esgotado".into());
  }
  if ha == deviam { Ok(r) } else { Err(format!("{} ligadas, e deviam ser {}", ha.len(), deviam.len())) }
}

// ---- só para a conferência automática (autoteste.rs) ----

/// A página aceita coisas arrastadas de fora do programa?
pub fn aceita_arraste_de_fora(wv: &Webview) -> Result<bool, String> {
  pedir(wv, |pw, tx| {
    let mut aceita = Default::default();
    unsafe { pw.controller().cast::<ICoreWebView2Controller4>()?.AllowExternalDrop(&mut aceita)? };
    let _ = tx.send(Ok(aceita.as_bool()));
    Ok(())
  })
}

/// A janela do Windows que contém a página (como número, para mudar de thread) e o lugar dela na tela.
pub fn quadro(wv: &Webview) -> Result<(isize, RECT), String> {
  pedir(wv, |pw, tx| {
    let (mut quadro, mut r) = (HWND::default(), RECT::default());
    unsafe {
      pw.controller().ParentWindow(&mut quadro)?;
      GetWindowRect(quadro, &mut r)?;
    }
    let _ = tx.send(Ok((quadro.0 as isize, r)));
    Ok(())
  })
}

/// Responde TODO pedido da página com `html`, sem ir à internet. Assim a conferência usa o endereço e as travas de
/// verdade sem abrir o jogo. Devolve o contador de respostas. Só os endereços internos do Tauri ficam de fora.
pub fn responder_com_pagina_sintetica(wv: &Webview, html: String) -> Result<Arc<AtomicU64>, String> {
  let respostas = Arc::new(AtomicU64::new(0));
  let contador = respostas.clone();
  pedir(wv, move |pw, tx| {
    let (core, ambiente) = (nucleo(pw)?, pw.environment());
    let mut token = 0i64;
    // SAFETY: como em proteger().
    unsafe {
      core.AddWebResourceRequestedFilter(w!("*"), COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL)?;
      core.add_WebResourceRequested(
        &WebResourceRequestedEventHandler::create(Box::new(move |_, args| {
          let Some(args) = args else { return Ok(()) };
          let uri = texto(|t| args.Request()?.Uri(t))?;
          if !navegacao::quadro_permitido(&uri) {
            return Ok(());
          }
          let corpo = SHCreateMemStream(Some(html.as_bytes()));
          let r = ambiente.CreateWebResourceResponse(corpo.as_ref(), 200, w!("OK"), w!("Content-Type: text/html; charset=utf-8"))?;
          args.SetResponse(&r)?;
          contador.fetch_add(1, Ordering::SeqCst);
          Ok(())
        })),
        &mut token,
      )?;
    }
    let _ = tx.send(Ok(()));
    Ok(())
  })?;
  Ok(respostas)
}

/// Resposta sintética: código, cabeçalhos e corpo.
pub type Sintetica = (i32, String, String);
/// O que responder a cada endereço; o segundo valor diz se a página está sem som.
pub type Paginas = Arc<dyn Fn(&str, bool) -> Option<Sintetica> + Send + Sync>;

/// Como a de cima, para as lives: `pagina` decide por endereço e também recebe se o WebView2 está sem som NAQUELE instante.
/// Vale para quadros de outra origem e trabalhadores. O que ela não responder segue para a rede, se o filtro deixar.
pub fn responder_a_live(wv: &Webview, pagina: Paginas) -> Result<(), String> {
  pedir(wv, move |pw, tx| {
    let (core, ambiente) = (nucleo(pw)?, pw.environment());
    let mut token = 0i64;
    // SAFETY: como em proteger().
    unsafe {
      core.cast::<ICoreWebView2_22>()?.AddWebResourceRequestedFilterWithRequestSourceKinds(
        w!("*"),
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
        COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL,
      )?;
      core.add_WebResourceRequested(
        &WebResourceRequestedEventHandler::create(Box::new(move |core, args| {
          let (Some(core), Some(args)) = (core, args) else { return Ok(()) };
          let uri = texto(|t| args.Request()?.Uri(t))?;
          let mut mudo = Default::default();
          core.cast::<ICoreWebView2_8>()?.IsMuted(&mut mudo)?;
          if let Some((codigo, cabecalhos, corpo)) = pagina(&uri, mudo.as_bool()) {
            let corpo = SHCreateMemStream(Some(corpo.as_bytes()));
            args.SetResponse(&ambiente.CreateWebResourceResponse(corpo.as_ref(), codigo, w!("Sintetica"), &HSTRING::from(cabecalhos))?)?;
          }
          Ok(())
        })),
        &mut token,
      )?;
    }
    let _ = tx.send(Ok(()));
    Ok(())
  })
}

// ---- janelas das lives (etapa 6) ----

/// O que as lives têm a mais que as contas: sem som e só com as listas fechadas em TODOS os pedidos, inclusive de quadros de
/// outra origem e de trabalhadores (`AddWebResourceRequestedFilter`, sozinho, só cobre a página e os quadros da mesma origem).
/// Chamar com a página ainda vazia. Um WebView2 antigo, sem uma destas partes, devolve erro, e a live não abre.
pub fn proteger_live(wv: &Webview, politica: Arc<Mutex<Politica>>, poupar_dados: Arc<AtomicBool>, ouvinte: Ouvinte) -> Result<(), String> {
  pedir(wv, move |pw, tx| {
    let core = nucleo(pw)?;
    let ambiente = pw.environment();
    let mut token = 0i64;
    // SAFETY: chamadas COM na thread dona do WebView2; os ouvintes pertencem ao próprio WebView2.
    unsafe {
      core.cast::<ICoreWebView2_8>()?.SetIsMuted(true)?;
      core.cast::<ICoreWebView2_22>()?.AddWebResourceRequestedFilterWithRequestSourceKinds(
        w!("*"),
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
        COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL,
      )?;
      core.add_WebResourceRequested(
        &WebResourceRequestedEventHandler::create(Box::new(move |_, args| {
          let Some(args) = args else { return Ok(()) };
          let permitido = || -> Com<bool> {
            let uri = texto(|t| args.Request()?.Uri(t))?;
            let (mut contexto, mut origem) = (COREWEBVIEW2_WEB_RESOURCE_CONTEXT::default(), COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS::default());
            args.ResourceContext(&mut contexto)?;
            args.cast::<ICoreWebView2WebResourceRequestedEventArgs2>()?.RequestedSourceKind(&mut origem)?;
            let tipo = match contexto {
              COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT => navegacao::Pedido::Documento,
              COREWEBVIEW2_WEB_RESOURCE_CONTEXT_IMAGE => navegacao::Pedido::Imagem,
              _ => navegacao::Pedido::Outro,
            };
            let politica = politica.lock().map(|p| p.clone()).unwrap_or_default();
            let da_pagina = origem == COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_DOCUMENT;
            Ok(navegacao::permite_pedido(&politica, tipo, da_pagina, poupar_dados.load(Ordering::SeqCst), &uri))
          };
          // O que não deu para ler também não sai.
          if !permitido().unwrap_or(false) {
            let recusa = ambiente.CreateWebResourceResponse(None::<&windows::Win32::System::Com::IStream>, 403, w!("Bloqueado"), w!(""))?;
            args.SetResponse(&recusa)?;
          }
          Ok(())
        })),
        &mut token,
      )?;
      core.add_SourceChanged(
        &SourceChangedEventHandler::create(Box::new(move |core, _| {
          // Endereço que não se lê vale como fora do destino.
          ouvinte(Fato::Mudou(core.and_then(|c| texto(|t| c.Source(t)).ok()).unwrap_or_default()));
          Ok(())
        })),
        &mut token,
      )?;
    }
    let _ = tx.send(Ok(()));
    Ok(())
  })
}

/// O WebView2 confirma que a página está sem som?
pub fn sem_som(wv: &Webview) -> Result<bool, String> {
  pedir(wv, |pw, tx| {
    let mut mudo = Default::default();
    unsafe { nucleo(pw)?.cast::<ICoreWebView2_8>()?.IsMuted(&mut mudo)? };
    let _ = tx.send(Ok(mudo.as_bool()));
    Ok(())
  })
}

/// O texto que o navegador devolveu (o `Runtime.evaluate`), ou None se o script não rodou.
pub type RespostaDeScript = Box<dyn FnOnce(Option<String>) + Send>;

fn chamar(core: &ICoreWebView2, metodo: &str, dados: serde_json::Value, depois: impl FnOnce(Option<String>) + 'static) {
  // O navegador fica com `fim` mesmo quando recusa o pedido na hora; quem recebeu a recusa ainda precisa responder.
  let depois = std::rc::Rc::new(std::cell::Cell::new(Some(depois)));
  let d = depois.clone();
  let fim = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |r, json| {
    if let Some(f) = d.take() {
      f(r.is_ok().then_some(json));
    }
    Ok(())
  }));
  if unsafe { core.CallDevToolsProtocolMethod(&HSTRING::from(metodo), &HSTRING::from(dados.to_string()), &fim) }.is_err() {
    if let Some(f) = depois.take() {
      f(None);
    }
  }
}

/// Roda na página da live, num mundo separado do dela, como o `executeJavaScriptInIsolatedWorld` do app atual: a página não
/// troca as funções que o script usa. O próprio texto confere o endereço (ver `ponte::live`). Não espera: a resposta chega por
/// `pronto`; se a página sumir no meio, ela pode nunca chegar, e quem cuida disso é o prazo de `ponte::live`. `vale` é
/// perguntado no último instante: se o app travou enquanto o mundo era criado, o script não roda.
pub fn script_da_live(wv: &Webview, script: String, vale: impl Fn() -> bool + Send + 'static, pronto: RespostaDeScript) {
  let _ = wv.with_webview(move |pw| {
    let Ok(core) = nucleo(&pw) else { return pronto(None) };
    let ler = |r: Option<String>| r.and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok()).unwrap_or_default();
    let c = core.clone();
    chamar(&core, "Page.getFrameTree", serde_json::json!({}), move |r| {
      let quadro = ler(r)["frameTree"]["frame"]["id"].take();
      let c2 = c.clone();
      chamar(&c, "Page.createIsolatedWorld", serde_json::json!({ "frameId": quadro, "worldName": "pokeidle-lives" }), move |r| {
        let mundo = ler(r)["executionContextId"].take();
        // Sem o número do mundo, o script rodaria no da página.
        if !mundo.is_number() || !vale() {
          return pronto(None);
        }
        chamar(&c2, "Runtime.evaluate", serde_json::json!({ "expression": script, "contextId": mundo, "returnByValue": true, "silent": true }), pronto);
      });
    });
  });
}

/// Apaga TUDO o que o perfil desta página guardou: cookies, armazenamento, cache, senhas e histórico. O perfil é o das lives.
pub fn limpar_dados_lives(wv: &Webview) -> Result<(), String> {
  pedir_em(wv, Duration::from_secs(60), |pw, tx| {
    let fim = ClearBrowsingDataCompletedHandler::create(Box::new(move |r| {
      let _ = tx.send(r.map_err(erro));
      Ok(())
    }));
    unsafe { nucleo(pw)?.cast::<ICoreWebView2_13>()?.Profile()?.cast::<ICoreWebView2Profile2>()?.ClearBrowsingDataAll(&fim) }
  })
}
