//! Notificações do Windows. O que dizer e quando é do crate `ponte`; aqui só se mostra. Uma thread própria atende
//! uma de cada vez: o serviço de notificações do Windows pode demorar, e a fila do app não espera por ele.
use ponte::avisador::Notificacao;
use std::sync::mpsc::{self, Sender};
use std::time::{Duration, Instant, UNIX_EPOCH};
use windows::core::{w, Interface, Result as Com, HSTRING};
use windows::Data::Xml::Dom::XmlDocument;
use windows::Foundation::{DateTime, IReference, PropertyValue, TypedEventHandler};
use windows::Win32::System::Registry::{RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ};
use windows::UI::Notifications::{NotificationSetting, ToastActivatedEventArgs, ToastNotification, ToastNotificationManager, ToastNotifier};

/// Como no app atual: depois disto ela sai também da central de notificações.
const DURA: Duration = Duration::from_secs(600);
/// De 1601, onde começa o relógio do Windows, até 1970, em passos de 100 ns.
const ATE_1970: i64 = 116_444_736_000_000_000;

/// O que uma notificação conta de volta.
pub enum Retorno {
  Mostrada { espera: Option<u64>, resultado: Result<(), String> },
  Clicada(Option<usize>),
  /// A pessoa clicou num botão da notificação; o texto é o argumento que o programa pôs no XML.
  Acao(String),
}

/// Liga a thread das notificações. `id` é o nome do programa para o Windows; `ouvir` é chamado de qualquer thread.
pub fn ligar(id: &'static str, ouvir: impl Fn(Retorno) + Clone + Send + 'static) -> Sender<Notificacao> {
  let (pedidos, fila) = mpsc::channel::<Notificacao>();
  std::thread::spawn(move || {
    let mut central = DoWindows { id, programa: None, vivas: Vec::new(), ouvir };
    for n in fila {
      let resultado = central.mostrar(&n);
      (central.ouvir)(Retorno::Mostrada { espera: n.espera, resultado });
    }
  });
  pedidos
}

struct DoWindows<F> {
  id: &'static str,
  programa: Option<ToastNotifier>,
  /// Guardadas até vencer: sem a referência, o clique se perde.
  vivas: Vec<(Instant, ToastNotification)>,
  ouvir: F,
}

impl<F: Fn(Retorno) + Clone + Send + 'static> DoWindows<F> {
  fn mostrar(&mut self, n: &Notificacao) -> Result<(), String> {
    self.vivas.retain(|(desde, _)| desde.elapsed() < DURA);
    let t = mostrar(self.id, &mut self.programa, n, self.ouvir.clone())?;
    self.vivas.push((Instant::now(), t));
    Ok(())
  }
}

fn codigo(e: windows::core::Error) -> String {
  format!("código {:#010x}", e.code().0)
}

fn mostrar(id: &str, programa: &mut Option<ToastNotifier>, n: &Notificacao, ouvir: impl Fn(Retorno) + Clone + Send + 'static) -> Result<ToastNotification, String> {
  if programa.is_none() {
    *programa = Some(registrar(id).map_err(codigo)?);
  }
  let programa = programa.as_ref().ok_or("sem o serviço de notificações")?;
  // Antes da primeira notificação o Windows pode não saber responder: aí vale tentar.
  match programa.Setting() {
    Ok(NotificationSetting::Enabled) | Err(_) => {}
    Ok(_) => return Err("as notificações estão desligadas nas Configurações do Windows".into()),
  }
  let t = montar(n, ouvir).map_err(codigo)?;
  programa.Show(&t).map(|_| t).map_err(codigo)
}

/// O Windows só mostra notificação de um programa que ele conhece pelo nome. Sem instalador, o nome fica numa chave do
/// próprio usuário, a mesma que as bibliotecas da Microsoft criam.
fn registrar(id: &str) -> Com<ToastNotifier> {
  let nome: Vec<u16> = "PokeIdle Multi\0".encode_utf16().collect();
  let chave = HSTRING::from(format!("Software\\Classes\\AppUserModelId\\{id}"));
  // SAFETY: `nome` vive durante a chamada, e o tamanho é o dele em bytes.
  unsafe { RegSetKeyValueW(HKEY_CURRENT_USER, &chave, w!("DisplayName"), REG_SZ.0, Some(nome.as_ptr().cast()), (nome.len() * 2) as u32) }.ok()?;
  ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(id))
}

fn montar(n: &Notificacao, ouvir: impl Fn(Retorno) + Clone + Send + 'static) -> Com<ToastNotification> {
  let xml = XmlDocument::new()?;
  xml.LoadXml(&HSTRING::from(n.xml()))?;
  let t = ToastNotification::CreateToastNotification(&xml)?;
  let vence = UNIX_EPOCH.elapsed().unwrap_or_default() + DURA;
  let vence = DateTime { UniversalTime: ATE_1970 + (vence.as_nanos() / 100) as i64 };
  t.SetExpirationTime(&PropertyValue::CreateDateTime(vence)?.cast::<IReference<DateTime>>()?)?;
  let (conta, clicou) = (n.conta, ouvir.clone());
  t.Activated(&TypedEventHandler::new(move |_, args: windows::core::Ref<windows::core::IInspectable>| {
    let argumento = args
      .as_ref()
      .and_then(|a| a.cast::<ToastActivatedEventArgs>().ok())
      .and_then(|a| a.Arguments().ok())
      .map(|s| s.to_string())
      .unwrap_or_default();
    if argumento.is_empty() || argumento == "default" {
      clicou(Retorno::Clicada(conta));
    } else {
      clicou(Retorno::Acao(argumento));
    }
    Ok(())
  }))?;
  t.Failed(&TypedEventHandler::new(move |_, falha: windows::core::Ref<windows::UI::Notifications::ToastFailedEventArgs>| {
    let motivo = falha.as_ref().and_then(|f| f.ErrorCode().ok()).map_or("motivo desconhecido".into(), |c| format!("código {:#010x}", c.0));
    ouvir(Retorno::Mostrada { espera: None, resultado: Err(motivo) });
    Ok(())
  }))?;
  Ok(t)
}

/// Os textos das notificações deste programa que estão na central do Windows.
fn da_central(id: &str) -> Com<Vec<String>> {
  let lista = ToastNotificationManager::History()?.GetHistoryWithId(&HSTRING::from(id))?;
  (0..lista.Size()?).map(|i| Ok(lista.GetAt(i)?.Content()?.InnerText()?.to_string())).collect()
}

/// Só para a conferência automática.
pub fn na_central(id: &str) -> Result<Vec<String>, String> {
  da_central(id).map_err(codigo)
}
