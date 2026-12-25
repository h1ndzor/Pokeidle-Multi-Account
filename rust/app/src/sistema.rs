//! Windows: avisos, abertura única, quadros das contas, relógio. Trazido do app de teste já revisado
//! (experimentos/rust-real, 9b39f8c), sem o que esta etapa não usa.
use ponte::nucleo::Mundo;
use std::hash::{BuildHasher, Hasher, RandomState};
use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use windows::core::{w, HSTRING};
use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM, LRESULT, POINT, WAIT_ABANDONED, WAIT_OBJECT_0, WPARAM};
use windows::Win32::System::Threading::{CreateMutexW, GetCurrentThreadId, OpenProcess, WaitForSingleObject, PROCESS_SYNCHRONIZE};
use windows::Win32::System::Time::{GetTimeZoneInformation, TIME_ZONE_INFORMATION};
use windows::Win32::UI::WindowsAndMessaging::{
  CallNextHookEx, FindWindowExW, FindWindowW, GetAncestor, GetWindowTextW, IsWindowVisible, MessageBoxW, PostMessageW, SetWindowsHookExW, WindowFromPoint,
  GA_PARENT, HCBT_DESTROYWND, IDOK, MB_DEFBUTTON2, MB_ICONWARNING, MB_OK, MB_OKCANCEL, MB_SETFOREGROUND, WH_CBT, WM_CLOSE,
};

const TITULO: &str = "PokeIdle Multi em Rust";

/// Janela dona do aviso, em forma que pode mudar de thread.
#[derive(Clone, Copy)]
pub struct Dona(pub isize);
impl Dona {
  fn janela(self) -> Option<HWND> {
    (self.0 != 0).then_some(HWND(self.0 as *mut _))
  }
}

pub fn alertar(dona: Dona, texto: &str) {
  unsafe { MessageBoxW(dona.janela(), &HSTRING::from(texto), &HSTRING::from(TITULO), MB_OK | MB_ICONWARNING | MB_SETFOREGROUND) };
}

/// Com o Cancelar já marcado: um Enter apressado não aceita.
pub fn confirmar_com_cuidado(dona: Dona, texto: &str) -> bool {
  let tipo = MB_OKCANCEL | MB_ICONWARNING | MB_DEFBUTTON2 | MB_SETFOREGROUND;
  unsafe { MessageBoxW(dona.janela(), &HSTRING::from(texto), &HSTRING::from(TITULO), tipo) == IDOK }
}

/// Relógio do computador e sorteio de nomes (arquivo temporário, identificador de objetivo). Não serve para senha.
pub struct MundoReal;
impl Mundo for MundoReal {
  fn agora(&self) -> f64 {
    std::time::UNIX_EPOCH.elapsed().map_or(0.0, |d| d.as_millis() as f64)
  }
  fn mono(&self) -> f64 {
    static INICIO: std::sync::LazyLock<std::time::Instant> = std::sync::LazyLock::new(std::time::Instant::now);
    INICIO.elapsed().as_secs_f64() * 1000.0
  }
  fn fuso(&self) -> i32 {
    let mut t = TIME_ZONE_INFORMATION::default();
    let horario_de_verao = unsafe { GetTimeZoneInformation(&mut t) } == 2;
    -(t.Bias + if horario_de_verao { t.DaylightBias } else { t.StandardBias })
  }
  fn sorteio(&mut self, n: usize) -> String {
    let mut s = String::new();
    while s.len() < n * 2 {
      s += &format!("{:016x}", RandomState::new().build_hasher().finish());
    }
    s.truncate(n * 2);
    s
  }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Abertura {
  /// Ninguém mais está aberto (ou o anterior terminou de fechar): pode abrir.
  Livre,
  /// O que já estava aberto recebeu o pedido e apareceu.
  Mostrada,
  /// O anterior não soltou a trava nem apareceu.
  Presa,
}

/// Um programa por vez. Se já houver outro, pede para ele aparecer (arquivo `marca`, que ele apaga ao atender);
/// se ele estiver fechando, espera a trava soltar. Chamar na thread principal: a trava é da thread, e o Windows
/// a solta quando o programa termina, mesmo que ele caia.
pub fn abrir_ou_mostrar(trava: &str, marca: &Path, prazo: Duration) -> Abertura {
  let Ok(h) = (unsafe { CreateMutexW(None, false, &HSTRING::from(trava)) }) else { return Abertura::Presa };
  let pegou = |ms| {
    let r = unsafe { WaitForSingleObject(h, ms) };
    r == WAIT_OBJECT_0 || r == WAIT_ABANDONED
  };
  if pegou(0) {
    return Abertura::Livre;
  }
  let pediu = std::fs::write(marca, "").is_ok();
  let fim = Instant::now() + prazo;
  while Instant::now() < fim {
    if pegou(250) {
      return Abertura::Livre;
    }
    if pediu && !marca.exists() {
      return Abertura::Mostrada;
    }
  }
  let _ = std::fs::remove_file(marca);
  Abertura::Presa
}

// Quadros das contas. A página pode pedir window.close(), e o wry responde destruindo o quadro (a conta sumiria até
// reabrir o programa). O gancho abaixo faz o Windows recusar essa destruição, sem mexer na página do jogo.
static QUADROS: Mutex<Vec<isize>> = Mutex::new(Vec::new());

unsafe extern "system" fn gancho(codigo: i32, w: WPARAM, l: LPARAM) -> LRESULT {
  if codigo == HCBT_DESTROYWND as i32 && QUADROS.try_lock().is_ok_and(|q| q.contains(&(w.0 as isize))) {
    return LRESULT(1);
  }
  unsafe { CallNextHookEx(None, codigo, w, l) }
}

/// Impede que o quadro seja destruído. Chamar na thread dona dele (a principal).
pub fn proteger_quadro(quadro: HWND) -> windows::core::Result<()> {
  let Ok(mut q) = QUADROS.lock() else { return Ok(()) };
  if q.is_empty() {
    // O gancho vale só para esta thread e fica até o programa terminar.
    unsafe { SetWindowsHookExW(WH_CBT, Some(gancho), None, GetCurrentThreadId())? };
  }
  q.push(quadro.0 as isize);
  Ok(())
}

/// Ao fechar o programa, os quadros precisam poder sair.
pub fn liberar_quadros() {
  if let Ok(mut q) = QUADROS.lock() {
    q.iter_mut().for_each(|h| *h = 0);
  }
}

/// Processo do navegador, aberto antes de fechar as contas para esperar ele gravar tudo e sair.
pub struct Espera(windows::Win32::Foundation::HANDLE);
impl Espera {
  pub fn de(pid: u32) -> Option<Espera> {
    unsafe { OpenProcess(PROCESS_SYNCHRONIZE, false, pid) }.ok().map(Espera)
  }
  pub fn sair(self, ms: u32) {
    unsafe {
      WaitForSingleObject(self.0, ms);
      let _ = CloseHandle(self.0);
    }
  }
}

pub fn abrir_no_explorador(pasta: &Path) {
  let _ = std::process::Command::new("explorer.exe").arg(pasta).spawn();
}

/// Só para a conferência automática: se há uma mensagem do programa VISÍVEL na tela, lê o texto dela e a fecha.
pub fn ler_e_fechar_mensagem() -> Option<String> {
  // "#32770" é a classe das caixas de mensagem do Windows; o texto fica num controle "Static" dentro dela.
  let caixa = unsafe { FindWindowW(w!("#32770"), &HSTRING::from(TITULO)) }.ok()?;
  if !unsafe { IsWindowVisible(caixa) }.as_bool() {
    return None;
  }
  let (mut texto, mut anterior) = (String::new(), None);
  while let Ok(parte) = unsafe { FindWindowExW(Some(caixa), anterior, w!("Static"), None) } {
    let mut letras = [0u16; 4096];
    let n = unsafe { GetWindowTextW(parte, &mut letras) }.max(0) as usize;
    texto += &String::from_utf16_lossy(&letras[..n]);
    anterior = Some(parte);
  }
  let _ = unsafe { PostMessageW(Some(caixa), WM_CLOSE, WPARAM(0), LPARAM(0)) };
  Some(texto)
}

/// Qual destes quadros está por cima neste ponto da tela? É quem receberia o clique.
pub fn quem_esta_por_cima(x: i32, y: i32, quadros: &[isize]) -> Option<usize> {
  let mut h = unsafe { WindowFromPoint(POINT { x, y }) };
  while !h.is_invalid() {
    if let Some(i) = quadros.iter().position(|q| *q == h.0 as isize) {
      return Some(i);
    }
    h = unsafe { GetAncestor(h, GA_PARENT) };
  }
  None
}
