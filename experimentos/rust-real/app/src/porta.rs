//! Deixa a página arrastar os próprios itens sem aceitar nada de fora. As regras, e o porquê, em nucleo/porta.rs.
//!
//! O gancho do mouse (WH_MOUSE_LL) vale para o computador inteiro porque é preciso saber onde o botão foi apertado,
//! inclusive fora do programa. Ele só olha os botões e a posição do clique, não guarda nem muda nada. Se não ligar,
//! ou se o Windows o tirar, a trava continua fechada.
use crate::navegador::{self, Nativa};
use nucleo_real::porta::{Gesto, Porta, ESQUERDO};
use std::cell::{Cell, RefCell};
use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering};
use std::sync::{mpsc, Mutex};
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::SystemInformation::GetTickCount64;
use windows::Win32::System::Threading::{GetCurrentThread, SetThreadPriority, THREAD_PRIORITY_HIGHEST};
use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VIRTUAL_KEY, VK_LBUTTON, VK_MBUTTON, VK_RBUTTON};
use windows::Win32::UI::WindowsAndMessaging::{
  CallNextHookEx, GetMessageW, GetSystemMetrics, IsChild, IsWindow, KillTimer, SetTimer, SetWindowsHookExW, WindowFromPoint, HC_ACTION, MSG,
  MSLLHOOKSTRUCT, SM_SWAPBUTTON, WH_MOUSE_LL, WM_LBUTTONDOWN, WM_LBUTTONUP, WM_MBUTTONDOWN, WM_MBUTTONUP, WM_RBUTTONDOWN, WM_RBUTTONUP, WM_TIMER,
  WM_XBUTTONDOWN, WM_XBUTTONUP,
};

struct Pagina {
  quadro: isize,
  /// Pede à thread principal que ponha a trava como `ABERTA` manda. Não espera.
  acertar: Box<dyn Fn() + Send>,
}

static PAGINAS: Mutex<Vec<Pagina>> = Mutex::new(Vec::new());
/// Quadro da única página que pode receber um arraste agora. 0 = nenhuma.
static ABERTA: AtomicIsize = AtomicIsize::new(0);
static LIGADO: Mutex<bool> = Mutex::new(false);
static PAUSADA: AtomicBool = AtomicBool::new(false);

thread_local! {
  // Só na thread do gancho.
  static PORTA: RefCell<Porta> = RefCell::new(Porta::default());
  static RELOGIO: Cell<usize> = const { Cell::new(0) };
}

fn apertado(tecla: VIRTUAL_KEY) -> bool {
  unsafe { GetAsyncKeyState(i32::from(tecla.0)) < 0 }
}

/// A página (conta ou painel) que está mesmo visível neste ponto.
fn pagina_em(p: POINT) -> Option<isize> {
  let h = unsafe { WindowFromPoint(p) };
  if h.is_invalid() || PAUSADA.load(Ordering::SeqCst) {
    return None;
  }
  let l = PAGINAS.lock().ok()?;
  l.iter().map(|x| x.quadro).find(|&q| q == h.0 as isize || unsafe { IsChild(HWND(q as *mut _), h) }.as_bool())
}

fn aplicar(g: Gesto) {
  let depois = PORTA.with_borrow_mut(|p| {
    p.gesto(g, unsafe { GetTickCount64() });
    // O relógio só anda com a trava aberta. Sem relógio não há garantia de fechar, então não abre.
    let id = RELOGIO.get();
    if p.aberta().is_some() && id == 0 {
      RELOGIO.set(unsafe { SetTimer(None, 0, 50, None) });
      if RELOGIO.get() == 0 {
        p.fechar();
      }
    } else if p.aberta().is_none() && id != 0 {
      let _ = unsafe { KillTimer(None, id) };
      RELOGIO.set(0);
    }
    p.aberta().unwrap_or(0)
  });
  let antes = ABERTA.swap(depois, Ordering::SeqCst);
  if antes != depois {
    if let Ok(l) = PAGINAS.lock() {
      // Primeiro a que fecha.
      [antes, depois].iter().filter_map(|&q| l.iter().find(|x| x.quadro == q)).for_each(|x| (x.acertar)());
    }
  }
}

unsafe extern "system" fn gancho(codigo: i32, w: WPARAM, l: LPARAM) -> LRESULT {
  if codigo == HC_ACTION as i32 {
    // SAFETY: com HC_ACTION, `l` aponta para um MSLLHOOKSTRUCT válido durante esta chamada.
    let m = unsafe { &*(l.0 as *const MSLLHOOKSTRUCT) };
    let extra = if m.mouseData >> 16 == 1 { 8 } else { 16 };
    let botao = match w.0 as u32 {
      WM_LBUTTONDOWN => Some((ESQUERDO, true)),
      WM_LBUTTONUP => Some((ESQUERDO, false)),
      WM_RBUTTONDOWN => Some((2, true)),
      WM_RBUTTONUP => Some((2, false)),
      WM_MBUTTONDOWN => Some((4, true)),
      WM_MBUTTONUP => Some((4, false)),
      WM_XBUTTONDOWN => Some((extra, true)),
      WM_XBUTTONUP => Some((extra, false)),
      _ => None, // Movimento e rodinha.
    };
    match botao {
      Some((botao, true)) => {
        // GetAsyncKeyState fala do botão físico; com os botões trocados, o "outro" é o esquerdo.
        let outro = if unsafe { GetSystemMetrics(SM_SWAPBUTTON) } != 0 { VK_LBUTTON } else { VK_RBUTTON };
        aplicar(Gesto::Apertou { botao, pagina: pagina_em(m.pt), ocupado: apertado(outro) || apertado(VK_MBUTTON) });
      }
      Some((botao, false)) => aplicar(Gesto::Soltou { botao }),
      None => {}
    }
  }
  unsafe { CallNextHookEx(None, codigo, w, l) }
}

/// O gancho tem uma thread só dele: a janela ocupada não atrasa o mouse do computador.
fn ligar_gancho() -> Result<(), String> {
  let mut ligado = LIGADO.lock().map_err(|_| "gancho indisponível".to_string())?;
  if *ligado {
    return Ok(());
  }
  let (tx, rx) = mpsc::channel();
  std::thread::spawn(move || unsafe {
    let _ = SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_HIGHEST);
    let r = GetModuleHandleW(None).and_then(|m| SetWindowsHookExW(WH_MOUSE_LL, Some(gancho), Some(m.into()), 0));
    let ok = r.is_ok();
    let _ = tx.send(r.map(|_| ()).map_err(|e| format!("código {:#010x}", e.code().0)));
    let mut m = MSG::default();
    while ok && GetMessageW(&mut m, None, 0, 0).0 > 0 {
      if m.message == WM_TIMER {
        aplicar(Gesto::Relogio { apertado: apertado(VK_LBUTTON) || apertado(VK_RBUTTON) });
      }
    }
  });
  rx.recv().map_err(|_| "o gancho não respondeu".to_string())??;
  *ligado = true;
  Ok(())
}

/// Chamar depois de navegador::proteger, que já deixou a trava fechada.
pub fn permitir_arraste_interno<W: Nativa + Clone + Send + 'static>(wv: &W) -> Result<(), String> {
  let quadro = navegador::quadro(wv)?;
  ligar_gancho()?;
  let w = wv.clone();
  let acertar = Box::new(move || navegador::acertar_arraste(&w, move || ABERTA.load(Ordering::SeqCst) == quadro));
  let mut l = PAGINAS.lock().map_err(|_| "lista de páginas indisponível".to_string())?;
  l.retain(|x| x.quadro != quadro && unsafe { IsWindow(Some(HWND(x.quadro as *mut _))) }.as_bool()); // Painéis já fechados.
  l.push(Pagina { quadro, acertar });
  Ok(())
}

/// SÓ para os controles do autoteste: com a pausa, a trava não abre sozinha.
pub fn pausar_no_autoteste(pausar: bool) {
  PAUSADA.store(pausar, Ordering::SeqCst);
}
