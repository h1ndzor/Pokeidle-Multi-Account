//! Windows: avisos, abertura única, quadros das contas, relógio. Trazido do app de teste já revisado
//! (experimentos/rust-real, 9b39f8c), sem o que esta etapa não usa.
use ponte::area::{self, Area};
use ponte::live::Quadro;
use ponte::nucleo::{Dialogo, Escolha, Mundo};
use ponte::trava::{Promessa, Trava};
use ponte::uso::{Processo, Tempo};
use std::hash::{BuildHasher, Hasher, RandomState};
use std::marker::PhantomData;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use windows::core::{w, HSTRING, PCWSTR};
use windows::Win32::Foundation::{
  CloseHandle, GlobalFree, LocalFree, ERROR_CANCELLED, ERROR_FILE_NOT_FOUND, ERROR_INVALID_PARAMETER, FILETIME, HANDLE, HGLOBAL, HLOCAL, HWND, LPARAM, LRESULT, POINT, WAIT_ABANDONED, WAIT_OBJECT_0, WPARAM,
};
use windows::Win32::Networking::WinInet::{InternetGetConnectedState, INTERNET_CONNECTION};
use windows::Win32::Security::Cryptography::{CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB};
use windows::Win32::Storage::FileSystem::{GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION};
use windows::Win32::System::Com::{
  CoCreateInstance, CoGetApartmentType, CoInitializeEx, CoTaskMemFree, CoUninitialize, APTTYPE, APTTYPEQUALIFIER, APTTYPE_MAINSTA, APTTYPE_STA, CLSCTX_INPROC_SERVER,
  COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE,
};
use windows::Win32::System::DataExchange::{CloseClipboard, EmptyClipboard, GetClipboardData, IsClipboardFormatAvailable, OpenClipboard, SetClipboardData};
use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalSize, GlobalUnlock, GMEM_MOVEABLE};
use windows::Win32::System::ProcessStatus::{GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS_EX2};
use windows::Win32::System::Power::{SetThreadExecutionState, ES_CONTINUOUS, ES_SYSTEM_REQUIRED};
use windows::Win32::System::Registry::{RegCloseKey, RegCreateKeyExW, RegDeleteValueW, RegSetValueExW, HKEY, KEY_SET_VALUE, REG_OPTION_NON_VOLATILE, REG_SZ};
use windows::Win32::System::SystemInformation::GetTickCount;
use windows::Win32::System::Threading::{
  CreateMutexW, GetCurrentThreadId, GetProcessTimes, OpenProcess, WaitForSingleObject, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE, PROCESS_VM_READ,
};
use windows::Win32::System::Time::{GetTimeZoneInformation, TIME_ZONE_INFORMATION};
use windows::Win32::UI::Input::KeyboardAndMouse::{EnableWindow, GetLastInputInfo, IsWindowEnabled, LASTINPUTINFO};
use windows::Win32::UI::Shell::Common::COMDLG_FILTERSPEC;
use windows::Win32::UI::Shell::{
  FileOpenDialog, FileSaveDialog, IFileDialog, IFileOpenDialog, ShellExecuteW, FOLDERID_Downloads, FOS_FILEMUSTEXIST, FOS_FORCEFILESYSTEM,
  FOS_PICKFOLDERS, KNOWN_FOLDER_FLAG, SHGetKnownFolderPath, SIGDN_FILESYSPATH,
};
use windows::Win32::UI::WindowsAndMessaging::{
  CallNextHookEx, DestroyWindow, FindWindowExW, GetAncestor, GetPropW, GetWindowTextW, GetWindowLongW, GetWindowThreadProcessId, IsWindowVisible, MessageBoxW, PostMessageW, SetPropW, SetWindowsHookExW, ShowWindow, WindowFromPoint,
  GA_PARENT, GWL_STYLE, HCBT_DESTROYWND, IDOK, MB_DEFBUTTON2, MB_ICONWARNING, MB_OK, MB_OKCANCEL, MB_SETFOREGROUND, SW_HIDE, SW_SHOWNA, SW_SHOWNORMAL, WH_CBT, WM_CLOSE, WM_COMMAND, WS_VISIBLE,
};

pub const TITULO: &str = "PokeIdle Multi em Rust";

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

/// Um bloco de memória do Windows com texto UTF-16 terminado em zero. Solto, a memória é devolvida.
struct Bloco(HGLOBAL);
impl Bloco {
  fn novo(utf16: &[u16]) -> Result<Bloco, String> {
    // SAFETY: o bloco tem o tamanho exato do que é copiado para ele, e só este código o conhece.
    unsafe {
      let bloco = Bloco(GlobalAlloc(GMEM_MOVEABLE, std::mem::size_of_val(utf16)).map_err(|e| e.to_string())?);
      let destino = GlobalLock(bloco.0);
      if destino.is_null() {
        return Err("o Windows não entregou a memória".into());
      }
      std::ptr::copy_nonoverlapping(utf16.as_ptr(), destino.cast(), utf16.len());
      let _ = GlobalUnlock(bloco.0);
      Ok(bloco)
    }
  }
}
impl Drop for Bloco {
  fn drop(&mut self) {
    // SAFETY: entregar() esquece o bloco que passou a ser do Windows; os outros são deste programa.
    let _ = unsafe { GlobalFree(Some(self.0)) };
  }
}

/// A área de transferência, aberta em nome de `dona`. Sem dona, o Windows recusa o texto depois de já ter apagado o anterior.
struct AreaDoWindows(Dona);
impl Area for AreaDoWindows {
  type Bloco = Bloco;
  fn preparar(&mut self, texto: &str) -> Result<Bloco, String> {
    Bloco::novo(&texto.encode_utf16().chain([0]).collect::<Vec<_>>())
  }
  /// Outro programa pode estar com ela aberta por um instante: tenta por meio segundo.
  fn abrir(&mut self) -> Result<(), String> {
    let dona = self.0.janela().ok_or("sem janela dona")?;
    let mut r = Ok(());
    for _ in 0..10 {
      // SAFETY: o Windows confere a janela e recusa uma que não existe.
      r = unsafe { OpenClipboard(Some(dona)) }.map_err(|e| e.to_string());
      if r.is_ok() {
        break;
      }
      std::thread::sleep(Duration::from_millis(50));
    }
    r
  }
  fn esvaziar(&mut self) -> Result<(), String> {
    // SAFETY: a área está aberta por esta thread.
    unsafe { EmptyClipboard() }.map_err(|e| e.to_string())
  }
  fn entregar(&mut self, bloco: Bloco) -> Result<(), String> {
    // SAFETY: a área está aberta por esta thread, com dona, e o bloco está completo e destravado.
    unsafe { SetClipboardData(TEXTO_UNICODE, Some(HANDLE(bloco.0 .0))) }.map_err(|e| e.to_string())?;
    std::mem::forget(bloco); // Agora é do Windows.
    Ok(())
  }
  fn fechar(&mut self) {
    // SAFETY: só desfaz o abrir() desta thread.
    let _ = unsafe { CloseClipboard() };
  }
}

const TEXTO_UNICODE: u32 = 13; // CF_UNICODETEXT

/// O texto da área já aberta por esta thread, com o zero do fim; `None` se não há texto.
fn texto_atual() -> Result<Option<Vec<u16>>, String> {
  // SAFETY: com a área aberta, o bloco continua válido até fechar; a leitura não passa do tamanho dele.
  unsafe {
    if IsClipboardFormatAvailable(TEXTO_UNICODE).is_err() {
      return Ok(None);
    }
    let bloco = HGLOBAL(GetClipboardData(TEXTO_UNICODE).map_err(|e| e.to_string())?.0);
    let origem = GlobalLock(bloco);
    if origem.is_null() {
      return Err("o Windows não mostrou o texto que já estava lá".into());
    }
    let todos = std::slice::from_raw_parts(origem.cast::<u16>(), GlobalSize(bloco) / 2);
    let texto = todos.iter().copied().take_while(|c| *c != 0).chain([0]).collect();
    let _ = GlobalUnlock(bloco);
    Ok(Some(texto))
  }
}

/// Copia texto para a área de transferência (`clipboard.writeText`). `Ok` só depois de o Windows aceitar.
/// `vale`: ver [`area::copiar`].
pub fn copiar_para_area(dona: Dona, texto: &str, vale: impl Fn() -> bool) -> Result<(), String> {
  // Duas threads com a mesma janela dona abririam a área ao mesmo tempo.
  static UMA_POR_VEZ: Mutex<()> = Mutex::new(());
  let _vez = UMA_POR_VEZ.lock().unwrap_or_else(|e| e.into_inner());
  area::copiar(&mut AreaDoWindows(dona), texto, vale)
}

/// Para a conferência: o texto que está na área de transferência.
pub fn texto_da_area(dona: Dona) -> Result<String, String> {
  let mut a = AreaDoWindows(dona);
  a.abrir()?;
  let r = texto_atual();
  a.fechar();
  Ok(r?.map(|t| String::from_utf16_lossy(&t).trim_end_matches('\0').into()).unwrap_or_default())
}

/// Para a conferência: roda `f` com a área presa por outra thread, como se fosse outro programa.
pub fn com_area_ocupada<T>(f: impl FnOnce() -> T) -> Result<T, String> {
  let (prendeu, preso) = std::sync::mpsc::channel();
  let (soltar, pode_soltar) = std::sync::mpsc::channel::<()>();
  let quem = std::thread::spawn(move || {
    // SAFETY: abre e fecha na mesma thread, sem tocar no conteúdo.
    let r = unsafe { OpenClipboard(None) }.map_err(|e| e.to_string());
    let abriu = r.is_ok();
    let _ = prendeu.send(r);
    let _ = pode_soltar.recv();
    if abriu {
      let _ = unsafe { CloseClipboard() };
    }
  });
  let r = preso.recv().map_err(|e| e.to_string()).and_then(|r| r).map(|_| f());
  drop(soltar);
  let _ = quem.join();
  r
}

/// RAM total do Windows, em bytes; None quando o Windows não informa.
pub fn ram_total() -> Option<f64> {
  use windows::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
  let mut m = MEMORYSTATUSEX {
    dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32,
    dwMemoryLoad: 0,
    ullTotalPhys: 0,
    ullAvailPhys: 0,
    ullTotalPageFile: 0,
    ullAvailPageFile: 0,
    ullTotalVirtual: 0,
    ullAvailVirtual: 0,
    ullAvailExtendedVirtual: 0,
  };
  unsafe { GlobalMemoryStatusEx(&mut m).ok()? };
  Some(m.ullTotalPhys as f64)
}

/// RAM livre que o Windows vê agora, em bytes. O vigia das lives usa para o aviso de 85%.
pub fn ram_livre() -> Option<f64> {
  use windows::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
  let mut m = MEMORYSTATUSEX {
    dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32,
    dwMemoryLoad: 0,
    ullTotalPhys: 0,
    ullAvailPhys: 0,
    ullTotalPageFile: 0,
    ullAvailPageFile: 0,
    ullTotalVirtual: 0,
    ullAvailVirtual: 0,
    ullAvailExtendedVirtual: 0,
  };
  unsafe { GlobalMemoryStatusEx(&mut m).ok()? };
  Some(m.ullAvailPhys as f64)
}

/// Com o Cancelar já marcado: um Enter apressado não aceita.
pub fn confirmar_com_cuidado(dona: Dona, texto: &str) -> bool {
  let tipo = MB_OKCANCEL | MB_ICONWARNING | MB_DEFBUTTON2 | MB_SETFOREGROUND;
  unsafe { MessageBoxW(dona.janela(), &HSTRING::from(texto), &HSTRING::from(TITULO), tipo) == IDOK }
}

/// O valor em `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`; o mesmo nome do AppUserModelId.
const VALOR_INICIO: windows::core::PCWSTR = w!("PokeIdleMultiRust");

/// Impede a suspensão do Windows enquanto ligado; a tela ainda pode apagar (`prevent-app-suspension`).
/// Vale nesta thread: a thread de trabalho vive enquanto o app estiver aberto. Devolve erro quando o Windows
/// recusa (retorno zero): o estado da opção não pode dizer que está ligado se não ficou.
pub fn manter_acordado(ligado: bool) -> Result<(), String> {
  let estado = if ligado { ES_CONTINUOUS | ES_SYSTEM_REQUIRED } else { ES_CONTINUOUS };
  // SAFETY: não há ponteiro nenhum; a função só muda o estado de energia desta thread.
  let anterior = unsafe { SetThreadExecutionState(estado) };
  if anterior.0 == 0 { Err("o Windows recusou mudar o estado de energia".into()) } else { Ok(()) }
}

/// Registra ou tira o programa do início do Windows (`HKCU\...\Run`), como o `setLoginItemSettings` do app atual.
/// Só age no aplicativo instalado; na conferência automática e no desenvolvimento, `MundoReal.inicio_windows` é falso.
pub fn definir_inicio_com_windows(ligado: bool) -> Result<(), String> {
  let mut chave = HKEY::default();
  // SAFETY: os textos são fixos e terminados em zero; `chave` é devolvida pelo Windows e fechada abaixo.
  let r = unsafe {
    RegCreateKeyExW(
      windows::Win32::System::Registry::HKEY_CURRENT_USER,
      w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run"),
      None,
      windows::core::PCWSTR::null(),
      REG_OPTION_NON_VOLATILE,
      KEY_SET_VALUE,
      None,
      &mut chave,
      None,
    )
  };
  if r.0 != 0 {
    return Err(format!("Não foi possível abrir a chave de início do Windows (código {}).", r.0));
  }
  let resultado = if ligado {
    match std::env::current_exe().ok().and_then(|p| p.to_str().map(str::to_string)) {
      Some(exe) => {
        let mut dados: Vec<u16> = ponte::autostart::comando_de_inicio(&exe).encode_utf16().collect();
        dados.push(0);
        // SAFETY: `dados` é um vetor de u16 terminado em zero, e o ponteiro só é lido durante a chamada.
        let bytes = unsafe { std::slice::from_raw_parts(dados.as_ptr().cast::<u8>(), dados.len() * 2) };
        // SAFETY: `chave` foi aberta acima com KEY_SET_VALUE e `VALOR_INICIO` termina em zero.
        unsafe { RegSetValueExW(chave, VALOR_INICIO, None, REG_SZ, Some(bytes)) }
      }
      None => {
        // SAFETY: `chave` foi aberta acima; fecha mesmo sem gravar.
        unsafe {
          let _ = RegCloseKey(chave);
        }
        return Err("Não foi possível descobrir o caminho deste programa.".into());
      }
    }
  } else {
    // SAFETY: `chave` foi aberta acima com KEY_SET_VALUE e `VALOR_INICIO` termina em zero.
    unsafe { RegDeleteValueW(chave, VALOR_INICIO) }
  };
  // SAFETY: a chave foi aberta nesta função e não é usada depois.
  unsafe {
    let _ = RegCloseKey(chave);
  }
  if resultado.0 == 0 || (!ligado && resultado == ERROR_FILE_NOT_FOUND) {
    Ok(())
  } else {
    Err(format!("Não foi possível salvar o início com o Windows (código {}).", resultado.0))
  }
}

/// Relógio do computador e sorteio de nomes (arquivo temporário, identificador de objetivo). Não serve para senha.
/// Quantos nomes (hardlinks) o arquivo tem. None: o Windows não disse.
pub fn nomes_do_arquivo(arquivo: &Path) -> Option<u64> {
  let f = std::fs::File::open(arquivo).ok()?;
  let mut info = BY_HANDLE_FILE_INFORMATION::default();
  // SAFETY: o arquivo fica aberto durante a chamada, e `info` é desta função.
  unsafe { GetFileInformationByHandle(HANDLE(std::os::windows::io::AsRawHandle::as_raw_handle(&f)), &mut info).ok()? };
  Some(info.nNumberOfLinks.into())
}

pub struct MundoReal {
  /// Só no app instalado (fora de desenvolvimento e da conferência automática).
  pub inicio_windows: bool,
  /// Falso no uso real: ver [`Mundo::extensoes_desde_o_inicio`].
  pub extensoes: bool,
  /// As alavancas de memória do app (`ponte::memoria`): ligadas, a menos que `POKEIDLE_RAM=padrao`.
  pub ram: bool,
  /// As das lives escondidas (160p, sem imagens, sem chat). No uso real, iguais a `ram`; ver `autoteste::Auto::alavancas`.
  pub ram_lives: bool,
}
impl Mundo for MundoReal {
  fn extensoes_desde_o_inicio(&self) -> bool {
    self.extensoes
  }
  fn contar_nomes(&self) -> ponte::extensoes::ContarNomes {
    nomes_do_arquivo
  }
  fn economia_de_ram(&self) -> bool {
    self.ram_lives
  }
  fn agora(&self) -> f64 {
    std::time::UNIX_EPOCH.elapsed().map_or(0.0, |d| d.as_millis() as f64)
  }
  /// No Windows, `Instant` é o QueryPerformanceCounter, que conta também o tempo com o computador dormindo ou hibernando.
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
  /// Só olha o que o Windows já sabe: não faz nenhum acesso à internet.
  fn online(&self) -> bool {
    unsafe { InternetGetConnectedState(&mut INTERNET_CONNECTION::default(), None) }.is_ok()
  }
  /// Vale para o computador inteiro, e não só para a janela do app.
  fn ocioso(&self) -> Option<f64> {
    let mut ultimo = LASTINPUTINFO { cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
    // SAFETY: o ponteiro é de uma variável desta função, com o tamanho dela. Os dois relógios são o mesmo e dão a volta juntos.
    unsafe { GetLastInputInfo(&mut ultimo).as_bool().then(|| f64::from(GetTickCount().wrapping_sub(ultimo.dwTime)) / 1000.0) }
  }
  fn cifrar(&self, claro: &str) -> Option<Vec<u8>> {
    // SAFETY: ver passar_pelo_cofre().
    passar_pelo_cofre(claro.as_bytes(), |de, para| unsafe { CryptProtectData(de, PCWSTR::null(), None, None, None, CRYPTPROTECT_UI_FORBIDDEN, para) })
  }
  fn decifrar(&self, cifrado: &[u8]) -> Option<String> {
    // SAFETY: ver passar_pelo_cofre().
    let claro = passar_pelo_cofre(cifrado, |de, para| unsafe { CryptUnprotectData(de, None, None, None, None, CRYPTPROTECT_UI_FORBIDDEN, para) })?;
    String::from_utf8(claro).ok()
  }
  fn inicio_windows_suportado(&self) -> bool {
    self.inicio_windows
  }
  fn definir_inicio_com_windows(&self, ligado: bool) -> Result<(), String> {
    if self.inicio_windows { definir_inicio_com_windows(ligado) } else { Err("início com o Windows indisponível".into()) }
  }
  fn pasta_downloads(&self) -> Option<String> {
    pasta_downloads()
  }
}

/// A proteção de dados do Windows (DPAPI): só este usuário, neste computador, abre de volta. O motivo de uma falha não sai.
fn passar_pelo_cofre(dados: &[u8], f: impl FnOnce(&CRYPT_INTEGER_BLOB, &mut CRYPT_INTEGER_BLOB) -> windows::core::Result<()>) -> Option<Vec<u8>> {
  let de = CRYPT_INTEGER_BLOB { cbData: dados.len().try_into().ok()?, pbData: dados.as_ptr().cast_mut() };
  let mut para = CRYPT_INTEGER_BLOB::default();
  f(&de, &mut para).ok()?;
  if para.pbData.is_null() {
    return None;
  }
  // SAFETY: a entrada só é lida. A saída foi reservada pelo Windows com este tamanho; é copiada, apagada e devolvida aqui.
  unsafe {
    let saida = std::slice::from_raw_parts_mut(para.pbData, para.cbData as usize);
    let copia = saida.to_vec();
    saida.fill(0);
    LocalFree(Some(HLOCAL(para.pbData.cast())));
    Some(copia)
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

/// Só para a conferência automática: desfaz o de cima para um quadro.
pub fn soltar_quadro(quadro: isize) {
  if let Ok(mut q) = QUADROS.lock() {
    q.retain(|h| *h != quadro);
  }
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
  /// Espera o processo acabar. false: passou do prazo.
  pub fn sair(self, ms: u32) -> bool {
    // SAFETY: o identificador é desta estrutura e só é fechado ao soltá-la.
    unsafe { WaitForSingleObject(self.0, ms) == WAIT_OBJECT_0 }
  }
}
impl Drop for Espera {
  fn drop(&mut self) {
    // SAFETY: como em sair().
    let _ = unsafe { CloseHandle(self.0) };
  }
}
// SAFETY: um identificador de processo vale em qualquer thread.
unsafe impl Send for Espera {}

/// CPU e memória de um processo. `None`: ele já saiu. Sem permissão ou sem o contador, a medida que faltou fica sem dado.
pub fn medir(pid: u32) -> Option<Processo> {
  let abrir = |direitos| unsafe { OpenProcess(direitos, false, pid) };
  let h = match abrir(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_VM_READ).or_else(|_| abrir(PROCESS_QUERY_LIMITED_INFORMATION)) {
    Ok(h) => h,
    Err(e) if e.code() == ERROR_INVALID_PARAMETER.to_hresult() => return None,
    Err(_) => return Some(Processo { pid, tempo: None, memoria: None }),
  };
  let (mut criado, mut saiu, mut nucleo, mut usuario) = (FILETIME::default(), FILETIME::default(), FILETIME::default(), FILETIME::default());
  let mut m = PROCESS_MEMORY_COUNTERS_EX2::default();
  let tamanho = std::mem::size_of::<PROCESS_MEMORY_COUNTERS_EX2>() as u32;
  // SAFETY: os ponteiros são de variáveis desta função, e `tamanho` é o da estrutura passada.
  let (tempos, memoria) = unsafe {
    let r = (GetProcessTimes(h, &mut criado, &mut saiu, &mut nucleo, &mut usuario), GetProcessMemoryInfo(h, (&raw mut m).cast(), tamanho));
    let _ = CloseHandle(h);
    r
  };
  let cem_ns = |t: FILETIME| (u64::from(t.dwHighDateTime) << 32) | u64::from(t.dwLowDateTime);
  // Um Windows antigo não conhece a memória privada na RAM e deixa o campo em zero: isso é "sem dado".
  let memoria = memoria.ok().map(|_| m.PrivateWorkingSetSize as u64).filter(|b| *b > 0);
  let tempo = tempos.ok().map(|_| Tempo { criado: cem_ns(criado), cpu_ms: (cem_ns(nucleo) + cem_ns(usuario)) as f64 / 10_000.0 });
  Some(Processo { pid, tempo, memoria })
}

/// O COM (base das janelas do Windows) ligado nesta thread. Encerra nela mesma quando sai de cena: no fim, na desistência e
/// em qualquer erro. Declarar antes dos objetos do COM, para eles serem soltos primeiro.
pub struct Com(PhantomData<*const ()>); // Com ponteiro dentro, o compilador não deixa mudar de thread.
impl Com {
  pub fn iniciar() -> windows::core::Result<Com> {
    // SAFETY: Drop faz o par. "Já estava ligado" (S_FALSE) também é sucesso e também precisa dele; uma falha, não.
    unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE) }.ok()?;
    Ok(Com(PhantomData))
  }
}
impl Drop for Com {
  fn drop(&mut self) {
    // SAFETY: só existe uma guarda por início que deu certo, sempre na thread dele.
    unsafe { CoUninitialize() }
  }
}

/// Só para a conferência automática: alguém deixou o COM ligado nesta thread?
pub fn com_ligado() -> bool {
  let (mut tipo, mut detalhe) = (APTTYPE::default(), APTTYPEQUALIFIER::default());
  // SAFETY: os ponteiros são de variáveis desta função. Uma thread sem COM próprio responde erro ou o tipo compartilhado (MTA).
  unsafe { CoGetApartmentType(&mut tipo, &mut detalhe) }.is_ok() && [APTTYPE_STA, APTTYPE_MAINSTA].contains(&tipo)
}

/// Janela de salvar do Windows. Bloqueia até a pessoa responder: chamar numa thread só para isto.
pub fn escolher_arquivo(dona: Dona, d: &Dialogo) -> Result<Escolha, String> {
  escolher(dona, d.titulo, Some(d)).map_err(|e| format!("a janela de salvar falhou, código {:#010x}", e.code().0))
}

/// Janela de escolher uma pasta. None: a pessoa desistiu. Bloqueia como a de salvar.
pub fn escolher_pasta(dona: Dona, titulo: &str) -> Result<Option<String>, String> {
  escolher(dona, titulo, None).map(|e| e.caminho).map_err(|e| format!("A janela de escolher a pasta falhou (código {:#010x}).", e.code().0))
}

/// Janela de abrir do Windows (um arquivo). Bloqueia até a pessoa responder: chamar numa thread só para isto.
pub fn abrir_arquivo(dona: Dona, d: &Dialogo) -> Result<Escolha, String> {
  abrir_dialogo(dona, d).map_err(|e| format!("a janela de abrir falhou, código {:#010x}", e.code().0))
}

/// Pasta de Downloads do usuário, para o nome sugerido do backup. None: o Windows não disse.
pub fn pasta_downloads() -> Option<String> {
  // SAFETY: o ponteiro devolvido é liberado aqui mesmo depois de copiado o texto; o identificador é uma constante.
  let caminho = unsafe { SHGetKnownFolderPath(&FOLDERID_Downloads, KNOWN_FOLDER_FLAG(0), None) }.ok()?;
  let texto = unsafe { caminho.to_string() }.ok();
  unsafe { CoTaskMemFree(Some(caminho.as_ptr().cast())) };
  texto.filter(|t| !t.is_empty())
}

/// Com `salvar`, onde gravar um arquivo; sem, qual pasta usar.
fn escolher(dona: Dona, titulo: &str, salvar: Option<&Dialogo>) -> windows::core::Result<Escolha> {
  let (filtro, extensao, sugerido) = salvar.map_or(("", "", ""), |d| (d.filtro_nome, d.extensoes[0], d.caminho_padrao.as_str()));
  let (nome, padrao, extensao) = (HSTRING::from(filtro), HSTRING::from(format!("*.{extensao}")), HSTRING::from(extensao));
  let tipos = [COMDLG_FILTERSPEC { pszName: PCWSTR(nome.as_ptr()), pszSpec: PCWSTR(padrao.as_ptr()) }];
  let _com = Com::iniciar()?;
  // SAFETY: a thread é só desta função, e os textos vivem até o fim dela.
  unsafe {
    let janela: IFileDialog = CoCreateInstance(if salvar.is_some() { &FileSaveDialog } else { &FileOpenDialog }, None, CLSCTX_INPROC_SERVER)?;
    janela.SetTitle(&HSTRING::from(titulo))?;
    let mut opcoes = janela.GetOptions()? | FOS_FORCEFILESYSTEM;
    if salvar.is_some() {
      // Perguntar antes de substituir já vem ligado na janela de salvar.
      janela.SetFileName(&HSTRING::from(sugerido))?;
      janela.SetFileTypes(&tipos)?;
      janela.SetDefaultExtension(&extensao)?;
    } else {
      opcoes |= FOS_PICKFOLDERS;
    }
    janela.SetOptions(opcoes)?;
    match janela.Show(dona.janela()) {
      Err(e) if e.code() == ERROR_CANCELLED.to_hresult() => return Ok(Escolha { cancelado: true, caminho: None }),
      r => r?,
    }
    let caminho = janela.GetResult()?.GetDisplayName(SIGDN_FILESYSPATH)?;
    let texto = caminho.to_string();
    CoTaskMemFree(Some(caminho.as_ptr().cast()));
    Ok(Escolha { cancelado: false, caminho: Some(texto?) })
  }
}

fn abrir_dialogo(dona: Dona, d: &Dialogo) -> windows::core::Result<Escolha> {
  let extensao = HSTRING::from(d.extensoes[0]);
  let (nome, padrao) = (HSTRING::from(d.filtro_nome), HSTRING::from(format!("*.{}", d.extensoes[0])));
  let tipos = [COMDLG_FILTERSPEC { pszName: PCWSTR(nome.as_ptr()), pszSpec: PCWSTR(padrao.as_ptr()) }];
  let _com = Com::iniciar()?;
  // SAFETY: a thread é só desta função, e os textos vivem até o fim dela.
  unsafe {
    let janela: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)?;
    janela.SetTitle(&HSTRING::from(d.titulo))?;
    if !d.caminho_padrao.is_empty() {
      janela.SetFileName(&HSTRING::from(&d.caminho_padrao))?;
    }
    janela.SetFileTypes(&tipos)?;
    janela.SetDefaultExtension(&extensao)?;
    janela.SetOptions(janela.GetOptions()? | FOS_FORCEFILESYSTEM | FOS_FILEMUSTEXIST)?;
    match janela.Show(dona.janela()) {
      Err(e) if e.code() == ERROR_CANCELLED.to_hresult() => return Ok(Escolha { cancelado: true, caminho: None }),
      r => r?,
    }
    let itens = janela.GetResults()?;
    let item = itens.GetItemAt(0)?;
    let caminho = item.GetDisplayName(SIGDN_FILESYSPATH)?;
    let texto = caminho.to_string();
    CoTaskMemFree(Some(caminho.as_ptr().cast()));
    Ok(Escolha { cancelado: false, caminho: Some(texto?) })
  }
}

/// Abre no navegador padrão. Só recebe endereço já conferido por `ponte::navegacao::para_o_navegador`, e nunca passa por
/// um terminal. Pode demorar: chamar numa thread só para isto.
pub fn abrir_no_navegador(endereco: &str) -> Result<(), String> {
  let _com = Com::iniciar().map_err(|e| format!("Não foi possível iniciar o navegador (código {:#010x}).", e.code().0))?;
  // SAFETY: a thread é só desta função, e o texto vive até o fim da chamada.
  let r = unsafe { ShellExecuteW(None, w!("open"), &HSTRING::from(endereco), None, None, SW_SHOWNORMAL) };
  // Até 32 é código de erro.
  if r.0 as usize > 32 { Ok(()) } else { Err(format!("Não foi possível iniciar o navegador (código {}).", r.0 as usize)) }
}

pub fn abrir_no_explorador(pasta: &Path) {
  let _ = std::process::Command::new("explorer.exe").arg(pasta).spawn();
}

/// Uma mensagem ou janela de salvar visível com este título, aberta por ESTE processo (ou pelo que for dito). Outro programa,
/// inclusive outra cópia deste, pode ter uma igual, e ela não é nossa.
fn caixa_de(processo: u32, titulo: &str) -> Option<HWND> {
  let (titulo, mut anterior) = (HSTRING::from(titulo), None);
  // "#32770" é a classe das caixas de mensagem e das janelas de salvar. SAFETY: só consulta; a que sumiu no meio encerra a busca.
  while let Ok(caixa) = unsafe { FindWindowExW(None, anterior, w!("#32770"), &titulo) } {
    let mut dono = 0;
    unsafe { GetWindowThreadProcessId(caixa, Some(&mut dono)) };
    if dono == processo && unsafe { IsWindowVisible(caixa) }.as_bool() {
      return Some(caixa);
    }
    anterior = Some(caixa);
  }
  None
}

/// Só para a conferência automática: se há uma mensagem do programa VISÍVEL na tela, lê o texto dela e a fecha.
pub fn ler_e_fechar_mensagem() -> Option<String> {
  let caixa = caixa_de(std::process::id(), TITULO)?;
  // O texto fica num controle "Static" dentro da caixa.
  let (mut texto, mut anterior) = (String::new(), None);
  while let Ok(parte) = unsafe { FindWindowExW(Some(caixa), anterior, w!("Static"), None) } {
    let mut letras = [0u16; 4096];
    let n = unsafe { GetWindowTextW(parte, &mut letras) }.max(0) as usize;
    texto += &String::from_utf16_lossy(&letras[..n]);
    anterior = Some(parte);
  }
  // A pergunta de sair das lives é a única que a conferência aceita; as outras ela fecha como quem desiste.
  let (aviso, botao) = if texto.starts_with("Sair da Twitch e da Kick") { (WM_COMMAND, IDOK.0 as usize) } else { (WM_CLOSE, 0) };
  let _ = unsafe { PostMessageW(Some(caixa), aviso, WPARAM(botao), LPARAM(0)) };
  Some(texto)
}

/// Abre uma janela do Windows nesta thread, se o app não travou desde a promessa. None: travou, e nada foi aberto.
pub fn cumprir<T>(p: &Promessa, abrir: impl FnOnce() -> T) -> Option<T> {
  // SAFETY: só pergunta o número desta thread.
  p.cumprir(unsafe { GetCurrentThreadId() }).then(abrir)
}

/// Fecha, como quem desiste, as mensagens e janelas de salvar abertas antes de travar. Com uma delas aberta a janela do app
/// não recebe cliques, e a pessoa não conseguiria digitar a senha. Volta logo; outra thread insiste até a última sumir,
/// inclusive com as que já foram pedidas ao Windows e ainda não apareceram. As abertas depois de destravar não são tocadas.
pub fn fechar_dialogos(trava: Arc<Trava>) {
  std::thread::spawn(move || {
    let inicio = Instant::now();
    loop {
      let threads = trava.caixas_antigas();
      if threads.is_empty() {
        return;
      }
      let mut anterior = None;
      // "#32770" é a classe das caixas de mensagem e das janelas de salvar.
      while let Ok(caixa) = unsafe { FindWindowExW(None, anterior, w!("#32770"), None) } {
        let mut processo = 0;
        // SAFETY: só consulta a janela e põe um aviso na fila dela; se ela sumiu no meio, as chamadas falham.
        let thread = unsafe { GetWindowThreadProcessId(caixa, Some(&mut processo)) };
        if processo == std::process::id() && threads.contains(&thread) && unsafe { IsWindowVisible(caixa) }.as_bool() {
          let _ = unsafe { PostMessageW(Some(caixa), WM_CLOSE, WPARAM(0), LPARAM(0)) };
        }
        anterior = Some(caixa);
      }
      std::thread::sleep(Duration::from_millis(if inicio.elapsed() < Duration::from_secs(5) { 20 } else { 500 }));
    }
  });
}

/// Esconde estes quadros e desliga o teclado e o mouse neles, ou desfaz isso, e confere cada um. Chamar na thread da janela.
/// O WebView2 não fica sabendo (`IsVisible` dele não muda): a página continua rodando como se estivesse na tela.
pub fn esconder(quadros: &[isize], esconder: bool) -> Result<(), String> {
  let mut falhas = 0;
  for q in quadros {
    let h = HWND(*q as *mut _);
    // SAFETY: só muda e consulta a janela. Se ela não existe mais, as chamadas falham, e ela conta como escondida.
    unsafe {
      let _ = ShowWindow(h, if esconder { SW_HIDE } else { SW_SHOWNA });
      let _ = EnableWindow(h, !esconder);
    }
    let certo = if esconder { escondido(*q) } else { unsafe { IsWindowEnabled(h) }.as_bool() };
    falhas += usize::from(!certo);
  }
  if falhas == 0 { Ok(()) } else { Err(format!("{falhas} de {} não obedeceram", quadros.len())) }
}

/// Marca posta nas janelas das lives. Ela some com a janela: um número que o Windows deu depois a outra janela não a tem.
const MARCA_DE_LIVE: PCWSTR = w!("PokeIdleMultiRust.Live");

pub fn marcar_live(q: Quadro) -> Result<(), String> {
  // SAFETY: só guarda um número na janela, que é deste programa; não é um ponteiro para nada.
  let r = unsafe { SetPropW(HWND(q.janela as *mut _), MARCA_DE_LIVE, Some(HANDLE(q.ficha as usize as *mut _))) };
  r.map_err(|e| format!("código {:#010x}", e.code().0)).and_then(|_| if live_existe(q) { Ok(()) } else { Err("a marca não ficou".into()) })
}

/// A janela desta live ainda existe, e é ela mesma?
pub fn live_existe(q: Quadro) -> bool {
  // SAFETY: só consulta; uma janela que não existe responde nulo.
  q.ficha != 0 && unsafe { GetPropW(HWND(q.janela as *mut _), MARCA_DE_LIVE) }.0 as usize as u64 == q.ficha
}

/// Só para a conferência automática: a janela desta live está à vista?
pub fn live_visivel(q: Quadro) -> bool {
  live_existe(q) && unsafe { IsWindowVisible(HWND(q.janela as *mut _)) }.as_bool()
}

/// Destrói direto no Windows. Chamar na thread da janela.
pub fn destruir_live(q: Quadro) {
  if live_existe(q) {
    // SAFETY: a janela é deste programa e desta thread.
    let _ = unsafe { DestroyWindow(HWND(q.janela as *mut _)) };
  }
}

/// Fora da tela e sem receber teclado nem mouse. A visibilidade é o ESTILO PRÓPRIO do quadro (WS_VISIBLE), não
/// IsWindowVisible: com a janela pai escondida (na bandeja), IsWindowVisible do filho responde "não" mesmo que ele
/// não tenha obedecido ao SW_HIDE, e aí a conferência não distinguiria a falha do sucesso (revisão de 26/12).
pub fn escondido(quadro: isize) -> bool {
  let h = HWND(quadro as *mut _);
  // SAFETY: só consulta o estilo e a janela.
  unsafe { (GetWindowLongW(h, GWL_STYLE) & WS_VISIBLE.0 as i32) == 0 && !IsWindowEnabled(h).as_bool() }
}

/// Só para a conferência automática: há uma janela de mensagem ou de salvar deste programa visível com este título?
pub fn dialogo_visivel(titulo: &str) -> bool {
  caixa_de(std::process::id(), titulo).is_some()
}

/// Só para a conferência automática: outro programa está mostrando uma mensagem com o título das deste?
pub fn mensagem_de_outro(processo: u32) -> bool {
  caixa_de(processo, TITULO).is_some()
}

/// Só para a conferência automática: se há uma janela do Windows deste programa com este título, fecha-a como quem desiste.
pub fn fechar_dialogo(titulo: &str) -> bool {
  // SAFETY: só põe um aviso na fila da janela; se ela sumiu no meio, a chamada falha.
  caixa_de(std::process::id(), titulo).is_some_and(|caixa| unsafe { PostMessageW(Some(caixa), WM_CLOSE, WPARAM(0), LPARAM(0)) }.is_ok())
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
