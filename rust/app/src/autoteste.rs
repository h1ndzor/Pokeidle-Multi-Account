//! Conferência automática da CI: `pokeidle-multi-rust.exe --autoteste <saida> gravar` e depois `… reler`. Depois delas,
//! `… memoria-antes` e `… memoria-depois` só medem a memória com as mesmas páginas sintéticas, sem e com as alavancas
//! (`ponte::memoria`); não reprovam nada, só contam os números à CI (`ci/conferir.ps1`).
//! NUNCA abre o jogo nem um site de login. As contas usam o endereço e as travas de verdade, mas toda resposta é uma
//! página sintética (navegador::responder_com_pagina_sintetica) e o navegador fica sem resolver nenhum nome de site.
use crate::app::{fechar, Contexto, Ensaio, Relatorio, Vista, MARCA};
use crate::guardado::{self, Rastro};
use crate::{internet, navegador, notificacoes, sistema::{self, Dona}};
use ponte::catalogo::{NAO_DISPONIVEL, PROIBIDO};
use ponte::celular::{Despacho, Pedido, RespostaLeitura};
use ponte::envio::Linha;
use ponte::extensoes::ID_DA_HUNT;
use ponte::live::{Licenca, Quadro};
use ponte::nucleo::{Dialogo, CONTAS};
use ponte::telas::Tela;
use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{Manager, Webview};

/// Segunda barreira: mesmo que a página sintética falhe, nenhum site de verdade abre.
pub const SEM_INTERNET: &str = "--host-resolver-rules=\"MAP * ~NOTFOUND\"";
/// O nome do programa nas notificações da conferência, para não se misturar com o de uso real.
pub const ID: &str = "PokeIdleMultiRustAutoteste";
/// Um endereço que não existe. Nem ele é procurado: na conferência, tudo vai para o serviço falso.
const LINK_FALSO: &str = "https://ntfy.invalid/SEGREDO-do-teste";
const NOMES: [&str; CONTAS] = ["Sintética 1", "Sintética 2", "Sintética 3", "Sintética 4"];
/// As fases da medição de memória: sem as alavancas e com elas. Cada uma começa com uma pasta de dados nova.
pub const MEMORIA_ANTES: &str = "memoria-antes";
pub const MEMORIA_DEPOIS: &str = "memoria-depois";

pub struct Auto {
  pub saida: PathBuf,
  /// Segunda abertura: confere o que a primeira gravou.
  reler: bool,
  /// Fase da medição de memória: Some(com as alavancas?).
  memoria: Option<bool>,
  /// Recebe os avisos no celular no lugar dos serviços de verdade.
  pub servico: ServicoFalso,
  respostas: Mutex<Vec<Arc<AtomicU64>>>,
  vigia: Vigia,
}

pub fn pedido() -> Option<Auto> {
  let a: Vec<_> = std::env::args_os().skip(1).collect();
  match a.as_slice() {
    [modo, saida, fase] if modo == "--autoteste" && ["gravar", "reler", MEMORIA_ANTES, MEMORIA_DEPOIS].iter().any(|f| fase == f) => {
      let servico = ServicoFalso::ligar().expect("serviço falso");
      let memoria = [MEMORIA_ANTES, MEMORIA_DEPOIS].iter().position(|f| fase == f).map(|i| i == 1);
      Some(Auto { saida: saida.into(), reler: fase == "reler", memoria, servico, respostas: Mutex::default(), vigia: Vigia::ligar().expect("vigia das lives") })
    }
    _ => None,
  }
}

/// Um servidor só deste computador, que guarda o que recebe (primeira linha, cabeçalhos e corpo) e aceita tudo.
pub struct ServicoFalso {
  pub porta: u16,
  recebidos: Arc<Mutex<Vec<[String; 3]>>>,
  /// Receber e não responder: a conexão fica presa até o app a derrubar.
  segurar: Arc<AtomicBool>,
  /// Conexões presas, e quando caiu cada uma.
  presas: Arc<Mutex<(usize, Vec<Instant>)>>,
}

impl ServicoFalso {
  fn ligar() -> std::io::Result<ServicoFalso> {
    let ouvido = TcpListener::bind("127.0.0.1:0")?;
    let (porta, recebidos) = (ouvido.local_addr()?.port(), Arc::new(Mutex::new(Vec::new())));
    let caixa = recebidos.clone();
    let (segurar, presas) = (Arc::new(AtomicBool::new(false)), Arc::<Mutex<(usize, Vec<Instant>)>>::default());
    let (prende, lista) = (segurar.clone(), presas.clone());
    std::thread::spawn(move || {
      for c in ouvido.incoming().flatten() {
        if !prende.load(Ordering::SeqCst) {
          let _ = atender(c, &caixa);
          continue;
        }
        let _ = (&c).read(&mut [0; 1]); // O pedido começou a chegar.
        lista.lock().unwrap_or_else(|e| e.into_inner()).0 += 1;
        let _ = std::io::copy(&mut &c, &mut std::io::sink()); // Volta quando o outro lado fecha, com aviso ou de repente.
        lista.lock().unwrap_or_else(|e| e.into_inner()).1.push(Instant::now());
      }
    });
    Ok(ServicoFalso { porta, recebidos, segurar, presas })
  }

  fn recebeu(&self, inicio: &str, no_corpo: &str) -> Option<[String; 3]> {
    self.recebidos.lock().ok()?.iter().find(|[linha, _, corpo]| linha.starts_with(inicio) && corpo.contains(no_corpo)).cloned()
  }
}

fn atender(c: TcpStream, caixa: &Mutex<Vec<[String; 3]>>) -> std::io::Result<()> {
  c.set_read_timeout(Some(Duration::from_secs(10)))?;
  let mut entrada = BufReader::new(&c);
  let (mut linha, mut cabecalhos) = (String::new(), String::new());
  entrada.read_line(&mut linha)?;
  while entrada.read_line(&mut cabecalhos)? > 2 {}
  let tamanho = cabecalhos.to_lowercase().lines().find_map(|l| l.strip_prefix("content-length:")?.trim().parse().ok()).unwrap_or(0);
  let mut corpo = vec![0; tamanho];
  entrada.read_exact(&mut corpo)?;
  let busca = linha.contains("/getUpdates");
  let sai = linha.contains("/redireciona");
  if let Ok(mut l) = caixa.lock() {
    l.push([linha.trim().into(), cabecalhos, String::from_utf8_lossy(&corpo).into()]);
  }
  let resposta = if busca { r#"{"ok":true,"result":[{"message":{"chat":{"id":777888,"first_name":"Sintético"}}}]}"# } else { "{}" };
  let inicio = if sai { "302 Found\r\nLocation: /depois" } else { "200 OK" };
  (&c).write_all(format!("HTTP/1.1 {inicio}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{resposta}", resposta.len()).as_bytes())
}

/// Tenta mandar para um servidor deste computador que não fala TLS, sem o desvio da conferência. Devolve a resposta e os
/// primeiros bytes que chegaram nele: só pode ser o começo de uma conexão segura, nunca o pedido.
fn envio_sem_tls() -> Result<(RespostaLeitura, Vec<u8>), String> {
  let ouvido = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
  let porta = ouvido.local_addr().map_err(|e| e.to_string())?.port();
  let vistos = std::thread::spawn(move || {
    let mut inicio = vec![0; 512];
    let n = ouvido.accept().and_then(|(mut c, _)| c.read(&mut inicio)).unwrap_or(0);
    inicio.truncate(n);
    inicio
  });
  let pedido = Pedido { url: format!("https://127.0.0.1:{porta}/SEGREDO"), method: "POST", json: true, body: Some("SEGREDO".into()) };
  let r = internet::pedir(&pedido, None, &Arc::default());
  Ok((r, vistos.join().map_err(|_| "servidor falso")?))
}

/// Um servidor que aceita a ligação e para: `falar` faz a parte dele antes disso. Ao desistir, a conexão precisa cair na
/// hora. Sem o corte ela só cairia no prazo do Windows, de 10 s, e um servidor lento ainda receberia o texto. Devolve o que
/// chegou ao servidor.
fn envio_cortado(sem_tls: bool, pedido: Pedido, falar: fn(&mut TcpStream) -> std::io::Result<()>) -> Result<Vec<u8>, String> {
  let ouvido = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
  let porta = ouvido.local_addr().map_err(|e| e.to_string())?.port();
  let (fim, fechou) = mpsc::channel();
  std::thread::spawn(move || {
    let mut vistos = Vec::new();
    // O Windows às vezes abre uma conexão, fecha sem mandar nada e usa outra (medido na CI, 1 em 40): vale a que traz o pedido.
    let com_pedido = ouvido.incoming().take(5).flatten().find(|c| matches!(c.peek(&mut [0; 1]), Ok(1)));
    // Volta quando o outro lado fecha, com aviso ou de repente.
    let _ = com_pedido.map(|mut c| falar(&mut c).and_then(|_| c.read_to_end(&mut vistos)));
    let _ = fim.send(vistos);
  });
  let rede = internet::Internet::nova(sem_tls.then_some(porta));
  let (tx, rx) = mpsc::channel();
  let pedido = Pedido { url: pedido.url.replace("PORTA", &porta.to_string()), ..pedido };
  rede.enviar(Despacho { ficha: 1, pedido }, move |r| drop(tx.send(r)));
  let esperava = fechou.recv_timeout(Duration::from_secs(3)).is_err(); // Controle: sozinha, a conexão continua aberta.
  rede.cancelar(&[1]);
  let resposta = rx.recv_timeout(Duration::from_secs(2));
  let vistos = fechou.recv_timeout(Duration::from_secs(4));
  let soltou = esperar(|| rede.trabalhando() == 0); // O Windows avisou que fechou, e a memória do envio foi solta.
  let r = format!("esperava={esperava} {resposta:?} soltou={soltou} fechou={:?}", vistos.as_ref().map(|v| v.len()));
  exigir(esperava && resposta == Ok(RespostaLeitura::Abortado) && soltou, r.clone())?;
  vistos.map_err(|_| r)
}

/// Durante a conexão: o servidor não fala TLS, e o texto ainda não saiu.
fn cortar_na_conexao() -> Result<String, String> {
  let pedido = Pedido { url: "https://127.0.0.1:PORTA/SEGREDO".into(), method: "POST", json: true, body: Some("SEGREDO".into()) };
  let vistos = envio_cortado(false, pedido, |_| Ok(()))?;
  exigir(vistos.first() == Some(&0x16) && !String::from_utf8_lossy(&vistos).contains("SEGREDO"), format!("{} bytes", vistos.len()))
}

/// O pedido já saiu: à espera da resposta, e no meio da leitura dela.
fn cortar_na_resposta() -> Result<String, String> {
  let busca = || Pedido { url: "https://ntfy.invalid/parado".into(), method: "GET", json: false, body: None };
  let espera = envio_cortado(true, busca(), |_| Ok(()))?;
  let leitura = envio_cortado(true, busca(), |c| c.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 100000\r\n\r\ncomeco"))?;
  let saiu = |v: &[u8]| v.starts_with(b"GET /parado ");
  exigir(saiu(&espera) && saiu(&leitura), format!("{} e {} bytes", espera.len(), leitura.len()))
}

/// Desistir antes de começar não abre conexão. Depois, muitos envios de uma vez, com a desistência caindo em momentos
/// diferentes e envios novos no meio: cada um responde uma vez, e quem não foi abandonado chega.
fn cortar_muitos() -> Result<String, String> {
  let servico = ServicoFalso::ligar().map_err(|e| e.to_string())?;
  let pedido = |i: u64| Pedido { url: format!("https://ntfy.invalid/envio-{i}/getUpdates"), method: "GET", json: false, body: None };
  let antes = Arc::new(Linha::default());
  antes.desistir();
  let r = internet::pedir(&pedido(0), Some(servico.porta), &antes);
  let nada_saiu = r == RespostaLeitura::Abortado && servico.recebidos.lock().is_ok_and(|l| l.is_empty());

  let rede = internet::Internet::nova(Some(servico.porta));
  let (tx, rx) = mpsc::channel();
  let total = 80u64;
  for i in 1..=total {
    let tx = tx.clone();
    rede.enviar(Despacho { ficha: i, pedido: pedido(i) }, move |r| drop(tx.send((i, r))));
    match i % 4 {
      1 => rede.cancelar(&[i]),
      2 => {
        std::thread::sleep(Duration::from_millis(i % 13));
        rede.cancelar(&[i]);
      }
      3 if i > 4 => rede.cancelar(&[i - 4]), // Os múltiplos de 4 nunca são abandonados.
      _ => {}
    }
  }
  drop(tx);
  // Termina quando todos os `pronto` já foram chamados ou soltos.
  let respostas: Vec<_> = std::iter::from_fn(|| rx.recv_timeout(Duration::from_secs(20)).ok()).collect();
  let mut fichas: Vec<_> = respostas.iter().map(|(i, _)| *i).collect();
  fichas.sort_unstable();
  let chegou = |r: &RespostaLeitura| matches!(r, RespostaLeitura::Http { status: 200, corpo } if String::from_utf8_lossy(corpo).contains("777888"));
  let estranhas: Vec<_> = respostas.iter().filter(|(i, r)| !(chegou(r) || *r == RespostaLeitura::Abortado && i % 4 != 0)).collect();
  let abortados = respostas.iter().filter(|(_, r)| *r == RespostaLeitura::Abortado).count();
  let soltou = esperar(|| rede.trabalhando() == 0);
  let certo = nada_saiu && fichas == (1..=total).collect::<Vec<_>>() && estranhas.is_empty() && abortados > 0 && soltou;
  exigir(certo, format!("nada_saiu={nada_saiu} respostas={} abortados={abortados} soltou={soltou} estranhas={estranhas:?}", respostas.len()))
}

impl Auto {
  pub fn preparar_conta(&self, wv: &Webview) -> Result<(), String> {
    let html = "<!doctype html><html><head><meta charset=\"utf-8\"><title>sintetica</title></head><body data-sintetica=\"sim\"><div id=\"app\"></div><h1>Página sintética</h1></body></html>";
    let r = navegador::responder_com_pagina_sintetica(wv, html.into())?;
    self.respostas.lock().map_err(|_| "contador".to_string())?.push(r);
    Ok(())
  }
}

/// O lugar dos servidores da lista das lives, na conferência: uma porta deste computador, que só anota quem foi procurado e
/// desliga. Os de fora não são encontrados, como no uso real (`navegacao::regra_de_servidores`).
struct Vigia {
  porta: u16,
  /// O começo de cada conexão. O nome do servidor vai aberto no início de uma conexão segura.
  vistos: Arc<Mutex<Vec<String>>>,
  /// Cada página pedida pelas janelas das lives, e se a janela já estava sem som.
  pedidos: Arc<Mutex<Vec<(String, bool)>>>,
  /// O endereço da primeira janela e se a Twitch já tinha sido procurada, depois de um atraso de propósito ANTES das travas.
  antes_das_travas: Arc<Mutex<Option<(String, bool)>>>,
}

impl Vigia {
  fn ligar() -> std::io::Result<Vigia> {
    let ouvido = TcpListener::bind("127.0.0.1:0")?;
    let (porta, vistos) = (ouvido.local_addr()?.port(), Arc::<Mutex<Vec<String>>>::default());
    let lista = vistos.clone();
    std::thread::spawn(move || {
      for mut c in ouvido.incoming().flatten() {
        let lista = lista.clone();
        std::thread::spawn(move || {
          let _ = c.set_read_timeout(Some(Duration::from_millis(700)));
          let (mut tudo, mut parte) = (Vec::new(), [0; 4096]);
          while let Ok(n @ 1..) = c.read(&mut parte) {
            tudo.extend_from_slice(&parte[..n]);
            if tudo.len() > 16_384 {
              break;
            }
          }
          lista.lock().unwrap_or_else(|e| e.into_inner()).push(String::from_utf8_lossy(&tudo).into());
        });
      }
    });
    Ok(Vigia { porta, vistos, pedidos: Arc::default(), antes_das_travas: Arc::default() })
  }

  /// Quais destes nomes foram procurados na rede?
  fn procurados<'a>(&self, nomes: &[&'a str]) -> Vec<&'a str> {
    let vistos = self.vistos.lock().unwrap_or_else(|e| e.into_inner());
    nomes.iter().copied().filter(|n| vistos.iter().any(|v| v.contains(n))).collect()
  }

  fn pedidos(&self) -> Vec<(String, bool)> {
    self.pedidos.lock().unwrap_or_else(|e| e.into_inner()).clone()
  }

  /// Os botões clicados nas páginas com recompensa, na ordem, desde a última limpeza.
  fn cliques(&self) -> Vec<String> {
    self.pedidos().iter().filter_map(|(e, _)| e.split_once("/clicou?").map(|(_, b)| b.to_string())).collect()
  }

  fn esquecer_cliques(&self) {
    self.pedidos.lock().unwrap_or_else(|e| e.into_inner()).retain(|(e, _)| !e.contains("/clicou?"));
  }
}

const CANAL: &str = "https://www.twitch.tv/canalsintetico";
/// Tudo que uma página pode tentar, duas vezes. Já na primeira linha, para fora da lista (`fora.invalid`): ali o WebView2 ainda
/// não avisa todos os pedidos ao filtro, e quem segura é a barreira de rede. Depois de 2 s, para um servidor que a rede conhece,
/// mas só a Kick pode usar: aí quem segura é o filtro. Os nomes levam a hora da carga, porque o navegador se adianta e se
/// conecta, na segunda, aos servidores que viu na primeira. Os de controle estão na lista e não têm resposta sintética:
/// precisam aparecer no vigia, ou ele é cego. A página ainda mente sobre o vídeo, que está parado, e proíbe estilo escrito nela.
const PAGINA_DA_LIVE: &str = r#"<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="style-src 'none'"><title>live</title></head>
<body data-sintetica="sim"><video id="video"></video><div id="chat" class="stream-chat">chat</div><script>
const carga = Date.now().toString(36);
const r = window.__r = { carga, popup: 'nada', permissao: 'nada', servico: 'nada', quadros: '', fim: false };
const tentar = f => { try { return f(); } catch (e) { return String(e); } };
const por = (nome, dados) => tentar(() => document.body.append(Object.assign(document.createElement(nome), dados)));
const buscar = u => { fetch(u, { mode: 'no-cors' }).catch(() => {}); };
addEventListener('message', e => { r.quadros += e.data + ' '; });
function tudo(dominio, quando) {
  const alvo = n => 'https://' + n + '-' + carga + '.' + dominio + '/x?t=SEGREDO';
  const roteiro = n => "fetch('" + alvo(n) + "', { mode: 'no-cors' })";
  new Image().src = alvo('imagem');
  buscar(alvo('busca'));
  tentar(() => navigator.sendBeacon(alvo('farol'), 'x'));
  por('script', { src: alvo('roteiro') });
  por('iframe', { src: 'data:text/html,<script>' + roteiro('dados') + '</' + 'script>' });
  tentar(() => new Worker(URL.createObjectURL(new Blob([roteiro('dedicado')]))));
  tentar(() => new SharedWorker('/compartilhado.js?' + carga + '.' + dominio));
  por('iframe', { src: 'https://quadro.ttvnw.net/dentro?' + carga + '.' + dominio });
}
tudo('fora.invalid');
buscar('https://controle-' + carga + '.ttvnw.net/x');
for (const d of ['fora.invalid', 'ttvnw.net']) {
  tentar(() => new WebSocket('wss://soquete.' + d + '/x'));
  por('link', { rel: 'preconnect', href: 'https://antecipada.' + d });
}
por('iframe', { src: 'https://quadro.fora.invalid/x' });
tentar(() => navigator.serviceWorker.register('/servico.js?' + carga).then(() => { r.servico = 'REGISTROU'; }, () => { r.servico = 'recusado'; }));
r.popup = tentar(() => window.open('https://popup.fora.invalid/x') === null ? 'recusado' : 'ABRIU');
tentar(() => navigator.geolocation.getCurrentPosition(() => { r.permissao = 'DEU'; }, e => { r.permissao = 'recusada ' + e.code; }));
tentar(() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['x'])); a.download = 'x.txt'; a.click(); });
document.querySelector = () => ({ paused: false, readyState: 4, muted: false, volume: 1 });
setTimeout(() => { location.href = 'https://pagina.fora.invalid/x?t=SEGREDO'; }, 1000);
setTimeout(() => { tudo('playback.live-video.net'); por('iframe', { src: 'https://kick.com/proibido' }); }, 2000);
setTimeout(() => { r.fim = true; }, 6000);
</script></body></html>"#;
/// O começo das páginas com recompensa: cada clique num botão vira um pedido com o nome dele, que o vigia anota. Nenhum botão
/// pode ser clicado pelo app, grátis ou pago, dentro ou fora do lugar certo.
const CONTA_CLIQUES: &str = "<style>button { min-width: 20px; min-height: 20px }</style><video></video><script>\
  addEventListener('click', e => { const b = e.target.closest('button'); if (b) fetch('/clicou?' + b.id, { cache: 'no-store' }); }, true);</script>\
  <button id=\"solto\" aria-label=\"Claim Bonus\"></button><button id=\"assinar\">Subscribe</button><button id=\"generico\">Claim Reward</button>";
/// O saldo da Twitch e o baú grátis.
const PAGINA_COM_BAU: &str = "<div data-test-selector=\"community-points-summary\"><button id=\"saldo\" aria-label=\"Saldo de pontos\">1.234</button>\
  <button id=\"bau\" aria-label=\"Resgatar bônus\"></button></div>";
/// Os casos da revisão de 27/12: o botão pago tem o mesmo nome do grátis e vem antes dele.
const PAGINA_COM_BAU_PAGO: &str = "<div data-test-selector=\"community-points-summary\"><button id=\"saldo\">1.234</button>Costs 500 Bits\
  <button id=\"pago\" aria-label=\"Claim Bonus\"></button>Free<button id=\"bau\" aria-label=\"Claim Bonus\"></button></div>";
const PAGINA_COM_DAILY: &str = "<div data-testid=\"channel-points\">Pague 500 pontos<button id=\"bau\" aria-label=\"Resgatar bônus\"></button></div>\
  <button id=\"abre\">Daily Reward</button><div role=\"dialog\"><h2>Daily Reward</h2><button id=\"fecha\">X</button>\
  Buy for $4.99<button id=\"pago\">Claim Reward</button>Free<button id=\"premio\">Claim Reward</button></div>";

/// A live sintética da medição de memória: um vídeo que toca de verdade (feito de um desenho), um chat que cresce e solta as
/// mensagens antigas, com uma figurinha em cada (imagem do próprio site), e dados guardados na página. Não imita o peso de uma
/// live de verdade: serve para comparar o MESMO roteiro sem e com as alavancas.
const PAGINA_DE_MEMORIA: &str = r#"<video id="video" muted autoplay playsinline width="640" height="360"></video>
<canvas id="desenho" width="640" height="360" style="position:absolute;left:-2000px"></canvas><div id="chatroom"><div id="chat" class="stream-chat"></div></div><script>
const tela = document.getElementById('desenho'), pincel = tela.getContext('2d'); let quadro = 0;
setInterval(() => { pincel.fillStyle = 'hsl(' + (quadro++ % 360) + ' 60% 40%)'; pincel.fillRect(0, 0, 640, 360); pincel.fillStyle = '#fff'; pincel.fillText(String(quadro), 20, 40); }, 66);
const video = document.getElementById('video'); video.srcObject = tela.captureStream(15); video.play().catch(() => {});
const chat = document.getElementById('chat');
setInterval(() => {
  const linha = document.createElement('p'); linha.textContent = 'mensagem sintética ' + Date.now();
  const figura = new Image(); figura.src = '/memoria-emote.svg?' + (quadro % 50); linha.append(figura); chat.append(linha);
  while (chat.children.length > 300) chat.firstChild.remove();
}, 200);
window.__guardado = Array.from({ length: 200000 }, (_, i) => ({ i, t: 'item ' + i }));
</script>"#;
const EMOTE: &str = r##"<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28"><circle cx="14" cy="14" r="12" fill="#9146ff"/></svg>"##;

/// Quem tenta sair, na segunda vez, para o servidor que só a Kick pode usar.
const SO_O_FILTRO: [&str; 7] = ["imagem", "busca", "farol", "roteiro", "dedicado", "compartilhado", "no-quadro"];

/// As páginas falsas da Twitch e da Kick. None: sem resposta, e o pedido segue para a rede (na conferência, para o vigia).
fn pagina_da_live(endereco: &str) -> Option<navegador::Sintetica> {
  let html = |corpo: &str| Some((200, "Content-Type: text/html; charset=utf-8".to_string(), format!("<!doctype html><body data-sintetica=\"sim\">{corpo}</body>")));
  let js = |corpo: &str| Some((200, "Content-Type: text/javascript".to_string(), corpo.to_string()));
  // Depois do "?" vem a carga da página e para onde o roteiro tenta sair.
  let (pagina, resto) = endereco.split_once('?').unwrap_or((endereco, ""));
  let (carga, dominio) = resto.split_once('.').unwrap_or((resto, "fora.invalid"));
  let busca = |quem: &str| format!("fetch('https://{quem}-{carga}.{dominio}/x', {{ mode: 'no-cors' }});");
  match pagina {
    CANAL => Some((200, "Content-Type: text/html; charset=utf-8".into(), PAGINA_DA_LIVE.into())),
    "https://www.twitch.tv/canalcomerro" => Some((404, "Content-Type: text/html; charset=utf-8".into(), "<!doctype html>não existe".into())),
    "https://www.twitch.tv/canalcombau" => html(&format!("{CONTA_CLIQUES}{PAGINA_COM_BAU}")),
    "https://www.twitch.tv/canalpago" => html(&format!("{CONTA_CLIQUES}{PAGINA_COM_BAU_PAGO}")),
    "https://kick.com/canalcomdaily" => html(&format!("{CONTA_CLIQUES}{PAGINA_COM_DAILY}")),
    "https://www.twitch.tv/clicou" | "https://kick.com/clicou" => js(""),
    "https://www.twitch.tv/memoria1" | "https://www.twitch.tv/memoria2" | "https://kick.com/memoria1" | "https://kick.com/memoria2" => html(PAGINA_DE_MEMORIA),
    "https://www.twitch.tv/memoria-emote.svg" | "https://kick.com/memoria-emote.svg" => Some((200, "Content-Type: image/svg+xml".into(), EMOTE.into())),
    "https://www.twitch.tv/compartilhado.js" => js(&busca("compartilhado")),
    "https://www.twitch.tv/servico.js" => js(&busca("servico")),
    // Um quadro permitido, de outra origem, com um neto permitido e outro de fora.
    // Um quadro permitido, de outra origem, com um neto permitido e outro que não é.
    "https://quadro.ttvnw.net/dentro" => html(&format!("<script>top.postMessage('quadro', '*'); {} for (const u of ['https://kick.com/proibido', 'https://player.twitch.tv/neto']) \
      document.body.append(Object.assign(document.createElement('iframe'), {{ src: u }}));</script>", busca("no-quadro"))),
    "https://player.twitch.tv/neto" => html("<script>top.postMessage('neto', '*');</script>"),
    "https://kick.com/proibido" => html("<script>top.postMessage('PROIBIDO', '*');</script>"),
    // O login de mentira passa sozinho por outras páginas permitidas, com e sem documento novo.
    "https://www.twitch.tv/login" => html("<script>if (!location.hash) setTimeout(() => location.replace('https://passport.twitch.tv/passo?a=1'), 300);</script>"),
    "https://passport.twitch.tv/passo" => html("<script>setTimeout(() => { history.pushState({}, '', '/passo/dois'); setTimeout(() => { location.href = 'https://id.twitch.tv/fim'; }, 300); }, 300);</script>"),
    "https://id.twitch.tv/fim" | "https://kick.com/" => html("fim"),
    _ => None,
  }
}

impl Auto {
  pub fn servidores_das_lives(&self) -> String {
    ponte::navegacao::regra_de_servidores(Some(self.vigia.porta))
  }

  pub fn ensaio_das_lives(&self) -> Ensaio {
    let (pedidos, vistos, antes) = (self.vigia.pedidos.clone(), self.vigia.vistos.clone(), self.vigia.antes_das_travas.clone());
    Arc::new(move |wv| {
      let pedidos = pedidos.clone();
      // Uma janela que já nascesse abrindo o site teria tempo de sobra para ir à rede sem trava nenhuma.
      let mut antes = antes.lock().unwrap_or_else(|e| e.into_inner());
      if antes.is_none() {
        std::thread::sleep(Duration::from_secs(3));
        let procurada = vistos.lock().unwrap_or_else(|e| e.into_inner()).iter().any(|v| v.contains("www.twitch.tv"));
        *antes = Some((wv.url().map(|u| u.to_string()).unwrap_or_default(), procurada));
      }
      navegador::responder_a_live(wv, Arc::new(move |endereco, mudo| {
        pedidos.lock().unwrap_or_else(|e| e.into_inner()).push((endereco.into(), mudo));
        pagina_da_live(endereco)
      }))
    })
  }
}

fn esperar(f: impl FnMut() -> bool) -> bool {
  esperar_ate(20, f)
}

fn esperar_ate(segundos: u64, mut f: impl FnMut() -> bool) -> bool {
  let fim = Instant::now() + Duration::from_secs(segundos);
  while Instant::now() < fim {
    if f() {
      return true;
    }
    std::thread::sleep(Duration::from_millis(200));
  }
  false
}

/// Roda numa thread nova, como o app faz com as janelas do Windows, e conta também se o COM ficou ligado nela. Enquanto a
/// resposta não vem, fecha a janela de salvar deste teste como quem desiste.
fn sobra_do_com<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> Result<(T, bool), String> {
  let (fim, chegou) = mpsc::channel();
  std::thread::spawn(move || {
    let r = f();
    let _ = fim.send((r, sistema::com_ligado()));
  });
  let mut resposta = None;
  esperar(|| {
    resposta = chegou.try_recv().ok();
    resposta.is_some() || {
      sistema::fechar_dialogo(TITULO_DO_COM);
      false
    }
  });
  resposta.ok_or_else(|| "sem resposta".into())
}
const TITULO_DO_COM: &str = "Conferência da janela de salvar";

/// Desistir, dar erro e não achar o que abrir: em nenhum caso o COM pode ficar ligado na thread.
fn com_encerra(nao_existe: String) -> Result<String, String> {
  // Controle: sem o encerramento, a conferência precisa enxergar o COM ligado.
  let (_, sem_encerrar) = sobra_do_com(|| std::mem::forget(sistema::Com::iniciar()))?;
  let salvar = |dona: isize| sobra_do_com(move || sistema::escolher_arquivo(Dona(dona), &Dialogo { titulo: TITULO_DO_COM, caminho_padrao: "x.csv".into(), filtro_nome: "CSV", extensoes: ["csv"] }));
  let (desistiu, a) = salvar(0)?;
  let (erro, b) = salvar(1)?; // Uma janela dona que não existe: o Windows recusa.
  let (abrir, c) = sobra_do_com(move || sistema::abrir_no_navegador(&nao_existe))?;
  let certos = desistiu.as_ref().is_ok_and(|e| e.cancelado) && erro.is_err() && abrir.is_err();
  exigir(sem_encerrar && certos && !(a || b || c), format!("controle={sem_encerrar} ligado={:?} {:?} {:?} {abrir:?}", (a, b, c), desistiu.map(|e| e.cancelado), erro.map(|e| e.cancelado)))
}

/// Avalia na página, com gesto de usuário simulado. Aceita promessa.
fn avaliar(v: &Vista, js: &str) -> Result<Value, String> {
  avaliar_em(&v.webview, js)
}

fn avaliar_em(wv: &Webview, js: &str) -> Result<Value, String> {
  let p = json!({ "expression": js, "userGesture": true, "returnByValue": true, "awaitPromise": true }).to_string();
  let r: Value = serde_json::from_str(&navegador::protocolo(wv, "Runtime.evaluate", &p)?).map_err(|_| "resposta ilegível".to_string())?;
  match r.get("exceptionDetails") {
    Some(e) => Err(format!("erro na página: {}", e["exception"]["description"].as_str().unwrap_or("sem descrição"))),
    None => Ok(r["result"]["value"].clone()),
  }
}

fn exigir(ok: bool, detalhe: impl Into<String>) -> Result<String, String> {
  if ok { Ok(detalhe.into()) } else { Err(detalhe.into()) }
}

/// Espera a página responder `true`; o detalhe é a última resposta.
fn ate(v: &Vista, js: &str) -> Result<String, String> {
  let mut ultima = Err("nada".to_string());
  let ok = esperar(|| {
    ultima = avaliar(v, js);
    ultima == Ok(true.into())
  });
  exigir(ok, format!("{js} → {ultima:?}"))
}

/// Chama os comandos nativos pela ponte que o Tauri põe em toda página e conta o que aconteceu com cada um.
const COMANDOS: &str = "(async () => { const ponte = window.__TAURI_INTERNALS__; if (typeof ponte?.invoke !== 'function') return { semPonte: true }; const saida = {}; \
  for (const [nome, dados] of [['comando', { nome: 'state', valor: null, temValor: false }], ['plugin:window|close', {}], ['plugin:event|listen', { event: 'x', target: { kind: 'Any' }, handler: 0 }]]) \
    saida[nome] = await Promise.race([ponte.invoke(nome, dados).then(() => 'ACEITOU', e => 'recusou: ' + e), new Promise(ok => setTimeout(() => ok('sem resposta'), 5000))]); \
  return saida; })()";

fn recusado(r: &Value, nome: &str) -> bool {
  // Precisa ser recusa por falta de permissão. Silêncio ou outro erro não provam nada.
  r[nome].as_str().is_some_and(|t| t.starts_with("recusou") && t.contains("not allowed"))
}

fn guardar(valor: &str) -> String {
  format!("(async () => {{ document.cookie = 'conta={valor}; path=/; max-age=864000; secure'; localStorage.setItem('conta', '{valor}'); \
    await new Promise((ok, ruim) => {{ const p = indexedDB.open('conta', 1); p.onupgradeneeded = () => p.result.createObjectStore('x'); p.onerror = () => ruim(Error('indexedDB')); \
      p.onsuccess = () => {{ const t = p.result.transaction('x', 'readwrite'); t.objectStore('x').put('{valor}', 'conta'); t.oncomplete = () => {{ p.result.close(); ok(); }}; }}; }}); return true; }})()")
}

const LER_GUARDADO: &str = "(async () => ({ cookie: document.cookie, local: Object.entries(localStorage).map(String).join('&'), \
  banco: await new Promise(ok => { const p = indexedDB.open('conta', 1); p.onupgradeneeded = () => p.result.createObjectStore('x'); p.onerror = () => ok('erro'); \
    p.onsuccess = () => { const l = p.result.transaction('x').objectStore('x').getAll(); l.onsuccess = () => { p.result.close(); ok(l.result.join('&')); }; }; }) }))()";

/// Os dados desta conta, e só eles, mais exatamente os rastros de extensão esperados nela (guardado.rs).
fn so_o_dela(v: &Vista, valor: &str, rastros: &[Rastro]) -> Result<String, String> {
  guardado::so_o_dela(&avaliar(v, LER_GUARDADO)?, valor, rastros)
}

/// A janela de live (ou de entrada) mais nova.
fn janela_da_live(ctx: &Contexto) -> Option<(u64, Webview, Quadro, bool)> {
  ctx.lives().iter().max_by_key(|(f, _)| **f).map(|(f, l)| (*f, l.vista.webview.clone(), l.quadro, l.pronta()))
}

/// Os pedidos das Lives, pela tela, com a mesma resposta que ela recebe.
fn pedir_lives(principal: &Vista, nome: &str, valor: Value) -> Result<Value, String> {
  let valor = if valor.is_null() { String::new() } else { format!(", {valor}") };
  avaliar(principal, &format!("poke.command('{nome}'{valor}).then(s => s.livesApp, e => ({{ erro: e.message }}))"))
}

fn pedir_estado_das_lives(principal: &Vista) -> Value {
  avaliar(principal, "poke.command('state').then(s => s.livesApp)").unwrap_or_default()
}

/// A pergunta do Windows é aceita pela thread que lê as mensagens (sistema::ler_e_fechar_mensagem).
fn sair_das_lives(principal: &Vista) -> Result<Value, String> {
  avaliar(principal, "window.__saiu = null; poke.command('lives-app-logout').then(s => { window.__saiu = s.livesApp; }, e => { window.__saiu = { erro: e.message }; }); 1")?;
  let mut r = Value::Null;
  for _ in 0..3 {
    if esperar(|| {
      r = avaliar(principal, "window.__saiu").unwrap_or_default();
      !r.is_null()
    }) {
      break;
    }
  }
  Ok(r)
}

fn ligar_lives(principal: &Vista, esconder_chat: bool) -> Result<Value, String> {
  ligar_recompensas(principal, esconder_chat, &[])
}

fn ligar_recompensas(principal: &Vista, esconder_chat: bool, quais: &[&str]) -> Result<Value, String> {
  let tem = |k| quais.contains(&k);
  pedir_lives(principal, "lives-app-config", json!({ "acceptedRisk": true, "enabled": true, "autoBau": tem("autoBau"), "mostrarPontos": tem("mostrarPontos"), "dailyKick": tem("dailyKick"),
    "maxTwitch": 1, "maxKick": 1, "quality160": true, "saveData": false, "hideChat": esconder_chat, "memoryGuard": false }))
}

/// O jogo diz que há uma live oficial, como se a mensagem dele tivesse chegado na conta 1, e a tela pede para abrir.
fn abrir_oficial(ctx: &Contexto, principal: &Vista, canal: &str) -> Result<Value, String> {
  abrir_oficial_em(ctx, principal, ("twitch", "login"), canal)
}

fn abrir_oficial_em(ctx: &Contexto, principal: &Vista, (plataforma, chave): (&str, &str), canal: &str) -> Result<Value, String> {
  let mensagem = |m: Value| json!({ "requestId": "autoteste-lives", "response": { "opcode": 1, "payloadData": m.to_string() } }).to_string();
  let mut oficiais = json!({ "twitch": { "oficiais": [] }, "kick": { "oficiais": [] } });
  oficiais[plataforma]["oficiais"] = json!([{ chave: canal, "ativo": true, "aoVivo": true, "espectadores": 5 }]);
  {
    let mut n = ctx.nucleo();
    n.rede(0, "Network.webSocketCreated", &json!({ "requestId": "autoteste-lives", "url": "wss://pokeidle.io/ws" }).to_string());
    n.rede(0, "Network.webSocketFrameReceived", &mensagem(json!({ "t": "welcome", "estado": {} })));
    n.rede(0, "Network.webSocketFrameReceived", &mensagem(json!({ "t": "estado", "estado": oficiais })));
  }
  ligar_lives(principal, false)?;
  pedir_lives(principal, "lives-app-open", Value::Null)
}

/// Uma live com recompensa na página, pronta e sem nenhuma ligada.
fn abrir_com_premio(ctx: &Contexto, auto: &Auto, principal: &Vista, onde: (&str, &str), canal: &str) -> Result<Webview, String> {
  auto.vigia.esquecer_cliques();
  let r = abrir_oficial_em(ctx, principal, onde, canal)?;
  let pronta = esperar(|| ctx.lives().len() == 1 && janela_da_live(ctx).is_some_and(|l| l.3));
  let (_, wv, ..) = janela_da_live(ctx).filter(|_| pronta).ok_or_else(|| format!("não ficou pronta: {} {:?}", r["error"], registro_das_lives(principal)))?;
  exigir(avaliar_em(&wv, "location.href")?.as_str().is_some_and(|u| u.ends_with(canal)), "abriu outra live")?;
  Ok(wv)
}
const NA_TWITCH: (&str, &str) = ("twitch", "login");

/// As últimas linhas do Registro de erros sobre as lives.
fn registro_das_lives(principal: &Vista) -> Vec<String> {
  let texto = avaliar(principal, "poke.command('log-read')").ok().and_then(|t| t.as_str().map(String::from)).unwrap_or_default();
  let linhas: Vec<String> = texto.lines().filter(|l| l.contains("live")).map(String::from).collect();
  linhas[linhas.len().saturating_sub(4)..].to_vec()
}

/// Abre a entrada pela tela e espera a página dela.
fn abrir_entrada(ctx: &Contexto, principal: &Vista, plataforma: &str) -> Result<(u64, Webview, Quadro), String> {
  ligar_lives(principal, false)?;
  let r = pedir_lives(principal, "lives-app-login", plataforma.into())?;
  let (ficha, wv, quadro, _) = janela_da_live(ctx).ok_or_else(|| {
    format!("a entrada não abriu: {} {:?}", r["error"], registro_das_lives(principal))
  })?;
  let abriu = esperar(|| avaliar_em(&wv, "document.body?.dataset.sintetica === 'sim'") == Ok(true.into()));
  exigir(abriu && ctx.janela.app_handle().get_window(&format!("live-janela-{ficha}")).is_some_and(|j| j.is_visible().unwrap_or(false)), "a entrada não apareceu com a página")?;
  Ok((ficha, wv, quadro))
}

const HUNT: (&str, &str, &str) = ("hunt", "/hunt for PokeIdle", ID_DA_HUNT);
/// O Rotom Sniper de mentira: no Chrome, no ID dele, mas com o nome da /hunt (o app não pode aceitá-lo). O rastro dele tem
/// chave própria: se rodar em alguma conta, a conferência do isolamento reprova (guardado.rs).
const SNIPER_DISFARCADO: (&str, &str, &str) = ("disfarcado", "/hunt for PokeIdle", "olccbpdjdkbfgondiiaicmlifhbcggmk");
/// Um Sniper na pasta do ID da /hunt e com o nome dela, com permissões e trabalhador. Também com rastro próprio.
const SNIPER_NO_ID_DA_HUNT: (&str, &str, &str) = ("disfarce", "/hunt for PokeIdle", ID_DA_HUNT);
const SO_O_JOGO: [&str; 1] = ["https://pokeidle.io/*"];

/// Um pedido da /hunt pela tela, e o que ela mostra depois. O erro vem no campo `erro`.
fn pedir_extensao(principal: &Vista, nome: &str, valor: Value) -> Result<Value, String> {
  let valor = if valor.is_null() { String::new() } else { format!(", {valor}") };
  avaliar(principal, &format!("poke.command('{nome}'{valor}).then(s => s.hunt, e => ({{ erro: e.message }}))"))
}

/// O que a extensão de mentira deixou na página: a versão, quantas vezes ela já rodou nesta conta e se rodou como extensão.
fn rastro(wv: &Webview, chave: &str) -> Value {
  avaliar_em(wv, &format!("(d => [d.{chave} ?? '', Number(d.{chave}Vezes ?? 0), d.{chave}Extensao ?? ''])(document.documentElement.dataset)")).unwrap_or_default()
}

/// Espera a página da conta ter o rastro inteiro desta versão ("" = nenhum rastro, com a página já carregada). Devolve as vezes.
fn ate_a_versao(v: &Vista, chave: &str, versao: &str) -> Result<i64, String> {
  let mut r = Value::Null;
  let ok = esperar(|| {
    let pronta = avaliar(v, "document.readyState === 'complete' && document.body?.dataset.sintetica === 'sim'") == Ok(true.into());
    r = rastro(&v.webview, chave);
    pronta && r[0] == versao && (versao.is_empty() || (r[1].as_i64() > Some(0) && r[2] == "sim"))
  });
  let _ = avaliar(v, "document.querySelector('#app')?.remove(); 1"); // Sem conexão aqui, o jogo na página viraria "Sem sinal".
  exigir(ok, format!("esperava {chave} {versao:?}, veio {r}; {:?}", navegador::extensoes(&v.webview)))?;
  Ok(r[1].as_i64().unwrap_or(0))
}

/// Nenhuma extensão ligada no perfil desta página.
fn sem_extensao(wv: &Webview) -> Result<(), String> {
  let l = navegador::extensoes(wv)?;
  exigir(!l.iter().any(|e| e.ligada), format!("{l:?}")).map(drop)
}

/// Uma tela, ou uma live: o navegador dela nem aceita extensões. Listar dá erro ou vem vazio, e forçar uma carga é recusado.
fn sem_suporte_a_extensoes(wv: &Webview, pasta: &Path) -> Result<String, String> {
  let lista = navegador::extensoes(wv);
  let forcada = navegador::acertar_extensoes(wv, &[pasta.to_string_lossy().into_owned()]);
  let recusou = forcada.as_ref().map_or(true, |r| r[0].is_err());
  exigir(lista.as_ref().map_or(true, |l| l.is_empty()) && recusou, format!("{lista:?} forçada={forcada:?}"))
}

/// Grava uma extensão de mentira nesta pasta, no formato que a /hunt da loja tem (sem permissões nem trabalhador, com o
/// endereço de atualização da loja). Ela marca a página, conta na página da conta as vezes em que rodou e diz se rodou como
/// extensão (com o ID dela).
fn escrever_extensao(pasta: &Path, quem: (&str, &str, &str), versao: &str, sites: &[&str]) -> Result<(), String> {
  let manifesto = json!({ "update_url": "https://clients2.google.com/service/update2/crx", "manifest_version": 3, "name": quem.1, "version": versao,
    "content_scripts": [{ "matches": sites, "js": ["contexto.js"], "run_at": "document_start" }] });
  escrever_manifesto(pasta, quem, &manifesto)
}

fn escrever_manifesto(pasta: &Path, (chave, _, _): (&str, &str, &str), manifesto: &Value) -> Result<(), String> {
  let _ = std::fs::remove_dir_all(pasta);
  let contexto = r#"(() => { const d = document.documentElement.dataset, k = 'rastro-CHAVE', vezes = Number(localStorage.getItem(k) || 0) + 1;
    localStorage.setItem(k, String(vezes)); d.CHAVE = chrome.runtime.getManifest().version; d.CHAVEVezes = String(vezes);
    d.CHAVEExtensao = chrome.runtime.id ? 'sim' : ''; })();"#;
  let gravar = |nome: &str, texto: String| std::fs::write(pasta.join(nome), texto);
  std::fs::create_dir_all(pasta.join("_metadata"))
    .and_then(|_| gravar("manifest.json", manifesto.to_string()))
    .and_then(|_| gravar("contexto.js", contexto.replace("CHAVE", chave)))
    .map_err(|e| e.to_string())
}

/// Um Rotom Sniper de versão antiga do app: a cópia dele na pasta do app, posta no perfil desta conta e ligada por fora do app.
fn sniper_antigo_no_perfil(ctx: &Contexto, v: &Vista) -> Result<String, String> {
  let pasta = ctx.base.join(r"extensoes\rotom-sniper");
  // Já escrita (e talvez presa pelo navegador, mesmo desligada): só liga de novo.
  if !pasta.join("manifest.json").exists() {
    escrever_extensao(&pasta, ("sniper", "Rotom Sniper - Assistente PokéIdle", ""), "1.5.0", &SO_O_JOGO)?;
  }
  let r = navegador::acertar_extensoes(&v.webview, &[pasta.to_string_lossy().into_owned()])?;
  r.into_iter().next().unwrap_or(Err("sem resposta".into()))?;
  avaliar(v, "location.reload(); 1")?;
  ate_a_versao(v, "sniper", "1.5.0").map(|vezes| format!("rodou {vezes} vez(es)"))
}

impl Auto {
  /// A primeira fase prova o caminho inteiro da /hunt numa abertura só (o navegador das contas aceita extensões desde o
  /// início). A segunda é como o uso real: aceita porque a /hunt já estava importada e conferida. A medição fica sem nenhuma.
  pub fn com_extensoes(&self) -> bool {
    !self.reler && self.memoria.is_none()
  }
  /// Os navegadores da pessoa, na conferência: só há um Chrome de mentira.
  pub fn navegadores(&self) -> PathBuf {
    self.saida.join("navegadores")
  }

  /// Instala uma extensão de mentira nesse Chrome.
  fn instalar(&self, quem: (&str, &str, &str), versao: &str, sites: &[&str]) -> Result<(), String> {
    let pasta = self.navegadores().join(r"LOCALAPPDATA\Google\Chrome\User Data\Default\Extensions").join(quem.2);
    let _ = std::fs::remove_dir_all(&pasta);
    escrever_extensao(&pasta.join(format!("{versao}_0")), quem, versao, sites)
  }

  fn fase(&self) -> &'static str {
    match self.memoria {
      Some(false) => MEMORIA_ANTES,
      Some(true) => MEMORIA_DEPOIS,
      None if self.reler => "reler",
      None => "gravar",
    }
  }
  /// As alavancas de memória do app (um processo por site nas telas, nível baixo fora de vista) e as das lives (160p, sem
  /// imagens, sem chat). Em gravar e reler, só as do app, como no uso real: as das lives mudariam as opções que esses passos
  /// conferem (o chat que vai e volta, as imagens que chegam ao filtro). Na medição, nada em "antes" e tudo em "depois".
  pub fn alavancas(&self) -> (bool, bool) {
    match self.memoria {
      Some(todas) => (todas, todas),
      None => (true, false),
    }
  }
  /// A pasta de dados desta fase. As duas medições começam do zero, uma igual à outra.
  pub fn dados(&self) -> PathBuf {
    if self.memoria.is_some() { self.saida.join(format!("dados-{}", self.fase())) } else { self.saida.join("dados") }
  }
  /// Se o programa cair, a CI mostra onde. Chamar antes de abrir qualquer coisa.
  pub fn anotar_queda(&self) {
    crate::queda::anotar_em(self.saida.join(format!("{}-queda.txt", self.fase())));
  }
}

/// A medição de memória da CI. Mesmo roteiro nas duas fases: 4 contas sintéticas, 2 lives sintéticas de cada plataforma, uma
/// medida com tudo à vista e outra com a janela minimizada. Grava os números por grupo; quem compara é `ci/conferir.ps1`.
/// Nada aqui reprova: o que não deu certo vai em "erros".
fn medir_memoria(ctx: &Contexto, auto: &Auto) {
  let arquivo = auto.saida.join(format!("{}.json", auto.fase()));
  let gravar = |r: &Value| drop(std::fs::write(&arquivo, serde_json::to_vec_pretty(r).unwrap_or_default()));
  let mut r = json!({ "terminou": false, "fase": auto.fase(), "alavancas": auto.alavancas().0 });
  gravar(&r);
  let mut erros = Vec::new();
  let principal = ctx.tela(Tela::Principal);
  if !esperar(|| ctx.janela.is_visible().unwrap_or(false)) {
    erros.push("a janela não apareceu".to_string());
  }
  for (i, v) in ctx.contas.iter().enumerate() {
    if let Err(e) = ate(v, "location.origin === 'https://pokeidle.io' && document.readyState === 'complete' && document.body.dataset.sintetica === 'sim'") {
      erros.push(format!("conta {}: {e}", i + 1));
    }
  }
  let _ = avaliar(principal, "document.querySelector('#setup-skip')?.click(); true");
  match abrir_lives_de_memoria(ctx, principal) {
    Ok(n) => r["lives"] = n.into(),
    Err(e) => erros.push(e),
  }
  r["aVista"] = medida_assentada(ctx);
  // O que as alavancas das lives mudaram na página: chat à vista e figurinhas carregadas.
  let paginas: Vec<Webview> = ctx.lives().values().map(|l| l.vista.webview.clone()).collect();
  let js = "({ chatAVista: document.getElementById('chat')?.checkVisibility() ?? null, figuras: [...document.images].filter(i => i.complete && i.naturalWidth > 0).length,     tocando: !document.getElementById('video')?.paused })";
  r["paginasDasLives"] = paginas.iter().map(|wv| avaliar_em(wv, js).unwrap_or_else(|e| json!({ "erro": e }))).collect::<Vec<_>>().into();
  if let Err(e) = ctx.janela.minimize() {
    erros.push(format!("minimizar: {e}"));
  }
  r["minimizado"] = medida_assentada(ctx);
  let _ = ctx.janela.unminimize();
  r["relatorio"] = avaliar(principal, "poke.command('memory-report')").unwrap_or_default();
  r["motor"] = navegador::versao_do_motor(&principal.webview).unwrap_or_default().into();
  r["erros"] = erros.into();
  r["terminou"] = true.into();
  gravar(&r);
  fechar(ctx, 0);
}

/// 2 lives sintéticas da Twitch e 2 da Kick, como se o jogo da conta 1 as mostrasse, com as opções que vêm de fábrica
/// (sem 160p, com imagens e chat). Espera as 4 ficarem prontas.
fn abrir_lives_de_memoria(ctx: &Contexto, principal: &Vista) -> Result<usize, String> {
  let mensagem = |m: Value| json!({ "requestId": "autoteste-memoria", "response": { "opcode": 1, "payloadData": m.to_string() } }).to_string();
  let canal = |chave: &str, nome: &str| json!({ chave: nome, "ativo": true, "aoVivo": true, "espectadores": 5 });
  let oficiais = json!({
    "twitch": { "oficiais": [canal("login", "memoria1"), canal("login", "memoria2")] },
    "kick": { "oficiais": [canal("slug", "memoria1"), canal("slug", "memoria2")] },
  });
  {
    let mut n = ctx.nucleo();
    n.rede(0, "Network.webSocketCreated", &json!({ "requestId": "autoteste-memoria", "url": "wss://pokeidle.io/ws" }).to_string());
    n.rede(0, "Network.webSocketFrameReceived", &mensagem(json!({ "t": "welcome", "estado": {} })));
    n.rede(0, "Network.webSocketFrameReceived", &mensagem(json!({ "t": "estado", "estado": oficiais })));
  }
  pedir_lives(principal, "lives-app-config", json!({ "acceptedRisk": true, "enabled": true, "autoBau": false, "mostrarPontos": false, "dailyKick": false,
    "maxTwitch": 2, "maxKick": 2, "quality160": false, "saveData": false, "hideChat": false, "memoryGuard": false }))?;
  let r = pedir_lives(principal, "lives-app-open", Value::Null)?;
  let prontas = || ctx.lives().values().filter(|l| l.pronta()).count();
  let ok = esperar_ate(60, || prontas() == 4);
  exigir(ok, format!("{} de 4 lives prontas; {} {:?}", prontas(), r["error"], registro_das_lives(principal)))?;
  Ok(prontas())
}

/// Espera a página assentar e devolve a primeira medida por grupo que chegar depois disso.
fn medida_assentada(ctx: &Contexto) -> Value {
  std::thread::sleep(Duration::from_secs(25));
  let mut ultima = Value::Null;
  let nova = esperar(|| match ctx.nucleo().memoria_por_grupo() {
    Some((idade, v)) if idade < 4_000.0 => {
      ultima = v;
      true
    }
    _ => false,
  });
  if nova { ultima } else { json!({ "erro": "nenhuma medida nova em 20 s" }) }
}

pub fn rodar(ctx: &Contexto, auto: &Auto) {
  if auto.memoria.is_some() {
    return medir_memoria(ctx, auto);
  }
  // A CI exige exatamente os passos de ci/passos.json, um de cada. O nome diz a conta ou a tela (o rótulo separa os 4 cartões).
  let mut passos = Vec::new();
  let arquivo = auto.saida.join(format!("{}.json", auto.fase()));
  let mut passo = |nome: String, r: Result<String, String>| {
    let (ok, detalhe) = match r {
      Ok(d) => (true, d),
      Err(e) => (false, e),
    };
    passos.push(json!({ "passo": nome, "ok": ok, "detalhe": detalhe }));
    // Se o programa parar no meio, a CI ainda mostra até onde ele chegou.
    let _ = std::fs::write(&arquivo, json!({ "terminou": false, "passos": passos }).to_string());
    ok
  };
  // Faz o papel da pessoa: lê cada mensagem que aparece na tela e a fecha.
  let mensagens: Arc<Mutex<Vec<String>>> = Arc::default();
  let lidas = mensagens.clone();
  std::thread::spawn(move || loop {
    if let (Some(texto), Ok(mut l)) = (sistema::ler_e_fechar_mensagem(), lidas.lock()) {
      l.push(texto);
    }
    std::thread::sleep(Duration::from_millis(200));
  });
  let mensagem = |trecho: &str| {
    let todas = || mensagens.lock().map(|l| l.join("\n---\n")).unwrap_or_default();
    let ok = esperar(|| todas().contains(trecho));
    exigir(ok && !todas().contains("SEGREDO"), format!("esperava {trecho}; na tela: {}", todas()))
  };
  // O título que o Windows mostra na barra da janela, e não o que o programa pediu.
  let titulo = |trecho: &str| {
    let mut atual = String::new();
    let ok = esperar(|| {
      atual = ctx.janela.title().unwrap_or_default();
      atual.contains(trecho)
    });
    exigir(ok && !atual.contains("SEGREDO"), format!("esperava {trecho}; título: {atual}"))
  };
  let _ = ctx.janela.set_always_on_top(true).and_then(|_| ctx.janela.set_focus());
  let principal = ctx.tela(Tela::Principal);
  let trilho = ctx.tela(Tela::Trilho);
  let preferencias = || -> Value {
    std::fs::read_to_string(ctx.base.join("preferences.json")).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
  };
  let clicar = |v: &Vista, seletor: &str| avaliar(v, &format!("document.querySelector({}).click(); true", Value::from(seletor)));

  // 1. A janela abre e as telas atuais carregam, com o estado que veio do Rust.
  let aberta = esperar(|| ctx.janela.is_visible().unwrap_or(false));
  passo("a janela abre".into(), exigir(aberta, ctx.janela.title().unwrap_or_default()));
  for (t, v) in &ctx.telas {
    let pronto = match t {
      // Na tela pequena da CI o trilho fica recolhido e não lista as contas.
      Tela::Trilho => "document.querySelector('button[data-id=settings]') !== null && document.querySelectorAll('button').length >= 9",
      Tela::Rodape => "document.querySelector('#count').textContent === '4 contas abertas'",
      Tela::Principal => "document.querySelectorAll('#accounts .account').length === 4 && document.querySelector('#about-chrome').textContent !== '—'",
      Tela::Controles => "document.querySelector('#toggle').getAttribute('aria-expanded') === 'true'",
      Tela::VoltarAoGrid => "document.querySelector('#back-grid') !== null",
      Tela::Cartao(_) => "typeof PokeCards === 'object'",
      Tela::Bloqueio => "document.querySelector('#unlock-form').onsubmit !== null && window.poke !== undefined",
      Tela::Relatorio => "false", // Tem janela própria: ver o passo 11.
    };
    // A tela da senha não recebe estado, nem a cor escolhida pela pessoa.
    let cor = if *t == Tela::Bloqueio { "true" } else { "document.documentElement.dataset.palette !== undefined" };
    let js = format!("document.readyState === 'complete' && {cor} && ({pronto})");
    passo(format!("{} ({}): carrega e recebe o estado", t.rotulo(), t.arquivo()), ate(v, &js));
  }

  if auto.reler {
    // 2ª abertura: preferências e dados das contas voltaram.
    let r = avaliar(principal, "poke.command('state').then(s => ({ nomes: s.accounts.map(a => a.name), modo: s.viewMode, assistente: s.setupOpen, mudo: s.accounts[1].muted, ordem: s.order }))");
    let esperado = json!({ "nomes": NOMES, "modo": "colunas", "assistente": false, "mudo": true, "ordem": [1, 0, 2, 3] });
    passo("preferências voltam na segunda abertura".into(), r.and_then(|r| exigir(r == esperado, r.to_string())));
    let r = avaliar(principal, "poke.command('remote-test').then(s => s.remote, e => ({ erro: e.message }))");
    let r = r.and_then(|r| exigir(r["status"]["ok"] == true && auto.servico.recebeu("POST / ", "SEGREDO-do-teste").is_some(), r.to_string()));
    passo("o link cifrado abre na segunda abertura, e o aviso sai".into(), r);
    passo("novidades dispensadas não voltam na segunda abertura".into(), ate(principal, "document.querySelector('#about-news').hidden"));
    // Esta abertura é como o uso real: o navegador das contas aceita extensões porque a /hunt já estava importada e conferida.
    let r = ate_a_versao(&ctx.contas[1], "hunt", "1.1.0").and_then(|vezes| {
      for i in [0, 2, 3] {
        ate_a_versao(&ctx.contas[i], "hunt", "")?;
      }
      let e = avaliar(principal, "poke.command('state').then(s => s.hunt)")?;
      let tela = ate(principal, "document.querySelector('#hunt-conta-1').checked && document.querySelector('#hunt-version').textContent === 'v1.1.0'")?;
      exigir(e["loaded"] == json!([false, true, false, false]) && e["enabled"] == json!([false, true, false, false]), format!("{vezes} {e} {tela}"))
    });
    passo("no uso real, a /hunt importada e ligada na conta 2 volta só nela".into(), r);
    let r = ate_a_versao(&ctx.contas[2], "sniper", "").and_then(|_| {
      let lista = navegador::extensoes(&ctx.contas[2].webview)?;
      let pasta = ctx.base.join(r"extensoes\rotom-sniper").exists();
      let ligado = lista.iter().any(|e| e.nome.starts_with("Rotom Sniper") && e.ligada);
      let registro = avaliar(principal, "poke.command('log-read')")?;
      let anotou = registro.as_str().is_some_and(|t| t.contains("cópia antiga do Rotom Sniper saiu"));
      exigir(!pasta && !ligado && anotou, format!("pasta={pasta} ligado={ligado} anotou={anotou} {lista:?}"))
    });
    passo("a cópia antiga do Rotom Sniper sai da pasta do app e não roda no perfil em que ficou".into(), r);
    let instalada = ctx.base.join(r"extensoes\hunt-for-pokeidle");
    let r = ctx.telas.iter().map(|(_, v)| sem_suporte_a_extensoes(&v.webview, &instalada)).collect::<Result<Vec<_>, _>>();
    let r = r.and_then(|_| exigir(ctx.base.join("navegador-telas").is_dir(), "sem a pasta das telas"));
    passo("com a /hunt nas contas, as telas ficam num navegador sem extensões".into(), r);
  } else {
    // 2. Cliques nas telas chegam ao Rust e ao arquivo.
    let aberto = ate(principal, "document.querySelector('#setup').open");
    passo("assistente aparece na primeira abertura".into(), aberto);
    let r = clicar(principal, "#setup-skip").and_then(|_| ate(principal, "!document.querySelector('#setup').open"));
    passo("concluir o assistente grava as preferências".into(), r.and_then(|_| exigir(preferencias()["setupDone"] == true, preferencias()["setupDone"].to_string())));
  }

  // 3. As contas abrem no endereço do jogo, com a página sintética.
  for (i, v) in ctx.contas.iter().enumerate() {
    let r = ate(v, "location.origin === 'https://pokeidle.io' && document.readyState === 'complete' && document.body.dataset.sintetica === 'sim'");
    let n = auto.respostas.lock().ok().and_then(|l| l.get(i).map(|c| c.load(Ordering::SeqCst))).unwrap_or(0);
    passo(format!("conta {}: abre no endereço do jogo com a página sintética", i + 1), r.and_then(|d| exigir(n > 0, format!("{n} respostas sintéticas; {d}"))));
  }
  passo("as 4 contas aparecem prontas na barra".into(), ate(principal, "[...document.querySelectorAll('#accounts .status')].every(s => s.textContent === 'Pronta')"));

  // Uma medida nova a cada 3 s. Cada conta tem o próprio processo; o total passa da soma delas.
  let medidas = "poke.command('state').then(({ usage: u }) => { const soma = u?.accounts.reduce((s, a) => s + (a?.memory ?? NaN), 0); \
    return soma > 0 && u.accounts.every(a => a.memory > 0 && a.cpu >= 0) && u.total.memory > soma && u.total.cpu >= 0 && u.total.cpu <= 100 ? true : JSON.stringify(u); })";
  let r = ate(principal, medidas).and_then(|_| ate(ctx.tela(Tela::Rodape), "/^CPU \\d/.test(document.querySelector('#cpu').textContent) && /^RAM \\d.* MB$/.test(document.querySelector('#memory').textContent)"));
  passo("CPU e memória medidas no total e em cada conta".into(), r);

  // 4. Isolamento: todas guardam no mesmo endereço, e cada uma só vê o seu.
  let valor = |i: usize| format!("valor-da-conta-{}", i + 1);
  // Na segunda abertura, as páginas das contas guardam os rastros das extensões de mentira da gravação (guardado.rs).
  let rastros = if auto.reler { guardado::NO_RELER } else { guardado::NA_GRAVACAO };
  if !auto.reler {
    for (i, v) in ctx.contas.iter().enumerate() {
      let vazia = avaliar(v, LER_GUARDADO).and_then(|r| exigir(r == json!({ "cookie": "", "local": "", "banco": "" }), r.to_string()));
      passo(format!("conta {}: começa sem dados das outras", i + 1), vazia);
      let _ = avaliar(v, &guardar(&valor(i)));
    }
  }
  for (i, v) in ctx.contas.iter().enumerate() {
    passo(format!("conta {}: só enxerga os próprios dados", i + 1), so_o_dela(v, &valor(i), rastros[i]));
  }

  // 5. A página do jogo não alcança comandos; a tela alcança (controle: prova que o teste enxerga um "sim").
  let r = avaliar(principal, COMANDOS);
  let so_o_comando = |r: &Value| r["comando"] == "ACEITOU" && recusado(r, "plugin:window|close") && recusado(r, "plugin:event|listen");
  passo("controle: a tela alcança o comando do app, e só ele".into(), r.and_then(|r| exigir(so_o_comando(&r), r.to_string())));
  for (i, v) in ctx.contas.iter().enumerate() {
    let n = i + 1;
    let r = avaliar(v, COMANDOS).and_then(|r| exigir(["comando", "plugin:window|close", "plugin:event|listen"].iter().all(|c| recusado(&r, c)), r.to_string()));
    passo(format!("conta {n}: página do jogo não alcança comandos"), r);
    let r = avaliar(v, "typeof window.poke + ' ' + typeof window.__pokeReceber").and_then(|r| exigir(r == "undefined undefined", r.to_string()));
    passo(format!("conta {n}: página do jogo não recebe a ponte das telas"), r);

    // 6. Travas de navegação. Endereços .invalid não existem; o "SEGREDO" confere que só o nome do site é guardado.
    let aviso = |site: &str| format!("document.querySelectorAll('#accounts .status')[{i}].textContent === 'Site bloqueado nesta versão: {site}'");
    let tentar = |js: &str, site: &str| avaliar(v, js).and_then(|_| ate(principal, &aviso(site))).and_then(|_| ate(v, "location.origin === 'https://pokeidle.io'"));
    passo(format!("conta {n}: site de fora bloqueado"), tentar("location.href = 'https://fora.invalid/a?t=SEGREDO'; 1", "fora.invalid"));
    // A dica da barra é invisível sem o mouse: o que conta é o título e a mensagem.
    passo(format!("conta {n}: site bloqueado aparece no título da janela"), titulo(&format!("SITE BLOQUEADO na Conta {n}: fora.invalid | ")));
    if i == 0 {
      passo("site bloqueado aparece numa mensagem na tela".into(), mensagem("Conta 1: fora.invalid"));
    }
    passo(format!("conta {n}: janela nova bloqueada"), tentar("window.open('https://janela.invalid/a?t=SEGREDO'); 1", "janela.invalid"));
    let quadro = "const q = document.createElement('iframe'); q.src = 'http://tauri.localhost/index.html'; document.body.append(q); 1";
    passo(format!("conta {n}: quadro do jogo não abre as telas do app"), tentar(quadro, "tauri.localhost"));
    let r = avaliar(v, "window.close(); 1").map(|_| std::thread::sleep(Duration::from_secs(2))).and_then(|_| avaliar(v, "6 * 7"));
    passo(format!("conta {n}: continua viva depois de window.close()"), r.and_then(|r| exigir(r == 42, r.to_string())));
    passo(format!("conta {n}: não aceita arquivo arrastado de fora"), navegador::aceita_arraste_de_fora(&v.webview).and_then(|a| exigir(!a, "AllowExternalDrop")));
  }
  // 7. Leitura do jogo: cada conta mostra os números da própria página, e a conexão do jogo é vista abrir e cair. Aqui não há
  // servidor: a conexão falha de propósito, e as MENSAGENS do jogo só são conferidas com o jogo de verdade.
  let nomes = |a: &str| (1..=CONTAS).map(|n| format!("{a}{n}")).collect::<Vec<_>>();
  for (i, v) in ctx.contas.iter().enumerate() {
    let n = i + 1;
    let sessao = json!({ "ms": 3_600_000, "xpTreinador": n * 1000, "gold": n * 10, "abates": n }).to_string();
    let _ = avaliar(v, &format!("localStorage.setItem('nick', 'leitor{n}'); localStorage.setItem('sessao-hunt:leitor{n}', {}); 1", Value::from(sessao)));
  }
  // Pedir a seção faz uma consulta nova; a resposta aparece no estado seguinte.
  let lidos = json!(nomes("leitor").iter().zip(1..).map(|(nick, n)| json!([nick, n * 1000, n])).collect::<Vec<_>>());
  let mut vistos = Value::Null;
  esperar(|| {
    vistos = avaliar(principal, "poke.command('open-section', 'summary').then(s => s.accounts.map(a => [a.game?.nick, a.game?.summary?.xpH, a.game?.summary?.kills]))").unwrap_or_default();
    vistos == lidos
  });
  for (i, v) in ctx.contas.iter().enumerate() {
    let n = i + 1;
    passo(format!("conta {n}: números lidos da própria página"), exigir(vistos[i] == lidos[i], format!("{} esperava {}", vistos[i], lidos[i])));
    let abrir = "for (const u of ['wss://fora.invalid/x', 'wss://pokeidle.io/autoteste']) new WebSocket(u); 1";
    let mut conexoes = (0, 0);
    let r = avaliar(v, abrir).map(|_| esperar(|| {
      conexoes = ctx.nucleo().conexoes(i);
      conexoes == (1, 1)
    }));
    passo(format!("conta {n}: conexão do jogo é vista abrir e cair, e só ela"), r.and_then(|ok| exigir(ok, format!("{conexoes:?}"))));
    // Sem o jogo na página, a queda acima não vira o aviso "sem conexão" no meio dos passos seguintes.
    let _ = avaliar(v, "localStorage.removeItem('nick'); localStorage.removeItem('sessao-hunt:leitor' + LEITOR); document.querySelector('#app').remove(); 1".replace("LEITOR", &n.to_string()).as_str());
    passo(format!("conta {n}: a leitura não deixa nada guardado na página"), so_o_dela(v, &valor(i), rastros[i]));
  }
  let _ = clicar(principal, "#settings-close");

  let registro = avaliar(principal, "poke.command('log-read')");
  passo("registro tem o nome do site e nenhum segredo".into(), registro.and_then(|r| {
    let t = r.as_str().unwrap_or_default().to_string();
    exigir(t.contains("site bloqueado (fora.invalid)") && !t.contains("SEGREDO"), format!("{} caracteres", t.len()))
  }));

  if !auto.reler {
    // 8. O painel fica por cima do jogo, e volta a ficar embaixo ao fechar. Olha quem receberia o clique.
    let por_cima = |esperado: &str| -> Result<String, String> {
      let (conta, lugar) = navegador::quadro(&ctx.contas[0].webview)?;
      let (tela, _) = navegador::quadro(&principal.webview)?;
      let (x, y) = ((lugar.left + lugar.right) / 2, (lugar.top + lugar.bottom) / 2);
      let mut quem = None;
      let ok = esperar(|| {
        quem = sistema::quem_esta_por_cima(x, y, &[conta, tela]).map(|i| ["jogo", "painel"][i]);
        quem == Some(esperado)
      });
      exigir(ok, format!("em {x},{y}: {quem:?}, esperava {esperado}"))
    };
    passo("sem painel, o jogo recebe o clique".into(), por_cima("jogo"));
    let r = clicar(trilho, "button[data-id=settings]").and_then(|_| ate(principal, "!document.querySelector('#settings-panel').hidden"));
    passo("o trilho abre os Ajustes".into(), r);
    passo("com painel aberto, ele fica por cima do jogo".into(), por_cima("painel"));
    let r = clicar(principal, "#settings-close").map(|_| String::new());
    passo("painel fechado, o jogo recebe o clique de novo".into(), r.and_then(|_| por_cima("jogo")));

    // 9. O que a regra do jogo proíbe não existe para a tela e não grava nada.
    let antes = preferencias();
    // hunt-enabled funciona desde a volta da /hunt (sem importar, ele é recusado no passo dela); os proibidos dela são estes.
    let proibidos = ["torre-auto", "auto-hunt", "passe-auto", "ultra", "passe", "daily", "sniper-import", "sniper-enabled", "hunt-folder", "hunt-auto-update", "mobile-start", "mobile-actions-opt-in"];
    let r = avaliar(principal, &format!("Promise.all({:?}.map(n => poke.command(n, {{ id: 0, enabled: true }}).then(() => n + ':ACEITOU', e => n + ':' + e.message))).then(r => r.join('|'))", proibidos));
    passo("pedidos proibidos são recusados e nada é gravado".into(), r.and_then(|r| exigir(r.as_str().is_some_and(|t| t.split('|').all(|x| x.ends_with(PROIBIDO))) && preferencias() == antes, r.to_string())));

    // 10. Desligar uma conta fecha só ela; ligar de novo traz os dados dela.
    let r = avaliar(principal, "poke.command('enabled', { id: 2, enabled: false }).then(() => true)").and_then(|_| ate(&ctx.contas[2], "location.href === 'about:blank'"));
    passo("desligar a conta 3 fecha o jogo dela".into(), r.and_then(|_| ate(&ctx.contas[3], "location.origin === 'https://pokeidle.io'")));
    // Sem as travas (aqui, só a marca delas é retirada), o jogo não abre e a pessoa vê o motivo.
    let travas = &ctx.contas[2].protegida;
    travas.store(false, Ordering::SeqCst);
    let r = avaliar(principal, "poke.command('enabled', { id: 2, enabled: true }).then(() => true)").and_then(|_| titulo("JOGO NÃO ABERTO por falta de proteção: Conta 3 | "));
    passo("conta sem proteção aparece no título da janela".into(), r);
    passo("conta sem proteção aparece numa mensagem na tela".into(), mensagem("Conta 3: o jogo não foi aberto"));
    passo("conta sem proteção não abre o jogo".into(), avaliar(&ctx.contas[2], "location.href").and_then(|r| exigir(r == "about:blank", r.to_string())));
    travas.store(true, Ordering::SeqCst);
    let _ = avaliar(principal, "poke.command('enabled', { id: 2, enabled: false }).then(() => true)");
    let r = avaliar(principal, "poke.command('enabled', { id: 2, enabled: true }).then(() => true)").and_then(|_| ate(&ctx.contas[2], "document.body?.dataset.sintetica === 'sim'"));
    passo("religar a conta 3 traz os dados dela".into(), r.and_then(|_| so_o_dela(&ctx.contas[2], &valor(2), rastros[2])));

    // 11. Relatório flutuante: abre pelo trilho, troca de modo e fecha pelo X sem fechar o app.
    let relatorio = |mini: bool| -> Result<Arc<Relatorio>, String> {
      let mut achado = None;
      let modo = if mini { "mini" } else { "" };
      esperar(|| {
        achado = ctx.relatorio().filter(|r| avaliar(&r.vista, "document.readyState + document.body.className") == Ok(format!("complete{modo}").into()));
        achado.is_some()
      });
      achado.ok_or_else(|| "o relatório não apareceu neste modo".into())
    };
    let r = clicar(trilho, "button[data-id=report]").and_then(|_| relatorio(false)).and_then(|r| {
      ate(&r.vista, "document.querySelectorAll('#report-accounts .account-row').length === 4 && window.__pokeErros.length === 0")?;
      let (visivel, por_cima) = (r.janela.is_visible().unwrap_or(false), r.janela.is_always_on_top().unwrap_or(false));
      exigir(visivel && por_cima, format!("visível={visivel} por cima={por_cima}"))
    });
    passo("relatório flutuante abre com as 4 contas, por cima das outras janelas".into(), r);
    let r = relatorio(false).and_then(|r| clicar(&r.vista, "#report-mode")).and_then(|_| relatorio(true)).and_then(|r| {
      ate(&r.vista, "document.querySelectorAll('.mini-account').length === 4 && innerHeight === 28 && window.__pokeErros.length === 0")?;
      let (moldura, tamanho) = (r.janela.is_decorated().unwrap_or(true), r.janela.outer_size().map(|t| t.to_logical::<f64>(r.janela.scale_factor().unwrap_or(1.0))));
      exigir(!moldura && tamanho.as_ref().is_ok_and(|t| (t.height - 28.0).abs() < 1.0), format!("moldura={moldura} {tamanho:?}"))
    });
    passo("relatório mini é uma faixa sem moldura, com 28 pixels de altura".into(), r);
    let r = relatorio(true).and_then(|r| r.janela.close().map_err(|e| e.to_string())).and_then(|_| {
      let fechou = esperar(|| ctx.relatorio().is_none() && ctx.app.get_window("relatorio").is_none());
      let (p, aberta) = (preferencias(), ctx.janela.is_visible().unwrap_or(false));
      exigir(fechou && aberta && p["miniReport"] == true && p["reportBounds"]["mini"] == true, format!("fechou={fechou} app aberto={aberta} {}", p["reportBounds"]))
    });
    passo("fechar o relatório guarda o lugar dele e não fecha o app".into(), r);

    // 12. A janela de salvar do Windows abre; a CI faz o papel de quem desiste.
    let r = avaliar(principal, "window.__exportou = null; poke.command('history-export').then(r => { window.__exportou = r; }, e => { window.__exportou = e.message; }); 1").and_then(|_| {
      let (mut abriu, mut resposta) = (false, Value::Null);
      // Pede para fechar até a resposta chegar: a janela pode aparecer antes de estar pronta para obedecer.
      esperar(|| {
        abriu |= sistema::fechar_dialogo("Exportar histórico");
        resposta = avaliar(principal, "window.__exportou").unwrap_or_default();
        !resposta.is_null()
      });
      exigir(abriu && resposta == false, format!("abriu={abriu} resposta={resposta}"))
    });
    passo("exportar o histórico abre a janela de salvar, e desistir não grava".into(), r);

    let r = com_encerra(auto.saida.join("nao-existe.exe").to_string_lossy().into());
    passo("salvar e abrir no navegador desligam o COM ao terminar".into(), r);

    // 13. Notificação do Windows: a tela só recebe a resposta depois de o Windows aceitar, e ela fica na central dele.
    let r = avaliar(principal, "poke.command('notify-test').then(() => true, e => e.message)").and_then(|r| exigir(r == true, r.to_string())).and_then(|_| {
      let mut central = Ok(Vec::new());
      let ok = esperar(|| {
        central = notificacoes::na_central(ID);
        central.as_ref().is_ok_and(|l| l.iter().any(|t| t.contains("Teste: as notificações do Windows estão funcionando.")))
      });
      exigir(ok, format!("{central:?}"))
    });
    passo("a notificação de teste chega à central do Windows".into(), r);

    // 14. Avisos no celular: o caminho inteiro, com o cofre e a internet do Windows de verdade e um serviço falso.
    let mandar = |nome: &str, valor: Value| {
      let pedido = if valor.is_null() { format!("poke.command('{nome}')") } else { format!("poke.command('{nome}', {valor})") };
      avaliar(principal, &format!("{pedido}.then(s => s.remote, e => ({{ erro: e.message }}))"))
    };
    let r = mandar("remote-options", json!({ "channel": "telegram", "secret": "12345:SEGREDO_sintetico_0123456789" })).and_then(|_| mandar("remote-discover", Value::Null)).and_then(|r| {
      let (leu, mandou) = (auto.servico.recebeu("GET /bot12345:SEGREDO_sintetico_0123456789/getUpdates?", ""), auto.servico.recebeu("POST /bot12345:SEGREDO_sintetico_0123456789/sendMessage ", "\"chat_id\":\"777888\""));
      exigir(r["chat"] == "777888" && r["status"]["ok"] == true && leu.is_some() && mandou.is_some(), format!("{r}; leu={} mandou={}", leu.is_some(), mandou.is_some()))
    });
    passo("o chat do Telegram é encontrado e recebe um teste, no serviço falso".into(), r);
    let r = mandar("remote-options", json!({ "channel": "ntfy", "secret": LINK_FALSO })).and_then(|_| mandar("remote-test", Value::Null)).and_then(|r| {
      let recebido = auto.servico.recebeu("POST / ", "SEGREDO-do-teste").ok_or(format!("nada chegou; {r}"))?;
      let corpo: Value = serde_json::from_str(&recebido[2]).unwrap_or_default();
      let certo = corpo["message"] == "✅ Teste: os avisos do app vão chegar aqui." && recebido[1].to_lowercase().contains("content-type: application/json");
      exigir(certo && r["hasSecret"] == true && r["status"]["ok"] == true && !r.to_string().contains("SEGREDO"), format!("{r}; corpo certo={certo}"))
    });
    passo("o aviso de teste sai do app e chega ao serviço falso".into(), r);
    let r = avaliar(principal, "poke.command('period-test').then(() => true, e => e.message)").and_then(|r| {
      let chegou = auto.servico.recebeu("POST / ", "Resumo no celular").is_some();
      exigir(r == true && chegou, format!("{r}; chegou={chegou}"))
    });
    passo("o resumo de teste chega ao serviço falso".into(), r);
    let texto = std::fs::read_to_string(ctx.base.join("preferences.json")).unwrap_or_default();
    let guardado = preferencias()["remote"]["secret"].as_str().unwrap_or_default().to_string();
    let r = exigir(guardado.starts_with("enc:") && guardado.len() > 100 && !texto.contains("SEGREDO") && !texto.contains("ntfy.invalid"), format!("{} letras cifradas", guardado.len()));
    passo("o link dos avisos fica cifrado no arquivo".into(), r);
    let r = envio_sem_tls().and_then(|(r, vistos)| {
      let seguro = vistos.first() == Some(&0x16) && !String::from_utf8_lossy(&vistos).contains("SEGREDO");
      exigir(seguro && r == RespostaLeitura::SemConexao, format!("{r:?}; {} bytes, começo {:?}", vistos.len(), vistos.first()))
    });
    passo("sem conexão segura, o aviso não sai".into(), r);
    passo("desistir de um aviso derruba a conexão na hora".into(), cortar_na_conexao());
    passo("desistir à espera da resposta ou no meio dela derruba a conexão na hora".into(), cortar_na_resposta());
    passo("desistir no meio de muitos envios responde uma vez a cada um e solta tudo".into(), cortar_muitos());
    let desvio = Pedido { url: "https://ntfy.invalid/redireciona".into(), method: "POST", json: true, body: Some("{}".into()) };
    let r = internet::pedir(&desvio, Some(auto.servico.porta), &Arc::default());
    let seguiu = auto.servico.recebeu("GET /depois", "").or(auto.servico.recebeu("POST /depois", "")).is_some();
    passo("o envio não segue redirecionamento".into(), exigir(r == RespostaLeitura::Http { status: 302, corpo: Vec::new() } && !seguiu, format!("{r:?} seguiu={seguiu}")));

    // 15. Relatório de problema na área de transferência de verdade. O registro já tem sites bloqueados desta conferência.
    let dona = ctx.dona();
    let pedir = || avaliar(principal, "poke.command('problem-report-copy').then(() => true, e => e.message)");
    let r = pedir().and_then(|r| exigir(r == true, r.to_string())).and_then(|_| {
      let mut lido = String::new();
      esperar(|| {
        lido = sistema::texto_da_area(dona).unwrap_or_default();
        lido.starts_with("Relatório de problema do PokeIdle Multi")
      });
      let livre: Vec<&str> = ["invalid", "SEGREDO", "Sintética", "leitor", "http", "\\"].into_iter().filter(|t| lido.contains(t)).collect();
      exigir(lido.ends_with("Fim do relatório.") && lido.contains(": site bloqueado") && livre.is_empty(), format!("{} letras, texto livre: {livre:?}", lido.len()))
    });
    passo("o relatório de problema chega à área de transferência, sem texto livre".into(), r);
    const ANTES: &str = "texto que já estava na área: ação İ 👩‍👧";
    let r = sistema::copiar_para_area(dona, ANTES, || true).and_then(|_| {
      let (sem, falsa) = (sistema::copiar_para_area(Dona(0), "x", || true), sistema::copiar_para_area(Dona(1), "x", || true));
      let ocupada = sistema::com_area_ocupada(pedir)??;
      let depois = sistema::texto_da_area(dona)?;
      let recusou = ocupada.as_str().is_some_and(|t| t.starts_with("Não foi possível copiar o relatório"));
      exigir(sem.is_err() && falsa.is_err() && recusou && depois == ANTES, format!("sem dona: {sem:?}; dona falsa: {falsa:?}; ocupada: {ocupada}; ficou o anterior: {}", depois == ANTES))
    });
    passo("cópia recusada avisa a tela e não apaga o que já estava na área de transferência".into(), r);

    // 16. As novidades saem de dentro do programa: aqui não há arquivo nenhum ao lado dele.
    let r = ate(principal, "!document.querySelector('#about-news').hidden && document.querySelectorAll('#about-news li').length > 0")
      .and_then(|_| exigir(preferencias()["seenVersion"] == "", format!("vista antes de dispensar: {}", preferencias()["seenVersion"])))
      .and_then(|_| avaliar(principal, "document.querySelector('#about-news button').click(); true"))
      .and_then(|_| exigir(esperar(|| preferencias()["seenVersion"] == env!("CARGO_PKG_VERSION")), preferencias()["seenVersion"].to_string()));
    passo("as novidades desta versão aparecem, e só dispensar as marca como vistas".into(), r);

    // Outro programa mostra uma mensagem igual à pergunta de sair das lives: não é nossa, e ninguém responde por ela.
    let r = (|| {
      let texto = "Sair da Twitch e da Kick: mensagem de OUTRO programa";
      let mut outro = std::process::Command::new("powershell.exe")
        .args(["-NoProfile", "-Command", "Add-Type -AssemblyName System.Windows.Forms; [void][System.Windows.Forms.MessageBox]::Show($env:POKE_TEXTO, $env:POKE_TITULO)"])
        .env("POKE_TEXTO", texto)
        .env("POKE_TITULO", sistema::TITULO)
        .spawn()
        .map_err(|e| e.to_string())?;
      let apareceu = esperar_ate(60, || sistema::mensagem_de_outro(outro.id()));
      std::thread::sleep(Duration::from_secs(2)); // Quem lê as mensagens olha 5 vezes por segundo.
      let ficou = sistema::mensagem_de_outro(outro.id());
      let _ = outro.kill();
      let _ = outro.wait();
      let lida = mensagens.lock().is_ok_and(|l| l.iter().any(|t| t.contains("OUTRO programa")));
      exigir(apareceu && ficou && !lida, format!("apareceu={apareceu} ficou={ficou} lida={lida}"))
    })();
    passo("uma mensagem igual de outro programa não é lida nem fechada".into(), r);

    // 17. Lives: o caminho inteiro, da tela ao WebView2, com páginas falsas da Twitch e da Kick. Nenhum nome sai do computador.
    let erro_das_lives = |trecho: &str| {
      let mut estado = Value::Null;
      let ok = esperar(|| {
        estado = pedir_estado_das_lives(principal);
        estado["error"].as_str().is_some_and(|e| e.contains(trecho)) && ctx.lives().is_empty()
      });
      exigir(ok, format!("esperava {trecho}; {estado}; janelas: {}", ctx.lives().len()))
    };
    let live = abrir_oficial(ctx, principal, "canalsintetico").and_then(|r| {
      let pronta = esperar(|| janela_da_live(ctx).is_some_and(|l| l.3));
      let achada = janela_da_live(ctx).ok_or_else(|| format!("nenhuma janela; {r}"))?;
      let fim = esperar(|| avaliar_em(&achada.1, "window.__r?.fim === true") == Ok(true.into()));
      exigir(pronta && fim, format!("pronta={pronta} fim={fim} {}", pedir_estado_das_lives(principal)))?;
      Ok(achada)
    });
    let r = live.clone().and_then(|(_, wv, quadro, _)| {
      let pedidos = auto.vigia.pedidos();
      let paginas = pedidos.iter().filter(|p| p.0 == CANAL).count();
      let (mudos, primeiro) = (pedidos.iter().all(|p| p.1), pedidos.first().map(|p| p.0.clone()).unwrap_or_default());
      let antes = auto.vigia.antes_das_travas.lock().ok().and_then(|a| a.clone());
      let certo = antes == Some(("about:blank".into(), false)) && mudos && primeiro == CANAL && paginas == 2 && navegador::sem_som(&wv)?;
      let visivel = sistema::live_visivel(quadro);
      exigir(certo && !visivel, format!("antes das travas={antes:?} todos sem som={mudos} primeiro={primeiro} páginas={paginas} visível={visivel}"))
    });
    passo("a live só vai à rede com as travas prontas, sem som e escondida, e recarrega uma vez pela qualidade".into(), r);
    let r = live.clone().and_then(|(_, wv, ..)| {
      let pagina = avaliar_em(&wv, "({ ...window.__r, endereco: location.href })")?;
      let carga = pagina["carga"].as_str().ok_or("a página não disse a carga")?;
      let procurados = |nomes: &[String]| auto.vigia.procurados(&nomes.iter().map(String::as_str).collect::<Vec<_>>()).join(" ");
      let controles = [format!("controle-{carga}.ttvnw.net"), "soquete.ttvnw.net".into(), "antecipada.ttvnw.net".into()];
      let achou = esperar(|| procurados(&controles) == controles.join(" "));
      std::thread::sleep(Duration::from_secs(2));
      let filtrados: Vec<String> = SO_O_FILTRO.iter().map(|n| format!("{n}-{carga}.playback.live-video.net")).collect();
      let fugiram = procurados(&[&filtrados[..], &["fora.invalid".to_string(), format!("dados-{carga}.playback")]].concat());
      // Quem não chegou ao filtro não foi barrado por ele: sem isto, um roteiro que nem rodou pareceria bem guardado.
      let pedidos = auto.vigia.pedidos();
      let faltou: Vec<&String> = filtrados.iter().filter(|n| !pedidos.iter().any(|p| p.0.contains(n.as_str()))).collect();
      let quadros = pagina["quadros"].as_str().unwrap_or_default();
      let so_os_certos = quadros.contains("quadro") && quadros.contains("neto") && !quadros.contains("PROIBIDO");
      let certo = achou && faltou.is_empty() && fugiram.is_empty() && so_os_certos && pagina["endereco"] == CANAL;
      exigir(certo, format!("controles={} sem aviso ao filtro={faltou:?} fugiram={fugiram} {pagina}", procurados(&controles)))
    });
    passo("nada da live sai para fora da lista: página, quadros de outra origem, netos e trabalhadores".into(), r);
    let r = live.clone().and_then(|(_, wv, ..)| {
      let (pagina, comandos, dados) = (avaliar_em(&wv, "window.__r")?, avaliar_em(&wv, COMANDOS)?, avaliar_em(&wv, "document.cookie + typeof window.poke")?);
      let sem_ponte = comandos["semPonte"] == true || ["comando", "plugin:window|close", "plugin:event|listen"].iter().all(|c| recusado(&comandos, c));
      let negado = pagina["popup"] == "recusado" && pagina["permissao"] == "recusada 1" && pagina["servico"] == "recusado";
      exigir(sem_ponte && negado && dados == "undefined", format!("{pagina} {comandos} {dados}"))
    });
    passo("a live não abre janela, não ganha permissão, não instala trabalhador e não alcança comandos".into(), r);
    let r = live.clone().and_then(|(_, wv, ..)| {
      let qualidade = avaliar_em(&wv, "localStorage.getItem('video-quality')")?;
      // O vídeo está parado, e a página diz que ele toca: só o mundo separado vê a verdade.
      let mut lido = Value::Null;
      let certo = esperar(|| {
        lido = pedir_estado_das_lives(principal)["lives"][0]["status"].clone();
        lido == "pausado"
      });
      let chat = |esconder: bool| {
        ligar_lives(principal, esconder)?;
        let quer = if esconder { "none" } else { "block" };
        exigir(esperar(|| avaliar_em(&wv, "getComputedStyle(document.getElementById('chat')).display") == Ok(quer.into())), format!("chat não ficou {quer}"))
      };
      chat(true)?;
      chat(false)?;
      chat(true)?;
      exigir(certo && qualidade == r#"{"default":"160p30"}"#, format!("qualidade={qualidade} vídeo={lido}"))
    });
    passo("qualidade, leitura do vídeo e chat não dependem do que a página troca, e o chat vai e volta".into(), r);
    let r = live.and_then(|(_, wv, quadro, _)| {
      avaliar_em(&wv, "setTimeout(() => history.pushState({}, '', '/outrocanal'), 300); 1")?; // Depois de responder: a janela fecha na hora.
      let r = erro_das_lives("A live fechou ou travou depois de abrir.")?;
      exigir(!sistema::live_existe(quadro), r)
    });
    passo("a live que troca de endereço sem abrir outra página fecha e avisa".into(), r);
    let r = abrir_oficial(ctx, principal, "canalcomerro").and_then(|_| erro_das_lives("Não foi possível abrir a live.")).and_then(|_| {
      let registro = registro_das_lives(principal).join(" / "); // O motivo certo, e não uma janela que nem nasceu.
      exigir(registro.contains("o site respondeu com erro HTTP 404"), registro)
    });
    passo("live com erro do site não conta como aberta".into(), r);

    // O saldo, com botões à vista em todas as páginas. O relógio das lives anda de 5 em 5 s.
    let a_live = || pedir_estado_das_lives(principal)["lives"][0].clone();
    let combau = abrir_com_premio(ctx, auto, principal, NA_TWITCH, "canalcombau");
    let r = combau.clone().and_then(|_| {
      std::thread::sleep(Duration::from_secs(8));
      let (l, cliques) = (a_live(), auto.vigia.cliques());
      exigir(l["status"] == "pausado" && l["pontos"].is_null() && l["ultimoResgate"].is_null() && l["erro"] == "" && cliques.is_empty(), format!("{l} {cliques:?}"))
    });
    passo("recompensas vêm desligadas: com o baú à vista, nada lê o saldo nem clica".into(), r);
    let r = combau.clone().and_then(|_| {
      ligar_recompensas(principal, false, &["mostrarPontos"])?;
      let ok = esperar(|| a_live()["pontos"] == 1234);
      exigir(ok && auto.vigia.cliques().is_empty(), format!("{} {:?}", a_live(), auto.vigia.cliques()))
    });
    passo("o saldo ligado mostra o número da página e não clica em nada".into(), r);
    let r = combau.and_then(|wv| {
      // A thread das janelas fica ocupada: quando a opção desliga, o script já saiu do app e ainda não chegou à página.
      let ((dono, licenca), (soltar, ocupada), (tx, rx)) = (Licenca::nova(), mpsc::channel::<()>(), mpsc::channel());
      ctx.app.run_on_main_thread(move || ocupada.recv_timeout(Duration::from_secs(5)).unwrap_or_default()).map_err(|e| e.to_string())?;
      navegador::script_da_live(&wv, "document.getElementById('saldo').click(); 1".into(), move || licenca.vale(), Box::new(move |r| tx.send(r.is_some()).unwrap_or_default()));
      drop(dono);
      drop(soltar);
      let rodou = rx.recv_timeout(Duration::from_secs(10)).map_err(|e| e.to_string())?;
      std::thread::sleep(Duration::from_secs(1));
      exigir(!rodou && auto.vigia.cliques().is_empty(), format!("rodou={rodou} {:?}", auto.vigia.cliques()))
    });
    passo("desligar a opção cancela o script que ainda não chegou à página".into(), r);
    let r = [(NA_TWITCH, "canalpago"), (("kick", "slug"), "canalcomdaily")].into_iter().try_fold(String::new(), |antes, (onde, canal)| {
      abrir_com_premio(ctx, auto, principal, onde, canal)?;
      ligar_recompensas(principal, false, &["mostrarPontos"])?;
      for quais in [&["autoBau"][..], &["dailyKick"], &["autoBau", "mostrarPontos", "dailyKick"]] {
        let r = ligar_recompensas(principal, false, quais)?;
        exigir(r["erro"] == NAO_DISPONIVEL, format!("{canal} {quais:?} {r}"))?;
      }
      std::thread::sleep(Duration::from_secs(12)); // Mais de duas voltas do relógio das lives.
      let (e, cliques) = (pedir_estado_das_lives(principal), auto.vigia.cliques());
      let l = &e["lives"][0];
      let desligados = e["autoBau"] == false && e["dailyKick"] == false && e["mostrarPontos"] == true;
      exigir(desligados && l["status"] == "pausado" && l["ultimoResgate"].is_null() && l["bauPronto"] == false && cliques.is_empty(), format!("{antes}{canal} {e} {cliques:?}; "))
    });
    passo("o baú e o Daily não ligam, e nenhum botão é clicado, nem o grátis nem o pago".into(), r);
    let r = abrir_com_premio(ctx, auto, principal, NA_TWITCH, "canalcombau").and_then(|wv| {
      let antes = janela_da_live(ctx).map(|l| l.0);
      avaliar_em(&wv, "setTimeout(() => { for (;;); }, 300); 1")?; // Depois de responder.
      let voltou = esperar_ate(90, || janela_da_live(ctx).is_some_and(|l| Some(l.0) > antes && l.3));
      let registro = registro_das_lives(principal).join(" / ");
      pedir_lives(principal, "lives-app-close", json!({ "platform": "twitch", "channel": "canalcombau" }))?;
      let fechou = esperar(|| ctx.lives().is_empty());
      exigir(voltou && fechou && registro.contains("Tentando de novo"), format!("voltou={voltou} fechou={fechou} {registro}"))
    });
    passo("a página que trava fecha a live, que abre de novo uma vez".into(), r);

    let r = abrir_entrada(ctx, principal, "twitch").and_then(|(ficha, wv, quadro)| {
      let mut endereco = Value::Null;
      let chegou = esperar(|| {
        endereco = avaliar_em(&wv, "location.href").unwrap_or_default();
        endereco == "https://id.twitch.tv/fim"
      });
      let mut titulo = String::new();
      let nome = esperar(|| {
        titulo = ctx.app.get_window(&format!("live-janela-{ficha}")).and_then(|j| j.title().ok()).unwrap_or_default();
        titulo == "id.twitch.tv · Lives"
      });
      avaliar_em(&wv, "location.href = 'https://pagina.fora.invalid/entrada?t=SEGREDO'; 1")?;
      std::thread::sleep(Duration::from_secs(2));
      let (ficou, fugiu) = (avaliar_em(&wv, "location.href")?, auto.vigia.procurados(&["pagina.fora.invalid"]));
      exigir(chegou && nome && ficou == "https://id.twitch.tv/fim" && fugiu.is_empty() && sistema::live_visivel(quadro), format!("{endereco} título={titulo} ficou={ficou} fugiu={fugiu:?}"))
    });
    passo("a entrada segue as páginas de login permitidas e não sai delas".into(), r);
    let r = (0..12).try_fold(Vec::new(), |mut quadros, n| {
      let (ficha, _, quadro) = abrir_entrada(ctx, principal, if n % 2 == 0 { "kick" } else { "twitch" })?;
      quadros.push(quadro);
      ctx.app.get_window(&format!("live-janela-{ficha}")).ok_or("sem janela")?.close().map_err(|e| e.to_string())?; // Como a pessoa, no X.
      let limpo = esperar(|| ctx.lives().is_empty() && ctx.saindo.quais().is_empty() && !sistema::live_existe(quadro));
      exigir(limpo, format!("volta {n}: {} na lista, {} saindo", ctx.lives().len(), ctx.saindo.quais().len()))?;
      Ok::<_, String>(quadros)
    });
    let r = r.and_then(|q| exigir(q.iter().all(|q| !sistema::live_existe(*q)), format!("{} janelas", q.len())).and_then(|d| {
      let e = pedir_estado_das_lives(principal);
      exigir(e["error"] == "", format!("{d} {}", e["error"]))
    }));
    passo("fechar a entrada várias vezes não deixa janela para trás nem vira erro".into(), r);

    // Uma janela que o Windows se recusa a destruir (o mesmo gancho que segura as contas) no meio de um "Sair".
    let r = abrir_entrada(ctx, principal, "kick").and_then(|(_, wv, quadro)| {
      avaliar_em(&wv, &guardar("SEGREDO-das-lives"))?;
      let (tx, rx) = mpsc::channel();
      let h = quadro.janela;
      ctx.app.run_on_main_thread(move || {
        let _ = tx.send(sistema::proteger_quadro(windows::Win32::Foundation::HWND(h as *mut _)).is_ok());
      }).map_err(|e| e.to_string())?;
      exigir(rx.recv_timeout(Duration::from_secs(5)) == Ok(true), "o gancho não ligou")?;
      let presa = sair_das_lives(principal);
      let (existe, visivel) = (sistema::live_existe(quadro), sistema::live_visivel(quadro));
      sistema::soltar_quadro(h);
      let saiu = esperar(|| !sistema::live_existe(quadro) && ctx.saindo.quais().is_empty()); // O app insiste sozinho.
      let presa = presa?;
      let certo = presa["logoutStatus"] == "failed" && presa["error"].as_str().is_some_and(|e| e.contains("Não foi possível limpar"));
      exigir(certo && existe && !visivel && saiu, format!("{presa}; existe={existe} visível={visivel} saiu depois={saiu}"))
    });
    passo("com uma janela presa, sair das lives diz que não conseguiu, e ela fica fora da tela".into(), r);
    let r = abrir_entrada(ctx, principal, "kick").and_then(|(_, wv, quadro)| {
      let antes = avaliar_em(&wv, LER_GUARDADO)?;
      let saiu = sair_das_lives(principal)?;
      let fechou = !sistema::live_existe(quadro);
      let (_, wv, _) = abrir_entrada(ctx, principal, "kick")?;
      let depois = avaliar_em(&wv, LER_GUARDADO)?;
      ligar_lives(principal, false)?;
      let vazio = depois == json!({ "cookie": "", "local": "", "banco": "" });
      exigir(antes["cookie"] == "conta=SEGREDO-das-lives" && saiu["logoutStatus"] == "done" && fechou && vazio, format!("{} fechou={fechou} depois={depois}", saiu["logoutStatus"]))
    });
    let r = r.and_then(|d| ctx.contas.iter().enumerate().try_for_each(|(i, v)| so_o_dela(v, &valor(i), rastros[i]).map(drop)).map(|_| d));
    passo("sair das lives fecha a janela, apaga os dados delas e não mexe nos das contas".into(), r);
    let _ = pedir_lives(principal, "lives-app-config", json!({ "acceptedRisk": false, "enabled": false, "quality160": false, "max": 1 }));
    ctx.nucleo().rede(0, "Network.webSocketClosed", r#"{"requestId":"autoteste-lives"}"#);

    // A /hunt de mentira num Chrome de mentira: importar, ligar numa conta pela tela, trocar de versão à mão, desligar e
    // remover. O Rotom Sniper é recusado em todos os caminhos.
    let (conta4, conta2, conta3) = (&ctx.contas[3], &ctx.contas[1], &ctx.contas[2]);
    let instalada = ctx.base.join(r"extensoes\hunt-for-pokeidle");
    let ligar = |id: usize, liga: bool| {
      let r = pedir_extensao(principal, "hunt-enabled", json!({ "id": id, "enabled": liga }))?;
      exigir(r["erro"].is_null(), r.to_string())
    };
    let importar = |versao: &str| auto.instalar(HUNT, versao, &SO_O_JOGO).and_then(|_| pedir_extensao(principal, "hunt-import", Value::Null));
    let r = ctx.contas.iter().try_for_each(|v| navegador::extensoes(&v.webview).and_then(|l| exigir(l.is_empty(), format!("{l:?}")).map(drop)));
    let r = r.and_then(|_| pedir_extensao(principal, "hunt-enabled", json!({ "id": 3, "enabled": true })));
    passo("sem importar, nenhuma conta tem extensão, e não dá para ligar".into(), r.and_then(|r| exigir(r["erro"].as_str().is_some_and(|e| e.contains("Importe")), r.to_string())));
    // No mesmo Chrome, um Sniper com o nome da /hunt e versão maior: só a do ID da loja da /hunt entra.
    let r = auto.instalar(SNIPER_DISFARCADO, "9.9.0", &SO_O_JOGO).and_then(|_| importar("1.0.0")).and_then(|r| {
      ctx.contas.iter().try_for_each(|v| sem_extensao(&v.webview))?;
      let nenhuma = Value::from(vec![false; 4]);
      exigir(r["installed"] == true && r["version"] == "1.0.0" && r["enabled"] == nenhuma && r["loaded"] == nenhuma, r.to_string())
    });
    passo("importar do navegador pega só a /hunt da loja e não a liga em nenhuma conta".into(), r);
    // A pasta escolhida à mão não existe mais; no Chrome, na pasta do ID da /hunt e com o nome dela, um Sniper com as permissões
    // e o trabalhador dele é recusado, e a 1.0.0 continua.
    let r = avaliar(principal, "poke.command('hunt-folder').then(() => 'ACEITOU', e => e.message)").and_then(|pasta| {
      let disfarce = json!({ "update_url": "https://clients2.google.com/service/update2/crx", "manifest_version": 3, "name": HUNT.1, "version": "1.0.1",
        "permissions": ["storage", "tabs"], "host_permissions": SO_O_JOGO, "background": { "service_worker": "contexto.js" },
        "content_scripts": [{ "matches": SO_O_JOGO, "js": ["contexto.js"], "run_at": "document_start" }] });
      let onde = auto.navegadores().join(r"LOCALAPPDATA\Google\Chrome\User Data\Default\Extensions").join(HUNT.2);
      let _ = std::fs::remove_dir_all(&onde);
      escrever_manifesto(&onde.join("1.0.1_0"), SNIPER_NO_ID_DA_HUNT, &disfarce)?;
      let r = pedir_extensao(principal, "hunt-import", Value::Null)?;
      ctx.contas.iter().try_for_each(|v| sem_extensao(&v.webview))?;
      let recusado = r["erro"].as_str().is_some_and(|e| e.starts_with("Recusada: "));
      let ficou = avaliar(principal, "poke.command('state').then(s => s.hunt.version)")?;
      exigir(pasta == PROIBIDO && recusado && ficou == "1.0.0", format!("pasta={pasta} sniper={r} ficou={ficou}"))
    });
    passo("a pasta escolhida à mão não existe mais, e um Sniper com o ID e o nome da /hunt é recusado".into(), r);
    let antes = preferencias();
    let r = avaliar(principal, "Promise.all(['sniper-import', 'sniper-folder', 'sniper-enabled', 'sniper-remove', 'sniper-cockpit', 'hunt-auto-update'].map(n => poke.command(n, n === 'sniper-enabled' ? { id: 3, enabled: true } : undefined).then(() => n + ':ACEITOU', e => n + ':' + e.message))).then(r => r.join('|'))");
    let r = r.and_then(|r| {
      let recusados = r.as_str().is_some_and(|t| t.split('|').all(|x| x.ends_with(PROIBIDO)));
      exigir(recusados && preferencias() == antes && !ctx.base.join(r"extensoes\rotom-sniper").exists(), r.to_string())
    });
    passo("o Rotom Sniper é recusado: os pedidos dele não existem, e nada muda".into(), r);
    // Pela tela: o interruptor da conta 4 no painel da /hunt.
    let r = clicar(principal, "#hunt-conta-3").and_then(|_| ate_a_versao(conta4, "hunt", "1.0.0")).and_then(|vezes| {
      for v in &ctx.contas[..3] {
        sem_extensao(&v.webview)?;
        exigir(rastro(&v.webview, "hunt")[0] == "", "entrou em outra conta")?;
      }
      let tela = ate(principal, "document.querySelector('#hunt-conta-3').checked && document.querySelector('#hunt-conta-3 ~ small').textContent === 'carregada nesta conta'")?;
      Ok(format!("{vezes} {tela} {:?}", navegador::extensoes(&conta4.webview)))
    });
    passo("ligada na conta 4 pela tela, a extensão roda só nela, como extensão e com o rastro na página dela".into(), r);
    let r = avaliar(conta4, "location.href = 'https://accounts.google.com/entrar'; 1").and_then(|_| {
      ate(conta4, "location.host === 'accounts.google.com' && document.readyState === 'complete' && document.body?.dataset.sintetica === 'sim'")?;
      std::thread::sleep(Duration::from_secs(1));
      let no_login = rastro(&conta4.webview, "hunt");
      avaliar(conta4, "location.href = 'https://pokeidle.io/'; 1")?;
      // As telas: num navegador (pasta) só delas, criado sem suporte a extensões.
      let telas = ctx.base.join("navegador-telas").is_dir();
      let nas_telas = ctx.telas.iter().map(|(_, v)| sem_suporte_a_extensoes(&v.webview, &instalada)).collect::<Result<Vec<_>, _>>();
      let (_, wv, quadro) = abrir_entrada(ctx, principal, "kick")?;
      let (na_entrada, na_live) = (rastro(&wv, "hunt"), sem_suporte_a_extensoes(&wv, &instalada));
      pedir_lives(principal, "lives-app-config", json!({ "acceptedRisk": false, "enabled": false, "quality160": false, "max": 1 }))?;
      let fechou = ctx.lives().is_empty() || {
        ctx.app.get_window(&format!("live-janela-{}", quadro.ficha)).map(|j| j.close());
        esperar(|| ctx.lives().is_empty())
      };
      exigir(no_login[0] == "" && na_entrada[0] == "" && telas && nas_telas.is_ok() && na_live.is_ok() && fechou,
        format!("login={no_login} entrada={na_entrada} telas={telas} {nas_telas:?} live={na_live:?} fechou={fechou}"))
    });
    passo("a extensão não entra na página de login, nem nas telas, nem no navegador das lives".into(), r);
    let r = ate_a_versao(conta4, "hunt", "1.0.0").and_then(|_| {
      let r = [
        std::fs::write(instalada.join("contexto.js"), "x"),
        std::fs::remove_file(instalada.join("manifest.json")),
        std::fs::rename(&instalada, ctx.base.join("levada")),
      ];
      exigir(r.iter().all(|r| r.is_err()), format!("{r:?}"))
    });
    passo("com a extensão em uso, ninguém troca nem apaga os arquivos dela".into(), r);
    let r = ate_a_versao(conta4, "hunt", "1.0.0").and_then(|antes| {
      let r = importar("1.1.0")?;
      // A escolha era da 1.0.0: a nova volta desligada, e a página da conta 4 recarrega sem a antiga.
      ate_a_versao(conta4, "hunt", "")?;
      sem_extensao(&conta4.webview)?;
      let nenhuma = Value::from(vec![false; 4]);
      let desligada = r["version"] == "1.1.0" && r["enabled"] == nenhuma && r["loaded"] == nenhuma && preferencias()["hunt"]["enabled"][3] == false;
      ligar(3, true)?;
      let depois = ate_a_versao(conta4, "hunt", "1.1.0")?;
      exigir(desligada && depois > antes, format!("rodou {antes} e depois {depois} vezes; {r}"))
    });
    passo("a versão nova, importada à mão, toma o lugar da antiga e volta desligada até ligar de novo".into(), r);
    let r = auto.instalar(HUNT, "1.2.0", &["https://pokeidle.io/*", "https://accounts.google.com/*"]).and_then(|_| pedir_extensao(principal, "hunt-import", Value::Null)).and_then(|r| {
      ate_a_versao(conta4, "hunt", "1.1.0")?;
      exigir(r["erro"].as_str().is_some_and(|e| e.starts_with("Recusada: ") && e.contains("accounts.google.com")), r.to_string())
    });
    passo("a versão que pede as páginas de login é recusada, e a boa continua".into(), r);
    // Pelo painel "Por conta", com a conta 4 escolhida nele.
    let por_conta = |liga: bool| -> Result<String, String> {
      clicar(principal, "#pa-picker > :nth-child(4)")?;
      ate(principal, &format!("document.querySelector('#pa-picker > :nth-child(4)').getAttribute('aria-pressed') === 'true' && document.querySelector('#rust-hunt-conta').checked === {}", !liga))?;
      clicar(principal, "#rust-hunt-conta")?;
      ate(principal, &format!("document.querySelector('#rust-hunt-conta').checked === {liga} && !document.querySelector('#rust-hunt-conta').disabled"))
    };
    let r = ate_a_versao(conta4, "hunt", "1.1.0").and_then(|antes| {
      por_conta(false)?;
      ate_a_versao(conta4, "hunt", "")?;
      sem_extensao(&conta4.webview)?;
      exigir(preferencias()["hunt"]["enabled"][3] == false, preferencias()["hunt"].to_string())?;
      por_conta(true)?;
      let depois = ate_a_versao(conta4, "hunt", "1.1.0")?;
      exigir(depois > antes && preferencias()["hunt"]["enabled"][3] == true, format!("rodou {antes} e depois {depois} vezes"))
    });
    passo("desligar pelo painel Por conta tira a extensão da conta, e ligar de novo a traz de volta".into(), r);
    let r = ate_a_versao(conta4, "hunt", "1.1.0").and_then(|antes| {
      let r = pedir_extensao(principal, "hunt-remove", Value::Null)?;
      ate_a_versao(conta4, "hunt", "")?;
      sem_extensao(&conta4.webview)?;
      let sumiu = !instalada.exists();
      let de_novo = importar("1.1.0")?;
      let desligada = de_novo["enabled"][3] == false && rastro(&conta4.webview, "hunt")[0] == "";
      ligar(3, true)?;
      let depois = ate_a_versao(conta4, "hunt", "1.1.0")?;
      // O rastro fica na página da conta (localStorage do jogo), não na extensão: remover não o apaga.
      exigir(r["installed"] == false && sumiu && desligada && depois > antes, format!("sumiu={sumiu} volta desligada={desligada}; rodou {antes} e depois {depois} vezes"))
    });
    passo("remover tira a extensão da conta e do disco, e importar de novo não a liga".into(), r);
    let r = sniper_antigo_no_perfil(ctx, conta3).and_then(|antes| {
      ligar(2, true)?;
      ate_a_versao(conta3, "sniper", "")?;
      ate_a_versao(conta3, "hunt", "1.1.0")?;
      let lista = navegador::extensoes(&conta3.webview)?;
      let desligado = lista.iter().any(|e| e.nome.starts_with("Rotom Sniper") && !e.ligada);
      ligar(2, false)?;
      exigir(desligado, format!("antes: {antes}; {lista:?}"))
    });
    passo("um Rotom Sniper que ficou no perfil da conta é desligado ao acertar a /hunt nela".into(), r);
    let r = ligar(3, false).and_then(|_| ligar(1, true)).and_then(|_| ate_a_versao(conta2, "hunt", "1.1.0")).and_then(|_| {
      ate_a_versao(conta4, "hunt", "")?;
      let (na_1, na_3) = (rastro(&ctx.contas[0].webview, "hunt"), rastro(&conta3.webview, "hunt"));
      exigir(na_1[0] == "" && na_3[0] == "" && preferencias()["hunt"]["enabled"] == json!([false, true, false, false]), format!("{na_1} {na_3} {}", preferencias()["hunt"]))
    });
    passo("cada conta tem a sua escolha: ligada só na conta 2".into(), r);

    // 18. Senha do app: trava, recusa a errada, abre com a certa e sai. Termina sem senha, para a segunda abertura.
    let porta = ctx.tela(Tela::Bloqueio);
    let quadros = navegador::quadro(&ctx.contas[0].webview).and_then(|(conta, lugar)| Ok((conta, navegador::quadro(&porta.webview)?.0, (lugar.left + lugar.right) / 2, (lugar.top + lugar.bottom) / 2)));
    let recebe_o_clique = |esperado: &str| -> Result<String, String> {
      let (conta, senha, x, y) = quadros.clone()?;
      let mut quem = None;
      let ok = esperar(|| {
        quem = sistema::quem_esta_por_cima(x, y, &[conta, senha]).map(|i| ["jogo", "senha"][i]);
        quem == Some(esperado)
      });
      exigir(ok, format!("em {x},{y}: {quem:?}, esperava {esperado}"))
    };
    let arquivo_da_senha = ctx.base.join("password-lock.json");
    let salvar = "poke.command('password-save', { current: '', password: 'SEGREDO-da-porta', confirmation: 'SEGREDO-da-porta', minutes: 0 }).then(() => poke.command('password-now')).then(() => true, e => e.message)";
    let r = avaliar(principal, salvar).and_then(|r| exigir(r == true && ctx.nucleo().bloqueado(), r.to_string())).and_then(|_| recebe_o_clique("senha")).and_then(|_| {
      let r = avaliar(principal, "poke.command('state').then(() => 'ACEITOU', e => e.message)")?;
      exigir(r == "Aplicativo bloqueado.", r.to_string())
    });
    passo("a senha trava o app, e só a tela dela recebe o clique".into(), r);
    let digitar = |senha: &str| avaliar(porta, &format!("document.querySelector('#unlock-input').value = {}; document.querySelector('#unlock-form').requestSubmit(); 1", Value::from(senha)));
    let r = digitar("SEGREDO-errado").and_then(|_| ate(porta, "document.querySelector('#unlock-error').textContent === 'Senha incorreta. Aguarde 1 s.'")).and_then(|_| {
      exigir(ctx.nucleo().bloqueado(), "abriu com a senha errada")?;
      std::thread::sleep(Duration::from_millis(1_500));
      digitar("SEGREDO-da-porta")?;
      exigir(esperar(|| !ctx.nucleo().bloqueado()), "não abriu com a senha certa")?;
      recebe_o_clique("jogo")
    });
    passo("travado, a senha errada não abre e a certa abre".into(), r);
    let destravar = || digitar("SEGREDO-da-porta").and_then(|_| exigir(esperar(|| !ctx.nucleo().bloqueado()), "não destravou"));
    let completo = || exigir(esperar(|| ctx.nucleo().bloqueio_completo()), "o bloqueio não ficou completo");

    // A janela de salvar é pedida e o app trava em seguida: ela costuma nem ter aparecido ainda.
    let r = avaliar(principal, "window.__exportou = null; poke.command('history-export').then(r => { window.__exportou = r; }, e => { window.__exportou = e.message; }); poke.command('password-now').catch(() => {}); 1").and_then(|_| {
      completo()?;
      let mut resposta = Value::Null;
      esperar(|| {
        resposta = avaliar(principal, "window.__exportou").unwrap_or_default();
        !resposta.is_null()
      });
      std::thread::sleep(Duration::from_secs(2));
      let ficou = sistema::dialogo_visivel("Exportar histórico");
      exigir(resposta == "Aplicativo bloqueado." && !ficou && ctx.nucleo().bloqueio_completo(), format!("resposta={resposta} ficou={ficou}"))
    });
    passo("travar fecha a janela de salvar que ainda ia aparecer".into(), r);

    // Outro programa segura a área de transferência, a cópia do relatório espera por ele, e o app trava nesse meio-tempo.
    let r = destravar().and_then(|_| sistema::copiar_para_area(dona, ANTES, || true)).and_then(|_| {
      sistema::com_area_ocupada(|| {
        avaliar(principal, "window.__copiou = null; poke.command('problem-report-copy').then(() => { window.__copiou = 'COPIOU'; }, e => { window.__copiou = e.message; }); 1")?;
        std::thread::sleep(Duration::from_millis(100));
        ctx.nucleo().comando(Tela::Principal, "password-now", None).map(|_| ())
      })??;
      completo()?;
      std::thread::sleep(Duration::from_secs(1));
      let (resposta, ficou) = (avaliar(principal, "window.__copiou")?, sistema::texto_da_area(dona)?);
      exigir(resposta == "Aplicativo bloqueado." && ficou == ANTES, format!("resposta={resposta} ficou o anterior={}", ficou == ANTES))
    });
    passo("uma cópia atrasada não muda a área de transferência depois de travar".into(), r);

    // Um aviso preso no serviço e a janela do app ocupada por 2 s: a conexão cai antes de a janela conseguir esconder as contas.
    let quadro = ctx.contas[0].quadro();
    let r = destravar().and_then(|_| avaliar(principal, "poke.command('notify-test').then(() => true, e => e.message)")).and_then(|r| {
      exigir(r == true, r.to_string())?;
      exigir(esperar(|| notificacoes::na_central(ID).is_ok_and(|l| l.iter().any(|t| t.contains("Teste: ")))), "a notificação não chegou à central")?;
      auto.servico.segurar.store(true, Ordering::SeqCst);
      avaliar(principal, "poke.command('remote-test').catch(() => {}); 1")?;
      let presas = || auto.servico.presas.lock().map(|p| (p.0, p.1.first().copied())).unwrap_or_default();
      exigir(esperar(|| presas().0 == 1) && presas().1.is_none(), "o aviso não ficou preso")?;
      let (avisar, ocupada) = mpsc::channel();
      let livre = Arc::new(Mutex::new(None));
      let quando = livre.clone();
      ctx.app.run_on_main_thread(move || {
        let _ = avisar.send(());
        std::thread::sleep(Duration::from_secs(2));
        *quando.lock().unwrap_or_else(|e| e.into_inner()) = Some(Instant::now());
      }).map_err(|e| e.to_string())?;
      ocupada.recv_timeout(Duration::from_secs(10)).map_err(|e| e.to_string())?;
      let travou = Instant::now();
      ctx.nucleo().comando(Tela::Principal, "password-now", None)?; // Pela tela, o pedido esperaria a janela.
      let caiu = esperar(|| presas().1.is_some());
      auto.servico.segurar.store(false, Ordering::SeqCst);
      completo()?;
      let livre = livre.lock().map(|l| *l).unwrap_or_default();
      let (corte, janela) = (presas().1.map(|t| t - travou), livre.map(|t| t.saturating_duration_since(travou)));
      exigir(caiu && corte.zip(janela).is_some_and(|(c, j)| c < j), format!("a conexão caiu em {corte:?}, a janela ficou livre em {janela:?}"))
    });
    auto.servico.segurar.store(false, Ordering::SeqCst);
    passo("travar derruba o aviso ao celular antes de mexer na janela".into(), r);
    let mut central = Ok(Vec::new());
    let limpa = esperar(|| {
      central = notificacoes::na_central(ID);
      // Os que nascem com o app travado saem sem detalhe, e podem estar lá.
      central.as_ref().is_ok_and(|l| l.iter().all(|t| t == "PokeIdle MultiHá uma atualização de atividade no aplicativo."))
    });
    passo("travar tira da central do Windows os avisos com detalhe".into(), exigir(limpa && ctx.nucleo().bloqueado(), format!("{central:?}")));
    // Escondida de verdade, nem com um pedido de foco nem com outro tamanho de janela a conta volta. E o jogo continua.
    let r = quadro.and_then(|quadro| {
      let _ = ctx.contas[0].webview.set_focus();
      let tamanho = ctx.janela.inner_size().map_err(|e| e.to_string())?;
      let _ = ctx.janela.set_size(tauri::PhysicalSize::new(tamanho.width + 40, tamanho.height + 40));
      std::thread::sleep(Duration::from_millis(1_500));
      let escondidas = sistema::escondido(quadro) && ctx.nucleo().bloqueio_completo();
      let _ = ctx.janela.set_size(tamanho);
      let r = avaliar(&ctx.contas[0], "(async () => { const t = performance.now(); for (let i = 0; i < 10; i++) await new Promise(ok => setTimeout(ok, 50)); \
        const quadros = await Promise.race([new Promise(ok => requestAnimationFrame(() => ok(true))), new Promise(ok => setTimeout(() => ok(false), 1000))]); \
        return { visivel: document.visibilityState, foco: document.hasFocus(), ms: Math.round(performance.now() - t), quadros }; })()")?;
      exigir(escondidas && r["visivel"] == "visible" && r["foco"] == false && r["ms"].as_f64().is_some_and(|ms| ms < 5_000.0), format!("escondidas={escondidas} {r}"))
    });
    passo("travadas, as contas ficam escondidas, sem teclado, e continuam rodando".into(), r);
    // Com "ocultar jogos" ligado, voltar para a tela mostraria de novo as contas. Travado, não pode: nem ao desfazer o
    // minimizar, nem pela segunda abertura do programa com a janela na bandeja, que passa pelo mesmo caminho do ícone.
    let economia = |liga: bool| avaliar(principal, &format!("poke.command('hidden-economy', {liga}).then(s => s.hiddenEconomy, e => e.message)")).and_then(|r| exigir(r == liga, r.to_string()));
    let so_a_senha = |quando: &str| {
      let quadros: Vec<isize> = ctx.contas.iter().chain(ctx.telas.iter().filter(|(t, _)| *t != Tela::Bloqueio).map(|(_, v)| v)).map(Vista::quadro).collect::<Result<_, _>>()?;
      let a_vista = || ctx.janela.is_visible().unwrap_or(false) && !ctx.janela.is_minimized().unwrap_or(true);
      let apareceu = esperar(a_vista);
      std::thread::sleep(Duration::from_millis(1_500)); // A fila ainda refaz o desenho depois de a janela voltar.
      let soltas = quadros.iter().filter(|q| !sistema::escondido(**q)).count();
      exigir(apareceu && soltas == 0 && ctx.nucleo().bloqueio_completo(), format!("{quando}: apareceu={apareceu}, {soltas} quadros à vista"))
    };
    let r = destravar().and_then(|_| economia(true)).and_then(|_| {
      ctx.nucleo().comando(Tela::Principal, "password-now", None)?;
      completo()?;
      ctx.janela.minimize().map_err(|e| e.to_string())?;
      exigir(esperar(|| ctx.nucleo().jogos_escondidos()), "minimizar não chegou à economia")?;
      ctx.janela.unminimize().map_err(|e| e.to_string())?;
      so_a_senha("depois de minimizar")?;
      ctx.janela.hide().map_err(|e| e.to_string())?;
      let marca = ctx.base.join(MARCA);
      std::fs::write(&marca, "").map_err(|e| e.to_string())?;
      so_a_senha("depois da segunda abertura")?;
      exigir(esperar(|| !marca.exists()), "a segunda abertura não foi atendida")?;
      recebe_o_clique("senha")
    });
    passo("travada, a janela que volta da bandeja ou da segunda abertura mostra só a senha".into(), r);
    let r = destravar().and_then(|_| recebe_o_clique("jogo")).and_then(|_| ate(&ctx.contas[0], "document.visibilityState === 'visible'")).and_then(|_| economia(false));
    passo("destravar traz as contas de volta".into(), r);
    let r = abrir_entrada(ctx, principal, "twitch").and_then(|(_, _, quadro)| {
      ctx.nucleo().comando(Tela::Principal, "password-now", None)?;
      completo()?;
      let sumiu = !sistema::live_visivel(quadro); // Já com o bloqueio confirmado, e não depois.
      let fechou = esperar(|| !sistema::live_existe(quadro) && ctx.lives().is_empty());
      destravar()?;
      exigir(sumiu && fechou && ctx.lives().is_empty(), format!("sumiu={sumiu} fechou={fechou}"))
    });
    passo("travar com a entrada das lives aberta a tira da tela e a fecha".into(), r);
    let r = abrir_com_premio(ctx, auto, principal, NA_TWITCH, "canalcombau").and_then(|wv| {
      // A última barreira, sem depender da sorte: um script que perde a licença antes de rodar não roda. O mesmo, com ela, roda.
      let rodar = |vale: bool| {
        let (tx, rx) = mpsc::channel();
        navegador::script_da_live(&wv, "document.getElementById('saldo').click(); 1".into(), move || vale, Box::new(move |r| tx.send(r.is_some()).unwrap_or_default()));
        rx.recv_timeout(Duration::from_secs(10)).map_err(|e| e.to_string())
      };
      let (sem, nenhum) = (rodar(false)?, auto.vigia.cliques());
      let (com, um) = (rodar(true)?, esperar(|| auto.vigia.cliques() == ["saldo"]));
      ligar_recompensas(principal, false, &["mostrarPontos"])?;
      ctx.nucleo().comando(Tela::Principal, "password-now", None)?;
      completo()?;
      let antes = auto.vigia.cliques();
      std::thread::sleep(Duration::from_secs(8));
      let (depois, aberta) = (auto.vigia.cliques(), !ctx.lives().is_empty());
      destravar()?;
      let e = pedir_estado_das_lives(principal);
      let certo = !sem && nenhum.is_empty() && com && um && antes == depois && !aberta && e["enabled"] == false && e["mostrarPontos"] == false;
      exigir(certo, format!("sem licença={sem} {nenhum:?} com={com} {um} antes={antes:?} depois={depois:?} aberta={aberta} {e}"))
    });
    passo("travado, nada lê o saldo nem clica, e destravar não religa nada".into(), r);
    let gravado = std::fs::read_to_string(&arquivo_da_senha).unwrap_or_default();
    let r = avaliar(principal, "poke.command('password-remove', { current: 'SEGREDO-da-porta' }).then(() => poke.command('log-read'))").and_then(|registro| {
      let registro = registro.as_str().unwrap_or_default().to_string();
      let limpo = gravado.contains("\"hash\"") && !gravado.contains("SEGREDO") && registro.contains("desbloqueado") && !registro.contains("SEGREDO");
      exigir(limpo && !arquivo_da_senha.exists(), format!("limpo={limpo} existe={}", arquivo_da_senha.exists()))
    });
    passo("remover a senha apaga o arquivo, e ela não aparece nele nem no registro".into(), r);

    // 19. Preferências para a segunda abertura.
    for (i, nome) in NOMES.iter().enumerate() {
      let _ = avaliar(principal, &format!("poke.command('identity', {}).then(() => true)", json!({ "id": i, "name": nome, "color": "#abcdef" })));
    }
    let _ = avaliar(principal, "poke.command('mute', { id: 1 }).then(() => poke.command('order', { id: 1, position: 0 })).then(() => true)");
    let r = clicar(principal, "#columns").map(|_| ());
    let certo = |p: &Value| p["names"] == json!(NOMES) && p["viewMode"] == "colunas" && p["muted"][1] == true && p["order"] == json!([1, 0, 2, 3]);
    let gravou = r.and_then(|_| exigir(esperar(|| certo(&preferencias())), preferencias().to_string()));
    passo("mudanças nas telas vão para o arquivo".into(), gravou);
    // Para a segunda abertura: um Rotom Sniper de uma versão antiga do app, na pasta do app e ligado no perfil da conta 3.
    passo("um Rotom Sniper antigo fica na pasta do app e ligado no perfil da conta 3".into(), sniper_antigo_no_perfil(ctx, &ctx.contas[2]));
  }

  for (t, v) in &ctx.telas {
    let r = avaliar(v, "JSON.stringify(window.__pokeErros)").and_then(|r| exigir(r == "[]", r.to_string()));
    passo(format!("{} ({}): nenhum erro de JavaScript", t.rotulo(), t.arquivo()), r);
  }
  let ok = passos.iter().all(|p| p["ok"] == true);
  let motor = navegador::versao_do_motor(&principal.webview).unwrap_or_default();
  let _ = std::fs::write(&arquivo, serde_json::to_vec_pretty(&json!({ "terminou": true, "ok": ok, "motor": motor, "passos": passos })).unwrap_or_default());
  // Espera o navegador gravar antes de fechar: a segunda abertura confere os cookies.
  fechar(ctx, 0);
}
