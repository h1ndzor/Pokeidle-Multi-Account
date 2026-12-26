//! Só para a conferência automática: se o programa cair (violação de acesso, por exemplo), grava onde foi. Sem isto a CI só
//! mostra o código de saída. Não evita a queda nem muda o código de saída, e não liga no uso normal.
use std::fmt::Write as _;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::OnceLock;
use windows::core::PCWSTR;
use windows::Win32::Foundation::HMODULE;
use windows::Win32::System::Diagnostics::Debug::{AddVectoredExceptionHandler, EXCEPTION_POINTERS};
use windows::Win32::System::LibraryLoader::{GetModuleFileNameW, GetModuleHandleExW, GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS, GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT};

static ARQUIVO: OnceLock<PathBuf> = OnceLock::new();
/// Uma exceção pode ser tratada por quem a causou, e aí não é queda: guarda algumas, na ordem. Vale a última.
static VEZES: AtomicU32 = AtomicU32::new(0);
const MAXIMO: u32 = 4;
const CONTINUAR_PROCURANDO: i32 = 0;

pub fn anotar_em(arquivo: PathBuf) {
  let _ = std::fs::remove_file(&arquivo);
  if ARQUIVO.set(arquivo).is_ok() {
    unsafe { AddVectoredExceptionHandler(1, Some(ao_cair)) };
  }
}

/// Nome do arquivo (sem a pasta) e deslocamento dentro dele.
fn lugar(endereco: usize) -> String {
  let (mut modulo, mut nome) = (HMODULE::default(), [0u16; 512]);
  let opcoes = GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT;
  // SAFETY: com FROM_ADDRESS o "nome" é um endereço qualquer; se não for de um módulo, a função devolve erro.
  if unsafe { GetModuleHandleExW(opcoes, PCWSTR(endereco as *const u16), &mut modulo) }.is_err() {
    return format!("fora de qualquer módulo ({endereco:#x})");
  }
  let n = unsafe { GetModuleFileNameW(Some(modulo), &mut nome) } as usize;
  let nome = String::from_utf16_lossy(&nome[..n.min(nome.len())]);
  format!("{}+{:#x}", nome.rsplit('\\').next().unwrap_or_default(), endereco - modulo.0 as usize)
}

unsafe extern "system" fn ao_cair(info: *mut EXCEPTION_POINTERS) -> i32 {
  // SAFETY: o Windows entrega ponteiros válidos durante a chamada.
  let r = unsafe { &*(*info).ExceptionRecord };
  let codigo = r.ExceptionCode.0 as u32;
  // Só erros graves do sistema (0xC…): um panic do Rust e um erro de C++ usam 0xE… e têm quem os trate.
  if codigo >> 28 != 0xC || VEZES.fetch_add(1, Ordering::SeqCst) >= MAXIMO {
    return CONTINUAR_PROCURANDO;
  }
  let Some(arquivo) = ARQUIVO.get() else { return CONTINUAR_PROCURANDO };
  let mut texto = std::fs::read_to_string(arquivo).unwrap_or_default();
  let _ = writeln!(texto, "exceção {codigo:#010x} em {}, acesso {:x?}", lugar(r.ExceptionAddress as usize), &r.ExceptionInformation[..(r.NumberParameters as usize).min(2)]);
  let _ = std::fs::write(arquivo, &texto); // Antes da pilha: ler os nomes pode falhar.
  let _ = writeln!(texto, "thread {:?}\n{}", std::thread::current().name(), std::backtrace::Backtrace::force_capture());
  let _ = std::fs::write(arquivo, &texto);
  CONTINUAR_PROCURANDO
}
