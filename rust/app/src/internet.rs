//! Envio dos avisos no celular, com a internet do próprio Windows (WinHTTP). Só conexão segura, sem seguir
//! redirecionamento, sem cookies e sem mandar a senha do Windows a ninguém. O endereço leva o token: nenhum erro daqui o cita.
use ponte::celular::{Despacho, Pedido, RespostaLeitura, TIMEOUT_MS};
use std::collections::HashMap;
use std::ffi::c_void;
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;
use tauri::Url;
use windows::core::{w, Error, Result as Com, HSTRING, PCWSTR};
use windows::Win32::Foundation::E_INVALIDARG;
use windows::Win32::Networking::WinHttp::*;

const PRAZO: Duration = Duration::from_millis(TIMEOUT_MS);
/// A leitura das mensagens do bot traz até 100 delas. Acima disto a resposta não serve.
const MAX_RESPOSTA: usize = 4 << 20;
const PARTE: usize = 16 << 10;
const SEM_EXTRAS: u32 = WINHTTP_DISABLE_COOKIES | WINHTTP_DISABLE_REDIRECTS | WINHTTP_DISABLE_AUTHENTICATION;

/// Envios em curso, para poder desistir deles.
#[derive(Default)]
pub struct Internet {
  em_curso: Arc<Mutex<HashMap<u64, Sender<Option<RespostaLeitura>>>>>,
  /// Só na conferência automática: tudo vai para este programa falso, no próprio computador.
  falso: Option<u16>,
}

impl Internet {
  pub fn nova(falso: Option<u16>) -> Internet {
    Internet { falso, ..Internet::default() }
  }

  /// Manda e chama `pronto` uma vez, em outra thread, em no máximo 10 s.
  pub fn enviar(&self, d: Despacho, pronto: impl FnOnce(RespostaLeitura) + Send + 'static) {
    let (avisar, chegou) = mpsc::channel();
    if let Ok(mut e) = self.em_curso.lock() {
      e.insert(d.ficha, avisar.clone());
    }
    let (em_curso, falso, desistencia) = (self.em_curso.clone(), self.falso, Arc::new(Desistencia::default()));
    let parar = desistencia.clone();
    let trabalho = std::thread::spawn(move || {
      let _ = avisar.send(Some(pedir(&d.pedido, falso, &parar)));
    });
    std::thread::spawn(move || {
      // Sem resposta no prazo, ou a pessoa mudou o destino. O que já saiu do computador não volta.
      let r = chegou.recv_timeout(PRAZO).ok().flatten().unwrap_or(RespostaLeitura::Abortado);
      if let Ok(mut e) = em_curso.lock() {
        e.remove(&d.ficha);
      }
      pronto(r);
      // Ninguém abre outra alça até a chamada interrompida voltar: o Windows poderia dar o mesmo número a outro envio.
      let _abrindo = trancar(&ABRINDO);
      if desistencia.desistir() {
        let _ = trabalho.join();
      }
    });
  }

  pub fn cancelar(&self, fichas: &[u64]) {
    if let Ok(e) = self.em_curso.lock() {
      fichas.iter().filter_map(|f| e.get(f)).for_each(|quem| drop(quem.send(None)));
    }
  }
}

static ABRINDO: Mutex<()> = Mutex::new(());

fn trancar<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
  m.lock().unwrap_or_else(|e| e.into_inner())
}

/// Interrompe um envio. A alça do pedido mora aqui: fechá-la de outra thread faz a chamada em curso voltar com erro e
/// derruba a conexão, e o que ainda não saiu não sai mais.
#[derive(Default)]
pub struct Desistencia(Mutex<(bool, Option<Alca>)>);

impl Desistencia {
  /// Devolve se havia um envio em curso.
  fn desistir(&self) -> bool {
    let mut e = trancar(&self.0);
    e.0 = true;
    e.1.take().is_some()
  }

  fn desistiu(&self) -> bool {
    trancar(&self.0).0
  }

  /// None: já desistiram, e a alça foi fechada sem uso.
  fn guardar(&self, pedido: Alca) -> Option<EmUso<'_>> {
    let mut e = trancar(&self.0);
    if e.0 {
      return None;
    }
    let alca = pedido.0;
    e.1 = Some(pedido);
    Some(EmUso { alca, dona: self })
  }
}

/// Quem envia usa a alça por aqui. No fim ela é fechada, se quem desistiu já não a fechou.
struct EmUso<'a> {
  alca: *mut c_void,
  dona: &'a Desistencia,
}
impl Drop for EmUso<'_> {
  fn drop(&mut self) {
    let alca = trancar(&self.dona.0).1.take();
    drop(alca);
  }
}

struct Alca(*mut c_void);
// SAFETY: uma alça do WinHTTP não pertence a uma thread, e fechá-la de outra é o jeito previsto de interromper o pedido.
unsafe impl Send for Alca {}
impl Alca {
  fn nova(h: *mut c_void) -> Com<Alca> {
    if h.is_null() { Err(Error::from_thread()) } else { Ok(Alca(h)) }
  }
}
impl Drop for Alca {
  fn drop(&mut self) {
    let _ = unsafe { WinHttpCloseHandle(self.0) };
  }
}

/// Bloqueia até responder: chamar numa thread só para isto.
pub fn pedir(p: &Pedido, falso: Option<u16>, desistencia: &Desistencia) -> RespostaLeitura {
  tentar(p, falso, desistencia).unwrap_or(if desistencia.desistiu() { RespostaLeitura::Abortado } else { RespostaLeitura::SemConexao })
}

fn tentar(p: &Pedido, falso: Option<u16>, desistencia: &Desistencia) -> Com<RespostaLeitura> {
  let u = Url::parse(&p.url).ok().filter(|u| u.scheme() == "https").ok_or(E_INVALIDARG)?;
  let site = u.host_str().ok_or(E_INVALIDARG)?;
  let (site, porta, seguranca) = match falso {
    Some(porta) => ("127.0.0.1", porta, WINHTTP_OPEN_REQUEST_FLAGS(0)),
    None => (site, u.port_or_known_default().ok_or(E_INVALIDARG)?, WINHTTP_FLAG_SECURE),
  };
  let caminho = HSTRING::from(u.query().map_or(u.path().to_string(), |q| format!("{}?{q}", u.path())));
  let cabecalhos: Vec<u16> = "Content-Type: application/json\r\n".encode_utf16().collect();
  let corpo = p.body.as_deref().unwrap_or_default().as_bytes();
  let prazo = TIMEOUT_MS as i32;
  // SAFETY: as alças da sessão e da conexão vivem até o fim da função. A do pedido é fechada antes delas (a ordem inversa da
  // criação), ou por quem desistiu; daí em diante o WinHTTP recusa o número dela, que `ABRINDO` impede de ser reaproveitado
  // até esta função voltar. Os textos e o corpo vivem até o fim das chamadas, que são síncronas.
  unsafe {
    let abrindo = trancar(&ABRINDO);
    let sessao = Alca::nova(WinHttpOpen(w!("PokeIdle Multi"), WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, PCWSTR::null(), PCWSTR::null(), 0))?;
    WinHttpSetTimeouts(sessao.0, prazo, prazo, prazo, prazo)?;
    let conexao = Alca::nova(WinHttpConnect(sessao.0, &HSTRING::from(site), porta, 0))?;
    let pedido = Alca::nova(WinHttpOpenRequest(conexao.0, &HSTRING::from(p.method), &caminho, PCWSTR::null(), PCWSTR::null(), std::ptr::null(), seguranca))?;
    WinHttpSetOption(Some(pedido.0), WINHTTP_OPTION_DISABLE_FEATURE, Some(&SEM_EXTRAS.to_ne_bytes()))?;
    let Some(pedido) = desistencia.guardar(pedido) else { return Ok(RespostaLeitura::Abortado) };
    drop(abrindo);
    WinHttpSendRequest(pedido.alca, p.json.then_some(cabecalhos.as_slice()), Some(corpo.as_ptr().cast()), corpo.len() as u32, corpo.len() as u32, 0)?;
    WinHttpReceiveResponse(pedido.alca, std::ptr::null_mut())?;
    let (mut status, mut tamanho) = (0u32, std::mem::size_of::<u32>() as u32);
    let consulta = WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER;
    WinHttpQueryHeaders(pedido.alca, consulta, PCWSTR::null(), Some((&raw mut status).cast()), &mut tamanho, std::ptr::null_mut())?;
    // Dos envios só interessa se foi aceito. O texto da resposta só é lido na busca do chat.
    let corpo = if p.json { Vec::new() } else { ler(pedido.alca)? };
    Ok(RespostaLeitura::Http { status: status as u16, corpo })
  }
}

/// SAFETY: `pedido` precisa ser uma alça que já recebeu a resposta.
unsafe fn ler(pedido: *mut c_void) -> Com<Vec<u8>> {
  let mut tudo = Vec::new();
  loop {
    let (mut parte, mut veio) = (vec![0u8; PARTE], 0u32);
    unsafe { WinHttpReadData(pedido, parte.as_mut_ptr().cast(), PARTE as u32, &mut veio)? };
    if veio == 0 {
      return Ok(tudo);
    }
    tudo.extend_from_slice(&parte[..veio as usize]);
    if tudo.len() > MAX_RESPOSTA {
      return Err(E_INVALIDARG.into());
    }
  }
}
