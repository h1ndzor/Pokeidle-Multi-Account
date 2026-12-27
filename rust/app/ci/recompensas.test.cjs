'use strict';
// O script REAL do saldo das lives (ponte/src/recompensas.js) num Chromium, com páginas sintéticas da Twitch e da Kick. Ele só
// lê: em nenhuma página, com botão grátis ou pago, pode sair um clique.
// O caminho inteiro, com o WebView2, é da CI do Windows (autoteste.rs). Roda onde houver Chromium e playwright-core:
//   TELAS_FERRAMENTAS=<pasta com navegador.js> node --test rust/app/ci/recompensas.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ferramentas = process.env.TELAS_FERRAMENTAS;
const skip = !ferramentas && 'sem Chromium: defina TELAS_FERRAMENTAS';
const SCRIPT = fs.readFileSync(path.join(__dirname, '../../crates/ponte/src/recompensas.js'), 'utf8').trimEnd();

/** Uma página parada com `corpo`. Todo clique em botão fica em `cliques`, pelo id. */
async function em(corpo, usar) {
  const { abrir } = require(path.join(ferramentas, 'navegador.js'));
  await abrir(path.join(__dirname, '../../../src/toggle.html'), { width: 800, height: 600 }, async pagina => {
    await pagina.goto('about:blank'); // A toggle.html só abre o navegador: a política dela recusaria os estilos daqui.
    await pagina.setContent(`<!doctype html><body><style>button { min-width: 20px; min-height: 20px }</style>${corpo}</body>`);
    await pagina.evaluate(() => {
      window.cliques = [];
      document.addEventListener('click', e => { const b = e.target.closest('button'); if (b) { window.cliques.push(b.id || '?'); } });
    });
    // Os argumentos de hoje e os da versão que clicava: com qualquer um deles, ninguém clica.
    const rodar = argumentos => pagina.evaluate(`(${SCRIPT})(${argumentos})`).catch(e => String(e));
    await usar({ rodar, cliques: () => pagina.evaluate('window.cliques') });
  });
}
const TWITCH = c => `<div data-test-selector="community-points-summary">${c}</div>`;
const KICK = c => `<div data-testid="channel-points">${c}</div>`;
const PAINEL = (titulo, c) => `<div role="dialog"><h2>${titulo}</h2>${c}</div>`;
const LUGARES = [[false, TWITCH], [true, KICK]];

test('saldo: só lê, e sem dado é diferente de zero', { skip }, async () => {
  const twitch = { '0': 0, '1.234': 1234, '2,5 mil': 2500, '3M': 3000000, '': null, 'pontos': null, '12abc': null };
  for (const [texto, quer] of Object.entries(twitch)) {
    await em(TWITCH(`<button id="saldo">${texto}</button>`), async p => {
      assert.equal(await p.rodar('false'), quer, texto);
      assert.deepEqual(await p.cliques(), []);
    });
  }
  await em(KICK('<button id="saldo" aria-label="Channel points">1,234</button>'), async p => {
    assert.equal(await p.rodar('true'), 1234);
    assert.deepEqual(await p.cliques(), []);
  });
  for (const kick of [true, false]) await em('<p>nada</p>', async p => assert.equal(await p.rodar(kick), null));
});

// Os casos da revisão de 27/12 e variações. O botão "pago" e o "gratis" têm o mesmo nome: nada na página diz qual é qual com
// segurança, e por isso nenhum dos dois é clicado.
const BAU = (id, nome = 'Claim Bonus') => `<button id="${id}" aria-label="${nome}"></button>`;
const PEGAR = (id, nome = 'Claim Reward') => `<button id="${id}">${nome}</button>`;
const PRECOS = ['Costs 500 Bits', 'Pague 500 pontos', 'Pay 500 points', 'Assine por R$ 7,90', 'Buy for $4.99', 'Zahle 500 Punkte', 'Paga 500 puntos', '500'];
function paginas() {
  const lista = [];
  for (const lugar of [TWITCH, KICK]) {
    const nome = lugar === TWITCH ? 'Twitch' : 'Kick';
    const por = (qual, corpo) => lista.push([`baú ${nome}: ${qual}`, lugar(`<button id="saldo">123</button>${corpo}`)]);
    por('só o grátis', BAU('gratis'));
    for (const n of ['Resgatar bônus', 'Bonus abholen', 'Reclamar bonificación']) por(`outro idioma, ${n}`, BAU('gratis', n));
    por('pago antes do grátis', `Costs 500 Bits ${BAU('pago')} Free ${BAU('gratis')}`);
    por('grátis antes do pago', `Free ${BAU('gratis')} Costs 500 Bits ${BAU('pago')}`);
    por('dois sem preço', BAU('a') + BAU('b'));
    por('pago escondido', `<span style="display:none">${BAU('pago')}</span>${BAU('gratis')}`);
    por('grátis escondido', `<span style="visibility:hidden">${BAU('gratis')}</span>${BAU('pago')}`);
    for (const preco of PRECOS) {
      por(`preço no bloco, ${preco}`, `${preco} ${BAU('pago')}`);
      por(`preço no cartão, ${preco}`, `<div>${preco} ${BAU('pago')}</div>`);
      por(`preço no cartão com X, ${preco}`, `<div>${preco} <button id="x">X</button>${BAU('pago')}</div>`);
    }
    lista.push([`baú ${nome}: preço fora do bloco`, `<div>Pay 500 points ${lugar(BAU('pago'))}</div>`], [`baú ${nome}: fora do lugar`, BAU('solto')]);
  }
  for (const [titulo, nome] of [['Daily Reward', 'Claim Reward'], ['Recompensas diárias', 'Resgatar recompensa']]) {
    const por = (qual, corpo) => lista.push([`Daily ${titulo}: ${qual}`, PAINEL(titulo, `<button id="x">X</button>${corpo}`)]);
    lista.push([`Daily ${titulo}: painel fechado`, `<button id="abre">${titulo}</button>`]);
    por('só o grátis', PEGAR('gratis', nome));
    por('pago antes do grátis', `Buy for $4.99 ${PEGAR('pago', nome)} Free ${PEGAR('gratis', nome)}`);
    por('grátis antes do pago', `Free ${PEGAR('gratis', nome)} Buy for $4.99 ${PEGAR('pago', nome)}`);
    por('grátis escondido', `<span style="opacity:0">${PEGAR('gratis', nome)}</span>${PEGAR('pago', nome)}`);
    for (const preco of PRECOS) por(`preço no painel, ${preco}`, `${preco} ${PEGAR('pago', nome)}`);
  }
  return lista;
}

test('nenhuma página recebe clique, com botão grátis, pago ou os dois', { skip }, async () => {
  const chamadas = ['true', 'false', ...['bau', 'daily', 'saldo'].flatMap(m => [`'${m}', true, false, 1`, `'${m}', false, false, 1`, `'${m}', true, true, 1`])];
  const clicadas = [];
  for (const [nome, corpo] of paginas()) {
    await em(corpo, async p => {
      for (const c of chamadas) await p.rodar(c);
      const cliques = await p.cliques();
      if (cliques.length) clicadas.push(`${nome} -> ${cliques}`);
    });
  }
  assert.deepEqual(clicadas, []);
});
