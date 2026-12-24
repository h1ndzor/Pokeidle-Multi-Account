'use strict';
// PWA do celular (contrato v1): renderização pura, DOM sem HTML cru,
// estados, avisos privados, canário, manifesto e atualização controlada.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const app = require('../src/mobile-web/app.js');
const four = require('./fixtures/mobile/four.json');
const detail = require('./fixtures/mobile/detail.json');
const empty = require('./fixtures/mobile/empty.json');
const locked = require('./fixtures/mobile/locked.json');
const privado = require('./fixtures/mobile/private.json');

const DIR = path.join(__dirname, '..', 'src', 'mobile-web');
const clone = valor => structuredClone(valor);

// ---- DOM simulado (sem innerHTML: a árvore pura é montada com createElement) ----

function elementoFalso(tag, ns, doc) {
  const attrs = new Map();
  const el = {
    nodeType: 1,
    tagName: String(tag).toUpperCase(),
    namespaceURI: ns || null,
    ownerDocument: doc,
    childNodes: [],
    setAttribute(nome, valor) { attrs.set(String(nome), String(valor)); },
    getAttribute(nome) { return attrs.has(String(nome)) ? attrs.get(String(nome)) : null; },
    removeAttribute(nome) { attrs.delete(String(nome)); },
    hasAttribute(nome) { return attrs.has(String(nome)); },
    getAttributeNames() { return Array.from(attrs.keys()); },
    focus() { if (doc) doc.activeElement = el; },
    blur() { if (doc && doc.activeElement === el) doc.activeElement = null; },
    appendChild(filho) { el.childNodes.push(filho); return filho; },
    removeChild(filho) {
      const i = el.childNodes.indexOf(filho);
      if (i < 0) throw new Error('filho inexistente');
      el.childNodes.splice(i, 1);
      return filho;
    },
    get firstChild() { return el.childNodes[0] || null; },
    get textContent() {
      return el.childNodes.map(t => (t.nodeType === 3 ? t.texto : t.textContent)).join('');
    }
  };
  return el;
}

function documentoFalso() {
  const doc = {
    activeElement: null,
    createElement(tag) { return elementoFalso(tag, null, doc); },
    createElementNS(ns, tag) { return elementoFalso(tag, ns, doc); },
    createTextNode(texto) { return { nodeType: 3, texto: String(texto), ownerDocument: doc }; },
    getElementById() { return null; }
  };
  return doc;
}

function montar(arvore) {
  const doc = documentoFalso();
  const raiz = doc.createElement('main');
  app.aplicar(raiz, arvore);
  return raiz;
}

function elementos(raiz, tag) {
  const saida = [];
  (function andar(noh) {
    if (!noh || noh.nodeType !== 1) return;
    if (!tag || noh.tagName === tag.toUpperCase()) saida.push(noh);
    for (const filho of noh.childNodes) andar(filho);
  })(raiz);
  return saida;
}

function linhas(raiz) {
  const saida = [];
  (function andar(noh) {
    if (!noh) return;
    if (noh.nodeType === 3) { if (noh.texto.trim()) saida.push(noh.texto); return; }
    for (const filho of noh.childNodes) andar(filho);
  })(raiz);
  return saida;
}

function textoDe(raiz) {
  return linhas(raiz).join('\n');
}

function todosAtributos(raiz) {
  const saida = [];
  (function andar(noh) {
    if (!noh || noh.nodeType !== 1) return;
    for (const nome of noh.getAttributeNames()) saida.push([noh.tagName.toLowerCase(), nome, noh.getAttribute(nome)]);
    for (const filho of noh.childNodes) andar(filho);
  })(raiz);
  return saida;
}

function porClasse(raiz, classe) {
  return elementos(raiz, null).filter(el => {
    const valor = el.getAttribute('class');
    return typeof valor === 'string' && valor.split(/\s+/).includes(classe);
  });
}

function estadoDe(arvore) {
  return arvore.attrs['data-estado'];
}

// =====================================================================
// Renderização das fixtures
// =====================================================================

test('four.json: quatro cartões, presenças, sessão, diárias, estoque e avisos', () => {
  const arvore = app.render(clone(four), four.asOf);
  assert.equal(estadoDe(arvore), 'contas');
  assert.equal(arvore.attrs['data-anuncio'], '4 contas atualizadas: 1 online, 1 offline, 1 desconhecida, 1 inativa.');
  const dom = montar(arvore);

  const cartoes = elementos(dom, 'article');
  assert.equal(cartoes.length, 4);
  assert.deepEqual(cartoes.map(c => c.getAttribute('data-presenca')), ['online', 'offline', 'unknown', 'inactive']);
  assert.deepEqual(cartoes.map(c => elementos(c, 'h3')[0].textContent), ['Conta 1', 'Conta 2', 'Conta 3', 'Conta 4']);
  assert.deepEqual(cartoes.map(c => porClasse(c, 'presenca-texto')[0].textContent), ['Online', 'Offline', 'Desconhecida', 'Inativa']);

  // Cada presença tem ícone (svg) + texto.
  for (const cartao of cartoes) {
    const selo = porClasse(cartao, 'presenca')[0];
    assert.ok(selo, 'selo de presença');
    assert.equal(elementos(selo, 'svg').length, 1, 'um ícone no selo');
    assert.equal(selo.getAttribute('class').includes('presenca-'), true);
  }

  // Valores do primeiro cartão: Sessão, XP/h, Gold/h, Abates, Shinies, Drops + diárias.
  const valores = cartao => elementos(cartao, 'dd').map(dd => dd.textContent);
  assert.deepEqual(valores(cartoes[0]), ['31 min', '24.000', '480', '135', '0', '2', 'Pendente', 'Feito', 'Livre']);
  assert.deepEqual(valores(cartoes[1]), ['—', '—', '—', '—', '—', '—', 'Feito', 'Fora', 'Feita']);
  assert.deepEqual(valores(cartoes[2]), ['—', '—', '—', '—', '—', '—', '—', '—', '—']);
  assert.deepEqual(valores(cartoes[3]), ['—', '—', '—', '—', '—', '—', '—', '—', '—']);

  // Local só para online; rótulos Local nas quatro posições.
  assert.deepEqual(elementos(cartoes[0], 'dd').length, 9);
  assert.equal(porClasse(cartoes[0], 'valor-local')[0].textContent, 'Hunt');
  assert.equal(porClasse(cartoes[1], 'valor-local')[0].textContent, '—');

  // Estoque indisponível em todos os cartões.
  assert.equal(porClasse(dom, 'estoque').length, 4);
  for (const p of porClasse(dom, 'estoque')) assert.equal(p.textContent, 'Estoque: ainda não disponível');

  // Avisos recentes, do mais recente para o mais antigo.
  const avisos = elementos(dom, 'li');
  assert.equal(avisos.length, 2);
  assert.equal(textoDe(avisos[0]).includes('Drop na Conta 1'), true);
  assert.equal(textoDe(avisos[0]).includes('há 1 s'), true);
  assert.equal(textoDe(avisos[1]).includes('Quedas na Conta 2'), true);
  assert.equal(textoDe(avisos[1]).includes('há 5 s'), true);
  assert.equal(textoDe(dom).includes('Avisos recentes'), true);
  assert.equal(textoDe(dom).includes('Atualizado agora'), true);
});

test('private.json: um cartão e aviso genérico sem origem', () => {
  const arvore = app.render(clone(privado), privado.asOf);
  assert.equal(estadoDe(arvore), 'contas');
  assert.equal(arvore.attrs['data-anuncio'], '1 conta atualizada: 1 online.');
  const dom = montar(arvore);
  assert.equal(elementos(dom, 'article').length, 1);
  const avisos = elementos(dom, 'li');
  assert.equal(avisos.length, 1);
  assert.equal(textoDe(avisos[0]).includes('Aviso de uma conta'), true);
  const texto = textoDe(dom);
  assert.equal(texto.includes('Shiny'), false);
  assert.equal(texto.includes('Drop na'), false);
  assert.equal(texto.includes('na Conta'), false);
});

test('empty.json: nenhuma conta habilitada (não é falha de rede)', () => {
  const arvore = app.render(clone(empty), empty.asOf);
  assert.equal(estadoDe(arvore), 'vazio');
  assert.equal(arvore.attrs['data-anuncio'], 'Nenhuma conta habilitada.');
  const dom = montar(arvore);
  const texto = textoDe(dom);
  assert.equal(texto.includes('Nenhuma conta'), true);
  assert.equal(texto.includes('Ative uma conta no PC para ver o resumo aqui.'), true);
  assert.equal(elementos(dom, 'article').length, 0);
  assert.equal(texto.includes('Sem conexão'), false);
});

test('locked.json: apaga o resto e mostra só "Bloqueado no PC"', () => {
  const arvore = app.render(clone(locked), 1800000000000);
  assert.equal(estadoDe(arvore), 'bloqueado');
  assert.equal(arvore.attrs['data-anuncio'], 'Bloqueado no PC.');
  const dom = montar(arvore);
  const texto = textoDe(dom);
  assert.equal(texto.includes('Bloqueado no PC'), true);
  assert.equal(texto.includes('Abra o app no computador para desbloquear.'), true);
  assert.equal(elementos(dom, 'article').length, 0);
  assert.equal(elementos(dom, 'header').length, 0);
  assert.equal(texto.includes('Avisos'), false);
  assert.equal(texto.includes('Conta 1'), false);
  assert.equal(texto.includes('Online'), false);
  // Mesmo com campos extras, o bloqueio não mostra dados.
  const comExtras = { locked: true, accounts: clone(four.accounts), events: clone(four.events), asOf: four.asOf };
  assert.equal(textoDe(montar(app.render(comExtras, four.asOf))).includes('Conta 1'), false);
});

// =====================================================================
// Estados de erro, obsoleto e entradas inválidas
// =====================================================================

test('erro de rede: null/vazio mostra "Sem conexão" sem dados', () => {
  for (const entrada of [null, undefined, {}, [], 'texto']) {
    const arvore = app.render(entrada, 0);
    assert.equal(estadoDe(arvore), 'erro');
    const dom = montar(arvore);
    const texto = textoDe(dom);
    assert.equal(texto.includes('Sem conexão'), true);
    assert.equal(elementos(dom, 'article').length, 0);
    assert.equal(texto.includes('Conta 1'), false);
    const botao = elementos(dom, 'button');
    assert.equal(botao.length, 1);
    assert.equal(botao[0].getAttribute('data-acao'), 'tentar');
    assert.equal(botao[0].textContent, 'Tentar de novo');
  }
});

test('obsoleto: 15 s sem renovação limpa a tela e mostra "Sem conexão"', () => {
  const noLimite = app.render(clone(four), four.asOf + 15000);
  assert.equal(estadoDe(noLimite), 'contas');
  const velho = app.render(clone(four), four.asOf + 15001);
  assert.equal(estadoDe(velho), 'erro');
  const dom = montar(velho);
  const texto = textoDe(dom);
  assert.equal(texto.includes('Sem conexão'), true);
  assert.equal(texto.includes('Conta 1'), false);
  assert.equal(texto.includes('24.000'), false);
  assert.equal(texto.includes('Hunt'), false);
  assert.equal(texto.includes('Avisos recentes'), false);
  // Relógio inválido também cai em erro, nunca em dados.
  assert.equal(estadoDe(app.render(clone(four), NaN)), 'erro');
  assert.equal(estadoDe(app.render(clone(four), four.asOf + '15001')), 'erro');
});

test('formas inválidas viram erro e nunca lançam exceção', () => {
  const casos = [
    { locked: 'false', asOf: four.asOf, accounts: [], events: [] },
    { locked: 0, asOf: four.asOf, accounts: [], events: [] },
    { locked: false, asOf: '1800000000000', accounts: [], events: [] },
    { locked: false, asOf: four.asOf, accounts: null, events: [] },
    { locked: false, asOf: four.asOf, accounts: [], events: null },
    { locked: false, asOf: four.asOf, accounts: new Array(5).fill(clone(four.accounts[0])), events: [] },
    { locked: false, asOf: four.asOf, accounts: [], events: new Array(21).fill({ at: four.asOf, id: 1, type: 'drop' }) }
  ];
  for (const caso of casos) {
    const arvore = app.render(caso, four.asOf);
    assert.equal(estadoDe(arvore), 'erro');
    assert.equal(textoDe(montar(arvore)).includes('Sem conexão'), true);
  }
  // Conta malformada é descartada; as demais continuam.
  const parcial = clone(four);
  parcial.accounts[1] = { id: 9, presence: 'online' };
  parcial.accounts[2] = null;
  const dom = montar(app.render(parcial, four.asOf));
  const cartoes = elementos(dom, 'article');
  assert.deepEqual(cartoes.map(c => c.getAttribute('data-presenca')), ['online', 'inactive']);
  assert.deepEqual(cartoes.map(c => elementos(c, 'h3')[0].textContent), ['Conta 1', 'Conta 4']);
});

// =====================================================================
// Listas permitidas (presença, local, estoque, avisos)
// =====================================================================

test('presença desconhecida e local fora da lista não vazam valores', () => {
  const snap = clone(four);
  snap.accounts[0].presence = 'canario-presenca';
  snap.accounts[1].presence = 'online';
  snap.accounts[1].place = 'canario-local';
  snap.accounts[0].place = 'hunt'; // não-online não mostra local
  const dom = montar(app.render(snap, snap.asOf));
  const cartoes = elementos(dom, 'article');
  assert.equal(cartoes[0].getAttribute('data-presenca'), 'unknown');
  assert.equal(porClasse(cartoes[0], 'presenca-texto')[0].textContent, 'Desconhecida');
  assert.equal(porClasse(cartoes[0], 'valor-local')[0].textContent, '—');
  assert.equal(porClasse(cartoes[1], 'valor-local')[0].textContent, '—');
  assert.equal(textoDe(dom).includes('canario'), false);
  assert.equal(textoDe(dom).includes('Hunt'), false);
});

test('estoque: disponível formata duração e aviso; sem grupos fica indisponível', () => {
  const snap = clone(four);
  snap.accounts[0].stock = {
    bolas: { ativo: true, duracaoMs: 2 * 86400000 + 3 * 3600000, aviso: 'baixo' },
    pocoes: null,
    revives: { ativo: true, duracaoMs: null, aviso: null }
  };
  snap.accounts[1].stock = { bolas: null, pocoes: null, revives: null };
  snap.accounts[2].stock = 'canario-estoque';
  const dom = montar(app.render(snap, snap.asOf));
  const cartoes = elementos(dom, 'article');
  const estoque = cartao => porClasse(cartao, 'estoque')[0].textContent;
  assert.equal(estoque(cartoes[0]), 'Estoque · Bolas: 2 d 3 h (baixo) · Revives: —');
  assert.equal(estoque(cartoes[1]), 'Estoque: ainda não disponível');
  assert.equal(estoque(cartoes[2]), 'Estoque: ainda não disponível');
  assert.equal(textoDe(dom).includes('canario'), false);
});

test('estoque: zero exato vira zerado mesmo com automação desligada, sem alerta', () => {
  const snap = clone(four);
  snap.accounts[0].stock = {
    bolas: { ativo: false, duracaoMs: 0, aviso: null },
    pocoes: { ativo: true, duracaoMs: 0, aviso: 'zerado' },
    revives: { ativo: true, duracaoMs: null, aviso: null }
  };
  const dom = montar(app.render(snap, snap.asOf));
  const cartoes = elementos(dom, 'article');
  assert.equal(porClasse(cartoes[0], 'estoque')[0].textContent, 'Estoque · Bolas: zerado · Poções: zerado · Revives: —');
});

test('avisos: tipo/id fora do contrato viram genéricos e o tempo relativo é limitado', () => {
  const snap = clone(four);
  snap.accounts[0].session = null;
  snap.events = [
    { at: four.asOf, id: 1, type: 'shiny' },
    { at: four.asOf - 90000, id: 1, type: 'estoque' },
    { at: four.asOf - 2 * 86400000, id: 2, type: 'drop' },
    { at: four.asOf - 1000, id: 1, type: 'canario-tipo' },
    { at: four.asOf - 1000, id: 99, type: 'drop' },
    { at: four.asOf + 5000, id: 3, type: 'quedas' },
    { at: 'canario-data', id: 4, type: 'drop' }
  ];
  const dom = montar(app.render(snap, snap.asOf));
  const itens = elementos(dom, 'li').map(li => textoDe(li));
  assert.equal(itens.length, 7);
  assert.equal(itens[0] === 'Shiny na Conta 1\nagora', true);
  assert.equal(itens[1] === 'Estoque na Conta 1\nhá 1 min', true);
  assert.equal(itens[2] === 'Drop na Conta 2\nhá 2 d', true);
  assert.equal(itens[3] === 'Aviso de uma conta\nhá 1 s', true);
  assert.equal(itens[4] === 'Aviso de uma conta\nhá 1 s', true);
  assert.equal(itens[5] === 'Quedas na Conta 3\nagora', true);
  assert.equal(itens[6] === 'Drop na Conta 4', true);
  assert.equal(textoDe(dom).includes('canario'), false);
  // Sem avisos, a seção permanece com uma mensagem curta.
  const semAvisos = clone(empty);
  semAvisos.accounts = [clone(four.accounts[0])];
  const dom2 = montar(app.render(semAvisos, semAvisos.asOf));
  assert.equal(textoDe(dom2).includes('Nenhum aviso recente.'), true);
});

test('canário: nenhuma string fora do contrato aparece no DOM simulado', () => {
  const CANARIO = 'CANARIO_9f3a<script>"\'\u202E' + 'x'.repeat(65536);
  const snap = clone(four);
  snap[CANARIO] = CANARIO;
  snap.accounts[0].nome = CANARIO;
  snap.accounts[0].nick = CANARIO;
  snap.accounts[0].idJogo = CANARIO;
  snap.accounts[0].presence = CANARIO;
  snap.accounts[0].place = CANARIO;
  snap.accounts[0].ageMs = CANARIO;
  snap.accounts[0].session.xpH = CANARIO;
  snap.accounts[0].session.goldH = CANARIO;
  snap.accounts[0].session.minutes = CANARIO;
  snap.accounts[0].session.extra = CANARIO;
  snap.accounts[0].daily.vote = CANARIO;
  snap.accounts[0].daily.passe = '__proto__';
  snap.accounts[0].daily.torre = 'constructor';
  snap.accounts[0].stock = { canario: CANARIO, bolas: { ativo: true, duracaoMs: CANARIO, aviso: CANARIO } };
  snap.accounts[1].presence = 'toString';
  snap.accounts[1].place = 'hasOwnProperty';
  snap.events = [
    { at: four.asOf, id: 1, type: CANARIO, extra: CANARIO },
    { at: CANARIO, id: CANARIO, type: 'drop', extra: CANARIO },
    { at: four.asOf, id: 2, type: 'constructor' }
  ];
  const arvore = app.render(snap, snap.asOf);
  const dom = montar(arvore);
  const texto = textoDe(dom);
  assert.equal(texto.includes('CANARIO'), false);
  assert.equal(texto.includes('__proto__'), false);
  assert.equal(texto.includes('constructor'), false);
  assert.equal(texto.includes('toString'), false);
  assert.equal(texto.includes('hasOwnProperty'), false);
  assert.equal(texto.includes('function'), false);
  assert.equal(texto.includes('undefined'), false);
  assert.equal(texto.includes('null'), false);
  for (const [, nome, valor] of todosAtributos(dom)) {
    assert.equal(String(valor).includes('CANARIO'), false, 'atributo ' + nome);
    assert.equal(String(valor).includes('constructor'), false, 'atributo ' + nome);
  }
  // O anúncio também não carrega dado bruto.
  assert.equal(String(arvore.attrs['data-anuncio']).includes('CANARIO'), false);
});

// =====================================================================
// HTML, APIs perigosas, CSP e manifesto
// =====================================================================

function arquivosDoDiretorio(dir) {
  const saida = [];
  for (const entrada of fs.readdirSync(dir, { withFileTypes: true })) {
    const caminho = path.join(dir, entrada.name);
    if (entrada.isDirectory()) saida.push(...arquivosDoDiretorio(caminho));
    else saida.push(caminho);
  }
  return saida;
}

test('sem APIs perigosas nem armazenamento em src/mobile-web', () => {
  const arquivos = arquivosDoDiretorio(DIR);
  assert.ok(arquivos.some(f => f.endsWith('app.js')));
  const proibidos = [
    ['innerHTML', /innerHTML/],
    ['outerHTML', /outerHTML/],
    ['insertAdjacentHTML', /insertAdjacentHTML/],
    ['eval(', /\beval\s*\(/],
    ['Function', /\bFunction\s*\(/],
    ['document.write', /document\.write\b/],
    ['document.cookie', /document\.cookie\b/],
    ['localStorage', /localStorage/],
    ['sessionStorage', /sessionStorage/],
    ['indexedDB', /indexedDB/],
    ['XMLHttpRequest', /XMLHttpRequest/],
    ['WebSocket', /WebSocket/],
    ['serviceWorker', /serviceWorker/],
    ['sendBeacon', /sendBeacon/],
    ['fetch(', /\bfetch\s*\(/]
  ];
  for (const caminho of arquivos) {
    if (!/\.(html|js|css|svg|webmanifest)$/.test(caminho)) continue;
    const conteudo = fs.readFileSync(caminho, 'utf8');
    for (const [nome, regex] of proibidos) {
      assert.equal(regex.test(conteudo), false, nome + ' em ' + path.relative(DIR, caminho));
    }
  }
});

test('index.html e CSS sem estilo/handler inline, sem script inline e sem URL externa', () => {
  const html = fs.readFileSync(path.join(DIR, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(DIR, 'styles.css'), 'utf8');
  const js = fs.readFileSync(path.join(DIR, 'app.js'), 'utf8');
  assert.equal(/(?:^|[\s<])style\s*=/.test(html), false, 'style= no HTML');
  assert.equal(/\son[a-z]+\s*=/i.test(html), false, 'handler inline no HTML');
  assert.equal(/<style[\s>]/i.test(html), false, 'tag style inline');
  for (const tag of html.match(/<script\b[^>]*>/gi) || []) {
    assert.equal(/\bsrc\s*=/.test(tag), true, 'script sem src: ' + tag);
  }
  assert.equal(/<script\b[^>]*>\s*[^<\s]/i.test(html), false, 'script inline');
  assert.equal(/<link[^>]+href\s*=\s*["']https?:/i.test(html), false);
  assert.equal(/<(?:img|iframe|object|embed)\b/i.test(html), false);
  assert.equal(/url\s*\(\s*["']?https?:/i.test(css), false);
  assert.equal(/@import\b/i.test(css), false);
  const externos = js.match(/https?:\/\/[^\s'"]+/g) || [];
  assert.deepEqual(externos, ['http://www.w3.org/2000/svg'], 'só o namespace SVG');
  // Referências locais do HTML/CSS existem.
  for (const rel of ['manifest.webmanifest', 'styles.css', 'app.js', 'icon.svg', 'icon-192.png']) {
    assert.equal(fs.existsSync(path.join(DIR, rel)), true, rel + ' existe');
    assert.equal(html.includes(rel), true, rel + ' referenciado');
  }
  // Nada de DOM gerado com style/on* em nenhum estado.
  const estados = [
    app.render(clone(four), four.asOf),
    app.render(clone(detail), detail.asOf, { conta: 1 }),
    app.render(clone(detail), detail.asOf, { conta: 1, dropsTodos: true }),
    app.render(clone(detail), detail.asOf, { conta: 3 }),
    app.render(clone(four), four.asOf, 1),
    app.render(clone(empty), empty.asOf),
    app.render(clone(locked), four.asOf),
    app.render(clone(privado), privado.asOf),
    app.render(null, 0),
    app.renderCarregando(),
    app.renderPareamento()
  ];
  for (const arvore of estados) {
    const dom = montar(arvore);
    for (const [tag, nome, valor] of todosAtributos(dom)) {
      assert.equal(/^on/i.test(nome), false, 'handler ' + nome + ' em ' + tag);
      assert.notEqual(nome, 'style', 'style em ' + tag);
      assert.equal(/javascript:/i.test(String(valor)), false);
    }
  }
});

test('manifesto válido e ícones locais existem', () => {
  const bruto = fs.readFileSync(path.join(DIR, 'manifest.webmanifest'), 'utf8');
  const manifest = JSON.parse(bruto);
  assert.equal(manifest.name, 'PokeIdle Multi · Celular');
  assert.equal(typeof manifest.short_name, 'string');
  assert.ok(manifest.short_name.length > 0 && manifest.short_name.length <= 12);
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  assert.equal(manifest.id, './');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.lang, 'pt-BR');
  assert.match(manifest.background_color, /^#[0-9a-f]{6}$/i);
  assert.match(manifest.theme_color, /^#[0-9a-f]{6}$/i);
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2);
  const tamanhos = manifest.icons.map(i => i.sizes);
  assert.equal(tamanhos.includes('192x192'), true);
  assert.equal(tamanhos.includes('512x512'), true);
  for (const icone of manifest.icons) {
    assert.equal(typeof icone.src, 'string');
    assert.equal(/^(?:[a-z]+:)?\/\//i.test(icone.src), false, 'ícone local');
    const caminho = path.join(DIR, icone.src);
    assert.equal(fs.existsSync(caminho), true, icone.src + ' existe');
    if (icone.type === 'image/png') {
      const bytes = fs.readFileSync(caminho);
      assert.deepEqual(Array.from(bytes.subarray(0, 8)), [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], icone.src + ' é PNG');
    } else if (icone.type === 'image/svg+xml') {
      assert.equal(fs.readFileSync(caminho, 'utf8').includes('<svg'), true);
    }
  }
});

test('tela de pareamento é só visual e o main usa fetchSnapshot injetável', async () => {
  const arvore = app.renderPareamento();
  assert.equal(estadoDe(arvore), 'pareamento');
  const dom = montar(arvore);
  const texto = textoDe(dom);
  assert.equal(texto.includes('Parear celular'), true);
  assert.equal(texto.includes('Digite o código de 8 dígitos que aparece no PC.'), true);
  const input = elementos(dom, 'input');
  assert.equal(input.length, 1);
  assert.equal(input[0].getAttribute('id'), 'codigo');
  assert.equal(input[0].getAttribute('maxlength'), '8');
  assert.equal(input[0].getAttribute('inputmode'), 'numeric');
  assert.equal(elementos(dom, 'label')[0].getAttribute('for'), 'codigo');
  const botoes = elementos(dom, 'button');
  assert.equal(botoes.length, 1);
  assert.equal(botoes[0].textContent, 'Parear');
  assert.equal(botoes[0].getAttribute('type'), 'button');
  assert.equal(elementos(dom, 'form').length, 0);
  assert.equal(texto.includes('ainda não está ativo'), true);

  // Sem fetchSnapshot: tela de pareamento, nenhuma leitura.
  const pagina = paginaFalsa(undefined);
  assert.equal(app.iniciarNaPagina(pagina.win, pagina.doc), null);
  assert.equal(pagina.tela.getAttribute('data-estado'), 'pareamento');
  assert.equal(pagina.anuncio.textContent.includes('Parear celular'), true);
});

// =====================================================================
// Controlador: 10 s visível, sem sobreposição, resposta tardia descartada
// =====================================================================

function alvoFalso(extra) {
  const ouvintes = new Map();
  return Object.assign({
    addEventListener(nome, fn) {
      if (!ouvintes.has(nome)) ouvintes.set(nome, new Set());
      ouvintes.get(nome).add(fn);
    },
    removeEventListener(nome, fn) {
      if (ouvintes.has(nome)) ouvintes.get(nome).delete(fn);
    },
    emitir(nome, evento) {
      for (const fn of Array.from(ouvintes.get(nome) || [])) fn(evento || {});
    },
    contarOuvintes(nome) {
      return (ouvintes.get(nome) || new Set()).size;
    }
  }, extra || {});
}

function relogioFalso() {
  let t = 0;
  let sequencia = 0;
  const tarefas = [];
  function agendar(tipo, fn, ms, repete) {
    const id = ++sequencia;
    tarefas.push({
      id,
      fn,
      quando: t + Math.max(0, ms),
      intervalo: repete ? Math.max(1, ms) : 0,
      ativo: true
    });
    return id;
  }
  function cancelar(id) {
    for (const tarefa of tarefas) if (tarefa.id === id) tarefa.ativo = false;
  }
  return {
    agora: () => t,
    definirIntervalo: (fn, ms) => agendar('intervalo', fn, ms, true),
    cancelarIntervalo: cancelar,
    definirTempo: (fn, ms) => agendar('tempo', fn, ms, false),
    cancelarTempo: cancelar,
    avancar(ms) {
      const alvo = t + ms;
      let guarda = 0;
      for (;;) {
        let proxima = null;
        for (const tarefa of tarefas) {
          if (!tarefa.ativo || tarefa.quando > alvo) continue;
          if (!proxima || tarefa.quando < proxima.quando || (tarefa.quando === proxima.quando && tarefa.id < proxima.id)) {
            proxima = tarefa;
          }
        }
        if (!proxima) break;
        t = proxima.quando;
        if (proxima.intervalo) proxima.quando = t + proxima.intervalo;
        else proxima.ativo = false;
        proxima.fn();
        if (++guarda > 500) throw new Error('laço infinito no relógio falso');
      }
      t = alvo;
    }
  };
}

function adiada() {
  let resolver;
  let rejeitar;
  const p = new Promise((res, rej) => { resolver = res; rejeitar = rej; });
  return { p, resolver, rejeitar };
}

const assentar = () => new Promise(resolve => setImmediate(resolve));

function cenario(ler) {
  const tempo = relogioFalso();
  const doc = alvoFalso({ hidden: false, visibilityState: 'visible' });
  const janela = alvoFalso({});
  const mostrados = [];
  const ctrl = app.iniciarAtualizacao({
    janela,
    documento: doc,
    ler,
    agora: tempo.agora,
    definirIntervalo: tempo.definirIntervalo,
    cancelarIntervalo: tempo.cancelarIntervalo,
    definirTempo: tempo.definirTempo,
    cancelarTempo: tempo.cancelarTempo,
    mostrar: arvore => mostrados.push(arvore)
  });
  return {
    tempo,
    doc,
    janela,
    mostrados,
    ctrl,
    ultimo: () => mostrados[mostrados.length - 1]
  };
}

function comOuvintes(el) {
  const ouvinte = alvoFalso({});
  el.addEventListener = ouvinte.addEventListener;
  el.removeEventListener = ouvinte.removeEventListener;
  el.emitir = ouvinte.emitir;
  return el;
}

function paginaFalsa(fetchSnapshot, extra) {
  const anuncio = { textContent: '' };
  const doc = alvoFalso({
    hidden: false,
    visibilityState: 'visible',
    createElement(tag) { return elementoFalso(tag, null, doc); },
    createElementNS(ns, tag) { return elementoFalso(tag, ns, doc); },
    createTextNode(texto) { return { nodeType: 3, texto: String(texto), ownerDocument: doc }; }
  });
  const tela = comOuvintes(elementoFalso('main', null, doc));
  doc.getElementById = id => (id === 'tela' ? tela : id === 'anuncio' ? anuncio : null);
  const rolagens = [];
  const win = alvoFalso(Object.assign({
    fetchSnapshot,
    matchMedia: () => ({ matches: false }),
    scrollTo(a, b) {
      rolagens.push(typeof a === 'object' && a !== null
        ? { top: a.top, behavior: a.behavior }
        : { top: a, behavior: 'auto' });
    }
  }, extra || {}));
  return { win, doc, tela, anuncio, rolagens };
}

test('controlador: busca ao iniciar visível, repete a cada 10 s e não sobrepõe', async () => {
  let chamadas = 0;
  const c = cenario(() => { chamadas++; return Promise.resolve(clone(four)); });
  c.ctrl.iniciar();
  assert.equal(c.ultimo().attrs['data-estado'], 'carregando');
  assert.equal(chamadas, 1);
  await assentar();
  assert.equal(c.ultimo().attrs['data-estado'], 'contas');
  c.tempo.avancar(10000);
  assert.equal(chamadas, 2);
  assert.equal(c.ultimo().attrs['data-estado'], 'contas');
  await assentar();
  assert.equal(c.ultimo().attrs['data-estado'], 'contas');
  c.tempo.avancar(10000);
  assert.equal(chamadas, 3);
  await assentar();
  // Aba oculta: nenhuma nova busca e a tela é limpa.
  c.doc.hidden = true;
  c.doc.visibilityState = 'hidden';
  c.doc.emitir('visibilitychange');
  assert.equal(c.ultimo().attrs['data-estado'], 'carregando');
  c.tempo.avancar(30000);
  assert.equal(chamadas, 3);
  // Aba visível de novo: busca imediata.
  c.doc.hidden = false;
  c.doc.visibilityState = 'visible';
  c.doc.emitir('visibilitychange');
  assert.equal(chamadas, 4);
  await assentar();
  assert.equal(c.ultimo().attrs['data-estado'], 'contas');
  c.ctrl.parar();
  c.tempo.avancar(30000);
  assert.equal(chamadas, 4);
});

test('controlador: resposta tardia de aba oculta é descartada e pagehide limpa', async () => {
  const pendentes = [];
  const c = cenario(() => {
    const d = adiada();
    pendentes.push(d);
    return d.p;
  });
  c.ctrl.iniciar();
  assert.equal(pendentes.length, 1);
  c.doc.hidden = true;
  c.doc.visibilityState = 'hidden';
  c.doc.emitir('visibilitychange');
  assert.equal(c.ultimo().attrs['data-estado'], 'carregando');
  // Resolve depois de ocultar: não pode aparecer.
  pendentes[0].resolver(clone(four));
  await assentar();
  assert.equal(c.ultimo().attrs['data-estado'], 'carregando');
  assert.equal(textoDe(montar(c.ultimo())).includes('Conta 1'), false);

  c.doc.hidden = false;
  c.doc.visibilityState = 'visible';
  c.doc.emitir('visibilitychange');
  assert.equal(pendentes.length, 2);
  pendentes[1].resolver(clone(four));
  await assentar();
  assert.equal(c.ultimo().attrs['data-estado'], 'contas');

  // pagehide limpa e cancela; a resposta seguinte não volta.
  c.tempo.avancar(10000);
  assert.equal(pendentes.length, 3);
  c.janela.emitir('pagehide');
  assert.equal(c.ultimo().attrs['data-estado'], 'carregando');
  pendentes[2].resolver(clone(four));
  await assentar();
  assert.equal(c.ultimo().attrs['data-estado'], 'carregando');
  c.tempo.avancar(30000);
  assert.equal(pendentes.length, 3);
  c.janela.emitir('pageshow');
  assert.equal(pendentes.length, 4);
  pendentes[3].resolver(clone(four));
  await assentar();
  assert.equal(c.ultimo().attrs['data-estado'], 'contas');
});

test('controlador: sem renovação em 15 s mostra "Sem conexão" e descarta a resposta atrasada', async () => {
  const pendentes = [];
  const c = cenario(() => {
    const d = adiada();
    pendentes.push(d);
    return d.p;
  });
  c.ctrl.iniciar();
  pendentes[0].resolver(clone(four));
  await assentar();
  assert.equal(c.ultimo().attrs['data-estado'], 'contas');
  // Aos 10 s começa nova busca que fica pendente.
  c.tempo.avancar(10000);
  assert.equal(pendentes.length, 2);
  c.tempo.avancar(4999);
  assert.equal(c.ultimo().attrs['data-estado'], 'contas');
  c.tempo.avancar(1);
  const erro = c.ultimo();
  assert.equal(erro.attrs['data-estado'], 'erro');
  assert.equal(textoDe(montar(erro)).includes('Sem conexão'), true);
  assert.equal(textoDe(montar(erro)).includes('Conta 1'), false);
  // Resposta que chega depois do corte é descartada.
  pendentes[1].resolver(clone(four));
  await assentar();
  assert.equal(c.ultimo().attrs['data-estado'], 'erro');
  // "Tentar de novo" volta a buscar.
  c.ctrl.tentar();
  assert.equal(pendentes.length, 3);
  pendentes[2].resolver(clone(four));
  await assentar();
  assert.equal(c.ultimo().attrs['data-estado'], 'contas');
});

test('controlador: erro de rede mostra "Sem conexão" e permite tentar de novo', async () => {
  let chamada = 0;
  const c = cenario(() => {
    chamada++;
    if (chamada === 1) return Promise.reject(new Error('rede'));
    if (chamada === 2) return Promise.resolve(clone(four));
    return Promise.resolve(clone(privado));
  });
  c.ctrl.iniciar();
  await assentar();
  assert.equal(c.ultimo().attrs['data-estado'], 'erro');
  c.ctrl.tentar();
  await assentar();
  assert.equal(c.ultimo().attrs['data-estado'], 'contas');
  assert.equal(c.ultimo().attrs['data-anuncio'], '4 contas atualizadas: 1 online, 1 offline, 1 desconhecida, 1 inativa.');
});

test('controlador: usa o relógio local para o corte de 15 s mesmo com asOf do PC diferente', async () => {
  const pendentes = [];
  const c = cenario(() => {
    const d = adiada();
    pendentes.push(d);
    return d.p;
  });
  // Relógio local muito distante do asOf da fixture.
  c.tempo.avancar(500000);
  c.ctrl.iniciar();
  pendentes[0].resolver(clone(four));
  await assentar();
  assert.equal(c.ultimo().attrs['data-estado'], 'contas');
  c.tempo.avancar(10000);
  assert.equal(pendentes.length, 2);
  c.tempo.avancar(5000);
  assert.equal(c.ultimo().attrs['data-estado'], 'erro');
});

test('controlador: começa oculto sem buscar e inicia ao ficar visível', async () => {
  const c = cenario(() => Promise.resolve(clone(four)));
  c.doc.hidden = true;
  c.doc.visibilityState = 'hidden';
  c.ctrl.iniciar();
  assert.equal(c.ultimo().attrs['data-estado'], 'carregando');
  c.tempo.avancar(30000);
  assert.equal(c.ultimo().attrs['data-estado'], 'carregando');
  c.doc.hidden = false;
  c.doc.visibilityState = 'visible';
  c.doc.emitir('visibilitychange');
  await assentar();
  assert.equal(c.ultimo().attrs['data-estado'], 'contas');
});

test('main na página: com fetchSnapshot injetado renderiza e atualiza o anúncio', async () => {
  const pagina = paginaFalsa(() => Promise.resolve(clone(four)));
  const ctrl = app.iniciarNaPagina(pagina.win, pagina.doc);
  assert.ok(ctrl);
  await assentar();
  assert.equal(pagina.tela.getAttribute('data-estado'), 'contas');
  assert.equal(pagina.anuncio.textContent, '4 contas atualizadas: 1 online, 1 offline, 1 desconhecida, 1 inativa.');
  assert.equal(elementos(pagina.tela, 'article').length, 4);
  ctrl.parar();
});

// =====================================================================
// Abas por conta, seleção por id e tela de detalhe (contrato v1.1)
// =====================================================================

const temClasse = (el, classe) => {
  const valor = el.getAttribute('class');
  return typeof valor === 'string' && valor.split(/\s+/).includes(classe);
};

function acharPorAcao(raiz, acao) {
  return elementos(raiz, 'button').filter(b => b.getAttribute('data-acao') === acao);
}

function textoDeBloco(raiz, classe) {
  return porClasse(raiz, classe).map(el => textoDe(el));
}

test('abas: Resumo + contas presentes, presença com ícone e texto, papéis ARIA', () => {
  const arvore = app.render(clone(four), four.asOf);
  const dom = montar(arvore);
  const tablist = porClasse(dom, 'abas-lista')[0];
  assert.ok(tablist, 'tablist presente');
  assert.equal(tablist.getAttribute('role'), 'tablist');
  const abas = elementos(dom, 'button').filter(b => b.getAttribute('role') === 'tab');
  assert.equal(abas.length, 5);
  assert.deepEqual(abas.map(b => b.getAttribute('data-conta')), ['resumo', '1', '2', '3', '4']);
  assert.deepEqual(abas.map(b => b.getAttribute('aria-selected')), ['true', 'false', 'false', 'false', 'false']);
  assert.deepEqual(abas.map(b => b.getAttribute('tabindex')), ['0', '-1', '-1', '-1', '-1']);
  for (const aba of abas) {
    assert.equal(aba.getAttribute('type'), 'button');
    assert.equal(aba.getAttribute('aria-controls'), 'painel');
    assert.ok(aba.getAttribute('id'));
  }
  const painel = porClasse(dom, 'painel')[0];
  assert.equal(painel.getAttribute('role'), 'tabpanel');
  assert.equal(painel.getAttribute('aria-labelledby'), 'aba-resumo');
  assert.equal(arvore.attrs['data-vista'], 'resumo');
  assert.equal(arvore.attrs['data-conta-selecionada'], 'resumo');

  // Cada conta presente tem a presença com ícone + texto (não só cor).
  const contas = abas.slice(1);
  assert.deepEqual(contas.map(b => porClasse(b, 'aba-presenca-texto')[0].textContent),
    ['Online', 'Offline', 'Desconhecida', 'Inativa']);
  for (const aba of contas) {
    assert.equal(elementos(aba, 'svg').length >= 1, true, 'ícone na aba');
    assert.ok(aba.getAttribute('class').split(/\s+/).includes('presenca-' + aba.getAttribute('data-presenca')));
  }
  // Abas só para as contas presentes: detail.json tem ids 1 e 3 (lacuna 2).
  const arvoreDet = app.render(clone(detail), detail.asOf, { conta: 1 });
  const domDet = montar(arvoreDet);
  const abasDet = elementos(domDet, 'button').filter(b => b.getAttribute('role') === 'tab');
  assert.deepEqual(abasDet.map(b => b.getAttribute('data-conta')), ['resumo', '1', '3']);
  assert.deepEqual(abasDet.map(b => b.getAttribute('aria-selected')), ['false', 'true', 'false']);
  assert.equal(porClasse(domDet, 'painel')[0].getAttribute('aria-labelledby'), 'aba-conta-1');
  // Cartão do resumo abre o detalhe: botão acessível e atributo no article.
  const cartoes = elementos(dom, 'article');
  for (const cartao of cartoes) {
    assert.equal(cartao.getAttribute('data-acao'), 'abrir');
    assert.equal(temClasse(cartao, 'cartao'), true);
    const abrir = porClasse(cartao, 'cartao-abrir')[0];
    assert.ok(abrir);
    assert.equal(abrir.getAttribute('type'), 'button');
    assert.equal(abrir.getAttribute('data-acao'), 'abrir');
    assert.equal(abrir.getAttribute('aria-label'), 'Ver detalhe da ' + porClasse(cartao, 'cartao-nome')[0].textContent);
  }
});

test('detalhe: seleção por id com lacunas, nunca por índice; id ausente volta ao Resumo', () => {
  // four.json tem ids 1..4; selecionar 3 é a Conta 3, não o índice 2 do array.
  const arvore3 = app.render(clone(four), four.asOf, 3);
  assert.equal(arvore3.attrs['data-vista'], 'detalhe');
  assert.equal(arvore3.attrs['data-conta-selecionada'], '3');
  const dom3 = montar(arvore3);
  assert.equal(elementos(dom3, 'h1')[0].textContent, 'Conta 3');
  assert.equal(textoDe(dom3).includes('O detalhe desta conta ainda não está disponível.'), true);

  // detail.json tem ids 1 e 3: a lacuna 2 cai no Resumo; 3 abre a Conta 3.
  const gap = app.render(clone(detail), detail.asOf, { conta: 2 });
  assert.equal(gap.attrs['data-vista'], 'resumo');
  assert.equal(gap.attrs['data-conta-selecionada'], 'resumo');
  const det3 = app.render(clone(detail), detail.asOf, { conta: 3 });
  assert.equal(det3.attrs['data-vista'], 'detalhe');
  const domDet3 = montar(det3);
  assert.equal(elementos(domDet3, 'h1')[0].textContent, 'Conta 3');
  assert.equal(textoDe(domDet3).includes('Charizard'), true);
  assert.equal(textoDe(domDet3).includes('Pikachu'), false);
  // Seleção inválida (fora de 1..4, string, NaN, objeto sem conta) cai no Resumo.
  for (const ui of [0, 5, 99, -1, '3', NaN, { conta: '1' }, {}, true]) {
    const arvore = app.render(clone(detail), detail.asOf, ui);
    assert.equal(arvore.attrs['data-vista'], 'resumo', 'ui inválida: ' + String(JSON.stringify(ui)));
  }
});

test('detalhe: cabeçalho, sessão, local, equipe com HP acessível, drops, torre, diárias e estoque', () => {
  const arvore = app.render(clone(detail), detail.asOf, { conta: 1 });
  assert.equal(arvore.attrs['data-vista'], 'detalhe');
  assert.equal(arvore.attrs['data-anuncio'], 'Conta 1, Online. Detalhe.');
  const dom = montar(arvore);
  const texto = textoDe(dom);

  assert.equal(texto.includes('Conta 1'), true);
  assert.equal(porClasse(dom, 'detalhe-nome')[0].textContent, 'Conta 1');
  assert.equal(porClasse(dom, 'presenca-texto')[0].textContent, 'Online');
  assert.equal(porClasse(dom, 'detalhe-atualizado')[0].textContent, 'Atualizado agora');
  assert.equal(texto.includes('Problema:'), false);
  assert.equal(porClasse(dom, 'detalhe-local')[0].textContent, 'Hunt · rota-12');
  assert.equal(texto.includes('Estoque: ainda não disponível'), true);

  const secoes = porClasse(dom, 'detalhe-secao');
  const acharSecao = titulo => secoes.find(s => porClasse(s, 'secao-titulo')[0].textContent === titulo);
  assert.deepEqual(secoes.map(s => porClasse(s, 'secao-titulo')[0].textContent), [
    'Local', 'Sessão', 'Equipe', 'Drops por categoria', 'Torre', 'Diárias', 'Estoque', 'Avisos recentes'
  ]);
  const vistos = secoes.map(s => textoDe(s));
  for (const trecho of ['Tempo', '2 min', 'XP/h', '3.000', 'Gold/h', '600', 'Abates', '40', 'Shinies', 'Capturas', '5', 'Shinies vistos']) {
    assert.equal(texto.includes(trecho), true, 'sessão contém ' + trecho);
  }
  assert.equal(elementos(acharSecao('Diárias'), 'dd').map(d => d.textContent).join(','), 'Feito,Pendente,Livre');
  assert.equal(elementos(acharSecao('Estoque'), 'dd').length, 0);
  assert.equal(textoDe(acharSecao('Torre')).includes('—'), true);

  // Equipe: dois cartões; Bulbasaur é o ativo (activeIndex 1).
  const membros = porClasse(dom, 'membro');
  assert.equal(membros.length, 2);
  assert.deepEqual(membros.map(m => m.getAttribute('data-ativo')), ['false', 'true']);
  assert.deepEqual(membros.map(m => porClasse(m, 'membro-nome')[0].textContent), ['Pikachu', 'Bulbasaur']);
  assert.deepEqual(membros.map(m => porClasse(m, 'membro-nivel')[0].textContent), ['Nível 30', 'Nível 12']);
  assert.deepEqual(membros.map(m => porClasse(m, 'membro-hp-texto')[0].textContent), ['HP 67%', 'HP 100%']);
  assert.equal(porClasse(membros[0], 'membro-selo').length, 0);
  assert.equal(porClasse(membros[1], 'membro-selo')[0].textContent, 'Ativo');
  assert.deepEqual(membros.map(m => textoDe(porClasse(m, 'membro-dados')[0])), ['XP/h\n—', 'XP/h\n—']);
  const barras = elementos(dom, 'progress');
  assert.equal(barras.length, 2);
  assert.equal(barras[0].getAttribute('role'), 'progressbar');
  assert.equal(barras[0].getAttribute('aria-valuemin'), '0');
  assert.equal(barras[0].getAttribute('aria-valuemax'), '100');
  assert.equal(barras[0].getAttribute('aria-valuenow'), '67');
  assert.equal(barras[0].getAttribute('aria-valuetext'), 'HP 67%');
  assert.equal(barras[0].getAttribute('aria-label'), 'HP de Pikachu');
  assert.equal(barras[0].getAttribute('value'), '67');
  assert.equal(barras[1].getAttribute('aria-valuenow'), '100');

  // Drops: só > 0 por padrão; "Ver todos" mostra as 12 categorias (0 e null inclusos).
  const dropSecao = acharSecao('Drops por categoria');
  const nomesPadrao = porClasse(dropSecao, 'drop-item').map(i => elementos(i, 'dt')[0].textContent);
  assert.deepEqual(nomesPadrao, ['Tokens de chefe', 'Fragmentos de Mega']);
  assert.equal(texto.includes('Fragmentos de chave'), false);
  const verTodos = acharPorAcao(dropSecao, 'ver-todos');
  assert.equal(verTodos.length, 1);
  assert.equal(verTodos[0].textContent, 'Ver todos');
  assert.equal(verTodos[0].getAttribute('aria-expanded'), 'false');

  const arvoreTodos = app.render(clone(detail), detail.asOf, { conta: 1, dropsTodos: true });
  const domTodos = montar(arvoreTodos);
  const secaoTodos = porClasse(domTodos, 'detalhe-secao').find(s => textoDe(s).includes('Drops por categoria'));
  const itensTodos = porClasse(secaoTodos, 'drop-item');
  assert.equal(itensTodos.length, 12);
  assert.deepEqual(itensTodos.map(i => elementos(i, 'dt')[0].textContent), [
    'Tokens de chefe', 'Fragmentos de chave', 'Fragmentos de shiny', 'Fragmentos de bicicleta',
    'Ossos de sacrifício', 'Fragmentos de Mega', 'Fragmentos de Mega shiny', 'TMs', 'TMs em área',
    'Tickets míticos', 'Tickets de safari', 'Fragmentos de ovo shiny'
  ]);
  assert.deepEqual(itensTodos.map(i => elementos(i, 'dd')[0].textContent), [
    '4', '0', '—', '—', '—', '3', '—', '—', '—', '—', '—', '—'
  ]);
  const verMenos = acharPorAcao(secaoTodos, 'ver-menos');
  assert.equal(verMenos.length, 1);
  assert.equal(verMenos[0].textContent, 'Ver menos');
  assert.equal(verMenos[0].getAttribute('aria-expanded'), 'true');

  // Avisos do detalhe: só os daquela conta (id === 1), sem o Shiny da Conta 3.
  const avisosSecao = acharSecao('Avisos recentes');
  const avisos = elementos(avisosSecao, 'li');
  assert.equal(avisos.length, 1);
  assert.equal(textoDe(avisos[0]).includes('Drop na Conta 1'), true);
  assert.equal(texto.includes('Shiny na Conta 3'), false);

  // Conta 3: torre com andar/alvo, equipe com HP 0, sessão/drops null como —.
  const dom3 = montar(app.render(clone(detail), detail.asOf, { conta: 3 }));
  const texto3 = textoDe(dom3);
  assert.equal(texto3.includes('Charizard'), true);
  assert.equal(texto3.includes('Ativo'), true);
  const torre3 = porClasse(dom3, 'dados-torre')[0];
  assert.deepEqual(elementos(torre3, 'dd').map(d => d.textContent), ['7', '20']);
  const membro3 = porClasse(dom3, 'membro')[0];
  assert.equal(membro3.getAttribute('data-hp'), '0');
  assert.equal(porClasse(membro3, 'membro-hp-texto')[0].textContent, 'HP 0%');
  assert.equal(elementos(dom3, 'progress')[0].getAttribute('aria-valuenow'), '0');
  assert.equal(elementos(dom3, 'progress')[0].getAttribute('class').includes('hp-baixo'), true);
  assert.equal(porClasse(dom3, 'detalhe-secao').find(s => textoDe(s).includes('Drops por categoria')).textContent.includes('—'), true);
  assert.equal(acharPorAcao(dom3, 'ver-todos').length, 0);
  assert.equal(texto3.includes('Shiny na Conta 3'), true);
  assert.equal(texto3.includes('Drop na Conta 1'), false);
});

test('detalhe nulo: aviso e todos os campos null como —, sem null/undefined', () => {
  const dom = montar(app.render(clone(four), four.asOf, 1));
  const texto = textoDe(dom);
  assert.equal(texto.includes('O detalhe desta conta ainda não está disponível.'), true);
  assert.equal(texto.includes('null'), false);
  assert.equal(texto.includes('undefined'), false);
  assert.equal(texto.includes('NaN'), false);
  const secoes = porClasse(dom, 'detalhe-secao');
  const sessao = secoes.find(s => porClasse(s, 'secao-titulo')[0].textContent === 'Sessão');
  assert.deepEqual(elementos(sessao, 'dd').map(d => d.textContent),
    ['31 min', '24.000', '480', '135', '0', '—', '—']);
  const equipe = secoes.find(s => porClasse(s, 'secao-titulo')[0].textContent === 'Equipe');
  assert.equal(textoDe(equipe).includes('—'), true);
  const drops = secoes.find(s => porClasse(s, 'secao-titulo')[0].textContent === 'Drops por categoria');
  assert.equal(textoDe(drops).includes('—'), true);
  const torre = secoes.find(s => porClasse(s, 'secao-titulo')[0].textContent === 'Torre');
  assert.deepEqual(elementos(torre, 'dd').map(d => d.textContent), ['—', '—']);
  assert.equal(porClasse(dom, 'membro').length, 0);
  assert.equal(elementos(dom, 'progress').length, 0);
  assert.equal(acharPorAcao(dom, 'ver-todos').length, 0);
  // Local ainda é o local geral (v1) porque a conta está online e em hunt.
  assert.equal(porClasse(dom, 'detalhe-local')[0].textContent, 'Hunt');
});

test('detalhe: problema em português (Alerta/Travada/Sem abates) e valor fora da lista não aparece', () => {
  for (const [chave, rotulo] of [['alert', 'Alerta'], ['stuck', 'Travada'], ['semAbates', 'Sem abates']]) {
    const snap = clone(detail);
    snap.accounts[0].detail.problem = chave;
    const arvore = app.render(snap, snap.asOf, 1);
    const texto = textoDe(montar(arvore));
    assert.equal(texto.includes('Problema: ' + rotulo), true, chave);
    assert.equal(texto.includes('canario'), false);
  }
  const nulo = clone(detail);
  nulo.accounts[0].detail.problem = null;
  assert.equal(textoDe(montar(app.render(nulo, nulo.asOf, 1))).includes('Problema:'), false);
  const fora = clone(detail);
  fora.accounts[0].detail.problem = 'CANARIO_9f3a';
  const textoFora = textoDe(montar(app.render(fora, fora.asOf, 1)));
  assert.equal(textoFora.includes('CANARIO'), false);
  assert.equal(textoFora.includes('Problema:'), false);
});

test('detalhe: canário não vaza; espécies, presença, drops e avisos só de listas permitidas', () => {
  const CAN = 'CANARIO_9f3a';
  const snap = clone(detail);
  const d = snap.accounts[0].detail;
  d.problem = CAN;
  d.hunt = CAN;
  d.lastFrameAt = CAN;
  d.stateAt = CAN;
  d.captures = CAN;
  d.shiniesSeen = CAN;
  d.activeIndex = CAN;
  d.tower = { floor: CAN, goal: CAN, extra: CAN };
  d.team[0].species = CAN;
  d.team[0].level = CAN;
  d.team[0].hpPct = CAN;
  d.team[0].xpH = CAN;
  d.team[0].extra = CAN;
  d.drops.bossTokens = CAN;
  d.drops.canario = CAN;
  d.extra = CAN;
  snap.accounts[0].session = { minutes: CAN, xpH: CAN, goldH: CAN, kills: CAN, shinies: CAN, drops: CAN, extra: CAN };
  snap.accounts[0].daily = { vote: CAN, passe: CAN, torre: CAN, extra: CAN };
  snap.accounts[1].detail.team[0].species = CAN;
  snap.accounts[1].detail.team[0].level = CAN;
  snap.accounts[1].detail.team[0].hpPct = CAN;
  snap.accounts[1].detail.tower = { floor: 0, goal: -3 };
  snap.events = [
    { at: snap.asOf, id: 1, type: CAN, extra: CAN },
    { at: snap.asOf, id: CAN, type: 'drop' },
    { at: CAN, id: 1, type: 'shiny' }
  ];
  for (const ui of [{ conta: 1 }, { conta: 1, dropsTodos: true }, { conta: 3 }, { conta: 3, dropsTodos: true }]) {
    const arvore = app.render(clone(snap), snap.asOf, ui);
    const dom = montar(arvore);
    const texto = textoDe(dom);
    assert.equal(texto.includes('CANARIO'), false, 'texto em ' + JSON.stringify(ui));
    assert.equal(texto.includes('null'), false);
    assert.equal(texto.includes('undefined'), false);
    for (const [, atributo, valor] of todosAtributos(dom)) {
      assert.equal(String(valor).includes('CANARIO'), false, 'atributo ' + atributo);
    }
    assert.equal(String(arvore.attrs['data-anuncio'] || '').includes('CANARIO'), false);
  }
  const dom1 = montar(app.render(clone(snap), snap.asOf, { conta: 1 }));
  const texto1 = textoDe(dom1);
  assert.deepEqual(porClasse(dom1, 'membro-nome').map(h => h.textContent), ['—', 'Bulbasaur']);
  assert.equal(porClasse(dom1, 'detalhe-local')[0].textContent, 'Hunt');
  assert.equal(texto1.includes('Problema:'), false);
  assert.equal(porClasse(dom1, 'detalhe-secao')[0].textContent.includes('rota-'), false);
  // drops inválidos viram zero/nulo; o objeto continua com as 12 categorias permitidas.
  const dom1Todos = montar(app.render(clone(snap), snap.asOf, { conta: 1, dropsTodos: true }));
  assert.equal(porClasse(dom1Todos, 'drop-item').length, 12);
  // Avisos: tipo inválido vira genérico; id inválido não é atribuído à conta 1.
  assert.equal(texto1.includes('Aviso de uma conta'), true);
  assert.equal(texto1.includes('Shiny na Conta 1'), true);
  assert.equal(texto1.includes(CAN), false);
  // Torre inválida (floor 0, goal negativo) não é mostrada.
  const dom3 = montar(app.render(clone(snap), snap.asOf, { conta: 3 }));
  assert.deepEqual(elementos(porClasse(dom3, 'dados-torre')[0], 'dd').map(d => d.textContent), ['—', '—']);
  // Todas as espécies da lista local são aceitas; nomes fora viram —.
  const especies = require('../src/mobile-species.json');
  assert.equal(especies.length, 1025);
  let conferidos = 0;
  for (let i = 0; i < especies.length; i += 6) {
    const s = clone(detail);
    s.accounts[0].detail.team = especies.slice(i, i + 6).map(nome => ({ species: nome, level: 1, hpPct: 50, xpH: null }));
    s.accounts[0].detail.activeIndex = 0;
    const nomes = porClasse(montar(app.render(s, s.asOf, 1)), 'membro-nome').map(h => h.textContent);
    for (const nome of nomes) assert.equal(especies.includes(nome), true, 'espécie fora da lista: ' + nome);
    conferidos += nomes.length;
  }
  assert.equal(conferidos, especies.length);
});

test('sem armazenamento: seleção e detalhe vivem só na memória da página', () => {
  const appFonte = fs.readFileSync(path.join(DIR, 'app.js'), 'utf8');
  assert.equal(/localStorage|sessionStorage|document\.cookie|indexedDB|openDatabase|\bcaches\b/.test(appFonte), false);
  assert.equal(/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(appFonte), false);
  assert.equal(/\beval\s*\(|new\s+Function\b/.test(appFonte), false);
  // O controlador não grava seleção em lugar nenhum: um segundo controlador
  // (outra carga da página) começa no Resumo.
  const primeiro = cenario(() => Promise.resolve(clone(detail)));
  assert.equal(primeiro.ctrl.selecionar(1), false, 'sem dados ainda não seleciona');
});

test('controlador: selecionar por id, alternar drops e voltar ao Resumo sem novas leituras', async () => {
  let chamadas = 0;
  const c = cenario(() => { chamadas++; return Promise.resolve(clone(detail)); });
  c.ctrl.iniciar();
  assert.equal(chamadas, 1);
  await assentar();
  assert.equal(c.ultimo().attrs['data-vista'], 'resumo');
  const antes = c.mostrados.length;
  assert.equal(c.ctrl.selecionar(1), true);
  assert.equal(c.ctrl.selecaoAtual(), 1);
  assert.equal(c.ultimo().attrs['data-vista'], 'detalhe');
  assert.equal(c.ultimo().attrs['data-conta-selecionada'], '1');
  assert.equal(chamadas, 1, 'selecionar não busca');
  assert.equal(c.mostrados.length > antes, true);
  // String numérica aceita; id fora (lacuna 2) recusado sem trocar a tela.
  assert.equal(c.ctrl.selecionar('3'), true);
  assert.equal(c.ultimo().attrs['data-conta-selecionada'], '3');
  assert.equal(c.ctrl.selecionar(2), false);
  assert.equal(c.ultimo().attrs['data-conta-selecionada'], '3');
  assert.equal(c.ctrl.selecionar(99), false);
  assert.equal(c.ctrl.selecionar('resumo'), true);
  assert.equal(c.ultimo().attrs['data-vista'], 'resumo');
  assert.equal(c.ctrl.selecaoAtual(), null);
  assert.equal(chamadas, 1);
  // "Ver todos" só no detalhe; trocar de conta fecha.
  assert.equal(c.ctrl.alternarDrops(), false);
  c.ctrl.selecionar(1);
  const antesDrops = c.mostrados.length;
  assert.equal(c.ctrl.alternarDrops(), true);
  assert.equal(c.ultimo().attrs['data-vista'], 'detalhe');
  assert.equal(c.ultimo().attrs['data-conta-selecionada'], '1');
  assert.equal(c.mostrados.length, antesDrops + 1);
  assert.equal(chamadas, 1);
  c.ctrl.selecionar(3);
  assert.equal(c.ultimo().attrs['data-conta-selecionada'], '3');
  assert.equal(c.ctrl.dropsTodosAtual(), false);
  c.ctrl.parar();
});

test('controlador: seleção persiste na renovação e some quando a conta sai do snapshot', async () => {
  let resposta = clone(detail);
  const c = cenario(() => Promise.resolve(clone(resposta)));
  c.ctrl.iniciar();
  await assentar();
  assert.equal(c.ctrl.selecionar(3), true);
  assert.equal(c.ultimo().attrs['data-conta-selecionada'], '3');
  // Renovação com a conta presente: continua no detalhe da Conta 3.
  c.tempo.avancar(10000);
  await assentar();
  assert.equal(c.ultimo().attrs['data-vista'], 'detalhe');
  assert.equal(c.ultimo().attrs['data-conta-selecionada'], '3');
  // Snapshot sem a conta 3: volta ao Resumo e a seleção é limpa.
  resposta = clone(detail);
  resposta.accounts = [resposta.accounts[0]];
  resposta.events = resposta.events.filter(e => e.id !== 3);
  c.tempo.avancar(10000);
  await assentar();
  assert.equal(c.ultimo().attrs['data-vista'], 'resumo');
  assert.equal(c.ctrl.selecaoAtual(), null);
  assert.equal(textoDe(montar(c.ultimo())).includes('Charizard'), false);
  // A conta 3 reaparece: não volta sozinha para o detalhe.
  resposta = clone(detail);
  c.tempo.avancar(10000);
  await assentar();
  assert.equal(c.ultimo().attrs['data-vista'], 'resumo');
  assert.equal(c.ctrl.selecaoAtual(), null);
  // "Ver todos" também é fechado quando a conta selecionada some.
  c.ctrl.selecionar(1);
  assert.equal(c.ctrl.alternarDrops(), true);
  resposta = clone(detail);
  resposta.accounts = [resposta.accounts[1]];
  resposta.events = resposta.events.filter(e => e.id === 3);
  c.tempo.avancar(10000);
  await assentar();
  assert.equal(c.ultimo().attrs['data-vista'], 'resumo');
  assert.equal(c.ctrl.dropsTodosAtual(), false);
  c.ctrl.parar();
});

test('controlador: bloqueio, erro, ocultação, pagehide e corte de 15 s limpam a seleção', async () => {
  // Bloqueio: mostra "Bloqueado no PC", sem contas; ao voltar abre no Resumo.
  {
    let resposta = clone(detail);
    const c = cenario(() => Promise.resolve(clone(resposta)));
    c.ctrl.iniciar();
    await assentar();
    assert.equal(c.ctrl.selecionar(1), true);
    resposta = { locked: true };
    c.tempo.avancar(10000);
    await assentar();
    assert.equal(c.ultimo().attrs['data-estado'], 'bloqueado');
    assert.equal(c.ctrl.selecaoAtual(), null);
    assert.equal(textoDe(montar(c.ultimo())).includes('Conta 1'), false);
    resposta = clone(detail);
    c.tempo.avancar(10000);
    await assentar();
    assert.equal(c.ultimo().attrs['data-estado'], 'contas');
    assert.equal(c.ultimo().attrs['data-vista'], 'resumo');
    assert.equal(c.ctrl.selecaoAtual(), null);
    c.ctrl.parar();
  }
  // Erro de rede.
  {
    let falhar = false;
    const c = cenario(() => (falhar ? Promise.reject(new Error('rede')) : Promise.resolve(clone(detail))));
    c.ctrl.iniciar();
    await assentar();
    assert.equal(c.ctrl.selecionar(1), true);
    falhar = true;
    c.tempo.avancar(10000);
    await assentar();
    assert.equal(c.ultimo().attrs['data-estado'], 'erro');
    assert.equal(c.ctrl.selecaoAtual(), null);
    falhar = false;
    c.ctrl.tentar();
    await assentar();
    assert.equal(c.ultimo().attrs['data-vista'], 'resumo');
    assert.equal(c.ctrl.selecaoAtual(), null);
    c.ctrl.parar();
  }
  // Ocultação da aba.
  {
    const c = cenario(() => Promise.resolve(clone(detail)));
    c.ctrl.iniciar();
    await assentar();
    assert.equal(c.ctrl.selecionar(1), true);
    c.doc.hidden = true;
    c.doc.visibilityState = 'hidden';
    c.doc.emitir('visibilitychange');
    assert.equal(c.ctrl.selecaoAtual(), null);
    assert.equal(c.ultimo().attrs['data-estado'], 'carregando');
    c.doc.hidden = false;
    c.doc.visibilityState = 'visible';
    c.doc.emitir('visibilitychange');
    await assentar();
    assert.equal(c.ultimo().attrs['data-vista'], 'resumo');
    c.ctrl.parar();
  }
  // pagehide.
  {
    const c = cenario(() => Promise.resolve(clone(detail)));
    c.ctrl.iniciar();
    await assentar();
    assert.equal(c.ctrl.selecionar(1), true);
    c.janela.emitir('pagehide');
    assert.equal(c.ctrl.selecaoAtual(), null);
    assert.equal(c.ultimo().attrs['data-estado'], 'carregando');
    c.janela.emitir('pageshow');
    await assentar();
    assert.equal(c.ultimo().attrs['data-vista'], 'resumo');
    c.ctrl.parar();
  }
  // 15 s sem renovação: erro, seleção limpa e resposta atrasada descartada.
  {
    const pendentes = [];
    let primeira = true;
    const c = cenario(() => {
      if (primeira) { primeira = false; return Promise.resolve(clone(detail)); }
      const d = adiada();
      pendentes.push(d);
      return d.p;
    });
    c.ctrl.iniciar();
    await assentar();
    assert.equal(c.ctrl.selecionar(1), true);
    c.tempo.avancar(10000);
    assert.equal(pendentes.length, 1);
    c.tempo.avancar(5000);
    assert.equal(c.ultimo().attrs['data-estado'], 'erro');
    assert.equal(c.ctrl.selecaoAtual(), null);
    pendentes[0].resolver(clone(detail));
    await assentar();
    assert.equal(c.ultimo().attrs['data-estado'], 'erro');
    assert.equal(c.ctrl.selecionar(1), false, 'sem dados em memória não seleciona');
    c.ctrl.tentar();
    assert.equal(pendentes.length, 2);
    pendentes[1].resolver(clone(detail));
    await assentar();
    assert.equal(c.ultimo().attrs['data-vista'], 'resumo');
    c.ctrl.parar();
  }
});

test('página: abas, cartão, "Ver todos" e teclado trocam a tela sem disparar fetchSnapshot', async () => {
  let chamadas = 0;
  const pagina = paginaFalsa(() => { chamadas++; return Promise.resolve(clone(detail)); });
  const ctrl = app.iniciarNaPagina(pagina.win, pagina.doc);
  assert.ok(ctrl);
  await assentar();
  assert.equal(pagina.tela.getAttribute('data-vista'), 'resumo');
  assert.equal(chamadas, 1);
  const abas = () => elementos(pagina.tela, 'button').filter(b => b.getAttribute('role') === 'tab');
  assert.deepEqual(abas().map(b => b.getAttribute('data-conta')), ['resumo', '1', '3']);

  // Clique na aba Conta 1.
  pagina.tela.emitir('click', { target: abas().find(b => b.getAttribute('data-conta') === '1') });
  assert.equal(pagina.tela.getAttribute('data-vista'), 'detalhe');
  assert.equal(pagina.tela.getAttribute('data-conta-selecionada'), '1');
  assert.equal(chamadas, 1, 'aba não dispara leitura');
  assert.equal(abas().find(b => b.getAttribute('data-conta') === '1').getAttribute('aria-selected'), 'true');
  assert.equal(abas().find(b => b.getAttribute('data-conta') === 'resumo').getAttribute('aria-selected'), 'false');
  assert.equal(pagina.anuncio.textContent, 'Conta 1, Online. Detalhe.');
  assert.equal(textoDe(pagina.tela).includes('rota-12'), true);

  // "Ver todos" é local.
  const botaoDrops = () => elementos(pagina.tela, 'button')
    .find(b => b.getAttribute('data-acao') === 'ver-todos' || b.getAttribute('data-acao') === 'ver-menos');
  assert.equal(botaoDrops().getAttribute('data-acao'), 'ver-todos');
  pagina.tela.emitir('click', { target: botaoDrops() });
  assert.equal(botaoDrops().getAttribute('data-acao'), 'ver-menos');
  assert.equal(chamadas, 1);

  // Voltar ao Resumo pela aba.
  pagina.tela.emitir('click', { target: abas().find(b => b.getAttribute('data-conta') === 'resumo') });
  assert.equal(pagina.tela.getAttribute('data-vista'), 'resumo');
  assert.equal(pagina.tela.getAttribute('data-conta-selecionada'), 'resumo');
  assert.equal(chamadas, 1);

  // Teclado: setas, Home e End trocam de aba e mantêm aria-selected.
  const tecla = (key, target) => ({ key, target, preventDefault() { this.padrao = true; } });
  const seta = tecla('ArrowRight', abas()[0]);
  pagina.tela.emitir('keydown', seta);
  assert.equal(seta.padrao, true);
  assert.equal(pagina.tela.getAttribute('data-conta-selecionada'), '1');
  assert.equal(chamadas, 1);
  const end = tecla('End', abas().find(b => b.getAttribute('data-conta') === '1'));
  pagina.tela.emitir('keydown', end);
  assert.equal(pagina.tela.getAttribute('data-conta-selecionada'), '3');
  const home = tecla('Home', abas().find(b => b.getAttribute('data-conta') === '3'));
  pagina.tela.emitir('keydown', home);
  assert.equal(pagina.tela.getAttribute('data-conta-selecionada'), 'resumo');
  const esquerda = tecla('ArrowLeft', abas()[0]);
  pagina.tela.emitir('keydown', esquerda);
  assert.equal(pagina.tela.getAttribute('data-conta-selecionada'), '3');
  pagina.tela.emitir('click', { target: abas().find(b => b.getAttribute('data-conta') === 'resumo') });
  assert.equal(chamadas, 1);

  // Toque no cartão do resumo abre o detalhe (o article tem data-acao/data-conta).
  const cartoes = elementos(pagina.tela, 'article');
  assert.equal(cartoes.length, 2);
  pagina.tela.emitir('click', { target: cartoes[1] });
  assert.equal(pagina.tela.getAttribute('data-conta-selecionada'), '3');
  assert.equal(pagina.tela.getAttribute('data-vista'), 'detalhe');
  assert.equal(chamadas, 1);
  pagina.tela.emitir('click', { target: abas().find(b => b.getAttribute('data-conta') === 'resumo') });
  // Clique no botão "Ver detalhe" do cartão também abre.
  const abrir = acharPorAcao(pagina.tela, 'abrir').find(b => b.getAttribute('data-conta') === '1');
  pagina.tela.emitir('click', { target: abrir });
  assert.equal(pagina.tela.getAttribute('data-conta-selecionada'), '1');
  assert.equal(chamadas, 1);
  ctrl.parar();
});

// =====================================================================
// Foco preservado na atualização e rolagem ao topo na troca de conta
// =====================================================================

function abasDaTela(tela) {
  return elementos(tela, 'button').filter(b => b.getAttribute('role') === 'tab');
}

function botaoDropsDaTela(tela) {
  return elementos(tela, 'button').find(b =>
    b.getAttribute('data-acao') === 'ver-todos' || b.getAttribute('data-acao') === 'ver-menos');
}

function estaNaTela(tela, no) {
  return elementos(tela).includes(no);
}

test('foco: atualização periódica preserva a aba focada e o botão "Ver todos"', async () => {
  const pagina = paginaFalsa(() => Promise.resolve(clone(detail)));
  const ctrl = app.iniciarNaPagina(pagina.win, pagina.doc);
  await assentar();

  // Abre a Conta 1 e foca a aba.
  pagina.tela.emitir('click', { target: abasDaTela(pagina.tela).find(b => b.getAttribute('data-conta') === '1') });
  const abaAntiga = abasDaTela(pagina.tela).find(b => b.getAttribute('data-conta') === '1');
  abaAntiga.focus();
  assert.equal(pagina.doc.activeElement, abaAntiga);
  assert.equal(abaAntiga.getAttribute('aria-selected'), 'true');

  // Atualização periódica: o DOM é recriado, mas o foco vai para a nova aba equivalente.
  ctrl.buscar();
  await assentar();
  const abaNova = abasDaTela(pagina.tela).find(b => b.getAttribute('data-conta') === '1');
  assert.notEqual(abaNova, abaAntiga, 'nó novo depois do redesenho');
  assert.equal(pagina.doc.activeElement, abaNova, 'foco restaurado na aba equivalente');
  assert.equal(pagina.doc.activeElement.getAttribute('id'), 'aba-conta-1');
  assert.equal(pagina.doc.activeElement.getAttribute('aria-selected'), 'true');

  // Foco no botão "Ver todos": a atualização seguinte mantém o foco nele.
  pagina.tela.emitir('click', { target: botaoDropsDaTela(pagina.tela) });
  const dropsAntigo = botaoDropsDaTela(pagina.tela);
  assert.equal(dropsAntigo.getAttribute('data-acao'), 'ver-menos');
  dropsAntigo.focus();
  ctrl.buscar();
  await assentar();
  const dropsNovo = botaoDropsDaTela(pagina.tela);
  assert.notEqual(dropsNovo, dropsAntigo);
  assert.equal(pagina.doc.activeElement, dropsNovo, 'foco restaurado no botão equivalente');
  assert.equal(pagina.doc.activeElement.getAttribute('data-acao'), 'ver-menos');
  assert.equal(pagina.doc.activeElement.getAttribute('aria-expanded'), 'true');

  // Ocultar a aba não restaura foco em tela que não tem o elemento.
  pagina.doc.hidden = true;
  pagina.doc.visibilityState = 'hidden';
  pagina.doc.emitir('visibilitychange');
  assert.equal(estaNaTela(pagina.tela, pagina.doc.activeElement), false);
  assert.equal(elementos(pagina.tela, 'button').length, 0);
  ctrl.parar();
});

test('rolagem: trocar de conta/aba volta ao topo; atualização periódica não mexe', async () => {
  const pagina = paginaFalsa(() => Promise.resolve(clone(detail)));
  const ctrl = app.iniciarNaPagina(pagina.win, pagina.doc);
  await assentar();
  pagina.rolagens.length = 0;

  // Do Resumo para a Conta 1 pelo cartão: rola ao topo.
  const cartoes = elementos(pagina.tela, 'article');
  pagina.tela.emitir('click', { target: cartoes[1] });
  assert.equal(pagina.tela.getAttribute('data-conta-selecionada'), '3');
  assert.equal(pagina.rolagens.length, 1, 'uma rolagem na troca');
  assert.equal(pagina.rolagens[0].top, 0);
  assert.equal(pagina.rolagens[0].behavior, 'smooth');

  // Atualização periódica com a mesma vista: rolagem intocada.
  ctrl.buscar();
  await assentar();
  assert.equal(pagina.tela.getAttribute('data-conta-selecionada'), '3');
  assert.equal(pagina.rolagens.length, 1, 'atualização periódica não rola');

  // "Ver todos" é local e não rola.
  pagina.tela.emitir('click', { target: botaoDropsDaTela(pagina.tela) });
  assert.equal(pagina.rolagens.length, 1, 'alternar drops não rola');

  // Trocar de aba pelo teclado também volta ao topo.
  const seta = { key: 'ArrowLeft', target: abasDaTela(pagina.tela).find(b => b.getAttribute('data-conta') === '3'), preventDefault() {} };
  pagina.tela.emitir('keydown', seta);
  assert.equal(pagina.tela.getAttribute('data-conta-selecionada'), '1');
  assert.equal(pagina.rolagens.length, 2, 'troca de aba rola ao topo');
  assert.equal(pagina.rolagens[1].top, 0);

  // Voltar ao Resumo rola ao topo.
  pagina.tela.emitir('click', { target: abasDaTela(pagina.tela).find(b => b.getAttribute('data-conta') === 'resumo') });
  assert.equal(pagina.tela.getAttribute('data-vista'), 'resumo');
  assert.equal(pagina.rolagens.length, 3);
  assert.equal(pagina.rolagens[2].top, 0);
  ctrl.parar();
});

test('rolagem: prefers-reduced-motion volta ao topo sem animação', async () => {
  const pagina = paginaFalsa(() => Promise.resolve(clone(detail)), {
    matchMedia: () => ({ matches: true })
  });
  const ctrl = app.iniciarNaPagina(pagina.win, pagina.doc);
  await assentar();
  pagina.rolagens.length = 0;
  const cartoes = elementos(pagina.tela, 'article');
  pagina.tela.emitir('click', { target: cartoes[0] });
  assert.equal(pagina.tela.getAttribute('data-conta-selecionada'), '1');
  assert.equal(pagina.rolagens.length, 1);
  assert.deepEqual(pagina.rolagens[0], { top: 0, behavior: 'auto' });
  ctrl.parar();
});
