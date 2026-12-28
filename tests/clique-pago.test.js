// Prova fechada da retirada dos cliques automáticos: opções ligadas não ligam nada.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const livesPolicy = require('../src/lives-policy');
const livesView = require('../src/lives-app-view');
const twitchFarm = require('../src/twitch-farm');
const twitchView = require('../src/twitch-view');
const { createKickWatch } = require('../src/kick-watch');
const { buildUserscript } = require('../src/kick-userscript');

const src = name => fs.readFileSync(path.join(__dirname, '../src', name), 'utf8');
const html = src('index.html');
const renderer = src('renderer.js');

test('os quatro caminhos de clique não têm mais chamada de clique', () => {
  for (const file of ['lives-recompensas.js', 'twitch-farm.js', 'twitch-runner.js', 'kick-userscript.js']) {
    assert.doesNotMatch(src(file), /\.click\s*\(/, file);
  }
  const user = buildUserscript({ port: 38617, token: 'ab'.repeat(16) });
  assert.doesNotMatch(user, /\.click\s*\(/);
  assert.equal('CLAIM_SCRIPT' in twitchFarm, false);
  const recompensas = require('../src/lives-recompensas');
  assert.throws(() => recompensas.rewardScript('twitch', 'autoBau'), /Recompensa indisponível/);
  assert.throws(() => recompensas.rewardScript('kick', 'dailyKick'), /Recompensa indisponível/);
});

test('opção salva como ligada vale como desligada em todos os controles', () => {
  const lives = livesPolicy.normalizeConfig({ acceptedRisk: true, enabled: true, maxTwitch: 1, maxKick: 1,
    quality160: false, saveData: false, hideChat: false, memoryGuard: false,
    autoBau: true, mostrarPontos: true, dailyKick: true });
  assert.deepEqual([lives.autoBau, lives.dailyKick, lives.mostrarPontos], [false, false, true]);
  assert.deepEqual([livesView.configFrom(lives).autoBau, livesView.configFrom(lives).dailyKick], [false, false]);
  const twitch = twitchFarm.normalizeConfig({ acceptedRisk: true, enabled: true, channel: 'abc', autoClaim: true });
  assert.equal(twitch.autoClaim, false);
  assert.equal(twitchView.configFrom({ acceptedRisk: true, enabled: true, channel: 'abc', autoClaim: true }).autoClaim, false);
  const watch = createKickWatch({
    settings: () => ({ enabled: true, autoSwitch: false, autoReload: false, dailyReward: true }),
    officialLives: () => [], alert: () => {}
  });
  assert.equal(watch.report({ tab: 'abaum123', slug: 'canal', live: true, playing: true, points: 10 }).daily, false);
});

test('a tela marca as quatro opções como indisponíveis, com explicação curta', () => {
  for (const id of ['twitch-claim', 'livesAppAutoBau', 'livesAppDailyKick', 'kick-daily']) {
    const tag = html.match(new RegExp('<[^>]*id="' + id + '"[^>]*>'))?.[0] ?? '';
    assert.ok(tag, id + ' existe');
    assert.match(tag, /\bdisabled\b/, id + ' fica desativado');
  }
  for (const text of [
    'Indisponível: o app não clica no botão de bônus da Twitch.',
    'Indisponível: o app não clica no baú.',
    'Indisponível: o app não clica no Daily Reward da Kick.'
  ]) assert.ok(html.includes(text), text);
  assert.match(renderer, /twitchClaim\.disabled = true/);
  assert.match(renderer, /livesAppAutoBau\.disabled = true/);
  assert.match(renderer, /livesAppDailyKick\.disabled = true/);
  assert.match(renderer, /check\('#kick-daily', false, true\)/);
  assert.doesNotMatch(renderer, /bind\(pa\('#kick-daily'\)/);
});
