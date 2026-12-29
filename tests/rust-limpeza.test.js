// Prova da limpeza do app em Rust: o Rotom Sniper, automações do jogo e ações remotas pelo celular não estão no
// catálogo, não têm código no app e as telas não os mostram. A única extensão que volta é a /hunt for PokeIdle, só para
// consulta (Termos de 28/12/2026), sem atualização sozinha (tests/rust-hunt.test.js). Os painéis do vigia no navegador
// (Firefox) e o do celular ficam escondidos só na versão Rust; as lives ficam no painel "Lives no app".
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const raiz = path.join(__dirname, '..');
const ler = nome => fs.readFileSync(path.join(raiz, nome), 'utf8');
const catalogo = ler('rust/crates/ponte/src/catalogo.rs');
const ponte = ler('rust/app/ponte.js');
const app = ler('rust/app/src/app.rs');
const navegador = ler('rust/app/src/navegador.rs');
const autoteste = ler('rust/app/src/autoteste.rs');
const leitura = ler('rust/crates/ponte/src/leitura.rs');
const sonda = ler('rust/crates/ponte/src/sonda.js');

test('pedidos proibidos estão na lista fechada, fora do que funciona e recusados no núcleo', () => {
  const proibidos = catalogo.split('pub const PROIBIDOS:')[1].split('];')[0];
  for (const nome of ['sniper-import', 'sniper-folder', 'sniper-enabled', 'sniper-remove', 'sniper-auto-update', 'sniper-cockpit', 'sniper-copy', 'hunt-auto-update',
    'ultra', 'passe', 'daily', 'auto-hunt', 'auto-hunt-v2-config', 'torre-swap', 'torre-escolha', 'torre-auto',
    'mobile-start', 'mobile-stop', 'mobile-actions-opt-in', 'mobile-pair-open']) {
    assert.match(proibidos, new RegExp('"' + nome + '"'), nome + ' precisa estar em PROIBIDOS');
  }
  const funciona = catalogo.split('pub const FUNCIONAM:')[1].split('];')[0];
  const faltam = catalogo.split('pub const FALTAM:')[1].split('pub const PROIBIDOS:')[0];
  for (const nome of ['sniper-import', 'sniper-enabled', 'sniper-cockpit', 'hunt-auto-update', 'ultra', 'passe', 'daily',
    'auto-hunt', 'auto-hunt-v2-config', 'torre-swap', 'torre-escolha', 'torre-auto', 'mobile-start', 'mobile-stop',
    'mobile-actions-opt-in', 'mobile-pair-open']) {
    assert.doesNotMatch(funciona, new RegExp('"' + nome + '"'), nome + ' não pode funcionar');
    assert.doesNotMatch(faltam, new RegExp('"' + nome + '"'), nome + ' não pode ser prometido como falta');
  }
  assert.match(ler('rust/crates/ponte/src/nucleo.rs'), /if catalogo::proibido\(nome\) \{\s*\n\s*return invalido\(catalogo::PROIBIDO\);/);
  assert.match(autoteste, /pedidos proibidos são recusados e nada é gravado/);
  assert.match(autoteste, /torre-auto/);
});

test('o passo dos pedidos proibidos da CI do Windows só pede o que o catálogo proíbe hoje', () => {
  // Em 674fa58 a lista ainda tinha hunt-enabled, que funciona desde a volta da /hunt: a CI recebia "Importe a /hunt" e reprovava.
  const lista = autoteste.match(/let proibidos = \[([^\]]+)\];/);
  assert.ok(lista, 'lista do passo 9 no autoteste.rs');
  const nomes = [...lista[1].matchAll(/"([^"]+)"/g)].map(m => m[1]);
  const proibidos = catalogo.split('pub const PROIBIDOS:')[1].split('];')[0];
  const funciona = catalogo.split('pub const FUNCIONAM:')[1].split('];')[0];
  for (const nome of nomes) {
    assert.match(proibidos, new RegExp('"' + nome + '"'), nome + ' precisa estar em PROIBIDOS');
    assert.doesNotMatch(funciona, new RegExp('"' + nome + '"'), nome + ' funciona: não cabe no passo dos proibidos');
  }
  for (const nome of ['hunt-folder', 'hunt-auto-update', 'sniper-import', 'sniper-enabled']) assert.ok(nomes.includes(nome), nome);
});

test('o app em Rust não carrega o Rotom Sniper e não lê nada de extensão', () => {
  // Só o navegador das contas pode aceitar extensões, e só com a /hunt conferida (rust-hunt.test.js).
  assert.doesNotMatch(app, /browser_extensions_enabled\(true\)/);
  assert.doesNotMatch(app + navegador, /sniper-|ROTOM_SNIPER|__pokeMultiRotom/);
  assert.doesNotMatch(autoteste, /ROTOM_SNIPER|__pokeMultiRotom/);
  assert.doesNotMatch(leitura, /ROTOM_SNIPER|__pokeMultiRotom|purchases|pokeidle-hunt|hunt-medidas/);
  assert.doesNotMatch(sonda, /__pokeMultiRotom|ROTOM_SNIPER|addEventListener|purchases|pokeidle-hunt|hunt-medidas/);
});

test('as telas escondem na versão Rust o vigia da Kick/Twitch no navegador e o celular', () => {
  assert.match(ponte, /SECOES_OCULTAS = Object\.freeze\(\['twitch-panel', 'kick-panel', 'mobile-panel'\]\)/);
  assert.match(ponte, /__pokeSecoesOcultas/);
  assert.doesNotMatch(ponte, /'sniper-panel'|'torre-panel'|'passe-panel'|sniper-import|sniper-enabled/);
  // O mesmo mecanismo tira os painéis dos grupos de páginas e das abas da tela.
  assert.match(ler('src/pages.js'), /__pokeSecoesOcultas/);
  assert.match(ler('src/renderer.js'), /SECOES_OCULTAS = Array\.isArray\(globalThis\.__pokeSecoesOcultas\)/);
  const vm = require('node:vm');
  const contexto = { globalThis: { __pokeSecoesOcultas: ['twitch-panel', 'kick-panel', 'mobile-panel'] }, module: { exports: {} } };
  vm.runInNewContext(ler('src/pages.js'), contexto);
  const grupos = contexto.module.exports.groups;
  assert.deepEqual(Array.from(grupos.farming), ['lives-app-panel', 'lives-panel']);
  assert.ok(!grupos.ajustes.includes('mobile-panel'));
  assert.ok(grupos.ajustes.includes('backup-panel'));
});

test('o lembrete das diárias existe, e o resgate do baú/Daily continua desabilitado', () => {
  assert.match(catalogo, /"daily-reminder"/);
  const html = ler('src/index.html');
  assert.match(html, /<input id="livesAppAutoBau"[^>]*disabled>/);
  assert.match(html, /<input id="livesAppDailyKick"[^>]*disabled>/);
  assert.doesNotMatch(html, /id="pa-torre-auto"|id="pa-passe-auto"|id="pa-hunt2"/);
});
