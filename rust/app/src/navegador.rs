//! Acesso ao WebView2 de cada conta e de cada tela. As travas são as do app de teste já revisado
//! (experimentos/rust-real, 9b39f8c), com duas a mais: os quadros do jogo não abrem as telas do app, e as telas não
//! têm menu nem atalhos de navegador.
//!
//! As travas vão direto no WebView2, além do on_navigation do Tauri: lá, um endereço que o Tauri não
//! consegue ler é LIBERADO (tauri-runtime-wry, `unwrap_or(true)`). Aqui o padrão é bloquear.
use ponte::leitura::{como_consultar, Consulta, AVISOS_DE_REDE};
use ponte::navegacao::{self, EmCurso, Politica};
use ponte::nucleo::CONTAS;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::webview::PlatformWebview;
use tauri::Webview;
use webview2_com::Microsoft::Web::WebView2::Win32::*;
use webview2_com::{
  take_pwstr, CallDevToolsProtocolMethodCompletedHandler, DevToolsProtocolEventReceivedEventHandler, DownloadStartingEventHandler, ExecuteScriptCompletedHandler, FocusChangedEventHandler, GetProcessExtendedInfosCompletedHandler, ClearBrowsingDataCompletedHandler, LaunchingExternalUriSchemeEventHandler,
  NavigationCompletedEventHandler, NavigationStartingEventHandler, NewWindowRequestedEventHandler, PermissionRequestedEventHandler, ProcessFailedEventHandler,
  ScreenCaptureStartingEventHandler, ServerCertificateErrorDetectedEventHandler, WebResourceRequestedEventHandler,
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

/// Números dos processos do navegador embutido e o que mostra a página de cada conta.
pub type Pids = (Vec<u32>, [Option<u32>; CONTAS]);
/// Pids de cada grupo de quadros (contas, lives), na ordem em que foram pedidos.
type GruposPids = (Vec<u32>, Vec<Vec<Option<u32>>>);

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
      let o = ouvinte.clone();
      core.add_FrameNavigationStarting(
        &NavigationStartingEventHandler::create(Box::new(move |_, args| {
          let Some(args) = args else { return Ok(()) };
          let uri = texto(|t| args.Uri(t))?;
          if !navegacao::quadro_permitido(&uri) {
            args.SetCancel(true)?;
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
        &NavigationCompletedEventHandler::create(Box::new(move |_, args| {
          let Some(args) = args else { return Ok(()) };
          let mut numero = 0u64;
          args.NavigationId(&mut numero)?;
          em_curso.terminou(numero); // Antes do resto: vale também para a que falhou ou foi cancelada.
          let (mut ok, mut motivo, mut http) = (Default::default(), COREWEBVIEW2_WEB_ERROR_STATUS::default(), 0i32);
          args.IsSuccess(&mut ok)?;
          args.WebErrorStatus(&mut motivo)?;
          args.cast::<ICoreWebView2NavigationCompletedEventArgs2>()?.HttpStatusCode(&mut http)?;
          if ok.as_bool() || http >= 400 {
            o(Fato::Abriu { http });
          } else if motivo != COREWEBVIEW2_WEB_ERROR_STATUS_OPERATION_CANCELED {
            o(Fato::Falhou { codigo: motivo.0 }); // Cancelada é a que uma trava barrou ou que outra substituiu.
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
pub fn consultar(wv: &Webview, ficha: u64, em_curso: Arc<EmCurso>, ouvinte: Ouvinte) {
  let falhou = ouvinte.clone();
  let r = wv.with_webview(move |pw| {
    let o = ouvinte.clone();
    let rodar = || -> Com<()> {
      let core = nucleo(&pw)?;
      let consulta = match como_consultar(em_curso.pendente(), &texto(|t| unsafe { core.Source(t) })?) {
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

/// Pergunta ao WebView2 quais são os processos dele, sem esperar: a resposta chega em `pronto`, na thread da janela.
/// Todas as páginas usam o mesmo navegador, então uma tela basta para perguntar por todas.
/// As janelas das lives entram na mesma lista, para o vigia de memória saber o processo de cada uma.
pub fn processos(
  contas: &[&Webview],
  lives: &[(u64, &Webview)],
  tela: &Webview,
  pronto: impl Fn(Result<(Pids, Vec<(u64, Option<u32>)>), String>) + Send + Sync + 'static,
) {
  let pronto = Arc::new(pronto);
  // Quadro principal de cada conta (0 = nenhum). Os pedidos rodam na ordem, antes do último.
  let quadros: Arc<[AtomicU32; CONTAS]> = Arc::default();
  for (i, wv) in contas.iter().enumerate().take(CONTAS) {
    let quadros = quadros.clone();
    let _ = wv.with_webview(move |pw| {
      let mut id = 0u32;
      if nucleo(&pw).and_then(|c| unsafe { c.cast::<ICoreWebView2_20>()?.FrameId(&mut id) }).is_ok() {
        quadros[i].store(id, Ordering::SeqCst);
      }
    });
  }
  let fichas: Vec<u64> = lives.iter().map(|(ficha, _)| *ficha).collect();
  let quadros_lives: Arc<Vec<AtomicU32>> = Arc::new((0..lives.len()).map(|_| AtomicU32::new(0)).collect());
  for (n, (_, wv)) in lives.iter().enumerate() {
    let quadros_lives = quadros_lives.clone();
    let _ = wv.with_webview(move |pw| {
      let mut id = 0u32;
      if nucleo(&pw).and_then(|c| unsafe { c.cast::<ICoreWebView2_20>()?.FrameId(&mut id) }).is_ok() {
        if let Some(q) = quadros_lives.get(n) {
          q.store(id, Ordering::SeqCst);
        }
      }
    });
  }
  let falhou = pronto.clone();
  let r = tela.with_webview(move |pw| {
    let p = pronto.clone();
    let fim = GetProcessExtendedInfosCompletedHandler::create(Box::new(move |r, lista| {
      let lista = lista.ok_or(Error::from_hresult(HRESULT(0x80004005u32 as i32)));
      let pids = r.and_then(|_| {
        let lista = lista?;
        let quadros_lives: Vec<AtomicU32> = quadros_lives.iter().map(|q| AtomicU32::new(q.load(Ordering::SeqCst))).collect();
        let (pids, grupos) = ler_processos(lista, &[&quadros[..], &quadros_lives[..]])?;
        let mut contas = [None; CONTAS];
        for (i, pid) in grupos[0].iter().enumerate().take(CONTAS) {
          contas[i] = *pid;
        }
        Ok((
          (pids, contas),
          fichas.iter().copied().zip(grupos[1].iter().copied()).collect::<Vec<(u64, Option<u32>)>>(),
        ))
      });
      p(pids.map_err(erro));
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

fn ler_processos(lista: ICoreWebView2ProcessExtendedInfoCollection, grupos: &[&[AtomicU32]]) -> Com<GruposPids> {
  let mut alvo: std::collections::HashMap<u32, (usize, usize)> = std::collections::HashMap::new();
  for (g, grupo) in grupos.iter().enumerate() {
    for (i, q) in grupo.iter().enumerate() {
      let id = q.load(Ordering::SeqCst);
      if id != 0 {
        alvo.insert(id, (g, i));
      }
    }
  }
  let (mut pids, mut saida) = (Vec::new(), grupos.iter().map(|g| vec![None; g.len()]).collect::<Vec<_>>());
  // SAFETY: como em proteger().
  unsafe {
    let mut quantos = 0u32;
    lista.Count(&mut quantos)?;
    for n in 0..quantos {
      let item = lista.GetValueAtIndex(n)?;
      let mut pid = 0i32;
      item.ProcessInfo()?.ProcessId(&mut pid)?;
      let pid = pid as u32;
      pids.push(pid);
      // A lista precisa continuar viva até o fim do laço: quem a percorre não a segura, e GetCurrent leria memória já
      // liberada (o programa caía com 0xC0000005 na primeira medida).
      let quadros_dele = item.AssociatedFrameInfos()?;
      let quadro = quadros_dele.GetIterator()?;
      let mut tem = Default::default();
      quadro.HasCurrent(&mut tem)?;
      while tem.as_bool() {
        let mut id = 0u32;
        quadro.GetCurrent()?.cast::<ICoreWebView2FrameInfo2>()?.FrameId(&mut id)?;
        if let Some((g, i)) = alvo.get(&id) {
          if saida[*g][*i].is_none() {
            saida[*g][*i] = Some(pid);
          }
        }
        quadro.MoveNext(&mut tem)?;
      }
    }
  }
  Ok((pids, saida))
}

pub fn processo_do_navegador(wv: &Webview) -> Result<u32, String> {
  pedir_em(wv, PRAZO_AO_FECHAR, |pw, tx| {
    let mut pid = 0u32;
    unsafe { nucleo(pw)?.BrowserProcessId(&mut pid)? };
    let _ = tx.send(Ok(pid));
    Ok(())
  })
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

// ---- janelas das lives (etapa 6) ----

/// Mudo desde a criação e, nos pedidos da página, só as listas fechadas da política. Com
/// `poupar_dados` ligado, imagens não saem da rede (o vídeo segue). O documento principal é
/// guardado pela trava de navegação, como nas contas.
pub fn proteger_live(wv: &Webview, politica: Arc<Mutex<Politica>>, poupar_dados: Arc<AtomicBool>) -> Result<(), String> {
  pedir(wv, move |pw, tx| {
    let core = nucleo(pw)?;
    let ambiente = pw.environment();
    let atual = move || politica.lock().map(|p| p.clone()).unwrap_or(Politica::Vazia);
    let mut token = 0i64;
    // SAFETY: chamadas COM na thread dona do WebView2; os ouvintes pertencem ao próprio WebView2.
    unsafe {
      core.cast::<ICoreWebView2_8>()?.SetIsMuted(true)?;
      core.AddWebResourceRequestedFilter(w!("*"), COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL)?;
      core.add_WebResourceRequested(&WebResourceRequestedEventHandler::create(Box::new(move |_, args| {
        let Some(args) = args else { return Ok(()) };
        let uri = texto(|t| args.Request()?.Uri(t))?;
        let mut contexto = COREWEBVIEW2_WEB_RESOURCE_CONTEXT_OTHER;
        if let Ok(a2) = args.cast::<ICoreWebView2WebResourceRequestedEventArgs2>() {
          let _ = a2.ResourceContext(&mut contexto);
        }
        let fora = contexto != COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT
          && ((contexto == COREWEBVIEW2_WEB_RESOURCE_CONTEXT_IMAGE && poupar_dados.load(Ordering::SeqCst))
            || !navegacao::permite_recurso(&atual(), &uri));
        if fora {
          let resposta = ambiente.CreateWebResourceResponse(None::<&windows::Win32::System::Com::IStream>, 403, w!("Bloqueado"), w!(""))?;
          args.SetResponse(&resposta)?;
        }
        Ok(())
      })), &mut token)?;
    }
    let _ = tx.send(Ok(()));
    Ok(())
  })
}

/// Resposta de um script rodado na página da live (o JSON bruto do ExecuteScript). None: não respondeu,
/// ou a página já não é o destino esperado.
pub type RespostaDeScript = Arc<dyn Fn(Option<String>) + Send + Sync>;

/// Roda uma expressão na página da live, só quando ela está exatamente no endereço esperado (a mesma
/// conferência dupla do app atual: fora e dentro da página). Nunca segura o app: a resposta chega por
/// `pronto`, como na consulta às contas.
pub fn script_da_live(wv: &Webview, endereco: String, expressao: String, pronto: RespostaDeScript) {
  let falhou = pronto.clone();
  let dentro = pronto.clone();
  let aviso = dentro.clone();
  let r = wv.with_webview(move |pw| {
    let p = dentro.clone();
    let falhou = aviso.clone();
    let rodar = || -> Com<()> {
      let core = nucleo(&pw)?;
      let atual = texto(|t| unsafe { core.Source(t) })?;
      if atual != endereco {
        p(None);
        return Ok(());
      }
      let p2 = p.clone();
      let fim = ExecuteScriptCompletedHandler::create(Box::new(move |r, json| {
        p2(r.ok().map(|_| json));
        Ok(())
      }));
      unsafe { core.ExecuteScript(&HSTRING::from(&expressao), &fim) }
    };
    if rodar().is_err() {
      falhou(None);
    }
  });
  if r.is_err() {
    falhou(None);
  }
}

/// Apaga cookies, armazenamento e cache do perfil das Lives (o clearStorageData + clearCache +
/// clearAuthCache do app atual). Os logins da Twitch e da Kick são cookies: é isso que sai.
pub fn limpar_dados_lives(wv: &Webview) -> Result<(), String> {
  pedir(wv, |pw, tx| {
    let core = nucleo(pw)?;
    unsafe {
      let perfil = core.cast::<ICoreWebView2_13>()?.Profile()?;
      let perfil2 = perfil.cast::<ICoreWebView2Profile2>()?;
      let tipos = COREWEBVIEW2_BROWSING_DATA_KINDS_ALL_SITE
        | COREWEBVIEW2_BROWSING_DATA_KINDS_COOKIES
        | COREWEBVIEW2_BROWSING_DATA_KINDS_DISK_CACHE;
      let fim = ClearBrowsingDataCompletedHandler::create(Box::new(move |r| {
        let _ = tx.send(r.map(|_| ()).map_err(erro));
        Ok(())
      }));
      perfil2.ClearBrowsingData(tipos, &fim)
    }
  })
}
