//! Teste com a janela escondida: mede 1 minuto aberta, esconde pelo tempo pedido e compara. Só lê contagens.
use crate::app::{Contexto, CONTAS};
use crate::navegador;
use crate::sistema;
use nucleo_real::medicao::{Janela, Memoria, SEG_JANELA};
use nucleo_real::relatorio::{self, Conta, Teste};
use std::path::PathBuf;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::{Duration, Instant};

const JANELAS_ABERTA: u64 = 6;

pub fn pasta_dos_relatorios(ctx: &Contexto) -> PathBuf {
  let p = ctx.base.join("relatorios");
  let _ = std::fs::create_dir_all(&p);
  p
}

pub fn memoria(ctx: &Contexto) -> Result<Memoria, String> {
  navegador::processos(&ctx.webviews).map(sistema::memoria).map_err(|e| format!("Não consegui medir a memória ({e})."))
}

fn contagens(ctx: &Contexto) -> [Janela; CONTAS] {
  std::array::from_fn(|i| {
    let c = &ctx.contas[i].contagem;
    Janela { recebidas: c.recebidas.load(Ordering::Relaxed), enviadas: c.enviadas.load(Ordering::Relaxed) }
  })
}

fn visivel(ctx: &Contexto) -> bool {
  ctx.janela.is_visible().unwrap_or(false) && !ctx.janela.is_minimized().unwrap_or(true)
}

/// Mede `n` janelas de 10 s. Devolve o motivo se algo tirou o valor da medição (e para ali).
fn medir(ctx: &Contexto, n: u64, escondida: bool, contas: &mut [Conta], memorias: &mut Vec<Memoria>) -> Option<String> {
  let mut antes = contagens(ctx);
  for k in 1..=n {
    let inicio = Instant::now();
    std::thread::sleep(Duration::from_secs(SEG_JANELA));
    if inicio.elapsed() > Duration::from_secs(SEG_JANELA * 2) {
      return Some("o computador dormiu ou travou durante a medição".into());
    }
    if visivel(ctx) == escondida {
      return Some(if escondida { "a janela foi reaberta antes da hora" } else { "a janela foi minimizada antes de o teste escondê-la" }.into());
    }
    let agora = contagens(ctx);
    for i in 0..CONTAS {
      let j = Janela { recebidas: agora[i].recebidas - antes[i].recebidas, enviadas: agora[i].enviadas - antes[i].enviadas };
      if escondida { contas[i].escondida.push(j) } else { contas[i].aberta.push(j) }
    }
    antes = agora;
    if k == n || (escondida && k % 30 == 0) {
      memorias.push(memoria(ctx).unwrap_or_default());
    }
  }
  None
}

pub fn executar(ctx: &Contexto, minutos: u64) -> Teste {
  let (quando, _) = sistema::agora();
  let motor = navegador::versao_do_motor(&ctx.webviews[0]).unwrap_or_else(|_| "não informado".into());
  let mut t = Teste { quando, motor, minutos_pedidos: minutos, contas: vec![Conta::default(); CONTAS], ..Default::default() };
  let mut aberta = Vec::new();
  t.invalido = medir(ctx, JANELAS_ABERTA, false, &mut t.contas, &mut aberta);
  t.memoria_aberta = aberta.pop().unwrap_or_default();
  if t.invalido.is_none() {
    t.invalido = match ctx.janela.hide() {
      Ok(()) => medir(ctx, minutos * 60 / SEG_JANELA, true, &mut t.contas, &mut t.memoria_escondida),
      Err(_) => Some("o Windows não escondeu a janela".into()),
    };
    let _ = ctx.janela.show().and_then(|_| ctx.janela.set_focus());
  }
  for (c, estado) in t.contas.iter_mut().zip(ctx.contas.iter()) {
    c.conexoes_fechadas = estado.contagem.fechadas.load(Ordering::Relaxed);
    c.quedas_da_pagina = estado.quedas.load(Ordering::Relaxed);
    c.extensoes = estado.extensoes.lock().map(|e| e.clone()).unwrap_or_default();
    c.bloqueados = estado.bloqueados.lock().map(|b| b.clone().into_iter().collect()).unwrap_or_default();
  }
  t
}

/// Roda numa thread própria para o menu e o login continuarem funcionando no minuto inicial.
pub fn comecar(ctx: Arc<Contexto>, minutos: u64) {
  std::thread::spawn(move || {
    if ctx.testando.swap(true, Ordering::SeqCst) {
      return sistema::avisar(ctx.dona(), "Já há um teste em andamento. Espere ele terminar.");
    }
    let texto = format!(
      "Entre nas contas e deixe todas jogando ANTES de continuar.\n\n\
       1. Por 1 minuto a janela fica aberta: não minimize.\n2. Depois ela some por {minutos} minutos e volta sozinha com o resultado.\n\n\
       Para trazer a janela de volta antes, abra o programa de novo. Não deixe o computador dormir.\n\nComeçar agora?"
    );
    if sistema::confirmar(ctx.dona(), &texto) {
      let t = executar(&ctx, minutos);
      let arquivo = pasta_dos_relatorios(&ctx).join(format!("teste-{}.txt", sistema::agora().1));
      let gravou = std::fs::write(&arquivo, relatorio::texto(&t).replace('\n', "\r\n")).is_ok();
      let mut resumo: Vec<String> = t.contas.iter().enumerate().map(|(i, c)| format!("Conta {}: {}", i + 1, relatorio::frase(c, t.invalido.is_some()))).collect();
      if let Some(m) = &t.invalido {
        resumo.insert(0, format!("O teste parou: {m}."));
      }
      resumo.push(if gravou {
        "O relatório está em Testes > Abrir a pasta dos relatórios.".into()
      } else {
        "ATENÇÃO: não consegui gravar o relatório. Tire uma foto desta tela.".into()
      });
      sistema::avisar(ctx.dona(), &resumo.join("\n\n"));
    }
    ctx.testando.store(false, Ordering::SeqCst);
  });
}
