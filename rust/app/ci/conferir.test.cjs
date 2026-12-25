'use strict';
// Roda o conferir.ps1 REAL com um programa falso (simulacao/). Fora do Windows, com o PowerShell em PWSH=<caminho> ou no
// PATH. Sem PowerShell, ou no Windows, os testes são pulados e dizem por quê.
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

// Os nomes vêm do próprio autoteste.rs: se um passo mudar de nome lá, o script passaria a exigir algo que não existe.
const fonte = fs.readFileSync(path.join(__dirname, '../src/autoteste.rs'), 'utf8');
const script = fs.readFileSync(path.join(__dirname, 'conferir.ps1'), 'utf8');
const lista = marca => [...script.slice(script.indexOf(marca)).split('\n\n')[0].split(/\n(?=\S)/)[0].matchAll(/'([^']+)'/g)].map(m => m[1]);
const PORCONTA = lista('$porConta = '), TELAS = lista('$telas = ');
const gerais = fase => [...new RegExp(`^  ${fase}\\s*= (.+)$`, 'm').exec(script)[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
const passos = fase => [...gerais(fase), ...TELAS.map(t => `tela ${t}: carrega e recebe o estado`), ...[1, 2, 3, 4].flatMap(n => PORCONTA.map(p => `conta ${n}: ${p}`))].map(passo => ({ passo, ok: true, detalhe: 'd' }));

test('todo passo exigido pelo script existe no autoteste.rs', () => {
  assert.deepEqual([PORCONTA.length, TELAS.length, gerais('gravar').length, gerais('reler').length], [11, 6, 9, 4]);
  for (const p of [...PORCONTA, ...gerais('gravar'), ...gerais('reler'), 'carrega e recebe o estado']) assert.ok(fonte.includes(p), p);
});

// O .exe só pode ser publicado depois de todas as conferências: nenhum passo pode ignorar a falha de outro.
test('a CI publica o .exe e o guia por último, e só se tudo passou', () => {
  const ler = p => fs.readFileSync(path.join(__dirname, p), 'utf8').replace(/\r/g, '');
  const passosDaCi = ler('../../../.github/workflows/rust-montagem.yml').replace(/^ *#.*\n/gm, '').split(/\n(?=      - )/).slice(1);
  const nomes = passosDaCi.map(p => /- (?:name|uses): (.+)/.exec(p)[1]);
  assert.deepEqual(nomes.slice(2), ['Testes dos crates', 'Nomes dos passos conferidos', 'Clippy sem avisos', 'Compilar o .exe',
    'Conferir o .exe (páginas sintéticas, sem abrir o jogo)', 'Guardar o resultado da conferência', 'Separar o .exe e o LEIA-ME', 'Guardar o .exe para baixar']);
  for (const p of passosDaCi) {
    assert.ok(!p.includes('continue-on-error'), p);
    if (/^ +if:/m.test(p)) assert.match(p, /name: conferencia-montagem\n/, 'só o resultado da conferência sai mesmo com falha');
  }
  assert.ok(!passosDaCi.find(p => p.includes('conferencia-montagem')).includes('.exe'));
  const guia = ler('../LEIA-ME.md');
  for (const t of ['pokeidle-multi-rust.exe', '**Artifacts**, clique em **pokeidle-multi-rust**', '**PokeIdleMultiRust**', 'Feche o PokeIdle Multi', 'entrar de novo nas 4 contas', 'Não desligue essa proteção', 'Nunca mande a pasta de dados'])
    assert.ok(guia.includes(t), t);
});

function rodar({ gravar = passos('gravar'), reler = passos('reler'), terminou = true, ...extra } = {}) {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'conferir-'));
  try {
    const exe = path.join(t, 'falso');
    fs.writeFileSync(exe, `#!/bin/sh\nexec "${PWSH}" -NoProfile -File "${path.join(__dirname, 'simulacao/programa-falso.ps1')}" "$@"\n`, { mode: 0o755 });
    const json = l => JSON.stringify({ terminou, passos: l, motor: '150.0' });
    const r = spawnSync(PWSH, ['-NoProfile', '-File', path.join(__dirname, 'simulacao/rodar.ps1'), path.join(__dirname, 'conferir.ps1'), exe, path.join(t, 's')], {
      encoding: 'utf8', timeout: 120000, env: { ...env, LOCALAPPDATA: path.join(t, 'l'), APPDATA: path.join(t, 'a'), FALSO_GRAVAR: json(gravar), FALSO_RELER: json(reler), ...extra } });
    const linhas = r.stdout.split('\n');
    return { codigo: r.status, erros: linhas.filter(l => l.startsWith('::error')), avisos: linhas.filter(l => l.startsWith('::notice')), tudo: r.stdout + r.stderr };
  } finally { fs.rmSync(t, { recursive: true, force: true }); }
}

test('tudo certo: aprova as duas fases', { skip }, () => {
  const r = rodar();
  assert.equal(r.codigo, 0, r.tudo);
  assert.deepEqual(r.erros, []);
  assert.equal(r.avisos.length, 2);
});

test('reprovado, ausente ou parado no meio vira anotação, dentro do limite do GitHub', { skip }, () => {
  const gravar = passos('gravar').filter(p => p.passo !== 'conta 3: ' + PORCONTA[1]);
  for (const p of gravar) if (p.passo.endsWith(PORCONTA[2])) Object.assign(p, { ok: false, detalhe: '100% sintético\nlinha 2 ' + 'x'.repeat(3000) });
  for (let n = 0; n < 40; n++) gravar.push({ passo: `outro ${n}`, ok: false, detalhe: 'y'.repeat(2000) });
  const r = rodar({ gravar, terminou: false });
  assert.equal(r.codigo, 1, r.tudo);
  assert.ok(r.erros.length >= 2 && r.erros.length <= 9, String(r.erros.length));
  assert.ok(r.erros.every(e => e.length < 4700));
  for (const t of [`gravar: ${PORCONTA[2]} (contas 1, 2, 3, 4)`, `NÃO CONFIRMADO, não rodou: conta 3: ${PORCONTA[1]}`, 'gravar: outro 39', 'reler: a conferência parou no meio'])
    assert.ok(r.erros[0].includes(t), t + '\n' + r.erros[0]);
  assert.ok(r.erros.some(e => e.includes('100%25 sintético%0Alinha 2')));
});

test('programa que sai com erro ou abre depuração reprova', { skip }, () => {
  const caiu = rodar({ FALSO_CODIGO: '7' });
  assert.equal(caiu.codigo, 1);
  assert.match(caiu.erros.join('\n'), /código 7 /);
  const porta = rodar({ FALSO_LINHA: '--remote-debugging-port=9333' });
  assert.equal(porta.codigo, 1);
  assert.match(porta.erros.join('\n'), /depuração remota/);
});
