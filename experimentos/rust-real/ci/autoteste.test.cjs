'use strict';
// Roda o autoteste.ps1 REAL com um programa falso que usa a trava de verdade (simulacao/). Fora do Windows, com o
// PowerShell em PWSH=<caminho> ou no PATH. Sem PowerShell, ou no Windows, os testes são pulados e dizem por quê.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const PWSH = process.env.PWSH || 'pwsh';
const env = { ...process.env, DOTNET_SYSTEM_GLOBALIZATION_INVARIANT: '1' };
const skip = process.platform === 'win32' ? 'no Windows, a própria CI roda o script com o programa de verdade'
  : spawnSync(PWSH, ['-NoProfile', '-Command', 'exit 0'], { env }).status !== 0 && 'PowerShell não encontrado (use PWSH=<caminho>)';

const EXIGIDOS = ['extensão não abre janela nem aba', 'painel recusa arquivo de fora e mantém o arraste interno',
  'conta recusa arquivo de fora e mantém o arraste interno', 'página da conta não alcança comandos do programa', 'continua viva depois de window.close()'];
const passos = () => [1, 2, 3, 4].flatMap(n => EXIGIDOS.map(p => ({ passo: `conta ${n}: ${p}`, ok: true, detalhe: 'd' })));

function rodar(lista, extra = {}) {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'autoteste-'));
  try {
    const exe = path.join(t, 'falso');
    fs.writeFileSync(exe, `#!/bin/sh\nexec "${PWSH}" -NoProfile -File "${path.join(__dirname, 'simulacao/programa-falso.ps1')}" "$@"\n`, { mode: 0o755 });
    const r = spawnSync(PWSH, ['-NoProfile', '-File', path.join(__dirname, 'simulacao/rodar.ps1'), path.join(__dirname, 'autoteste.ps1'), exe, path.join(t, 's')], {
      encoding: 'utf8', timeout: 120000,
      env: { ...env, LOCALAPPDATA: path.join(t, 'l'), APPDATA: path.join(t, 'a'), FALSO_PASSOS: JSON.stringify({ ok: lista.every(p => p.ok), passos: lista }), ...extra } });
    const linhas = r.stdout.split('\n');
    return { codigo: r.status, erros: linhas.filter(l => l.startsWith('::error')), avisos: linhas.filter(l => l.startsWith('::notice')), tudo: r.stdout + r.stderr };
  } finally { fs.rmSync(t, { recursive: true, force: true }); }
}

test('tudo certo: chega ao fim mesmo com a trava abandonada (a causa do run 51762683885)', { skip }, () => {
  const lista = passos();
  for (const p of lista) if (p.passo.includes('arquivo de fora')) p.detalhe = 'CAUSA: a trava sintética; de fora {}';
  const r = rodar(lista);
  assert.equal(r.codigo, 0, r.tudo);
  assert.deepEqual(r.erros, []);
  assert.match(r.avisos[0], /20 de 20 passos ok/);
  assert.match(r.avisos[0], /%0AArraste: a trava sintética \(8x\)/);
  assert.match(r.tudo, /trava nunca solta: Presa/);
});

test('cada reprovado, não confirmado ou ausente vira anotação, dentro do limite do GitHub', { skip }, () => {
  const lista = passos().filter(p => p.passo !== `conta 3: ${EXIGIDOS[0]}`);
  for (const p of lista) if (p.passo.endsWith(EXIGIDOS[1])) Object.assign(p, { ok: false, detalhe: 'NÃO CONFIRMADO: 100% sintético\nlinha 2 ' + 'x'.repeat(3000) });
  for (let n = 0; n < 40; n++) lista.push({ passo: `outro ${n}`, ok: false, detalhe: 'y'.repeat(2000) });
  const r = rodar(lista);
  assert.equal(r.codigo, 1, r.tudo);
  assert.ok(r.erros.length >= 2 && r.erros.length <= 9, String(r.erros.length));
  assert.ok(r.erros.every(e => e.length < 4600), 'mensagem curta');
  const [resumo] = r.erros;
  assert.ok(resumo.includes(`${EXIGIDOS[1]} (contas 1, 2, 3, 4)`) && resumo.includes(`NÃO CONFIRMADO, não rodou: ${EXIGIDOS[0]} (contas 3)`), resumo);
  for (let n = 0; n < 40; n++) assert.ok(resumo.includes(`outro ${n}%0A`) || resumo.endsWith(`outro ${n}`), `outro ${n}`);
  assert.ok(r.erros.some(e => e.includes('100%25 sintético%0Alinha 2')));
});

test('programa que cai no meio: aparece o código de saída e os passos que deram tempo', { skip }, () => {
  const r = rodar([{ passo: 'conta 1: travas e contagem', ok: false, detalhe: 'código 0x80004002' }], { FALSO_TRAVOU: '1' });
  assert.equal(r.codigo, 1, r.tudo);
  for (const t of ['autoteste.json não foi gravado', 'código 7', 'travas e contagem (contas 1)', '0x80004002']) assert.ok(r.erros.join('\n').includes(t), t + '\n' + r.tudo);
});
