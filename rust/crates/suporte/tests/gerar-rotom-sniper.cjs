// Gera fixtures/rotom_sniper.json rodando src/rotom-sniper.js sobre um disco em memória, com os caminhos do
// Windows (path.win32) e do Linux. Nenhum arquivo real é lido ou gravado.
'use strict';
const path = require('node:path'), Module = require('node:module');
const { sorteio, gravar } = require('./gerar-comum.cjs');
const { criarDisco } = require('./disco-falso.cjs');
const r = sorteio(156);
const original = Module._load;
function carregar(estilo) {
  Module._load = function (nome, ...resto) { return nome === 'node:path' ? path[estilo] : original.call(this, nome, ...resto); };
  for (const m of ['rotom-sniper', 'extension-check']) delete require.cache[require.resolve('../../../../src/' + m)];
  try { return require('../../../../src/rotom-sniper'); } finally { Module._load = original; }
}
const ESTILOS = { posix: { api: carregar('posix'), p: path.posix, raiz: '/', app: '/app/ext/rotom', fora: '/fora/rotom', dados: '/u/local', roaming: '/u/roaming' },
  win32: { api: carregar('win32'), p: path.win32, raiz: 'C:\\', app: 'C:\\App\\ext\\rotom', fora: 'D:\\Baixados\\Rotom', dados: 'C:\\Users\\Zaca\\Local', roaming: 'C:\\Users\\Zaca\\Roaming' } };
const { STORE_ID, compareVersions, cockpitPage, rulesForCopy, isRotom, isHunt } = ESTILOS.posix.api;
const manifesto = (version, extra = {}) => JSON.stringify({ manifest_version: 3, name: 'Rotom Sniper - Assistente PokéIdle', version, ...extra });
// Põe pasta e arquivos na árvore, criando as pastas de cima.
function por(arvore, p, dir, arquivos) {
  const pastas = []; for (let d = dir; ; d = p.dirname(d)) { pastas.unshift(d); if (p.dirname(d) === d) break; }
  const tem = k => arvore.some(([x]) => x === k);
  for (const d of pastas) if (!tem(d)) arvore.push([d, { t: 'd' }]);
  for (const [nome, no] of Object.entries(arquivos)) {
    const f = p.join(dir, nome); for (const d of nome.split('/').slice(0, -1).map((_, i, a) => p.join(dir, ...a.slice(0, i + 1)))) if (!tem(d)) arvore.push([d, { t: 'd' }]);
    arvore.push([f, typeof no === 'string' ? { t: 'f', c: no } : no]);
  }
}
const boa = (v, extra) => ({ 'manifest.json': manifesto(v, extra), 'cockpit.html': 'v' + v, 'js/a.js': 'a' + v });

const copias = [];
function copiar(nome, estilo, montar, { falhas = [], origem, destino, alvo = 'rotom' } = {}) {
  const E = ESTILOS[estilo], a = []; por(a, E.p, E.raiz, {}); montar(a, E);
  const de = origem ? origem(E) : E.fora, para = destino ? destino(E) : E.app, fs = falhas.map(f => ({ ...f, p: f.p(E) }));
  const d = criarDisco(a, E.p, fs); let sai, erro = null;
  try { sai = alvo === 'rotom' ? E.api.copyExtension(de, para, d.fs) : E.api.copyExtension(de, para, d.fs, '', isHunt); } catch (e) { erro = e.message.replace(/^(EPERM|ENOENT|ENOTEMPTY|ENOTDIR).*/, '$1'); }
  copias.push({ nome, estilo, a, de, para, alvo, falhas: fs, sai: sai ? JSON.stringify(sai) : null, erro, mudancas: d.mudancas, depois: d.arvore() });
}
const ANTES = { nada: null, boa: boa('1.0'), corrompida: { 'manifest.json': '{', 'js/a.js': 'x' }, sem_manifesto: { 'js/a.js': 'x' }, vazia: {}, com_link: { ...boa('1.0'), 'js/l': { t: 'l' } } };
const estado = (destino, antigo, novo) => (a, E) => {
  por(a, E.p, E.fora, { ...boa('2.0'), '_metadata/verified_contents.json': '{}', '_locales/pt_BR/messages.json': '{}', '_solto.js': 'x', 'js/_interno.js': 'y' });
  if (destino) por(a, E.p, E.app, destino); if (antigo) por(a, E.p, E.app + '.antigo', antigo); if (novo) por(a, E.p, E.app + '.novo', novo);
};
const app = s => E => E.app + s;
const FALHAS = [[], [{ op: 'rm', p: app('.novo'), n: 1 }], [{ op: 'rm', p: app('.antigo'), n: 1 }], [{ op: 'rm', p: app('.antigo'), n: 2 }], [{ op: 'rename', p: app(''), n: 1 }], [{ op: 'rename', p: app('.novo'), n: 1 }],
  [{ op: 'rename', p: app('.novo'), n: 1 }, { op: 'rename', p: app('.antigo'), n: 1 }], [{ op: 'copy', p: E => E.p.join(E.fora, 'js/a.js'), n: 1 }], [{ op: 'mkdir', p: E => E.p.dirname(E.app), n: 1 }], [{ op: 'read', p: E => E.p.join(E.fora, 'manifest.json'), n: 1 }]];
for (const estilo of ['win32', 'posix']) for (const [d, destino] of Object.entries(ANTES)) for (const [o, antigo] of Object.entries({ nada: null, boa: boa('0.9'), corrompida: ANTES.corrompida, sem_manifesto: ANTES.sem_manifesto })) for (const [i, falhas] of FALHAS.entries())
  copiar(`destino ${d}, antigo ${o}, falha ${i}`, estilo, estado(destino, antigo, i % 2 ? { 'resto.js': 'z' } : null), { falhas });
// O disco não deixa ler a cópia guardada: na dúvida, ela fica.
for (const estilo of ['win32', 'posix']) copiar('antigo ilegível', estilo, estado(null, boa('0.9')), { falhas: [{ op: 'read', p: E => E.p.join(E.app + '.antigo', 'manifest.json'), n: 1 }, { op: 'read', p: E => E.p.join(E.app + '.antigo', 'manifest.json'), n: 2 }] });

for (const estilo of ['win32', 'posix']) {
  const so = (dir, arquivos) => (a, E) => por(a, E.p, dir(E), arquivos);
  const nav = (id, pasta) => E => E.p.join(E.dados, 'Google/Chrome/User Data/Default/Extensions', id, pasta);
  const fora = E => E.fora;
  for (const extra of [{ name: 'Fake Rotom Sniper' }, { name: 'ROTOM  sniper' }, { id: 'a'.repeat(32) }, { id: STORE_ID }, { key: 'invalid' }, { version: '65536' }, { action: { default_popup: '/fora' } }, { short_name: 5 }]) copiar('manifesto ' + JSON.stringify(extra), estilo, so(fora, boa('1.0', extra)));
  for (const [id, pasta, v] of [[STORE_ID, '1.0_0', '1.0'], [STORE_ID, '1.0', '1.0'], [STORE_ID, '1.0_0_1', '1.0'], [STORE_ID, '1.1_0', '1.0'], ['a'.repeat(32), '1.0_0', '1.0'], ['x', '1.0_0', '1.0']]) {
    copiar(`navegador ${id} ${pasta}`, estilo, so(nav(id, pasta), boa(v)), { origem: nav(id, pasta) });
    copiar(`navegador hunt ${id} ${pasta}`, estilo, so(nav(id, pasta), boa(v, { name: '/hunt for PokeIdle' })), { origem: nav(id, pasta), alvo: 'hunt' });
  }
  copiar('link na raiz', estilo, (a, E) => { por(a, E.p, E.p.dirname(E.fora), {}); a.push([E.fora, { t: 'l' }]); });
  copiar('link acima', estilo, (a, E) => { por(a, E.p, E.fora, boa('1.0')); a.find(([k]) => k === E.p.dirname(E.fora))[1] = { t: 'l' }; });
  copiar('link acima do destino', estilo, (a, E) => { por(a, E.p, E.fora, boa('1.0')); por(a, E.p, E.p.dirname(E.app), {}); a.find(([k]) => k === E.p.dirname(E.p.dirname(E.app)))[1] = { t: 'l' }; });
  copiar('link no manifesto', estilo, so(fora, { ...boa('1.0'), 'manifest.json': { t: 'l' } })); copiar('link na árvore', estilo, so(fora, { ...boa('1.0'), 'js/l': { t: 'l' } })); copiar('hardlink', estilo, so(fora, { ...boa('1.0'), 'js/h': { t: 'f', n: 2 } }));
  for (const [nome, origem] of Object.entries({ destino: E => E.app, novo: E => E.app + '.novo', antigo: E => E.app + '.antigo', dentro: E => E.p.join(E.app, 'sub'), acima: E => E.p.dirname(E.app), caixa: E => E.app.toUpperCase(), vizinha: E => E.app + '2', sobe: E => E.fora + E.p.sep + '..' + E.p.sep + 'x', relativa: () => 'rotom', barra: E => E.fora + E.p.sep }))
    copiar('origem ' + nome, estilo, (a, E) => { por(a, E.p, E.fora, boa('1.0')); por(a, E.p, E.app, boa('0.5')); const o = origem(E); if (E.p.isAbsolute(o) && !o.includes('..') && !o.endsWith(E.p.sep) && o !== E.app) por(a, E.p, o, boa('1.0')); }, { origem });
}

const buscas = [];
for (const estilo of ['win32', 'posix']) for (let i = 0; i < 60; i++) {
  const E = ESTILOS[estilo], a = []; por(a, E.p, E.raiz, {});
  const env = {}; if (r.chance(0.9)) env.LOCALAPPDATA = E.dados; if (r.chance(0.8)) env.APPDATA = E.roaming; if (r.chance(0.1)) env.LOCALAPPDATA = '';
  for (let k = r.inteiro(0, 7); k > 0; k--) {
    const v = r.um(['1.5.2', '1.5.10', '1.4', '2.0', '1.5.2.0']), id = r.chance(0.75) ? STORE_ID : 'b'.repeat(32), nome = r.chance(0.75) ? undefined : r.um(['/hunt for PokeIdle', 'Outra']);
    const base = r.um([E.p.join(E.dados, 'Google/Chrome/User Data'), E.p.join(E.dados, 'Microsoft/Edge/User Data'), E.p.join(E.dados, 'BraveSoftware/Brave-Browser/User Data'), E.p.join(E.dados, 'Vivaldi/User Data'), E.p.join(E.roaming, 'Opera Software/Opera Stable'), E.p.join(E.roaming, 'Opera Software/Opera GX Stable')]);
    const dir = E.p.join(base, r.um(['', 'Default', 'Profile 1', 'Perfil é']), 'Extensions', id, v + r.um(['_0', '', '_1', '_x']));
    if (!a.some(([x]) => x === dir)) por(a, E.p, dir, r.chance(0.1) ? { 'manifest.json': '{' } : boa(v, nome ? { name: nome } : {}));
    if (r.chance(0.08)) a.find(([x]) => x === E.p.dirname(dir))[1] = { t: 'l' };
  }
  const hunt = r.chance(0.25), fs = criarDisco(a, E.p).fs;
  const sai = E.api.findInstalled({ env, fsImpl: fs, ...(hunt ? { storeId: '', match: isHunt } : {}) });
  buscas.push({ estilo, env, a, hunt, sai: sai.map(f => [f.browser, f.profile, f.dir, f.version, f.name]) });
}

const versoes = [], V = ['1.5.10', '1.5.9', '1.5', '1.5.0', '', '1..2', 'a', '1a', ' 2', '-1', '+1', '1e3', '0x10', '99999999999999999999', '1.0', '٣'];
for (const a of V) for (const b of V) versoes.push([a, b, compareVersions(a, b)]);
const nomes = ['Rotom Sniper', ' rotom\u00a0 SNIPER ', 'Rotom Sniper - Assistente PokéIdle', 'Rotom Sniper–assistente pokeidle', 'rotom sniper — ASSISTENTE  POKÉIDLE', 'Rotom Sniper Assistente PokeIdle', 'RotomSniper', 'Rotom Sniper -', 'Rotom Sniper - Assistente Poke Idle', 'Rotom Sniper 2', 'xRotom Sniper', 'Rotom Sniper - Assistente Poke\u0301Idle', 'Rotom ſniper', 'é', 'rotom sniperé',
  '/hunt for PokeIdle', 'hunt for poke idle', 'HUNT  FOR POKEIDLE', '//hunt for pokeidle', '/hunt forpokeidle', '/hunt for pokeidle!', 'hunt for poKe\tidle', 'hunt for po\u212aeidle', ''].map(name => ({ name, rotom: isRotom({ name }), hunt: isHunt({ name }) }));
const cockpits = [];
for (const com of [true, false]) for (const m of [{}, { action: { default_popup: 'p.html' } }, { action: { default_popup: '../f' }, options_page: 'https://x' }, { action: { default_popup: '' }, browser_action: { default_popup: 'b.html' } }, { side_panel: { default_path: 's.html' }, options_page: 'o.html' }, { options_ui: { page: 'u.html' } }, { options_page: 'o.html' }, { action: 5, options_page: null }]) {
  const a = []; por(a, path.posix, '/e', com ? { 'cockpit.html': '' } : {}); cockpits.push({ a, m, sai: cockpitPage('/e', m, criarDisco(a, path.posix).fs) });
}
const regras = [{}, null, [], { rotom_sniper_rules: 5 }, { rotom_sniper_rules: [] , rotom_sniper_config: [] }, { rotom_sniper_rules: [{ id: 1, maxQty: 5, totalBought: 4 }, { totalBought: 9, a: 1 }, null, 'ab', 5, [7]], rotom_sniper_config: { x: true }, rotom_sniper_logs: ['x'] }, { rotom_sniper_config: null }, { rotom_sniper_config: 'x' }].map(d => ({ d, sai: JSON.stringify(rulesForCopy(d)) }));
gravar(path.join(__dirname, 'fixtures'), 'rotom_sniper', { copias, buscas, versoes, nomes, cockpits, regras });
