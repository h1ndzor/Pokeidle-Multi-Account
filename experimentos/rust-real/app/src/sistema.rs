//! Windows: avisos, escolha de pasta, memória dos processos, hora e abertura única.
use nucleo_real::medicao::Memoria;
use nucleo_real::prova::e_navegador;
use std::collections::{BTreeMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use windows::core::{BOOL, HSTRING, PWSTR};
use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM, LRESULT, WAIT_ABANDONED, WAIT_OBJECT_0, WPARAM};
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED};
use windows::Win32::System::ProcessStatus::{K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS_EX, PROCESS_MEMORY_COUNTERS_EX2};
use windows::Win32::System::SystemInformation::GetLocalTime;
use windows::Win32::System::Threading::{CreateMutexW, GetCurrentThreadId, OpenProcess, QueryFullProcessImageNameW, WaitForSingleObject, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE};
use windows::Win32::UI::Shell::{FileOpenDialog, IFileOpenDialog, IShellItem, SHCreateItemFromParsingName, FOS_FORCEFILESYSTEM, FOS_PICKFOLDERS, SIGDN_FILESYSPATH};
use windows::Win32::UI::WindowsAndMessaging::{
  CallNextHookEx, EnumWindows, GetWindowThreadProcessId, IsWindowVisible, MessageBoxW, SetWindowsHookExW, HCBT_DESTROYWND, IDOK, MB_DEFBUTTON2, MB_ICONINFORMATION, MB_ICONWARNING, MB_OK, MB_OKCANCEL, MB_SETFOREGROUND, WH_CBT,
};

const TITULO: &str = "PokeIdle Multi - TESTE em Rust";

/// Janela dona do aviso, em forma que pode mudar de thread.
#[derive(Clone, Copy)]
pub struct Dona(pub isize);
impl Dona {
  fn janela(self) -> Option<HWND> {
    (self.0 != 0).then_some(HWND(self.0 as *mut _))
  }
}

pub fn avisar(dona: Dona, texto: &str) {
  unsafe { MessageBoxW(dona.janela(), &HSTRING::from(texto), &HSTRING::from(TITULO), MB_OK | MB_ICONINFORMATION | MB_SETFOREGROUND) };
}

pub fn alertar(dona: Dona, texto: &str) {
  unsafe { MessageBoxW(dona.janela(), &HSTRING::from(texto), &HSTRING::from(TITULO), MB_OK | MB_ICONWARNING | MB_SETFOREGROUND) };
}

pub fn confirmar(dona: Dona, texto: &str) -> bool {
  unsafe { MessageBoxW(dona.janela(), &HSTRING::from(texto), &HSTRING::from(TITULO), MB_OKCANCEL | MB_ICONINFORMATION | MB_SETFOREGROUND) == IDOK }
}

/// Como confirmar(), mas com o Cancelar já marcado: um Enter apressado não aceita.
pub fn confirmar_com_cuidado(dona: Dona, texto: &str) -> bool {
  let tipo = MB_OKCANCEL | MB_ICONWARNING | MB_DEFBUTTON2 | MB_SETFOREGROUND;
  unsafe { MessageBoxW(dona.janela(), &HSTRING::from(texto), &HSTRING::from(TITULO), tipo) == IDOK }
}

/// Janela do Windows para escolher uma pasta. None = a pessoa cancelou.
pub fn escolher_pasta(dona: Dona, titulo: &str, comeco: Option<&Path>) -> Result<Option<PathBuf>, String> {
  unsafe {
    CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok().map_err(|e| e.message())?;
    let r = (|| -> windows::core::Result<Option<PathBuf>> {
      let d: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)?;
      d.SetOptions(d.GetOptions()? | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM)?;
      d.SetTitle(&HSTRING::from(titulo))?;
      if let Some(p) = comeco {
        if let Ok(item) = SHCreateItemFromParsingName::<_, _, IShellItem>(&HSTRING::from(p), None) {
          d.SetFolder(&item)?;
        }
      }
      if d.Show(dona.janela()).is_err() {
        return Ok(None);
      }
      let p = d.GetResult()?.GetDisplayName(SIGDN_FILESYSPATH)?;
      let caminho = PathBuf::from(p.to_string().unwrap_or_default());
      CoTaskMemFree(Some(p.0 as _));
      Ok(Some(caminho))
    })();
    CoUninitialize();
    r.map_err(|e| e.message())
  }
}

/// Um processo: (memória privada em uso, memória privada reservada). None = o Windows não deixou ler.
fn memoria_do_processo(pid: u32) -> Option<(Option<u64>, u64)> {
  unsafe {
    let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
    let mut novo = PROCESS_MEMORY_COUNTERS_EX2::default();
    let tam = size_of::<PROCESS_MEMORY_COUNTERS_EX2>() as u32;
    let mut r = K32GetProcessMemoryInfo(h, (&raw mut novo).cast(), tam)
      .as_bool()
      .then_some((Some(novo.PrivateWorkingSetSize as u64), novo.PrivateUsage as u64));
    if r.is_none() {
      // Windows anterior ao 22H2 não conhece a estrutura nova.
      let mut antigo = PROCESS_MEMORY_COUNTERS_EX::default();
      let tam = size_of::<PROCESS_MEMORY_COUNTERS_EX>() as u32;
      r = K32GetProcessMemoryInfo(h, (&raw mut antigo).cast(), tam).as_bool().then_some((None, antigo.PrivateUsage as u64));
    }
    let _ = CloseHandle(h);
    r
  }
}

/// Soma este programa e os processos informados pelo WebView2.
pub fn memoria(mut pids: HashSet<u32>) -> Memoria {
  pids.insert(std::process::id());
  let mut m = Memoria { privada: Some(0), ..Default::default() };
  for pid in pids {
    match memoria_do_processo(pid) {
      Some((uso, reservada)) => {
        m.processos += 1;
        m.reservada += reservada;
        m.privada = m.privada.zip(uso).map(|(a, b)| a + b);
      }
      None => m.sem_leitura += 1,
    }
  }
  m
}

/// (texto para o relatório, texto para nome de arquivo)
pub fn agora() -> (String, String) {
  let t = unsafe { GetLocalTime() };
  (
    format!("{:02}/{:02}/{} {:02}:{:02}", t.wDay, t.wMonth, t.wYear, t.wHour, t.wMinute),
    format!("{}-{:02}-{:02}-{:02}{:02}{:02}", t.wYear, t.wMonth, t.wDay, t.wHour, t.wMinute, t.wSecond),
  )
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

/// Janelas visíveis agora: (janela, processo dono).
fn janelas_visiveis() -> Result<Vec<(isize, u32)>, String> {
  unsafe extern "system" fn cada(h: HWND, l: LPARAM) -> BOOL {
    // SAFETY: `l` é o endereço da lista abaixo, viva durante o EnumWindows, que só chama nesta thread.
    let lista = unsafe { &mut *(l.0 as *mut Vec<(isize, u32)>) };
    if unsafe { IsWindowVisible(h) }.as_bool() {
      let mut pid = 0u32;
      unsafe { GetWindowThreadProcessId(h, Some(&mut pid)) };
      lista.push((h.0 as isize, pid));
    }
    true.into()
  }
  let mut lista = Vec::new();
  unsafe { EnumWindows(Some(cada), LPARAM(&raw mut lista as isize)) }.map_err(|e| e.message())?;
  Ok(lista)
}

fn programa(pid: u32) -> Option<String> {
  let mut nome = [0u16; 1024];
  let mut n = nome.len() as u32;
  unsafe {
    let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
    let r = QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, PWSTR(nome.as_mut_ptr()), &mut n);
    let _ = CloseHandle(h);
    r.ok()?;
  }
  Path::new(&String::from_utf16_lossy(&nome[..n as usize])).file_name().map(|f| f.to_string_lossy().into_owned())
}

/// Roda `f` olhando a tela o tempo todo (a cada 100 ms), e não só antes e depois. Devolve as janelas de navegador
/// que apareceram, de QUALQUER navegador do computador. None = alguma leitura falhou.
pub fn vigiar_janelas<T>(f: impl FnOnce() -> T) -> (T, Option<Vec<String>>) {
  let parar = AtomicBool::new(false);
  let Ok(antes) = janelas_visiveis() else { return (f(), None) };
  std::thread::scope(|s| {
    let olho = s.spawn(|| -> Option<Vec<String>> {
      let mut novas = BTreeMap::new();
      loop {
        let ultima = parar.load(Ordering::SeqCst);
        for (h, pid) in janelas_visiveis().ok()? {
          if !antes.iter().any(|(a, _)| *a == h) && pid != std::process::id() {
            novas.entry(h).or_insert_with(|| programa(pid));
          }
        }
        if ultima {
          break;
        }
        std::thread::sleep(Duration::from_millis(100));
      }
      // Dono desconhecido: não dá para garantir que não era um navegador.
      let nomes: Vec<String> = novas.into_values().collect::<Option<_>>()?;
      Some(nomes.into_iter().filter(|n| e_navegador(n)).collect())
    });
    let r = f();
    parar.store(true, Ordering::SeqCst);
    (r, olho.join().unwrap_or(None))
  })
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
