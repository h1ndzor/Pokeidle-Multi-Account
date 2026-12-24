// Gera tests/fixtures/lives_policy.json rodando o JS original. Entradas sinteticas.
const fs = require('node:fs');
const path = require('node:path');
const js = require('../../../../src/lives-policy');
const NULO = '__undefined__';
const configs = [
  undefined, null, {}, [], 'x', 1,
  { acceptedRisk: true, enabled: true },
  { acceptedRisk: true, enabled: true, maxTwitch: 2, maxKick: 4 },
  { acceptedRisk: true, enabled: true, maxTwitch: 3, maxKick: -1 },
  { acceptedRisk: true, enabled: true, maxTwitch: 0, maxKick: 0 },
  { acceptedRisk: true, enabled: true, maxTwitch: 1.5, maxKick: '2' },
  { acceptedRisk: true, enabled: true, maxTwitch: undefined, maxKick: null },
  { acceptedRisk: false, enabled: true, maxTwitch: 2, maxKick: 2 },
  { acceptedRisk: true, enabled: true, max: 1, maxTwitch: 2, maxKick: 4 },
  { acceptedRisk: true, enabled: true, max: 2, maxTwitch: 2, maxKick: 4 },
  { acceptedRisk: true, enabled: true, max: 0, maxTwitch: 2, maxKick: 4 },
  { acceptedRisk: true, enabled: true, autoBau: true, mostrarPontos: true, dailyKick: true, quality160: true, saveData: true, hideChat: true, memoryGuard: true },
  { acceptedRisk: 1, enabled: 'x', quality160: 0, saveData: 1, hideChat: null, memoryGuard: false }
];
const normalizeCases = configs.map(c => ({ config: c === undefined ? NULO : c, saida: js.normalizeConfig(c) }));
const canais = [['twitch', 'CanalBom'], ['twitch', 'a_1'], ['twitch', 'ab'], ['twitch', 'a b'], ['twitch', 123], ['twitch', null], ['twitch', undefined],
  ['kick', 'CanalBom'], ['kick', 'a_1-b'], ['kick', 'ab'], ['kick', 'a b'], ['kick', 'a.b'], ['kick', 'ábc'], ['kick', ''], ['kick', null], ['kick', 1],
  ['youtube', 'x'], ['', 'x'], [null, 'x']];
const channelCases = canais.map(([p, n]) => ({ platform: p, name: n === undefined ? NULO : n, saida: js.channel(p, n) }));
const comandos = [
  ['lives-app-config', undefined], ['lives-app-config', null], ['lives-app-config', {}],
  ['lives-app-config', { acceptedRisk: true, enabled: true, quality160: false, max: 1 }],
  ['lives-app-config', { acceptedRisk: true, enabled: true, quality160: false, max: 2 }],
  ['lives-app-config', { acceptedRisk: true, enabled: true, quality160: false, max: 3 }],
  ['lives-app-config', { acceptedRisk: true, enabled: false, quality160: false, max: 1 }],
  ['lives-app-config', { acceptedRisk: false, enabled: true, quality160: false, max: 1 }],
  ['lives-app-config', { acceptedRisk: true, enabled: true, quality160: true, saveData: true, hideChat: false, memoryGuard: true, maxTwitch: 2, maxKick: 4 }],
  ['lives-app-config', { acceptedRisk: true, enabled: true, quality160: true, saveData: true, hideChat: false, memoryGuard: true, maxTwitch: 0, maxKick: 0 }],
  ['lives-app-config', { acceptedRisk: true, enabled: true, quality160: true, saveData: true, hideChat: false, memoryGuard: true, maxTwitch: 3, maxKick: 4 }],
  ['lives-app-config', { acceptedRisk: true, enabled: true, quality160: true, saveData: true, hideChat: false, memoryGuard: true, maxTwitch: 2, maxKick: 4, autoBau: true, mostrarPontos: true, dailyKick: true }],
  ['lives-app-config', { acceptedRisk: true, enabled: true, quality160: true, saveData: true, hideChat: false, memoryGuard: true, maxTwitch: 2, maxKick: 4, autoBau: 'x', mostrarPontos: true, dailyKick: true }],
  ['lives-app-config', { acceptedRisk: true, enabled: true }],
  ['lives-app-logout', undefined], ['lives-app-logout', null], ['lives-app-open', undefined],
  ['lives-app-login', 'twitch'], ['lives-app-login', 'kick'], ['lives-app-login', 'youtube'], ['lives-app-login', undefined],
  ['lives-app-close', { platform: 'twitch', channel: 'CanalBom' }],
  ['lives-app-close', { platform: 'twitch', channel: 'ab' }],
  ['lives-app-close', { platform: 'kick', channel: 'bom-c_1' }],
  ['lives-app-close', { platform: 'kick', channel: 'bom c' }],
  ['lives-app-close', { platform: 'twitch' }], ['lives-app-close', {}], ['lives-app-close', undefined],
  ['lives-app-reload', { platform: 'kick', channel: 'canal2' }],
  ['lives-app-x', undefined], ['x-config', {}]
];
const commandCases = comandos.map(([c, v]) => ({ command: c, valor: v === undefined ? NULO : v, saida: js.validCommand(c, v) }));
const estados = [
  undefined, null, {},
  { twitch: { oficiais: [{ login: 'CanalBom', aoVivo: true, ativo: true, espectadores: 1234 }, { login: 'Outro', aoVivo: true, ativo: false, espectadores: 99 }] } },
  { kick: { oficiais: [{ slug: 'bom-canal', aoVivo: true, ativo: true, espectadores: 0 }, { slug: 'outro', aoVivo: false, ativo: true, espectadores: 5 }, { slug: 'terceiro', aoVivo: true, ativo: true, espectadores: -2 }] } },
  { twitch: { oficiais: [{ login: 'ab', aoVivo: true, ativo: true, espectadores: 10 }] }, kick: { oficiais: [{ slug: 'CanalBom', aoVivo: true, ativo: true, espectadores: 5 }] } },
  { twitch: { oficiais: 'x' }, kick: { oficiais: null } }
];
const rowsCases = estados.map(e => ({ estado: e === undefined ? NULO : e, saida: js.officialRows(e) }));
// capacity
const capacityCases = [];
for (const cfg of [configs[6], configs[7], configs[8], configs[9], configs[13], configs[14], configs[15]]) {
  const passos = [];
  const cap = js.capacity(cfg);
  for (const p of ['twitch', 'kick', 'twitch', 'kick', 'twitch', 'kick', 'outra']) passos.push(cap(p));
  capacityCases.push({ config: cfg, passos });
}
// select
const linhas = [
  { platform: 'twitch', channel: 'CanalBom', viewers: 100 },
  { platform: 'kick', channel: 'CanalBom', viewers: 200 },
  { platform: 'twitch', channel: 'Outro', viewers: 300 },
  { platform: 'twitch', channel: 'ab', viewers: 400 },
  { platform: 'kick', channel: 'bom-c', viewers: 50 },
  { platform: 'kick', channel: 'inválido', viewers: 999 },
  { platform: 'youtube', channel: 'x', viewers: 1000 },
  { platform: 'twitch', channel: 'Tie', viewers: 10 },
  { platform: 'kick', channel: 'Tie', viewers: 10 }
];
const selects = [
  { config: configs[6], rows: linhas, active: [] },
  { config: configs[7], rows: linhas, active: [] },
  { config: configs[7], rows: linhas, active: [{ platform: 'kick', channel: 'canalbom' }] },
  { config: configs[7], rows: linhas, active: [{ platform: 'twitch', channel: 'canalbom' }, { platform: 'kick', channel: 'outro' }] },
  { config: configs[8], rows: linhas, active: [] },
  { config: configs[13], rows: linhas, active: [] },
  { config: configs[15], rows: linhas, active: [] },
  { config: configs[9], rows: linhas, active: [] },
  { config: configs[6], rows: [], active: [] },
  { config: configs[3], rows: linhas, active: [] }
];
const selectCases = selects.map(s => ({ config: s.config, rows: s.rows, active: s.active, saida: js.select(s.config, s.rows, s.active) }));
// watchUrl
const lives = [{ platform: 'twitch', channel: 'CanalBom' }, { platform: 'kick', channel: 'bom-c' }, { platform: 'twitch', channel: 'ab' }, { platform: 'kick', channel: 'Bom' }, { platform: 'youtube', channel: 'x' }, { platform: 'twitch' }, {}];
const watchCases = lives.map(l => {
  try { return { live: l, url: js.watchUrl(l) }; } catch (e) { return { live: l, erro: e.message }; }
});
// allowedPage
const paginas = [
  [{ channel: 'CanalBom', platform: 'twitch' }, 'https://www.twitch.tv/canalbom'],
  [{ channel: 'CanalBom', platform: 'twitch' }, 'https://www.twitch.tv/canalbom/'],
  [{ channel: 'CanalBom', platform: 'twitch' }, 'https://twitch.tv/canalbom'],
  [{ channel: 'CanalBom', platform: 'twitch' }, 'x'],
  [{ channel: 'ab', platform: 'twitch' }, 'https://www.twitch.tv/ab'],
  [{ platform: 'twitch' }, 'https://twitch.tv/x'],
  [{ platform: 'twitch' }, 'https://id.twitch.tv/oauth2/x'],
  [{ platform: 'twitch' }, 'https://evil.com/'],
  [{ platform: 'kick' }, 'https://kick.com/canal'],
  [{ platform: 'kick' }, 'https://kick.com/canal/x'],
  [{ platform: 'kick' }, 'https://kick.com'],
  [{ platform: 'kick' }, 'http://kick.com/canal'],
  [{ platform: 'kick' }, 'https://evilkick.com/canal'],
  [{ platform: 'youtube' }, 'https://kick.com/canal'],
  [{}, 'https://kick.com/canal'],
  [{ channel: 'ab', platform: 'twitch' }, null]
];
const pageCases = paginas.map(([t, u]) => {
  try { return { target: t, url: u === null ? NULO : u, saida: js.allowedPage(t, u) }; }
  catch (e) { return { target: t, url: u === null ? NULO : u, erro: e.message }; }
});
// allowedResource
const recursos = [
  ['twitch', 'https://www.twitch.tv/'], ['twitch', 'https://player.twitch.tv/x'], ['twitch', 'https://gql.twitch.tv/x'],
  ['twitch', 'https://video-weaver.ttvnw.net/x'], ['twitch', 'https://static.twitchcdn.net/x'], ['twitch', 'https://ttvnw.net/x'],
  ['twitch', 'https://evil.ttvnw.net.evil.com/x'], ['twitch', 'http://player.twitch.tv/x'], ['twitch', 'https://x.ttvnw.net.evil/'],
  ['kick', 'https://kick.com/canal'], ['kick', 'https://web.kick.com/x'], ['kick', 'https://files.kick.com/x'],
  ['kick', 'https://assets.kick.com/x'], ['kick', 'https://kick.com.evil.com/x'], ['kick', 'http://kick.com/x'],
  ['kick', 'https://a-b.c.playback.live-video.net/x'], ['kick', 'https://playback.live-video.net'], ['kick', 'https://A_B.playback.live-video.net/x'],
  ['kick', 'https://evil.playback.live-video.net.evil.com/x'], ['youtube', 'https://kick.com/x'],
  ['kick', 'https://kick.com/x with space'], ['twitch', null], ['kick', 42]
];
const resourceCases = recursos.map(([p, u]) => ({ platform: p, url: u === null ? NULO : u, saida: js.allowedResource(p, u) }));
fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'fixtures/lives_policy.json'), JSON.stringify({
  normalize: normalizeCases, channel: channelCases, commands: commandCases, rows: rowsCases, capacity: capacityCases, select: selectCases, watch: watchCases, page: pageCases, resource: resourceCases
}) + '\n');
console.log(normalizeCases.length + channelCases.length + commandCases.length + rowsCases.length + capacityCases.length + selectCases.length + watchCases.length + pageCases.length + resourceCases.length + ' casos');
