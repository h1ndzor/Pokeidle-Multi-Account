// Estrutura, contrato e DOM da tela de estoque e dos avisos de estoque.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const view = require('../src/estoque-view');
const home = require('../src/home-view');

const html = fs.readFileSync(path.join(__dirname, '../src/index.html'), 'utf8');
const renderer = fs.readFileSync(path.join(__dirname, '../src/renderer.js'), 'utf8');
const homeSource = fs.readFileSync(path.join(__dirname, '../src/home-view.js'), 'utf8');

const grupo = (extra = {}) => ({ disponivel: true, ativo: true, duracaoMs: 9 * 86400000, duracaoTexto: '9 dias', aviso: null, ...extra });
const estoque = (bolas = grupo(), pocoes = grupo({ duracaoTexto: '3 dias' }), revives = grupo({ duracaoTexto: '2 dias' })) =>
  ({ alerta: [bolas, pocoes, revives].some(g => g.aviso), grupos: { bolas, pocoes, revives } });
const indisponivel = () => ({ disponivel: false, ativo: null, duracaoMs: null, duracaoTexto: 'indisponível', aviso: null });

test('estoque disponível vira texto em português simples, por grupo', () => {
  const v = view.viewOf(estoque());
  assert.equal(v.disponivel, true);
  assert.equal(v.alerta, false);
  assert.equal(view.texto(v), 'Estoque — Bolas: 9 dias · Poções: 3 dias · Revives: 2 dias');
  assert.deepEqual(view.partes(v).map(p => p.texto), ['Bolas: 9 dias', 'Poções: 3 dias', 'Revives: 2 dias']);
});

test('estoque indisponível não inventa números e não parece erro', () => {
  const v = view.viewOf(estoque(indisponivel(), indisponivel(), indisponivel()));
  assert.equal(v.disponivel, false);
  assert.equal(v.alerta, false);
  assert.equal(view.texto(v), 'Estoque: ainda não disponível');
  for (const g of Object.values(v.grupos)) assert.deepEqual([g.disponivel, g.duracaoMs, g.aviso], [false, null, null]);
  // Sem game.estoque, vazio ou lixo: mesmo texto discreto.
  assert.equal(view.texto(undefined), 'Estoque: ainda não disponível');
  assert.equal(view.texto({}), 'Estoque: ainda não disponível');
  assert.equal(view.texto({ grupos: { bolas: null } }), 'Estoque: ainda não disponível');
  assert.equal(view.texto('texto'), 'Estoque: ainda não disponível');
});

test('avisos baixo, zerado e desligado aparecem destacados sem mudar o número', () => {
  const baixo = view.viewOf(estoque(grupo({ duracaoTexto: '5 h 20 min', aviso: 'baixo' })));
  assert.equal(baixo.alerta, true);
  assert.equal(baixo.grupos.bolas.aviso, 'baixo');
  assert.match(view.texto(baixo), /Bolas: 5 h 20 min \(estoque baixo\)/);

  const zerado = view.viewOf(estoque(grupo({ duracaoMs: 0, duracaoTexto: 'menos de 1 h', aviso: 'zerado' })));
  assert.equal(zerado.alerta, true);
  assert.equal(view.texto(zerado), 'Estoque — Bolas: zerado · Poções: 3 dias · Revives: 2 dias');

  const desligado = view.viewOf(estoque(grupo({ ativo: false, aviso: 'desligado' })));
  assert.equal(desligado.alerta, true);
  assert.match(view.texto(desligado), /Bolas: 9 dias \(automação desligada\)/);
  assert.match(view.avisoTexto('zerado'), /zerado/i);
  assert.match(view.avisoTexto('baixo'), /baixo/i);
  assert.match(view.avisoTexto('desligado'), /automação/i);
  assert.equal(view.avisoTexto(null), '');
});

test('zero exato vira zerado na tela mesmo com automação desligada, sem alerta; ausência segue indisponível', () => {
  const v = view.viewOf(estoque(grupo({ ativo: false, duracaoMs: 0, duracaoTexto: 'menos de 1 h', aviso: null })));
  assert.equal(v.alerta, false);
  assert.equal(v.grupos.bolas.aviso, null);
  assert.equal(v.grupos.bolas.texto, 'zerado');
  assert.match(view.texto(v), /^Estoque — Bolas: zerado · /);
  assert.doesNotMatch(view.texto(v), /automação desligada/);
  const ausente = view.viewOf(estoque(indisponivel()));
  assert.equal(ausente.grupos.bolas.texto, 'indisponível');
  assert.equal(ausente.alerta, false);
});

test('alerta só com grupo disponível; valor inválido não é aceito como aviso', () => {
  const soIndisponivel = view.viewOf({ alerta: true, grupos: { bolas: indisponivel(), pocoes: indisponivel(), revives: indisponivel() } });
  assert.equal(soIndisponivel.alerta, false);
  const estranho = view.viewOf(estoque(grupo({ aviso: 'inventado' })));
  assert.equal(estranho.grupos.bolas.aviso, null);
  assert.equal(estranho.alerta, false);
  const parcial = view.viewOf(estoque(grupo(), indisponivel(), indisponivel()));
  assert.equal(parcial.disponivel, true);
  assert.match(view.texto(parcial), /Poções: indisponível/);
});

test('Painel projeta o estoque da conta e monta a linha no DOM ao lado dos demais dados', () => {
  const s = {
    accountCount: 1, order: [0], memory: { limitMb: 200 },
    accounts: [{ enabled: true, name: 'Azul', game: { memory: 50, summary: { xpH: 100 }, estoque: estoque() } }],
    game: {}
  };
  const [row] = home.accountsOf(s);
  assert.equal(row.estoque.disponivel, true);
  const elem = () => ({ children: [], setAttribute(k, v) { this[k] = v; }, append(...xs) { this.children.push(...xs); }, replaceChildren(...xs) { this.children = xs; } });
  const roots = {}, doc = { createElement: elem, createElementNS: elem, querySelector: k => roots[k] ??= elem() };
  const draw = home.createView(doc, () => {});
  draw(s);
  const dom = JSON.stringify(roots);
  assert.match(dom, /home-estoque/);
  assert.match(dom, /Bolas: 9 dias/);
  assert.match(dom, /Poções: 3 dias/);
  assert.match(dom, /Revives: 2 dias/);
  assert.doesNotMatch(dom, /ainda não disponível/);

  s.accounts[0].game.estoque = estoque(grupo({ duracaoTexto: '2 h 10 min', aviso: 'baixo' }), indisponivel(), indisponivel());
  draw(s);
  const alerta = JSON.stringify(roots);
  assert.match(alerta, /estoque-aviso-baixo/);
  assert.match(alerta, /2 h 10 min \(estoque baixo\)/);

  s.accounts[0].game.estoque = undefined;
  draw(s);
  assert.match(JSON.stringify(roots), /Estoque: ainda não disponível/);
  assert.doesNotMatch(JSON.stringify(roots), /estoque-alerta/);
});

test('Por conta tem o card de estoque e o renderer usa o módulo de view', () => {
  const panel = html.split('id="account-panel"')[1].split('</section>')[0];
  assert.match(panel, /id="pa-estoque"/);
  assert.ok(panel.includes('Poções e revives, quando houver dados recentes; bolas ainda indisponíveis'));
  assert.ok(panel.includes('desligar com estoque baixo'));
  assert.ok(panel.includes('O resumo do estoque omite grupos indisponíveis'));
  assert.ok(!panel.includes('desligar por falta de itens'));
  assert.match(renderer, /renderEstoqueResumo\(pa\('#pa-estoque'\), a\.game\?\.estoque\)/);
  assert.match(renderer, /window\.PokeEstoqueView\.viewOf\(estoque\)/);
  assert.match(html, /<script src="estoque-view\.js"><\/script>\s*<script src="bar\.js">/);
  assert.doesNotMatch(homeSource, /innerHTML/);
});

test('Ajustes → Avisos oferece o aviso de estoque no Windows e no celular', () => {
  const label = 'Estoque de poções e revives';
  const notify = renderer.match(/const NOTIFY_LABELS = \{([^\n]+)\};/)?.[1] ?? '';
  const remote = renderer.match(/const REMOTE_LABELS = \{([^\n]+)\};/)?.[1] ?? '';
  assert.ok(notify.includes(`estoque: '${label}'`), 'NOTIFY_LABELS tem estoque');
  assert.ok(remote.includes(`estoque: '${label}'`), 'REMOTE_LABELS tem estoque');
  assert.ok(!notify.includes('bolas, poções e revives'), 'não anuncia alerta de bolas');
  assert.ok(!remote.includes('bolas, poções e revives'), 'não anuncia alerta de bolas');
  const remoteTypes = fs.readFileSync(path.join(__dirname, '../src/remote-alerts.js'), 'utf8');
  assert.ok(remoteTypes.includes(`estoque: '${label}'`), 'REMOTE_TYPES tem o mesmo rótulo');
  // Os dois laços genéricos continuam enviando os comandos existentes.
  assert.match(renderer, /command\('notify-options', \{ \[key\]: input\.checked \}\)/);
  assert.match(renderer, /command\('remote-options', \{ types: \{ \[key\]: input\.checked \} \}\)/);
  // Estoque nasce false: só marca o que estiver ligado de verdade.
  assert.match(renderer, /input\.checked = state\.notify\[input\.dataset\.key\] === true;/);
  assert.match(renderer, /input\.checked = r\.types\[input\.dataset\.key\] === true;/);
});

test('O resumo de 6 h diz quais grupos entram e que indisponíveis ficam de fora', () => {
  // Aviso junto da opção, em texto simples; só DOM (createElement/textContent), sem innerHTML novo.
  assert.match(renderer, /key === 'estoqueResumo'/);
  assert.match(renderer, /Poções e revives, quando houver dados recentes; bolas ainda indisponíveis\. O resumo omite grupos indisponíveis\./);
  assert.doesNotMatch(renderer, /Ainda sem leitura confirmada do estoque no jogo/);
  assert.match(renderer, /document\.createElement\('small'\)/);
  assert.match(renderer, /nota\.textContent = /);
  assert.equal((renderer.match(/innerHTML/g) ?? []).length, 1, 'o único innerHTML continua sendo o de antes');
});

test('CSP intacta, sem estilo inline, sem innerHTML novo e sem lógica de estoque no renderer', () => {
  assert.equal(html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1],
    "default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'");
  assert.doesNotMatch(html, /style="|onclick=/i);
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '../src/estoque-view.js'), 'utf8'), /style="|onclick=|innerHTML/);
  assert.equal((renderer.match(/innerHTML/g) ?? []).length, 1, 'continua sendo o único innerHTML do renderer');
});
