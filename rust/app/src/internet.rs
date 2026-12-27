//! Envio dos avisos no celular, com a internet do próprio Windows (WinHTTP). Só conexão segura, sem seguir
//! redirecionamento, sem cookies e sem mandar a senha do Windows a ninguém. O endereço leva o token: nenhum erro daqui o cita.
//!
//! O WinHTTP roda em modo assíncrono. A ordem das chamadas, a desistência e a espera pelo fechamento são de `ponte::envio`,
//! testado sem Windows: só a thread dona de um envio usa e fecha as alças dele.
use ponte::celular::{Despacho, Pedido, RespostaLeitura, TIMEOUT_MS};
use ponte::envio::{conduzir, sem_resposta, Conexao, Envios, Linha, Sinal};
use std::ffi::c_void;
use std::sync::Arc;
use std::time::Duration;
use tauri::Url;
use windows::core::{w, Error, Result as Com, HSTRING, PCWSTR};
use windows::Win32::Foundation::E_INVALIDARG;
use windows::Win32::Networking::WinHttp::*;

const PRAZO: Duration = Duration::from_millis(TIMEOUT_MS);
/// Acima dos 8 KB que o Windows usa por dentro, como ele recomenda.
const PARTE: usize = 16 << 10;
const SEM_EXTRAS: u32 = WINHTTP_DISABLE_COOKIES | WINHTTP_DISABLE_REDIRECTS | WINHTTP_DISABLE_AUTHENTICATION;
/// Todos os fins de passo (`WINHTTP_CALLBACK_FLAG_ALL_COMPLETIONS`) que usamos, e o fechamento da alça (`…_FLAG_HANDLES`).
const AVISOS: u32 = WINHTTP_CALLBACK_FLAG_SENDREQUEST_COMPLETE
  | WINHTTP_CALLBACK_FLAG_HEADERS_AVAILABLE
  | WINHTTP_CALLBACK_FLAG_READ_COMPLETE
  | WINHTTP_CALLBACK_FLAG_REQUEST_ERROR
  | WINHTTP_CALLBACK_STATUS_HANDLE_CREATED
  | WINHTTP_CALLBACK_STATUS_HANDLE_CLOSING;

#[derive(Default)]
pub struct Internet {
  envios: Envios,
  /// Só na conferência automática: tudo vai para este programa falso, no próprio computador.
  falso: Option<u16>,
}

impl Internet {
  pub fn nova(falso: Option<u16>) -> Internet {
    Internet { falso, ..Internet::default() }
  }

  /// Manda e chama `pronto` uma vez, em outra thread. Os 10 s (`TIMEOUT_MS`) são o prazo em que o app desiste e
  /// responde a desistência à tela; eles NÃO garantem a resposta. O envio pode continuar rodando e a resposta do
  /// serviço pode chegar depois do prazo (e até após a tela ter desistido), por isso nada aqui promete resposta em
  /// 10 s — só a desistência nesse prazo.
  pub fn enviar(&self, d: Despacho, pronto: impl FnOnce(RespostaLeitura) + Send + 'static) {
    let falso = self.falso;
    self.envios.enviar(d.ficha, PRAZO, move |linha| pedir(&d.pedido, falso, linha), pronto);
  }

  /// Volta depois da chamada ao WinHTTP que já estava autorizada, se houver uma. Só a thread de trabalho chama, sem trava
  /// nenhuma presa: nem a janela nem os avisos do Windows esperam por isto.
  pub fn cancelar(&self, fichas: &[u64]) {
    self.envios.cancelar(fichas);
  }

  /// Para o instante em que o app trava: não espera nada.
  pub fn desistir_de_todos(&self) {
    self.envios.desistir_de_todos();
  }

  /// Como `cancelar`, com prazo: durante a espera as contas ainda estão na tela. `false`: uma chamada não voltou.
  pub fn cancelar_ate(&self, fichas: &[u64], prazo: Duration) -> bool {
    self.envios.cancelar_ate(fichas, prazo)
  }

  /// Envios que o Windows ainda não acabou de fechar.
  pub fn trabalhando(&self) -> usize {
    self.envios.trabalhando()
  }
}

/// Uma alça do WinHTTP. Não passa de uma thread a outra: o ponteiro cru não é `Send`, e o compilador cobra.
struct Alca(*mut c_void);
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

/// Um pedido aberto e a memória que o Windows usa enquanto ele existe. `conduzir` só a solta depois do último aviso.
struct Aberto {
  /// None depois de fechado: não sobra número para usar por engano.
  pedido: Option<Alca>,
  contexto: usize,
  cabecalhos: Option<Vec<u16>>,
  corpo: Vec<u8>,
  parte: Vec<u8>,
  // Fechadas depois do pedido, e nesta ordem: a inversa da criação.
  _conexao: Alca,
  _sessao: Alca,
}

impl Aberto {
  fn alca(&self) -> *mut c_void {
    self.pedido.as_ref().map_or(std::ptr::null_mut(), |p| p.0)
  }
}

// SAFETY (todas as chamadas): a alça é válida ou nula, e nula o Windows recusa. Os textos e buffers são desta estrutura e não
// mudam de lugar nem são mexidos durante um passo; `conduzir` só a solta depois de o Windows avisar que fechou o pedido.
impl Conexao for Aberto {
  fn enviar(&mut self) -> bool {
    let (corpo, tamanho) = (&self.corpo, self.corpo.len() as u32);
    let corpo = (tamanho > 0).then_some(corpo.as_ptr().cast());
    unsafe { WinHttpSendRequest(self.alca(), self.cabecalhos.as_deref(), corpo, tamanho, tamanho, self.contexto) }.is_ok()
  }

  fn receber(&mut self) -> bool {
    unsafe { WinHttpReceiveResponse(self.alca(), std::ptr::null_mut()) }.is_ok()
  }

  fn status(&mut self) -> Option<u16> {
    let (mut status, mut tamanho) = (0u32, std::mem::size_of::<u32>() as u32);
    let consulta = WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER;
    unsafe { WinHttpQueryHeaders(self.alca(), consulta, PCWSTR::null(), Some((&raw mut status).cast()), &mut tamanho, std::ptr::null_mut()) }.ok()?;
    u16::try_from(status).ok()
  }

  fn ler(&mut self) -> bool {
    // No modo assíncrono a quantidade só vem no aviso; o último parâmetro tem de ser nulo.
    unsafe { WinHttpReadData(self.alca(), self.parte.as_mut_ptr().cast(), PARTE as u32, std::ptr::null_mut()) }.is_ok()
  }

  fn lido(&self, quantos: usize) -> &[u8] {
    &self.parte[..quantos.min(PARTE)]
  }

  fn fechar(&mut self) {
    drop(self.pedido.take());
  }
}

/// O Windows chama isto de qualquer thread, inclusive de dentro das chamadas acima. Só anota e acorda a thread dona.
unsafe extern "system" fn avisou(_: *mut c_void, contexto: usize, aviso: u32, _: *mut c_void, tamanho: u32) {
  let linha = contexto as *const Linha;
  if linha.is_null() {
    return;
  }
  let sinal = match aviso {
    WINHTTP_CALLBACK_STATUS_SENDREQUEST_COMPLETE => Sinal::Enviado,
    WINHTTP_CALLBACK_STATUS_HEADERS_AVAILABLE => Sinal::Cabecalhos,
    WINHTTP_CALLBACK_STATUS_READ_COMPLETE => Sinal::Lido(tamanho as usize),
    WINHTTP_CALLBACK_STATUS_REQUEST_ERROR => Sinal::Falhou,
    // SAFETY: é o último aviso desta alça, e vem uma vez: devolve a cópia que `abrir` entregou ao Windows. A linha continua
    // viva até o fim daqui, mesmo que a thread dona acorde e termine antes.
    WINHTTP_CALLBACK_STATUS_HANDLE_CLOSING => return unsafe { Arc::from_raw(linha) }.avisar(Sinal::Fechado),
    _ => return,
  };
  // SAFETY: a cópia do Windows só é devolvida no último aviso, então ela ainda existe.
  unsafe { &*linha }.avisar(sinal);
}

/// Bloqueia até responder ou alguém desistir pela `linha`: chamar numa thread só para isto. Cada envio usa uma linha nova.
pub fn pedir(p: &Pedido, falso: Option<u16>, linha: &Arc<Linha>) -> RespostaLeitura {
  // Dos envios só interessa se foi aceito. O texto da resposta só é lido na busca do chat.
  match abrir(p, falso, linha) {
    Ok(aberto) => conduzir(aberto, linha, !p.json),
    Err(_) => sem_resposta(linha),
  }
}

/// Prepara tudo sem usar a rede.
fn abrir(p: &Pedido, falso: Option<u16>, linha: &Arc<Linha>) -> Com<Aberto> {
  let u = Url::parse(&p.url).ok().filter(|u| u.scheme() == "https").ok_or(E_INVALIDARG)?;
  let site = u.host_str().ok_or(E_INVALIDARG)?;
  let (site, porta, seguranca) = match falso {
    Some(porta) => ("127.0.0.1", porta, WINHTTP_OPEN_REQUEST_FLAGS(0)),
    None => (site, u.port_or_known_default().ok_or(E_INVALIDARG)?, WINHTTP_FLAG_SECURE),
  };
  let caminho = HSTRING::from(u.query().map_or(u.path().to_string(), |q| format!("{}?{q}", u.path())));
  let prazo = TIMEOUT_MS as i32;
  // SAFETY: os textos vivem até o fim das chamadas, que aqui terminam ao voltar mesmo no modo assíncrono. Se algo falhar, as
  // alças fecham na ordem inversa da criação, sem nenhum passo começado.
  unsafe {
    let sessao = Alca::nova(WinHttpOpen(w!("PokeIdle Multi"), WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, PCWSTR::null(), PCWSTR::null(), WINHTTP_FLAG_ASYNC))?;
    WinHttpSetTimeouts(sessao.0, prazo, prazo, prazo, prazo)?;
    let conexao = Alca::nova(WinHttpConnect(sessao.0, &HSTRING::from(site), porta, 0))?;
    let pedido = Alca::nova(WinHttpOpenRequest(conexao.0, &HSTRING::from(p.method), &caminho, PCWSTR::null(), PCWSTR::null(), std::ptr::null(), seguranca))?;
    WinHttpSetOption(Some(pedido.0), WINHTTP_OPTION_DISABLE_FEATURE, Some(&SEM_EXTRAS.to_ne_bytes()))?;
    // Uma cópia da linha fica com o Windows até o último aviso. O contexto vem antes da função: sem ele não há último aviso.
    let contexto = Arc::into_raw(linha.clone()) as usize;
    let ligou = WinHttpSetOption(Some(pedido.0), WINHTTP_OPTION_CONTEXT_VALUE, Some(&contexto.to_ne_bytes())).and_then(|_| {
      let anterior = WinHttpSetStatusCallback(pedido.0, Some(avisou), AVISOS, 0);
      // WINHTTP_INVALID_STATUS_CALLBACK é -1.
      if anterior.is_some_and(|f| f as usize == usize::MAX) { Err(Error::from_thread()) } else { Ok(()) }
    });
    if let Err(e) = ligou {
      drop(Arc::from_raw(contexto as *const Linha)); // O Windows não ficou com a função: ninguém mais usa a cópia.
      return Err(e);
    }
    Ok(Aberto {
      pedido: Some(pedido),
      contexto,
      cabecalhos: p.json.then(|| "Content-Type: application/json\r\n".encode_utf16().collect()),
      corpo: p.body.as_deref().unwrap_or_default().as_bytes().to_vec(),
      parte: vec![0; PARTE],
      _conexao: conexao,
      _sessao: sessao,
    })
  }
}
