'use strict';
// GATE do produto gerado: todo JS de rust/app/telas/ (a cópia cortada pelo build.rs, que é o que o .exe embute)
// tem de passar `node --check`, e o painel do celular tem de manter a API que o renderer.js espera.
// Motivo (30/12, 2ª reprovação): o corte do build.rs deixou um `else if` sem `if` em mobile-access-view.js; a tela
// principal nem iniciava e nenhum teste de src/ via isso, porque src/ está certo.
//   node --test rust/app/ci/js-gerado.test.cjs        (rode DEPOIS de um build do app: ele gera rust/app/telas/)
// Não pula: sem telas/ gerado o teste FALHA (use JS_GERADO_PULAR=1 só para um `npm test` fora do app, e diga isso).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const raiz = path.join(__dirname, '../../..');
const telas = path.join(raiz, 'rust/app/telas');
const gerado = fs.existsSync(path.join(telas, 'index.html'));
const pular = process.env.JS_GERADO_PULAR === '1' && 'JS_GERADO_PULAR=1 (sem produto gerado nesta árvore)';

function checar(arquivo) {
  const r = spawnSync(process.execPath, ['--check', arquivo], { encoding: 'utf8' });
  return { ok: r.status === 0, erro: r.stderr };
}
function jsDe(pasta) {
  return fs.readdirSync(pasta, { withFileTypes: true }).flatMap(e => e.isDirectory() ? jsDe(path.join(pasta, e.name)) : e.name.endsWith('.js') ? [path.join(pasta, e.name)] : []);
}

test('o verificador reprova de verdade: um else if solto é erro', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jsger-'));
  try {
    const ruim = path.join(dir, 'ruim.js');
    fs.writeFileSync(ruim, "let r = '';\n    else if (!r) r = 'x';\n");
    const r = checar(ruim);
    assert.equal(r.ok, false);
    assert.match(r.erro, /SyntaxError/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('telas/ gerado existe (rode o build do app antes)', { skip: pular }, () => {
  assert.equal(gerado, true, 'rust/app/telas/index.html não existe: gere com `cargo build`/`cargo clippy` em rust/app');
});

test('todo JS gerado passa node --check', { skip: pular }, () => {
  assert.equal(gerado, true, 'telas/ gerado não existe');
  const arquivos = [...jsDe(telas), path.join(raiz, 'rust/app/ponte.js')];
  assert.ok(arquivos.length >= 10, `poucos arquivos JS encontrados (${arquivos.length})`);
  for (const a of arquivos) {
    const r = checar(a);
    assert.ok(r.ok, `${path.relative(raiz, a)}: ${r.erro}`);
  }
});

test('o painel do celular gerado mantém a API do renderer.js e não depende de senha', { skip: pular }, () => {
  assert.equal(gerado, true, 'telas/ gerado não existe');
  const modulo = require(path.join(telas, 'mobile-access-view.js'));
  assert.equal(typeof modulo.createMobileAccessView, 'function', 'renderer.js chama createMobileAccessView');
  assert.equal(typeof modulo.panelView, 'function');
  // Mesmo com tudo "ligado" no estado, sem senha neste app o painel nunca administra nada.
  for (const estado of [undefined, {}, { mobileAccess: { available: true, enabled: true }, passwordLock: { enabled: true }, locked: false }, { locked: true }]) {
    const v = modulo.panelView(estado);
    assert.equal(v.canAdmin, false);
    assert.equal(v.stateText, 'Indisponível');
    assert.equal(v.enabled, false);
    assert.doesNotMatch(v.reason, /senha|bloquead/i, 'o motivo não pode prometer senha');
  }
  const fonte = fs.readFileSync(path.join(telas, 'mobile-access-view.js'), 'utf8');
  assert.doesNotMatch(fonte, /Configure uma senha|passwordLock\s*&&|lock\.enabled|s\.locked/);
  // E o renderer gerado chama a API que existe.
  assert.match(fs.readFileSync(path.join(telas, 'renderer.js'), 'utf8'), /window\.PokeMobileAccess\.createMobileAccessView\(/);
});
