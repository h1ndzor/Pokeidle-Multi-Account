//! Conferência automática da CI: `teste-rust-real.exe --autoteste <saida> <extensao sintética>`.
//! NUNCA abre o jogo nem um site de login: as contas ficam na página vazia e a pasta de dados é a da saída.
use crate::app::{abrir_painel, fechar, Conta, Contexto, CONTAS};
use crate::{navegador, teste};
use nucleo_real::navegacao::Politica;
use serde_json::json;
use std::path::PathBuf;
use std::time::{Duration, Instant};

const EXTENSAO: &str = "PokeIdle Fase0 Sintetica";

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
fn avaliar(wv: &impl navegador::Nativa, js: &str) -> Result<String, String> {
  navegador::protocolo(wv, "Runtime.evaluate", &json!({ "expression": js, "userGesture": true, "returnByValue": true, "awaitPromise": true }).to_string())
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
    let ida = avaliar(wv, "window.open('https://janela.invalid/a?t=SEGREDO'); 1");
    passo(format!("conta {n}: janela nova bloqueada"), ida.and_then(|_| exigir(esperar(|| bloqueios("janela.invalid") >= 1), "bloqueio registrado?".into())));
    let vazou = conta.bloqueados.lock().map(|b| b.keys().any(|k| k.contains("SEGREDO"))).unwrap_or(true);
    passo(format!("conta {n}: só o nome do site é guardado"), exigir(!vazou, "sem parâmetros".into()));
    passo(format!("conta {n}: continua na página vazia"), avaliar(wv, "location.href").and_then(|r| exigir(r.contains("about:blank"), "about:blank?".into())));
    // A extensão das contas anteriores continua instalada nelas: não pode aparecer aqui.
    let antes = navegador::extensoes(wv).map(|l| l.iter().any(|e| e.nome == EXTENSAO));
    passo(format!("conta {n}: perfil separado das anteriores"), antes.and_then(|tem| exigir(!tem, "sem a extensão das outras".into())));
    let instalada = navegador::instalar(wv, &auto.extensao);
    let id = instalada.as_ref().map(|e| e.id.clone()).unwrap_or_default();
    if !passo(format!("conta {n}: extensão instalada"), instalada.and_then(|e| exigir(e.ligada && e.nome == EXTENSAO, e.id))) {
      continue;
    }
    let painel = abrir_painel(ctx, i, &id, "cockpit.html").and_then(|j| {
      let ok = esperar(|| avaliar(&j, "location.href.startsWith('chrome-extension://') && !!chrome.storage.local").is_ok_and(|r| r.contains("true")));
      let _ = j.destroy();
      exigir(ok, "página da extensão com chrome.storage".into())
    });
    passo(format!("conta {n}: painel da extensão"), painel);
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
  let _ = std::fs::write(auto.saida.join("autoteste.json"), serde_json::to_vec_pretty(&json!({ "ok": ok, "passos": passos })).unwrap_or_default());
  let _ = std::fs::write(auto.saida.join("relatorio-exemplo.txt"), nucleo_real::relatorio::texto(&t));
  fechar(ctx);
}
