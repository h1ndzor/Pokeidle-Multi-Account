'use strict';
// O script REAL das recompensas das lives (ponte/src/recompensas.js) num Chromium, com páginas sintéticas da Twitch e da Kick.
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
      document.addEventListener('click', e => { const b = e.target.closest('button'); if (b) { window.cliques.push(b.id); window.aoClicar?.(b); } });
    });
    const rodar = (modo, kick, { follow = false, marca = 1 } = {}) => pagina.evaluate(`(${SCRIPT})('${modo}', ${kick}, ${follow}, ${marca})`);
    await usar({ rodar, pagina, cliques: () => pagina.evaluate('window.cliques') });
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
      assert.equal(await p.rodar('saldo', false), quer, texto);
      assert.deepEqual(await p.cliques(), []);
    });
  }
  await em(KICK('<button id="saldo" aria-label="Channel points">1,234</button>'), async p => {
    assert.equal(await p.rodar('saldo', true), 1234);
    assert.deepEqual(await p.cliques(), []);
  });
  for (const kick of [true, false]) await em('<p>nada</p>', async p => assert.equal(await p.rodar('saldo', kick), null));
});

test('baú: clica no botão certo, em português e em inglês, uma vez', { skip }, async () => {
  for (const [kick, lugar] of LUGARES) for (const nome of ['Claim Bonus', 'claim channel points', 'Resgatar bônus', 'Resgatar pontos do canal']) {
    await em(lugar(`<button id="saldo">123</button><button id="bau" aria-label="${nome}"></button>`), async p => {
      assert.equal(await p.rodar('bau', kick), 'clicked', nome);
      assert.deepEqual(await p.cliques(), ['bau']);
    });
  }
});

test('baú: botão errado, noutra língua, que gasta, coberto ou escondido não é clicado', { skip }, async () => {
  const errados = [
    '<button aria-label="Claim">Claim</button>', '<button aria-label="Claim Reward"></button>', '<button aria-label="Redeem reward"></button>',
    '<button aria-label="Resgatar recompensa"></button>', '<button aria-label="Claim Bonus!"></button>', '<button aria-label="Claim Bonus">Subscribe</button>',
    '<button aria-label="Claim Bonus">Comprar</button>', '<button aria-label="Subscribe"></button>', '<button aria-label="Inscrever-se"></button>',
    '<button aria-label="Reclamar bonificación"></button>', '<button aria-label="Bonus abholen"></button>', '<button>Claim Bonus</button>',
    '<button aria-label="Claim Bonus" title="500 Bits"></button>', '<div>Assine por R$ 7,90 <button aria-label="Claim Bonus"></button></div>',
    '<div>Costs 1000 <button aria-label="Resgatar bônus"></button></div>', '<div>Presenteie uma inscrição <button aria-label="Resgatar bônus"></button></div>',
    '<button aria-label="Claim Bonus" disabled></button>', '<span aria-disabled="true"><button aria-label="Claim Bonus"></button></span>',
    '<button aria-label="Claim Bonus" style="visibility:hidden"></button>', '<button aria-label="Claim Bonus" style="opacity:0"></button>',
    '<span style="display:none"><button aria-label="Claim Bonus"></button></span>', '<a href="/x"><button aria-label="Claim Bonus"></button></a>',
    '<form><button aria-label="Claim Bonus"></button></form>', '<span inert><button aria-label="Claim Bonus"></button></span>',
    '<div role="dialog"><button aria-label="Claim Bonus"></button></div>', '<button aria-label="Claim Bonus" style="position:fixed;left:3000px"></button>',
    '<button aria-label="Claim Bonus"></button><div style="position:fixed;inset:0;background:#fff"></div>',
  ];
  for (const [kick, lugar] of LUGARES) {
    for (const c of errados) {
      await em(lugar(c), async p => {
        const r = await p.rodar('bau', kick);
        assert.ok(['idle', 'missing'].includes(r), `${r}: ${c}`);
        assert.deepEqual(await p.cliques(), [], c);
      });
    }
    // O botão certo fora do lugar dele, e o lugar da outra plataforma.
    await em('<button aria-label="Claim Bonus"></button>' + (kick ? TWITCH : KICK)('<button aria-label="Claim Bonus"></button>'), async p => {
      assert.equal(await p.rodar('bau', kick), 'missing');
      assert.deepEqual(await p.cliques(), []);
    });
  }
});

test('Daily: abre o painel, pega só o prêmio, e não abre o painel duas vezes', { skip }, async () => {
  for (const [nome, pegar] of [['Daily Reward', 'Claim Reward'], ['Recompensas diárias', 'Resgatar recompensa']]) {
    await em(`<button id="abre">${nome}</button><div id="aqui"></div>`, async p => {
      assert.equal(await p.rodar('daily', true), 'tracker');
      assert.equal(await p.rodar('daily', true, { follow: true }), 'missing');
      assert.deepEqual(await p.cliques(), ['abre']);
      await p.pagina.evaluate(h => { document.getElementById('aqui').innerHTML = h; }, PAINEL(nome, `<button id="fecha">X</button><button id="pega">${pegar}</button>`));
      assert.equal(await p.rodar('daily', true, { follow: true }), 'clicked');
      assert.deepEqual(await p.cliques(), ['abre', 'pega']);
    });
  }
});

test('Daily: botão de compra, de outro painel, de assinatura ou noutra língua não é clicado', { skip }, async () => {
  const errados = [
    '<button>Claim Reward</button>', PAINEL('Promotion', '<button>Claim Reward</button>'), PAINEL('Daily Reward', '<button>Claim</button>'),
    PAINEL('Daily Reward', '<button>Buy</button><button>Subscribe</button><button>Gift a sub</button>'), PAINEL('Daily Reward', '<button aria-label="Buy">Claim Reward</button>'),
    PAINEL('Daily Reward', '<button title="500 Kicks">Claim Reward</button>'), PAINEL('Daily Reward', '<button>X</button><div>Only $4.99 <button>Claim Reward</button></div>'),
    PAINEL('Recompensas diárias', '<button>X</button><div>Para assinantes <button>Resgatar recompensa</button></div>'), PAINEL('Recompensas diárias', '<button disabled>Resgatar recompensa</button>'),
    PAINEL('Recompensa diaria', '<button>Reclamar recompensa</button>'), PAINEL('Tägliche Belohnung', '<button>Abholen</button>'), '<button aria-label="Daily Reward">Comprar</button>',
    '<button>Daily Reward for subscribers</button>',
  ];
  for (const c of errados) {
    await em(c, async p => {
      const r = await p.rodar('daily', true);
      assert.ok(['idle', 'missing'].includes(r), `${r}: ${c}`);
      assert.deepEqual(await p.cliques(), [], c);
    });
  }
});

test('o clique só é confirmado se o botão saiu, na mesma página, com o lugar dele ainda ali', { skip }, async () => {
  const casos = [
    ['b => b.remove()', 'confirmado'], ['b => { b.style.display = "none"; }', 'ficou'], ['() => {}', 'ficou'], ['b => { b.disabled = true; }', 'ficou'],
    // Trocou por outro igual, deu erro no próprio botão, ou o lugar inteiro sumiu: não dá para dizer que valeu.
    ['b => { b.outerHTML = b.outerHTML; }', 'ficou'], ['b => { b.textContent = "Try again"; b.removeAttribute("aria-label"); }', 'ficou'],
    ['() => { document.body.innerHTML = ""; }', 'sem prova'],
  ];
  const lugares = [['bau', false, TWITCH('<button id="saldo">123</button><button id="b" aria-label="Claim Bonus"></button>')], ['bau', true, KICK('<button id="b" aria-label="Claim Bonus"></button>')],
    ['daily', true, PAINEL('Daily Reward', '<button id="x">X</button><button id="b">Claim Reward</button>')]];
  for (const [modo, kick, corpo] of lugares) {
    for (const [reacao, quer] of [...casos, ...(modo === 'daily' ? [['b => { b.textContent = "Claimed"; b.disabled = true; }', 'confirmado']] : [])]) {
      await em(corpo, async p => {
        assert.equal(await p.rodar('conferir ' + modo, kick), 'sem prova', 'antes de clicar');
        await p.pagina.evaluate(`window.aoClicar = ${reacao}`);
        assert.equal(await p.rodar(modo, kick), 'clicked');
        assert.equal(await p.rodar('conferir ' + modo, kick, { marca: 2 }), 'sem prova', 'clique de outro pedido');
        assert.equal(await p.rodar('conferir ' + modo, kick), quer, `${modo} ${reacao}`);
        assert.deepEqual(await p.cliques(), ['b'], 'conferir não clica');
      });
    }
  }
  // Página aberta de novo: o clique de antes não vale nela.
  await em(lugares[0][2], async p => {
    assert.equal(await p.rodar('bau', false), 'clicked');
    await p.pagina.reload();
    await p.pagina.setContent(TWITCH('123'));
    assert.equal(await p.rodar('conferir bau', false), 'sem prova');
  });
});
