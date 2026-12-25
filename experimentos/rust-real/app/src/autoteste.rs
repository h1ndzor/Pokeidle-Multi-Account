//! Conferência automática da CI: `teste-rust-real.exe --autoteste <saida> <extensao sintética>`.
//! NUNCA abre o jogo nem um site de login: as contas ficam na página vazia e a pasta de dados é a da saída.
use crate::app::{abrir_painel, fechar, Conta, Contexto, CONTAS};
use crate::sistema::{abrir_ou_mostrar, janelas_visiveis};
use crate::{navegador, teste};
use nucleo_real::navegacao::Politica;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use tauri::Manager;

const EXTENSAO: &str = "PokeIdle Teste Real Sintetica";
/// Trava só do autoteste: não disputa com um programa de uso real aberto na mesma máquina.
pub const TRAVA: &str = "Local\\PokeIdleMultiTesteRustAutoteste";

/// A ponte do Tauri existe em toda página; chama dois comandos nativos e devolve o que aconteceu.
const PONTE: &str = "(async () => { const ponte = window.__TAURI_INTERNALS__; \
  if (typeof ponte?.invoke !== 'function') return 'SEM PONTE nesta página: a prova não vale'; \
  const saida = []; \
  for (const [comando, dados] of [['plugin:window|close', {}], ['plugin:event|listen', { event: 'x', target: { kind: 'Any' }, handler: 0 }]]) \
    saida.push(comando + ' ' + await Promise.race([ponte.invoke(comando, dados).then(() => 'ACEITOU', e => 'recusou: ' + e), \
      new Promise(ok => setTimeout(() => ok('sem resposta'), 5000))])); \
  return saida.join(' ; '); })()";

/// Pela página da extensão e pelo service worker dela, tenta abrir janela e aba. Cada tentativa usa um site próprio.
const ABRIR: &str = "(async () => { \
  const limite = p => Promise.race([p, new Promise(ok => setTimeout(() => ok('sem resposta'), 2000))]); \
  const tentar = async f => { try { const r = await limite(f()); return typeof r === 'string' ? r : 'aceitou'; } catch (e) { return 'recusou: ' + e.message; } }; \
  const abas = async () => { try { const l = await limite(chrome.tabs.query({})); return Array.isArray(l) ? l.length : -1; } catch { return -1; } }; \
  const antes = await abas(), r = {}; \
  r['janela-pagina.invalid'] = await tentar(() => chrome.windows.create({ url: 'https://janela-pagina.invalid/' })); \
  r['aba-pagina.invalid'] = await tentar(() => chrome.tabs.create({ url: 'https://aba-pagina.invalid/' })); \
  r['janela-sw.invalid'] = await tentar(() => chrome.runtime.sendMessage({ abrir: 'janela', url: 'https://janela-sw.invalid/' })); \
  r['aba-sw.invalid'] = await tentar(() => chrome.runtime.sendMessage({ abrir: 'aba', url: 'https://aba-sw.invalid/' })); \
  await new Promise(ok => setTimeout(ok, 3000)); \
  return { antes, depois: await abas(), tentativas: r }; })()";

pub struct Auto {
  pub saida: PathBuf,
  pub extensao: PathBuf,
}

pub fn pedido() -> Option<Auto> {
  let a: Vec<_> = std::env::args_os().skip(1).collect();
  match a.as_slice() {
    [modo, saida, extensao] if modo == "--autoteste" => Some(Auto { saida: saida.into(), extensao: extensao.into() }),
    _ => None,
  }
}

/// `--autoteste-segunda <saida>`: faz só o que uma segunda abertura faz com a trava, sem abrir janela nem navegador.
pub fn segunda_abertura() -> Option<PathBuf> {
  let a: Vec<_> = std::env::args_os().skip(1).collect();
  match a.as_slice() {
    [modo, saida] if modo == "--autoteste-segunda" => Some(saida.into()),
    _ => None,
  }
}

pub fn rodar_segunda(saida: &Path, prazo: Duration) {
  let inicio = Instant::now();
  let r = abrir_ou_mostrar(TRAVA, &saida.join("dados").join("mostrar"), prazo);
  let _ = std::fs::write(saida.join("segunda.json"), json!({ "resultado": format!("{r:?}"), "ms": inicio.elapsed().as_millis() as u64 }).to_string());
}

fn esperar(mut f: impl FnMut() -> bool) -> bool {
  let fim = Instant::now() + Duration::from_secs(20);
  while Instant::now() < fim {
    if f() {
      return true;
    }
    std::thread::sleep(Duration::from_millis(250));
  }
  false
}

/// Avalia na página vazia (ou no painel sintético), com gesto de usuário simulado.
fn avaliar(wv: &impl navegador::Nativa, js: &str) -> Result<Value, String> {
  let r = navegador::protocolo(wv, "Runtime.evaluate", &json!({ "expression": js, "userGesture": true, "returnByValue": true, "awaitPromise": true }).to_string())?;
  let v: Value = serde_json::from_str(&r).map_err(|_| "resposta ilegível".to_string())?;
  match v.get("exceptionDetails") {
    Some(e) => Err(format!("erro na página: {e}")),
    None => Ok(v["result"]["value"].clone()),
  }
}

/// Os dois comandos nativos precisam ser recusados pela falta de permissão, e não por outro motivo.
fn ponte_recusada(wv: &impl navegador::Nativa) -> Result<String, String> {
  let r = avaliar(wv, PONTE)?.as_str().unwrap_or_default().to_string();
  if r.matches("recusou").count() == 2 && r.matches("not allowed").count() == 2 { Ok(r) } else { Err(r) }
}

fn na_extensao(wv: &impl navegador::Nativa, busca: &str) -> bool {
  let js = format!("location.protocol === 'chrome-extension:' && location.search === '{busca}' && document.readyState === 'complete' && !!chrome.storage.local");
  esperar(|| avaliar(wv, &js).is_ok_and(|r| r == true))
}

fn tentar_abrir(ctx: &Contexto, i: usize, painel: &impl navegador::Nativa) -> Result<String, String> {
  let visiveis = || navegador::processos(&ctx.webviews).map(|p| janelas_visiveis(&p));
  let antes = visiveis()?;
  let r = avaliar(painel, ABRIR)?;
  let depois = visiveis()?;
  let detalhe = format!("janelas {antes}->{depois}; {r}");
  let bloqueado = |site: &str| ctx.contas[i].bloqueados.lock().is_ok_and(|b| b.contains_key(site));
  let tentativas = r["tentativas"].as_object().ok_or("sem resposta da extensão")?;
  // "aceitou" só vale se o pedido caiu nas travas do app.
  let barradas = tentativas.len() == 4 && tentativas.iter().all(|(site, t)| t != "aceitou" || bloqueado(site));
  let abas = r["depois"].as_i64().unwrap_or(i64::MAX) <= r["antes"].as_i64().unwrap_or(-1);
  if barradas && abas && depois <= antes { Ok(detalhe) } else { Err(detalhe) }
}

pub fn rodar(ctx: &Contexto, auto: &Auto, preparar: impl Fn(usize) -> Vec<String>, liberar: impl Fn(&Conta)) {
  let mut passos = Vec::new();
  let mut passo = |nome: String, r: Result<String, String>| {
    let (ok, detalhe) = match r {
      Ok(d) => (true, d),
      Err(e) => (false, e),
    };
    passos.push(json!({ "passo": nome, "ok": ok, "detalhe": detalhe }));
    ok
  };
  let exigir = |ok: bool, d: String| if ok { Ok(d) } else { Err(d) };
  for i in 0..CONTAS {
    let (n, wv, conta) = (i + 1, &ctx.webviews[i], &ctx.contas[i]);
    let p = preparar(i);
    if !passo(format!("conta {n}: travas e contagem"), exigir(p.is_empty(), p.join("; "))) {
      continue;
    }
    let bloqueios = |site: &str| conta.bloqueados.lock().map(|b| b.get(site).copied().unwrap_or(0)).unwrap_or(0);
    // Endereços .invalid não existem; o "SEGREDO" confere que só o nome do site é guardado.
    let ida = avaliar(wv, "location.href = 'https://antes.invalid/a?t=SEGREDO'; 1");
    passo(format!("conta {n}: antes de liberar, nada abre"), ida.and_then(|_| exigir(esperar(|| bloqueios("antes.invalid") >= 1), "bloqueio registrado?".into())));
    liberar(conta);
    let ida = avaliar(wv, "location.href = 'https://fora.invalid/a?t=SEGREDO'; 1");
    passo(format!("conta {n}: site de fora bloqueado"), ida.and_then(|_| exigir(esperar(|| bloqueios("fora.invalid") >= 1), "bloqueio registrado?".into())));
    // O nome do site precisa aparecer na hora, no título da janela.
    let aviso = format!("SITE BLOQUEADO na Conta {n}: fora.invalid |");
    let mostrou = esperar(|| ctx.janela.title().is_ok_and(|t| t.starts_with(&aviso)));
    passo(format!("conta {n}: site bloqueado aparece no título"), exigir(mostrou, ctx.janela.title().unwrap_or_default()));
    let ida = avaliar(wv, "window.open('https://janela.invalid/a?t=SEGREDO'); 1");
    passo(format!("conta {n}: janela nova bloqueada"), ida.and_then(|_| exigir(esperar(|| bloqueios("janela.invalid") >= 1), "bloqueio registrado?".into())));
    let vazou = conta.bloqueados.lock().map(|b| b.keys().any(|k| k.contains("SEGREDO"))).unwrap_or(true);
    passo(format!("conta {n}: só o nome do site é guardado"), exigir(!vazou, "sem parâmetros".into()));
    passo(format!("conta {n}: continua na página vazia"), avaliar(wv, "location.href").and_then(|r| exigir(r == "about:blank", r.to_string())));
    // A extensão das contas anteriores continua instalada nelas: não pode aparecer aqui.
    let antes = navegador::extensoes(wv).map(|l| l.iter().any(|e| e.nome == EXTENSAO));
    passo(format!("conta {n}: perfil separado das anteriores"), antes.and_then(|tem| exigir(!tem, "sem a extensão das outras".into())));
    let instalada = navegador::instalar(wv, &auto.extensao);
    let id = instalada.as_ref().map(|e| e.id.clone()).unwrap_or_default();
    if !passo(format!("conta {n}: extensão instalada"), instalada.and_then(|e| exigir(e.ligada && e.nome == EXTENSAO, e.id))) {
      continue;
    }
    match abrir_painel(ctx, i, &id, "cockpit.html") {
      Err(e) => drop(passo(format!("conta {n}: painel da extensão"), Err(e))),
      Ok(j) => {
        passo(format!("conta {n}: painel da extensão"), exigir(na_extensao(&j, ""), "página da extensão com chrome.storage".into()));
        passo(format!("conta {n}: painel não alcança comandos do programa"), ponte_recusada(&j));
        passo(format!("conta {n}: extensão não abre janela nem aba"), tentar_abrir(ctx, i, &j));
        let _ = avaliar(&j, "window.close(); 1");
        let nome = format!("painel-{i}");
        let fechou = esperar(|| ctx.app.get_webview_window(&nome).is_none());
        passo(format!("conta {n}: painel que pede para fechar some inteiro"), exigir(fechou, "window.close()".into()));
        let _ = j.destroy();
      }
    }
    // Na página vazia a origem é nula e o comando nem chega à checagem de permissão. Por isso o quadro da CONTA abre
    // a página da extensão sintética, com a trava de painel, e depois volta à regra de conta.
    let politica = |p: Politica| conta.politica.lock().map(|mut atual| *atual = p).is_ok();
    let abrir = |busca: &str| {
      let u = tauri::Url::parse(&format!("chrome-extension://{id}/cockpit.html{busca}")).map_err(|e| e.to_string())?;
      wv.navigate(u).map_err(|e| e.to_string())?;
      exigir(na_extensao(wv, busca), format!("abriu a página de prova {busca}"))
    };
    politica(Politica::Painel(id.clone()));
    passo(format!("conta {n}: página da conta não alcança comandos do programa"), abrir("?um").and_then(|_| ponte_recusada(wv)));
    let fechar_pagina = avaliar(wv, "window.close(); 1");
    std::thread::sleep(Duration::from_secs(3));
    let viva = fechar_pagina.and_then(|_| avaliar(wv, "6 * 7")).and_then(|r| exigir(r == 42, r.to_string())).and_then(|_| abrir("?dois"));
    passo(format!("conta {n}: continua viva depois de window.close()"), viva);
    politica(Politica::Conta);
  }
  let t = teste::executar(ctx, 1);
  let medidas: Vec<_> = std::iter::once(&t.memoria_aberta).chain(&t.memoria_escondida).collect();
  let completa = medidas.len() == 2 && medidas.iter().all(|m| m.processos >= CONTAS && m.sem_leitura == 0 && m.reservada > 0);
  passo("memória medida aberta e escondida".into(), exigir(completa, medidas.iter().map(|m| m.texto()).collect::<Vec<_>>().join(" | ")));
  passo("janela escondida por 1 min e de volta".into(), match &t.invalido {
    Some(m) => Err(m.clone()),
    None => exigir(ctx.janela.is_visible().unwrap_or(false) && t.contas.iter().all(|c| c.escondida.len() == 6), format!("WebView2 {}", t.motor)),
  });
  for (i, wv) in ctx.webviews.iter().enumerate() {
    let saiu = navegador::extensoes(wv).and_then(|l| {
      let e = l.into_iter().find(|e| e.nome == EXTENSAO).ok_or("a extensão sumiu antes da hora")?;
      navegador::desinstalar(wv, &e.id)?;
      let ficou = navegador::extensoes(wv)?.iter().any(|x| x.id == e.id);
      exigir(!ficou, "removida".into())
    });
    passo(format!("conta {}: extensão removida", i + 1), saiu);
  }
  let fechadas = ctx.contas.iter().all(|c| c.politica.lock().is_ok_and(|p| *p == Politica::Conta));
  passo("política final das contas".into(), exigir(fechadas, "jogo e login apenas".into()));
  let ok = passos.iter().all(|p| p["ok"] == true);
  let _ = std::fs::write(auto.saida.join("relatorio-exemplo.txt"), nucleo_real::relatorio::texto(&t));
  // Por último: ao ver este arquivo, a CI faz a segunda abertura com o programa fechando.
  let _ = std::fs::write(auto.saida.join("autoteste.json"), serde_json::to_vec_pretty(&json!({ "ok": ok, "passos": passos })).unwrap_or_default());
  fechar(ctx);
}
