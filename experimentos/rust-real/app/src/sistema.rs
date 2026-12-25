//! Windows: avisos, escolha de pasta, memória dos processos, hora e abertura única.
use nucleo_real::medicao::Memoria;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use windows::core::{w, HSTRING};
use windows::Win32::Foundation::{CloseHandle, GetLastError, ERROR_ALREADY_EXISTS, HWND};
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED};
use windows::Win32::System::ProcessStatus::{K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS_EX, PROCESS_MEMORY_COUNTERS_EX2};
use windows::Win32::System::SystemInformation::GetLocalTime;
use windows::Win32::System::Threading::{CreateMutexW, OpenProcess, WaitForSingleObject, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE};
use windows::Win32::UI::Shell::{FileOpenDialog, IFileOpenDialog, IShellItem, SHCreateItemFromParsingName, FOS_FORCEFILESYSTEM, FOS_PICKFOLDERS, SIGDN_FILESYSPATH};
use windows::Win32::UI::WindowsAndMessaging::{MessageBoxW, IDOK, MB_ICONINFORMATION, MB_ICONWARNING, MB_OK, MB_OKCANCEL, MB_SETFOREGROUND};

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

/// true se este é o único aberto. O Windows solta a marca quando o programa termina.
pub fn sou_o_unico() -> bool {
  unsafe {
    match CreateMutexW(None, false, w!("Local\\PokeIdleMultiTesteRust")) {
      Ok(_marca) => GetLastError() != ERROR_ALREADY_EXISTS, // HANDLE não fecha sozinho: fica até o fim do processo.
      Err(_) => false,
    }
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
