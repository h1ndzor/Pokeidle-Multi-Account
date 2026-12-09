// Garante dependências locais e a política de segurança da página.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { ICONS } = require('../src/icons');
const html = fs.readFileSync(require('node:path').join(__dirname, '../src/index.html'), 'utf8');
test('ícones declarados existem na tabela fechada', () => {
  for (const match of html.matchAll(/data-icon="([^"]+)"/g)) assert.ok(Object.hasOwn(ICONS, match[1]));
});
test('dependências carregam em ordem antes do renderer', () => {
  const names = [...html.matchAll(/<script src="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(names, ['format.js', 'pulse.js', 'icons.js', 'activity.js', 'objectives-view.js', 'bar.js', 'renderer.js']);
});
test('CSP permanece exata e não há código inline', () => {
  assert.equal(html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1], "default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'");
  assert.doesNotMatch(html, /style="|onclick=/i);
});

test('as 15 abas possuem slots vazios sem emojis e com o mapeamento esperado', () => {
  const tabs = [...html.matchAll(/<button[^>]*role="tab"[^>]*>(.*?)<\/button>/g)];
  assert.equal(tabs.length, 15);
  const names = 'atividade relogio alvo tarefas video colunas tv contas mira espadas castelo ingresso sino raio atualizar'.split(' ');
  tabs.forEach((tab, index) => {
    const slots = [...tab[1].matchAll(/<span class="tab-icon icon-slot" aria-hidden="true" data-icon="([^"]+)">([^<]*)<\/span>/g)];
    assert.equal(slots.length, 1);
    assert.equal(slots[0][1], names[index]);
    assert.equal(slots[0][2], '');
    assert.ok(Object.hasOwn(ICONS, slots[0][1]));
  });
});

test('seção de atividade está ligada à aba', () => {
  assert.match(html, /id="tab-activity" data-panel="activity-panel"/);
  assert.match(html, /id="activity-panel"[^>]*aria-labelledby="tab-activity"[^>]*hidden/);
});

test('seção de objetivos está ligada à aba', () => {
  assert.match(html, /id="tab-objectives" data-panel="objectives-panel"/);
  assert.match(html, /id="objectives-panel"[^>]*aria-labelledby="tab-objectives"[^>]*hidden/);
});
