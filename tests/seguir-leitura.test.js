// Regressão da revisão 28/12: o botão Seguir e a lista lateral não podem inventar "seguindo" nem
// "não segue" a partir de elementos genéricos. Sem página real, a leitura automática devolve
// sempre "desconhecido" com lista vazia.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const fonte = fs.readFileSync(path.join(__dirname, '..', 'rust', 'crates', 'ponte', 'src', 'seguir.js'), 'utf8');

function elemento(attrs, texto = '') {
  return { getAttribute: k => Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null, textContent: texto };
}

// Um DOM sintético que corresponde aos seletores antigos, mas com elementos que não são do canal:
// um botão qualquer de cabeçalho dizendo "Follow" e um link /recomendado dentro da barra lateral.
function domGenerico({ botao = null, lateral = [] } = {}) {
  return {
    querySelector(seletor) {
      if (botao && (seletor.includes('button') || seletor.includes('follow-button'))) return elemento(botao.attrs, botao.texto);
      return null;
    },
    querySelectorAll(seletor) {
      if (lateral.length && (seletor.includes('sidebar') || seletor.includes('side-nav') || seletor.includes('nav'))) {
        return lateral.map(href => elemento({ href }));
      }
      return [];
    }
  };
}

function followState(dom) {
  const contexto = vm.createContext({ document: dom });
  const valor = vm.runInContext(`(function () {\n${fonte}\nreturn followState();\n})()`, contexto, { timeout: 1000 });
  return JSON.parse(JSON.stringify(valor));
}

const desconhecido = { button: 'desconhecido', lista: [] };

test('link recomendado na barra lateral não vira canal seguido', () => {
  const dom = domGenerico({ lateral: ['/recomendado'] });
  assert.deepEqual(followState(dom), desconhecido);
});

test('botão genérico de cabeçalho com Follow não vira "não segue"', () => {
  const dom = domGenerico({ botao: { attrs: { 'aria-label': 'Follow' }, texto: 'Follow' } });
  assert.deepEqual(followState(dom), desconhecido);
});

test('botão e barra laterais juntos continuam desconhecidos', () => {
  const dom = domGenerico({
    botao: { attrs: { 'aria-label': 'Follow' }, texto: 'Follow' },
    lateral: ['/recomendado', '/outro_canal']
  });
  assert.deepEqual(followState(dom), desconhecido);
});

test('botão de seguir com texto de seguindo só vale se a página for do canal (leitura removida)', () => {
  const dom = domGenerico({ botao: { attrs: { 'data-a-target': 'follow-button' }, texto: 'Following' }, lateral: ['/canala'] });
  assert.deepEqual(followState(dom), desconhecido);
});
