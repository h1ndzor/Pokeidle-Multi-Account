//! Windows: avisos, abertura única, quadros das contas, relógio. Trazido do app de teste já revisado
//! (experimentos/rust-real, 9b39f8c), sem o que esta etapa não usa.
use ponte::nucleo::{Dialogo, Escolha, Mundo};
use ponte::trava::{Promessa, Trava};
use ponte::uso::{Processo, Tempo};
use std::hash::{BuildHasher, Hasher, RandomState};
use std::marker::PhantomData;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use windows::core::{w, HSTRING, PCWSTR};
use windows::Win32::Foundation::{CloseHandle, LocalFree, HLOCAL, ERROR_CANCELLED, ERROR_INVALID_PARAMETER, FILETIME, HWND, LPARAM, LRESULT, POINT, WAIT_ABANDONED, WAIT_OBJECT_0, WPARAM};
use windows::Win32::Networking::WinInet::{InternetGetConnectedState, INTERNET_CONNECTION};
use windows::Win32::Security::Cryptography::{CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB};
use windows::Win32::System::Com::{
  CoCreateInstance, CoGetApartmentType, CoInitializeEx, CoTaskMemFree, CoUninitialize, APTTYPE, APTTYPEQUALIFIER, APTTYPE_MAINSTA, APTTYPE_STA, CLSCTX_INPROC_SERVER,
  COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE,
};
use windows::Win32::System::ProcessStatus::{GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS_EX2};
use windows::Win32::System::SystemInformation::GetTickCount;
use windows::Win32::System::Threading::{
  CreateMutexW, GetCurrentThreadId, GetProcessTimes, OpenProcess, WaitForSingleObject, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE, PROCESS_VM_READ,
};
use windows::Win32::System::Time::{GetTimeZoneInformation, TIME_ZONE_INFORMATION};
use windows::Win32::UI::Input::KeyboardAndMouse::{EnableWindow, GetLastInputInfo, IsWindowEnabled, LASTINPUTINFO};
use windows::Win32::UI::Shell::Common::COMDLG_FILTERSPEC;
use windows::Win32::UI::Shell::{FileSaveDialog, IFileSaveDialog, ShellExecuteW, FOS_FORCEFILESYSTEM, SIGDN_FILESYSPATH};
use windows::Win32::UI::WindowsAndMessaging::{
  CallNextHookEx, FindWindowExW, FindWindowW, GetAncestor, GetWindowTextW, GetWindowThreadProcessId, IsWindowVisible, MessageBoxW, PostMessageW, SetWindowsHookExW, ShowWindow, WindowFromPoint,
  GA_PARENT, HCBT_DESTROYWND, IDOK, MB_DEFBUTTON2, MB_ICONWARNING, MB_OK, MB_OKCANCEL, MB_SETFOREGROUND, SW_HIDE, SW_SHOWNA, SW_SHOWNORMAL, WH_CBT, WM_CLOSE,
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
  escolher(dona, d).map_err(|e| format!("a janela de salvar falhou, código {:#010x}", e.code().0))
}

fn escolher(dona: Dona, d: &Dialogo) -> windows::core::Result<Escolha> {
  let extensao = HSTRING::from(d.extensoes[0]);
  let (nome, padrao) = (HSTRING::from(d.filtro_nome), HSTRING::from(format!("*.{}", d.extensoes[0])));
  let tipos = [COMDLG_FILTERSPEC { pszName: PCWSTR(nome.as_ptr()), pszSpec: PCWSTR(padrao.as_ptr()) }];
  let _com = Com::iniciar()?;
  // SAFETY: a thread é só desta função, e os textos vivem até o fim dela.
  unsafe {
    let janela: IFileSaveDialog = CoCreateInstance(&FileSaveDialog, None, CLSCTX_INPROC_SERVER)?;
    janela.SetTitle(&HSTRING::from(d.titulo))?;
    janela.SetFileName(&HSTRING::from(&d.caminho_padrao))?;
    janela.SetFileTypes(&tipos)?;
    janela.SetDefaultExtension(&extensao)?;
    // Perguntar antes de substituir já vem ligado na janela de salvar.
    janela.SetOptions(janela.GetOptions()? | FOS_FORCEFILESYSTEM)?;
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

/// Fora da tela e sem receber teclado nem mouse.
pub fn escondido(quadro: isize) -> bool {
  let h = HWND(quadro as *mut _);
  // SAFETY: só consulta a janela.
  unsafe { !IsWindowVisible(h).as_bool() && !IsWindowEnabled(h).as_bool() }
}

/// Só para a conferência automática: há uma janela de mensagem ou de salvar visível com este título?
pub fn dialogo_visivel(titulo: &str) -> bool {
  unsafe { FindWindowW(w!("#32770"), &HSTRING::from(titulo)).is_ok_and(|h| IsWindowVisible(h).as_bool()) }
}

/// Só para a conferência automática: se há uma janela do Windows com este título na tela, fecha-a como quem desiste.
pub fn fechar_dialogo(titulo: &str) -> bool {
  let Ok(caixa) = (unsafe { FindWindowW(w!("#32770"), &HSTRING::from(titulo)) }) else { return false };
  unsafe { IsWindowVisible(caixa).as_bool() && PostMessageW(Some(caixa), WM_CLOSE, WPARAM(0), LPARAM(0)).is_ok() }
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
