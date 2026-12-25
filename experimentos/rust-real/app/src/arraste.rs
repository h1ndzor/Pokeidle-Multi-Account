//! Arraste com o mouse de verdade, SÓ para o autoteste da CI: nunca roda no uso normal.
use std::path::Path;
use std::sync::mpsc;
use std::time::{Duration, Instant};
use windows::core::{w, HSTRING};
use windows::Win32::Foundation::{HWND, RECT};
use windows::Win32::System::Com::IDataObject;
use windows::Win32::System::Ole::{OleInitialize, OleUninitialize, DROPEFFECT_COPY};
use windows::Win32::UI::Input::KeyboardAndMouse::{
  SendInput, INPUT, INPUT_0, INPUT_MOUSE, MOUSEEVENTF_ABSOLUTE, MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, MOUSEEVENTF_MOVE, MOUSEINPUT, MOUSE_EVENT_FLAGS,
};
use windows::Win32::UI::Shell::{BHID_DataObject, IShellItem, SHCreateItemFromParsingName, SHDoDragDrop};
use windows::Win32::UI::WindowsAndMessaging::{
  CreateWindowExW, DestroyWindow, DispatchMessageW, GetSystemMetrics, PeekMessageW, MSG, PM_REMOVE, SM_CXSCREEN, SM_CYSCREEN, WINDOW_STYLE,
  WM_LBUTTONDOWN, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_POPUP, WS_VISIBLE,
};

type Ponto = (i32, i32);

fn mouse(p: Ponto, botao: MOUSE_EVENT_FLAGS) -> Result<(), String> {
  let (l, a) = unsafe { (GetSystemMetrics(SM_CXSCREEN), GetSystemMetrics(SM_CYSCREEN)) };
  let escala = |v: i32, total: i32| (i64::from(v) * 65_535 / i64::from((total - 1).max(1))) as i32;
  let mi = MOUSEINPUT { dx: escala(p.0, l), dy: escala(p.1, a), dwFlags: MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | botao, ..Default::default() };
  let entrada = INPUT { r#type: INPUT_MOUSE, Anonymous: INPUT_0 { mi } };
  if unsafe { SendInput(&[entrada], size_of::<INPUT>() as i32) } == 1 { Ok(()) } else { Err("o Windows não aceitou o mouse simulado".into()) }
}

/// Aperta em `de`, move devagar até `ate` e solta. O botão é sempre solto, mesmo com erro no caminho.
fn arrastar(de: Ponto, ate: Ponto) -> Result<(), String> {
  let pausa = |ms| std::thread::sleep(Duration::from_millis(ms));
  mouse(de, MOUSE_EVENT_FLAGS(0))?;
  pausa(200);
  let r = (|| {
    mouse(de, MOUSEEVENTF_LEFTDOWN)?;
    pausa(300);
    for k in 1..=25 {
      mouse((de.0 + (ate.0 - de.0) * k / 25, de.1 + (ate.1 - de.1) * k / 25), MOUSE_EVENT_FLAGS(0))?;
      pausa(30);
    }
    pausa(400);
    Ok(())
  })();
  let soltou = mouse(ate, MOUSEEVENTF_LEFTUP);
  pausa(700);
  r.and(soltou)
}

/// Da metade de cima para a de baixo da página de arraste.
pub fn dentro_da_pagina(quadro: RECT) -> Result<(), String> {
  let (x, meio) = ((quadro.left + quadro.right) / 2, (quadro.bottom - quadro.top) / 4);
  arrastar((x, quadro.top + meio), (x, quadro.bottom - meio))
}

/// Arrasta um arquivo de fora, como o Explorador faz, e solta na metade de baixo da página. Com `clicar_antes`, dá um
/// clique na página logo antes de pegar o arquivo.
pub fn arquivo_de_fora(arquivo: &Path, quadro: RECT, clicar_antes: bool) -> Result<(), String> {
  const CANTO: Ponto = (4, 4);
  let (pronta, esperar_pronta) = mpsc::channel::<Result<(), String>>();
  let (fim, esperar_fim) = mpsc::channel::<Result<(), String>>();
  let arquivo = HSTRING::from(arquivo);
  std::thread::spawn(move || {
    let r = (|| -> windows::core::Result<bool> {
      unsafe {
        OleInitialize(None)?;
        let item: IShellItem = SHCreateItemFromParsingName(&arquivo, None)?;
        let dados: IDataObject = item.BindToHandler(None, &BHID_DataObject)?;
        // Janelinha de origem no canto da tela. SS_NOTIFY (0x100) faz o controle receber o clique.
        let estilo = WINDOW_STYLE(0x100) | WS_POPUP | WS_VISIBLE;
        let origem: HWND = CreateWindowExW(WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE, w!("STATIC"), w!("origem"), estilo, 0, 0, 24, 24, None, None, None, None)?;
        let _ = pronta.send(Ok(()));
        let limite = Instant::now() + Duration::from_secs(5);
        let mut clicou = false;
        while !clicou && Instant::now() < limite {
          let mut m = MSG::default();
          while !clicou && PeekMessageW(&mut m, None, 0, 0, PM_REMOVE).as_bool() {
            clicou = m.message == WM_LBUTTONDOWN;
            DispatchMessageW(&m);
          }
          std::thread::sleep(Duration::from_millis(10));
        }
        if clicou {
          SHDoDragDrop(Some(origem), &dados, None, DROPEFFECT_COPY)?; // Só volta quando o botão é solto.
        }
        let _ = DestroyWindow(origem);
        OleUninitialize();
        Ok(clicou)
      }
    })();
    let r = match r {
      Ok(true) => Ok(()),
      Ok(false) => Err("a janela de origem não recebeu o clique".to_string()),
      Err(e) => Err(format!("arraste de fora: código {:#010x}", e.code().0)),
    };
    let _ = pronta.send(r.clone()); // Só é lido se a preparação falhou.
    let _ = fim.send(r);
  });
  let espera = Duration::from_secs(10);
  esperar_pronta.recv_timeout(espera).map_err(|_| "a janela de origem não abriu".to_string())??;
  let meio = (quadro.bottom - quadro.top) / 4;
  let alvo = ((quadro.left + quadro.right) / 2, quadro.bottom - meio);
  if clicar_antes {
    mouse(alvo, MOUSEEVENTF_LEFTDOWN)?;
    std::thread::sleep(Duration::from_millis(60));
    mouse(alvo, MOUSEEVENTF_LEFTUP)?;
  }
  arrastar(CANTO, alvo)?;
  esperar_fim.recv_timeout(espera).map_err(|_| "o arraste de fora não terminou".to_string())?
}
