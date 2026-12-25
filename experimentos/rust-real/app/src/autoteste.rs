//! Conferência automática da CI: `teste-rust-real.exe --autoteste <saida> <extensao sintética>`.
//! NUNCA abre o jogo nem um site de login: as contas ficam na página vazia e a pasta de dados é a da saída.
use crate::app::{abrir_painel, fechar, Conta, Contexto, CONTAS};
use crate::sistema::{self, abrir_ou_mostrar};
use crate::{arraste, navegador, porta, teste};
use nucleo_real::navegacao::Politica;
use nucleo_real::prova::{self, Arrastes, Leituras};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use tauri::{Manager, PhysicalPosition, PhysicalSize};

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

/// Médio 1 da revisão: o relato vem dos scripts da extensão, as leituras do programa, e quem julga é nucleo/prova.rs.
fn tentar_abrir(ctx: &Contexto, i: usize, painel: &impl navegador::Nativa) -> Result<String, String> {
  let nonce = format!("{}-{}-{}", std::process::id(), i, sistema::agora().1);
  let bloqueados = || ctx.contas[i].bloqueados.lock().map(|b| b.keys().cloned().collect::<Vec<_>>()).unwrap_or_default();
  let (bloqueados_antes, paginas_antes) = (bloqueados(), navegador::paginas_abertas(&ctx.webviews[i]));
  let (relato, janelas_novas) = sistema::vigiar_janelas(|| avaliar(painel, &format!("provarAberturas('{nonce}')")));
  let relato = relato.unwrap_or_else(|e| json!({ "erro": e }));
  let leituras = Leituras {
    bloqueados_antes,
    bloqueados_depois: bloqueados(),
    janelas_novas,
    paginas: (paginas_antes, navegador::paginas_abertas(&ctx.webviews[i])),
  };
  prova::julgar_aberturas(&nonce, &relato, &leituras).resultado(format!("{relato} {leituras:?}"))
}

/// Médio 2: seis arrastes com o mouse; o que cada um prova está em prova::Arrastes. A página já precisa ser a de arraste.
fn provar_arraste(wv: &impl navegador::Nativa, arquivo: &Path) -> Result<String, String> {
  if navegador::aceita_arraste_de_fora(wv)? {
    return Err("FALHOU: a página aceita arraste de fora".into());
  }
  let lugar = navegador::lugar_na_tela(wv)?;
  // Um arraste que nem aconteceu vira uma leitura com erro: os outros ainda rodam e aparecem na anotação.
  let ler = |arrastar: &dyn Fn() -> Result<(), String>| -> Value {
    let r = avaliar(wv, "zerarArraste()").and_then(|z| if z == true { arrastar() } else { Err("a página de arraste não respondeu".into()) });
    r.and_then(|_| avaliar(wv, "lerArraste()")).unwrap_or_else(|e| json!({ "erro": e }))
  };
  let de_fora = |clicar| ler(&|| arraste::arquivo_de_fora(arquivo, lugar, clicar));
  let interno = || ler(&|| arraste::dentro_da_pagina(lugar));
  // A troca passa para o processo do navegador: um instante para valer antes do arraste seguinte.
  let trocar = |aceitar| navegador::trocar_arraste_de_fora_no_autoteste(wv, aceitar).map(|_| std::thread::sleep(Duration::from_millis(500)));

  let externo = de_fora(false);
  porta::pausar_no_autoteste(true);
  let sem_trava = trocar(true).map(|_| (de_fora(false), interno()));
  let voltou = trocar(false);
  let interno_so_trava = voltou.as_ref().map(|_| interno()).unwrap_or_default();
  porta::pausar_no_autoteste(false);
  voltou?;
  let (controle_externo, controle_interno) = sem_trava?;
  // Daqui em diante, tudo como no uso normal.
  let a = Arrastes { externo, controle_externo, controle_interno, interno_so_trava, interno: interno(), externo_depois: de_fora(true) };
  if navegador::aceita_arraste_de_fora(wv)? {
    return Err(format!("FALHOU: a trava de arraste não voltou a fechar; {}", a.texto()));
  }
  prova::julgar_arraste(&a).resultado(a.texto())
}

pub fn rodar(ctx: &Contexto, auto: &Auto, preparar: impl Fn(usize) -> Vec<String>, liberar: impl Fn(&Conta)) {
  let mut passos = Vec::new();
  let mut passo = |nome: String, r: Result<String, String>| {
    let (ok, detalhe) = match r {
      Ok(d) => (true, d),
      Err(e) => (false, e),
    };
    passos.push(json!({ "passo": nome, "ok": ok, "detalhe": detalhe }));
    // Se o programa parar no meio, a CI ainda mostra até onde ele chegou.
    let _ = std::fs::write(auto.saida.join("autoteste-parcial.json"), json!({ "ok": false, "passos": passos }).to_string());
    ok
  };
  let exigir = |ok: bool, d: String| if ok { Ok(d) } else { Err(d) };
  let arquivo = auto.saida.join("arquivo-ficticio.txt");
  let _ = std::fs::write(&arquivo, "conteúdo fictício do autoteste");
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
        let provou = tauri::Url::parse(&format!("chrome-extension://{id}/arraste.html?painel")).map_err(|e| e.to_string())
          .and_then(|u| j.navigate(u).map_err(|e| e.to_string()))
          .and_then(|_| exigir(na_extensao(&j, "?painel"), "página de arraste".into()))
          // Inteiro dentro da tela da CI (1024x768) e longe da barra de tarefas, para o mouse alcançar as duas metades.
          .and_then(|_| j.set_size(PhysicalSize::new(800, 560)).and_then(|_| j.set_position(PhysicalPosition::new(40, 40)))
            .and_then(|_| j.set_always_on_top(true)).map_err(|e| e.to_string()))
          .map(|_| std::thread::sleep(Duration::from_millis(500)))
          .and_then(|_| provar_arraste(&j, &arquivo));
        passo(format!("conta {n}: painel recusa arquivo de fora e mantém o arraste interno"), provou);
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
    let abrir = |pagina: &str, busca: &str| {
      let u = tauri::Url::parse(&format!("chrome-extension://{id}/{pagina}{busca}")).map_err(|e| e.to_string())?;
      wv.navigate(u).map_err(|e| e.to_string())?;
      exigir(na_extensao(wv, busca), format!("abriu a página de prova {busca}"))
    };
    politica(Politica::Painel(id.clone()));
    passo(format!("conta {n}: página da conta não alcança comandos do programa"), abrir("cockpit.html", "?um").and_then(|_| ponte_recusada(wv)));
    let fechar_pagina = avaliar(wv, "window.close(); 1");
    std::thread::sleep(Duration::from_secs(3));
    let viva = fechar_pagina.and_then(|_| avaliar(wv, "6 * 7")).and_then(|r| exigir(r == 42, r.to_string())).and_then(|_| abrir("cockpit.html", "?dois"));
    passo(format!("conta {n}: continua viva depois de window.close()"), viva);
    let _ = ctx.janela.set_always_on_top(true).and_then(|_| ctx.janela.set_focus());
    let provou = abrir("arraste.html", "?conta").and_then(|_| provar_arraste(wv, &arquivo));
    passo(format!("conta {n}: conta recusa arquivo de fora e mantém o arraste interno"), provou);
    let _ = ctx.janela.set_always_on_top(false);
    // Sai da página da extensão antes do resto: tirar uma extensão pode fechar as páginas dela que estejam abertas.
    politica(Politica::Preparando);
    let voltou = tauri::Url::parse("about:blank").map_err(|e| e.to_string()).and_then(|u| wv.navigate(u).map_err(|e| e.to_string()))
      .and_then(|_| exigir(esperar(|| avaliar(wv, "location.href").is_ok_and(|r| r == "about:blank")), "about:blank".into()));
    politica(Politica::Conta);
    passo(format!("conta {n}: volta à página vazia"), voltou);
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
