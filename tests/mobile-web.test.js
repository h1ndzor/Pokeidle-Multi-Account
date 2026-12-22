'use strict';
// PWA do celular (contrato v1): renderização pura, DOM sem HTML cru,
// estados, avisos privados, canário, manifesto e atualização controlada.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const app = require('../src/mobile-web/app.js');
const four = require('./fixtures/mobile/four.json');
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
  assert.equal(manifest.start_url, './index.html');
  assert.equal(manifest.scope, './');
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

function paginaFalsa(fetchSnapshot) {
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
  const win = alvoFalso({ fetchSnapshot });
  return { win, doc, tela, anuncio };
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
