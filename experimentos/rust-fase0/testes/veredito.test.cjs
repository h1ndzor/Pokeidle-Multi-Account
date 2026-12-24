'use strict';
// Regressão do veredito da CI: resultado parcial, ausente ou inválido tem de REPROVAR.
// Cada caso parte de um cenário válido e quebra uma coisa só. Sem Git nem rede (roda em checkout raso).
// Rodar: node --test experimentos/rust-fase0/testes/*.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const avaliar = require('../ci/avaliar.cjs');
const { dadosCenario, gravar, pastaCenario, medicao } = require('./fixtura.cjs');

// Roda o avaliador como no workflow (--falhar) sem poluir a saída do teste; devolve código e JSON gravado.
function veredito(args) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fase0-aval-'));
  const antes = process.cwd(), log = console.log;
  process.chdir(dir);
  const linhas = [];
  console.log = (...a) => linhas.push(a.join(' '));
  try {
    const codigo = avaliar.principal(['--falhar', '--resumo', path.join(dir, 'resumo.md'), ...args]);
    const bruto = fs.readFileSync(path.join(dir, 'avaliacao-fase0.json'), 'utf8');
    return { codigo, bruto, json: JSON.parse(bruto), linhas, resumo: fs.readFileSync(path.join(dir, 'resumo.md'), 'utf8') };
  } finally { console.log = log; process.chdir(antes); }
}
const item = (r, k, cenario) => (cenario ? r.json.avaliados.find(a => a.nome === cenario) : r.json.avaliados[0]).itens[k];

// A matriz inteira do workflow (10 cenários) pela linha de comando, com o código de saída de verdade. `mudar` altera
// só perfil-oculta-1, partindo de dados válidos.
function comandoDaCi(mudar) {
  const pastas = [pastaCenario('diretorio-oculta', { isolamento: 'diretorio' }), pastaCenario('perfil-oculta-padrao'), ...grupo('oculta', { mudarT: mudar }), ...grupo('minimizada')];
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'fase0-cli-'));
  const env = { ...process.env };
  delete env.GITHUB_STEP_SUMMARY; // não escreve no resumo da CI de verdade
  const p = spawnSync(process.execPath, [path.join(__dirname, '..', 'ci', 'avaliar.cjs'), '--falhar', '--grupos=pareado-oculta,pareado-minimizada', ...pastas], { cwd, env, encoding: 'utf8' });
  const json = JSON.parse(fs.readFileSync(path.join(cwd, 'avaliacao-fase0.json'), 'utf8'));
  return { codigo: p.status, json, itens: json.avaliados.find(a => a.nome === 'perfil-oculta-1').itens };
}
const copia = v => JSON.parse(JSON.stringify(v));

// Grupo pareado: Tauri e Electron alternados na mesma VM (T1, E1, E2, T2).
function grupo(modo, { mudarT, mudarE, maquinaE = 'vm-a', mbT = 300, mbE = 600 } = {}) {
  const g = `pareado-${modo}`;
  return [
    pastaCenario(`perfil-${modo}-1`, { modo, grupo: g, ordem: 1, mb: mbT, mudar: mudarT }),
    pastaCenario(`electron-${modo}-1`, { app: 'electron', modo, grupo: g, ordem: 1, mb: mbE, maquina: maquinaE, mudar: mudarE }),
    pastaCenario(`electron-${modo}-2`, { app: 'electron', modo, grupo: g, ordem: 2, mb: mbE * 1.1, maquina: maquinaE }),
    pastaCenario(`perfil-${modo}-2`, { modo, grupo: g, ordem: 2, mb: mbT * 1.1 })
  ];
}

test('base: cenários e grupos válidos passam, com razão sem arredondar e dispersão', () => {
  const r = veredito(['--grupos=pareado-oculta,pareado-minimizada', ...grupo('oculta', { mbT: 200, mbE: 600 }), ...grupo('minimizada'), pastaCenario('diretorio-oculta', { isolamento: 'diretorio' })]);
  assert.equal(r.codigo, 0, r.json.reprovacoes.join('\n'));
  for (const a of r.json.avaliados) for (const [k, i] of Object.entries(a.itens)) assert.ok(['confirmado', 'medido'].includes(i.veredito), `${a.nome} ${k}: ${i.detalhe}`);
  const g = r.json.comparacao.grupos.find(x => x.grupo === 'pareado-oculta');
  assert.equal(g.veredito, 'medido');
  assert.equal(g.pares.length, 2);
  const bytes = nome => item(r, 'memoria', nome).visivel.wsPrivadoBytes;
  assert.equal(g.razaoVisivel.min, Math.min(...[1, 2].map(n => bytes(`perfil-oculta-${n}`) / bytes(`electron-oculta-${n}`)))); // não arredondado
  assert.equal(g.criterio.atende, true);
  assert.deepEqual(r.json.comparacao.diagnosticos.map(x => x.cenario), ['diretorio-oculta']);
  assert.match(r.resumo, /O que não é comparável/);
});

test('contraprova do revisor: 4 cópias da conta 1, cockpit falhando, sem gesto, janela visível após 1 s, erro ao ocultar, códigos 3 e 4, 0 MB → reprova', () => {
  const ruim = d => {
    for (const r of [d.r1, d.r2]) {
      r.contas = r.contas.map(c => ({ ...JSON.parse(JSON.stringify(r.contas[0])), cockpit: { ok: false, erro: 'ERR_BLOCKED_BY_CLIENT' } }));
      for (const c of r.contas) { c.visivel.pagina.gesto = false; c.oculta.pagina.relatorio.visibilidade = 'visible'; }
      r.erros = ['ocultar: falhou'];
    }
    // Só 1 s "oculta".
    for (const c of d.r2.contas) { c.oculta = JSON.parse(JSON.stringify(c.antesOcultar)); c.oculta.pagina.relatorio.monoMs += 1000; c.oculta.pagina.relatorio.paginaMs += 1000;
      c.cdp.oculta = { ...c.cdp.antesOcultar, monoMs: c.cdp.antesOcultar.monoMs + 1000, agoraMs: c.cdp.antesOcultar.agoraMs + 1000 }; }
    d.janela.amostras = [{ ms: d.janela.ocultouMs + 500, janelas: [{ visivel: true, minimizada: false, titulo: 'Prova fase 0' }] }];
    d.execucao.rodadas[0].codigo = 3; d.execucao.rodadas[1].codigo = 4;
    d.memoria = { visivel: { ...medicao(0), wsPrivadoBytes: 0 }, oculta: { ...medicao(0), wsPrivadoBytes: 0 } };
  };
  const r = veredito([pastaCenario('perfil-oculta', { mudar: ruim }), pastaCenario('electron-oculta', { app: 'electron', mudar: ruim })]);
  assert.equal(r.codigo, 1);
  for (const k of ['execucao', 'isolamento', 'extensao', 'injecaoWs', 'oculta']) assert.equal(item(r, k).veredito, 'refutado', k);
  assert.equal(item(r, 'memoria').veredito, 'não confirmado');
  assert.doesNotMatch(r.bruto, /NaN/);
  assert.ok(r.linhas.some(l => l.startsWith('::error title=Fase 0 · veredito::REPROVADO')));
});

test('contas repetidas (4 cópias coerentes da conta 1) reprovam o isolamento', () => {
  // Cada cópia é consistente consigo mesma (página, storage, cockpit dizem conta 1): só a identidade 1–4 pega.
  const r = veredito([pastaCenario('perfil-oculta', { mudar: d => { for (const r of [d.r1, d.r2]) r.contas = r.contas.map(() => JSON.parse(JSON.stringify(r.contas[0]))); } })]);
  assert.equal(r.codigo, 1);
  assert.equal(item(r, 'isolamento').veredito, 'refutado');
  assert.match(item(r, 'isolamento').detalhe, /esperado 1–4, sem repetir/);
});

test('página que diz ser outra conta reprova o isolamento', () => {
  const r = veredito([pastaCenario('perfil-oculta', { mudar: d => { d.r2.contas[2].visivel.pagina.relatorio.conta = '1'; } })]);
  assert.equal(r.codigo, 1);
  assert.equal(item(r, 'isolamento').veredito, 'refutado');
});

test('modo perfil com 4 navegadores WebView2 não é a topologia anunciada', () => {
  const r = veredito([pastaCenario('perfil-oculta', { mudar: d => { d.r2.contas.forEach((c, i) => { c.motor.pidNavegador = 200 + i; }); } })]);
  assert.equal(r.codigo, 1);
  assert.match(item(r, 'isolamento').detalhe, /4 navegador\(es\) WebView2 \(esperado 1\)/);
});

test('sem persistência entre rodadas é parcial, e parcial reprova', () => {
  const r = veredito([pastaCenario('perfil-oculta', { mudar: d => { d.r2.contas.forEach(c => { c.visivel.pagina.relatorio.antes = { ls: null, cookie: null }; }); } })]);
  assert.equal(item(r, 'isolamento').veredito, 'parcial');
  assert.equal(r.codigo, 1);
});

test('cockpit falhando reprova a extensão (não é mais "parcial que passa")', () => {
  const r = veredito([pastaCenario('perfil-oculta', { mudar: d => { d.r2.contas[3].cockpit = { ok: false, erro: 'ERR_BLOCKED_BY_CLIENT' }; } })]);
  assert.equal(r.codigo, 1);
  assert.equal(item(r, 'extensao').veredito, 'refutado');
  assert.match(item(r, 'extensao').detalhe, /ERR_BLOCKED_BY_CLIENT/);
});

test('storage lido no cockpit com o nonce da rodada anterior (valor velho) reprova', () => {
  const r = veredito([pastaCenario('perfil-oculta', { mudar: d => { d.r2.contas[0].cockpit.leitura.valor.nonce = d.r1.nonce; } })]);
  assert.equal(r.codigo, 1);
  assert.match(item(r, 'extensao').detalhe, /storage desta rodada/);
});

test('ID da extensão diferente entre carga, DOM e cockpit reprova', () => {
  const r = veredito([pastaCenario('perfil-oculta', { mudar: d => { d.r2.contas[1].cockpit.leitura.id = 'p'.repeat(32); } })]);
  assert.equal(r.codigo, 1);
  assert.match(item(r, 'extensao').detalhe, /ID no cockpit/);
});

test('service worker falhando na rodada 1 reprova mesmo com a rodada 2 boa', () => {
  const r = veredito([pastaCenario('perfil-oculta', { mudar: d => { d.r1.contas[0].visivel.pagina.relatorio.ext.sw = { erro: 'Could not establish connection' }; } })]);
  assert.equal(r.codigo, 1);
  assert.match(item(r, 'extensao').detalhe, /rodada 1 conta 1: service worker/);
});

test('janela visível no Windows durante o trecho "oculto" reprova, mesmo com o ritmo bom', () => {
  const r = veredito([pastaCenario('perfil-oculta', { mudar: d => { d.janela.amostras[5].janelas[0].visivel = true; } })]);
  assert.equal(r.codigo, 1);
  assert.equal(item(r, 'oculta').veredito, 'refutado');
  assert.match(item(r, 'oculta').detalhe, /visível no Windows/);
});

test('modo minimizada com a janela não minimizada no Windows reprova', () => {
  const r = veredito([pastaCenario('perfil-minimizada', { modo: 'minimizada', mudar: d => { d.janela.amostras.forEach(a => { a.janelas[0].minimizada = false; }); } })]);
  assert.equal(r.codigo, 1);
  assert.match(item(r, 'oculta').detalhe, /não minimizada/);
});

test('sem medição do estado nativo da janela (janela.json ausente) reprova', () => {
  const r = veredito([pastaCenario('perfil-oculta', { mudar: d => { d.janela = undefined; } })]);
  assert.equal(r.codigo, 1);
  assert.match(item(r, 'oculta').detalhe, /estado nativo da janela não medido/);
});

test('detector de janela sem controle positivo (não viu a janela visível) reprova', () => {
  const r = veredito([pastaCenario('perfil-oculta', { mudar: d => { d.janela.controle = { ms: 1, janelas: [] }; } })]);
  assert.equal(r.codigo, 1);
  assert.match(item(r, 'oculta').detalhe, /controle/);
});

test('trecho oculto de 10 s parado no meio reprova, mesmo com a média acima do piso', () => {
  const r = veredito([pastaCenario('perfil-oculta', { mudar: d => { for (const c of d.r2.contas) c.oculta.pagina.relatorio.est.janelas[20] = { t: 0, r: 0, e: 0 }; } })]);
  assert.equal(r.codigo, 1);
  assert.match(item(r, 'oculta').detalhe, /janelas de 10 s abaixo do piso/);
});

test('ocultação de menos de 5 min não cobre o corte intenso: parcial reprova', () => {
  const r = veredito([pastaCenario('perfil-oculta', { segundos: 200 })]);
  assert.equal(item(r, 'oculta').veredito, 'parcial');
  assert.equal(r.codigo, 1);
});

test('erro ao ocultar registrado pelo roteiro reprova', () => {
  const r = veredito([pastaCenario('perfil-oculta', { mudar: d => { d.r2.erros = ['ocultar: falha simulada']; } })]);
  assert.equal(r.codigo, 1);
  assert.match(item(r, 'execucao').detalhe, /ocultar: falha simulada/);
});

test('código de saída diferente de zero (ou ausente) reprova', () => {
  for (const codigo of [3, 'tempo esgotado', null]) {
    const r = veredito([pastaCenario('perfil-oculta', { mudar: d => { d.execucao.rodadas[1].codigo = codigo; } })]);
    assert.equal(r.codigo, 1, String(codigo));
    assert.equal(item(r, 'execucao').veredito, 'refutado');
  }
});

test('execucao.json ausente reprova', () => {
  const r = veredito([pastaCenario('perfil-oculta', { mudar: d => { d.execucao = undefined; } })]);
  assert.equal(r.codigo, 1);
  assert.equal(item(r, 'execucao').veredito, 'não confirmado');
});

test('sem gesto de usuário, ou sem o controle negativo, reprova o item 3', () => {
  for (const mudar of [d => { d.r2.contas[0].visivel.pagina.gesto = false; }, d => { d.r2.contas[0].controleGesto = true; }]) {
    const r = veredito([pastaCenario('perfil-oculta', { mudar })]);
    assert.equal(r.codigo, 1);
    assert.equal(item(r, 'injecaoWs').veredito, 'refutado');
  }
});

test('script injetado tarde (não existia na 1ª instrução) ou promessa não esperada reprova', () => {
  for (const mudar of [d => { delete d.r2.contas[0].visivel.pagina.relatorio.injetado.noInicio; }, d => { d.r2.contas[0].visivel.pagina.esperouMs = 0; }]) {
    const r = veredito([pastaCenario('perfil-oculta', { mudar })]);
    assert.equal(r.codigo, 1);
  }
});

test('quadros duplicados, de outra conta ou em excesso no CDP reprovam', () => {
  const casos = [
    d => { d.r2.contas[0].cdp.oculta.duplicados = 2; },
    d => { d.r2.contas[1].cdp.oculta.fora = 1; },
    d => { d.r2.contas[2].cdp.visivel.recebidosJogo = 60; } // página recebeu 20
  ];
  for (const mudar of casos) {
    const r = veredito([pastaCenario('perfil-oculta', { mudar })]);
    assert.equal(r.codigo, 1);
    assert.equal(item(r, 'injecaoWs').veredito, 'refutado');
  }
});

test('memória com 0 MB não vira razão NaN: medição e grupo não confirmados reprovam', () => {
  const zero = d => { d.memoria = { visivel: { ...medicao(0), wsPrivadoBytes: 0 }, oculta: { ...medicao(0), wsPrivadoBytes: 0 } }; };
  const r = veredito(['--grupos=pareado-oculta', ...grupo('oculta', { mudarE: zero })]);
  assert.equal(r.codigo, 1);
  assert.equal(item(r, 'memoria', 'electron-oculta-1').veredito, 'não confirmado');
  const g = r.json.comparacao.grupos[0];
  assert.equal(g.veredito, 'não confirmado');
  assert.doesNotMatch(r.bruto, /NaN|Infinity/);
});

test('memória sem cobrir um processo que o motor informou reprova', () => {
  const r = veredito([pastaCenario('perfil-oculta', { mudar: d => { d.memoria.oculta.faltando = [101]; } })]);
  assert.equal(r.codigo, 1);
  assert.match(item(r, 'memoria').detalhe, /fora da medição/);
});

test('memória ausente reprova', () => {
  const r = veredito([pastaCenario('perfil-oculta', { mudar: d => { d.memoria = undefined; } })]);
  assert.equal(r.codigo, 1);
});

test('grupo de memória obrigatório ausente reprova (sem comparação não há veredito de memória)', () => {
  const r = veredito(['--grupos=pareado-oculta', pastaCenario('perfil-oculta'), pastaCenario('electron-oculta', { app: 'electron' })]);
  assert.equal(r.codigo, 1);
  assert.equal(r.json.comparacao.grupos[0].veredito, 'não confirmado');
});

test('par em VMs diferentes não é comparável', () => {
  const r = veredito(['--grupos=pareado-oculta', ...grupo('oculta', { maquinaE: 'vm-b' })]);
  assert.equal(r.codigo, 1);
  assert.match(r.json.comparacao.grupos[0].motivos.join(' '), /maquina/);
});

test('par em que um lado não executou a mesma carga (cockpit falhou) não entra na comparação', () => {
  const r = veredito(['--grupos=pareado-oculta', ...grupo('oculta', { mudarE: d => { d.r2.contas[0].cockpit = { ok: false, erro: 'x' }; } })]);
  assert.equal(r.codigo, 1);
  assert.match(r.json.comparacao.grupos[0].motivos.join(' '), /carga não equivalente/);
});

test('controle (-padrao) só é dispensado do item 4: ritmo cortado passa, código de saída 3 reprova', () => {
  const lento = d => { for (const c of d.r2.contas) { c.oculta.pagina.relatorio.est.ticks = 500; c.oculta.pagina.relatorio.est.janelas = {}; } };
  const ok = veredito([pastaCenario('perfil-oculta-padrao', { mudar: lento })]);
  assert.equal(item(ok, 'oculta').veredito, 'refutado');
  assert.equal(ok.codigo, 0);
  assert.ok(ok.linhas.some(l => l.startsWith('::warning') && l.includes('oculta/minimizada')));
  const ruim = veredito([pastaCenario('perfil-oculta-padrao', { mudar: d => { lento(d); d.execucao.rodadas[1].codigo = 3; } })]);
  assert.equal(ruim.codigo, 1);
});

test('nenhuma pasta de cenário reprova', () => {
  assert.equal(veredito([]).codigo, 1);
});

// Contraprovas da revisão independente: cada uma saía com código 0 e todos os itens confirmados.
test('comando da CI: a matriz válida sai com 0', () => {
  const r = comandoDaCi();
  assert.equal(r.codigo, 0, r.json.reprovacoes.join('\n'));
});

test('contraprova 1: envios congelados no CDP e no servidor, com a página dizendo que enviou → código 1', () => {
  const r = comandoDaCi(d => {
    const antes = d.r2.contas[0].cdp.antesOcultar.enviadosJogo;
    Object.assign(d.r2.contas[0].cdp.oculta, { enviados: antes, enviadosJogo: antes });
    d.servidor.rodadas[d.r2.nonce][1].recebidos = 40;
    d.servidor.rodadas[d.r1.nonce][1].recebidos = 50; // o acumulado das rodadas (90) não pode encobrir a falta
  });
  assert.equal(r.codigo, 1);
  assert.match(r.itens.injecaoWs.detalhe, /CDP coerente com a página \(oculta\), servidor recebeu os envios desta rodada \(40 de 400\)/);
  assert.match(r.itens.oculta.detalhe, /ping enviado no CDP 0\/s/);
});

test('contraprova 1, cada evidência sozinha: só o servidor, só o CDP, ou só uma janela de 10 s no CDP → reprova', () => {
  const casos = [
    [d => { d.servidor.rodadas[d.r2.nonce][1].recebidos = 40; }, 'injecaoWs', /servidor recebeu/],
    [d => { d.servidor.rodadas[d.r2.nonce][1].enviados = 40; }, 'injecaoWs', /servidor enviou/],
    [d => { delete d.servidor.rodadas[d.r2.nonce]; }, 'injecaoWs', /servidor recebeu/],
    [d => { d.servidor = { conexoes: { 1: 2 }, enviados: { 1: 1000 }, recebidos: { 1: 1000 } }; }, 'injecaoWs', /servidor recebeu/],
    [d => { d.r2.contas[0].cdp.oculta.enviadosJogo = 40; }, 'oculta', /ping enviado no CDP/],
    [d => { d.r2.contas[0].cdp.oculta.recebidosJogo = 40; }, 'oculta', /recebidos no CDP/],
    [d => { d.r2.contas[0].cdp.oculta.janelas[20].e = 0; }, 'oculta', /abaixo do piso no CDP \(1\)/],
    [d => { d.r2.contas[0].cdp.oculta.janelas[20].r = 0; }, 'oculta', /abaixo do piso no CDP \(1\)/],
    [d => { delete d.r2.contas[0].cdp.oculta.janelas; }, 'oculta', /abaixo do piso no CDP/]
  ];
  for (const [mudar, k, motivo] of casos) {
    const r = veredito([pastaCenario('perfil-oculta', { mudar })]);
    assert.equal(r.codigo, 1, String(mudar));
    assert.match(item(r, k).detalhe, motivo);
  }
});

test('contraprova 2: foto oculta da conta 2 copiada da conta 1 → código 1', () => {
  const r = comandoDaCi(d => { d.r2.contas[1].oculta = copia(d.r2.contas[0].oculta); });
  assert.equal(r.codigo, 1);
  for (const k of ['isolamento', 'oculta']) assert.match(r.itens[k].detalhe, /conta 2: a página diz ser a conta 1 \(oculta\)/);
});

test('foto de outra rodada, CDP de outra conta ou quadro de outra conta no trecho oculto → reprova', () => {
  const casos = [
    [d => { d.r2.contas[1].oculta.pagina.relatorio.nonce = d.r1.nonce; }, 'oculta', /foto de outra rodada \(oculta\)/],
    [d => { delete d.r1.contas[0].visivel.pagina.relatorio.nonce; }, 'isolamento', /foto de outra rodada \(visivel\)/],
    [d => { d.r2.contas[1].cdp.oculta = copia(d.r2.contas[0].cdp.oculta); }, 'injecaoWs', /conta 2: amostra do quadro da conta/],
    [d => { d.r2.contas[1].oculta.pagina.relatorio.est.wsContaErrada = 1; }, 'injecaoWs', /conta 2: sem quadro de outra conta/]
  ];
  for (const [mudar, k, motivo] of casos) {
    const r = veredito([pastaCenario('perfil-oculta', { mudar })]);
    assert.equal(r.codigo, 1, String(mudar));
    assert.match(item(r, k).detalhe, motivo);
  }
});

test('contraprova 3: uma única amostra da janela, sem horário → código 1', () => {
  const r = comandoDaCi(d => { d.janela.amostras = [{ janelas: [{ visivel: false, minimizada: false }] }]; });
  assert.equal(r.codigo, 1);
  assert.match(r.itens.oculta.detalhe, /1 amostra\(s\) sem horário/);
  assert.doesNotMatch(r.itens.oculta.detalhe, /estado nativo conferido/);
});

test('amostras da janela com buraco, fora de ordem, fora do trecho, sem borda ou sem estado lido → reprova', () => {
  const casos = [
    [d => { d.janela.amostras.splice(10, 4); }, /buraco de mais de 30 s/],
    [d => { d.janela.amostras.reverse(); }, /fora de ordem/],
    [d => { d.janela.amostras[0].ms = d.janela.ocultouMs - 1; }, /fora do trecho oculto/],
    [d => { d.janela.amostras.at(-1).ms = d.janela.reexibirMs + 1; }, /fora do trecho oculto/],
    [d => { d.janela.amostras.splice(0, 3); }, /não cobrem o começo\/fim/],
    [d => { d.janela.amostras.splice(-3); }, /não cobrem o começo\/fim/],
    [d => { d.janela.amostras = d.janela.amostras.slice(0, 1); }, /não cobrem o começo\/fim/],
    [d => { d.janela.amostras[4].ms = null; }, /sem horário/],
    [d => { d.janela.amostras[4].janelas = [{ minimizada: false }]; }, /com a janela visível/],
    [d => { delete d.janela.controle.ms; }, /controle: sem horário/],
    // O executor só viu o marcador 30 s depois: o começo do trecho medido pelo app ficou sem amostra.
    [d => { d.janela.ocultouMs += 30_000; d.janela.amostras.splice(0, 3); }, /não cobrem o começo\/fim/],
    [d => { delete d.r2.ocultouMs; }, /não registrou quando a janela ficou oculta/]
  ];
  for (const [mudar, motivo] of casos) {
    const r = veredito([pastaCenario('perfil-oculta', { mudar })]);
    assert.equal(r.codigo, 1, String(mudar));
    assert.match(item(r, 'oculta').detalhe, motivo);
  }
});

test('contraprova 4: inventário com erro do motor e sem o PID do navegador → código 1 e par fora da comparação', () => {
  const r = comandoDaCi(d => { Object.assign(d.memoria.oculta, { errosMotor: ['GetProcessInfos falhou'], esperados: [101] }); });
  assert.equal(r.codigo, 1);
  assert.equal(r.itens.memoria.veredito, 'não confirmado');
  assert.match(r.itens.memoria.detalhe, /GetProcessInfos falhou/);
  assert.match(r.itens.memoria.detalhe, /PIDs conhecidos fora da lista do motor: \[100\]/);
  assert.equal(r.json.comparacao.grupos.find(g => g.grupo === 'pareado-oculta').veredito, 'não confirmado');
});

test('inventário de memória incompleto ou incoerente, em qualquer campo → reprova', () => {
  const casos = [
    [d => { d.memoria.oculta.errosMotor = ['conta 2: tempo esgotado']; }, /não listou todos/],
    [d => { delete d.memoria.oculta.errosMotor; }, /sem registro de erros/],
    [d => { d.memoria.oculta.esperados = [201]; }, /PIDs conhecidos fora/],
    [d => { d.r2.contas.forEach(c => { delete c.motor.pidNavegador; }); }, /PIDs conhecidos fora/],
    [d => { d.memoria.oculta.itens = []; }, /registros=0/],
    [d => { d.memoria.oculta.itens.pop(); d.memoria.oculta.processos--; }, /sem registro individual: \[201\]/],
    [d => { d.memoria.oculta.itens[2].pid = 100; }, /PIDs distintos=2/],
    [d => { d.memoria.oculta.itens[1].wsPrivado = null; }, /sem memória/],
    [d => { d.memoria.oculta.wsPrivadoBytes -= 1; }, /soma privado-WS/],
    [d => { d.memoria.oculta.privadoBytes -= 1; }, /soma commit/],
    [d => { d.memoria.oculta.raizPid = 999; }, /não é o do app/],
    [d => { delete d.r2.pid; }, /não é o do app/],
    [d => { d.memoria.oculta.emMs = d.memoria.visivel.emMs; }, /medida com a janela oculta/],
    [d => { delete d.memoria.visivel.emMs; }, /medida antes de ocultar/]
  ];
  for (const [mudar, motivo] of casos) {
    const r = veredito([pastaCenario('perfil-oculta', { mudar })]);
    assert.equal(r.codigo, 1, String(mudar));
    assert.match(item(r, 'memoria').detalhe, motivo);
  }
  const e = veredito([pastaCenario('electron-oculta', { app: 'electron', mudar: d => { d.memoria.oculta.esperados = [201]; } })]);
  assert.equal(e.codigo, 1);
  assert.match(item(e, 'memoria').detalhe, /PIDs conhecidos fora da lista do motor: \[10\]/);
});

// A regra de contagem do Electron roda aqui de verdade (a do Rust é a mesma e só roda no Windows).
test('registrar do Electron: só conta o socket desta conta e rodada, e marca a janela de 10 s', () => {
  const fonte = fs.readFileSync(path.join(__dirname, '..', 'electron-ref', 'main.cjs'), 'utf8');
  const trecho = fonte.slice(fonte.indexOf('function novoCdp()'), fonte.indexOf('async function preparar('));
  const { novoCdp, registrar, cdpJson } = new Function('cfg', `${trecho}; return { novoCdp, registrar, cdpJson };`)({ nonce: 'r2' });
  const cdp = novoCdp();
  registrar(cdp, '1', 'Network.webSocketCreated', { requestId: 'velho', url: 'ws://x/ws?n=r1&c=1' });
  registrar(cdp, '1', 'Network.webSocketCreated', { requestId: 'certo', url: 'ws://x/ws?n=r2&c=1' });
  const quadro = (requestId, sentido, obj) => registrar(cdp, '1', `Network.webSocketFrame${sentido}`, { requestId, response: { payloadData: JSON.stringify(obj) } });
  quadro('velho', 'Sent', { ping: 1, c: '1' });
  quadro('certo', 'Sent', { ping: 1, c: '1' });
  quadro('certo', 'Received', { t: 'tick', n: 1, c: '1' });
  quadro('certo', 'Received', { t: 'tick', n: 1, c: '1' });
  quadro('certo', 'Received', { t: 'tick', n: 2, c: '2' });
  const j = cdpJson(cdp);
  assert.deepEqual([j.socketsConta, j.enviados, j.enviadosJogo, j.recebidosJogo, j.duplicados, j.fora], [1, 2, 1, 1, 1, 1]);
  assert.deepEqual(Object.values(j.janelas).reduce((s, x) => ({ r: s.r + x.r, e: s.e + x.e }), { r: 0, e: 0 }), { r: 1, e: 1 });
});

test('fixtura: os dados gravados são os mesmos que dadosCenario devolve', () => {
  const d = dadosCenario('x');
  const p = gravar(d);
  assert.deepEqual(avaliar.carregar(p).r2, d.r2);
});
