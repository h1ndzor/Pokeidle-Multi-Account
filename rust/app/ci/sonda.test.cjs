'use strict';
// O texto que o app roda na página (leitura::CONSULTA, contado pelo exemplo "falar"), em documentos falsos que anotam cada
// acesso; a resposta vai ao Rust real e o que sai nas telas é conferido. As extensões estão desligadas no uso real: a
// sonda não pode instalar ouvinte de mensagens nem fila do Rotom Sniper. Sem rede e sem navegador:
//   node --test rust/app/ci/sonda.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');

const NICK = 'sintetico42';

/** Manda as linhas ao Rust e devolve as respostas; a primeira é a de abertura. */
function falar(linhas) {
  const dados = fs.mkdtempSync(path.join(os.tmpdir(), 'sonda-'));
  try {
    const r = spawnSync('cargo', ['run', '-q', '--offline', '--locked', '-p', 'ponte', '--example', 'falar', '--', dados],
      { cwd: path.join(__dirname, '../..'), input: linhas.map(l => JSON.stringify(l) + '\n').join(''), encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim().split('\n').map(l => JSON.parse(l));
  } finally { fs.rmSync(dados, { recursive: true, force: true }); }
}
const { consulta } = falar([])[0];

/** Roda a consulta num documento em `endereco`. Como o ExecuteScript: a resposta em JSON, ou null se deu erro. */
function rodar(endereco, { quebrada = false } = {}) {
  const acessos = [];
  const anotar = (nome, alvo) => new Proxy(alvo, {
    get: (o, k) => { acessos.push(`${nome}.${String(k)}`); return o[k]; },
    set: (o, k, v) => { acessos.push(`${nome}.${String(k)}=`); o[k] = v; return true; },
    has: (o, k) => { acessos.push(`${k} in ${nome}`); return k in o; },
  });
  const guardado = { nick: NICK, ['sessao-hunt:' + NICK]: JSON.stringify({ ms: 3_600_000, xpTreinador: 1000, abates: 7 }) };
  const app = { classList: { contains: () => false } };
  const janela = {
    location: new URL(endereco),
    localStorage: anotar('localStorage', { getItem: k => guardado[k] ?? null, setItem: () => {} }),
    document: anotar('document', { querySelector: s => { if (quebrada) throw new Error('quebrou'); return s === '#app' ? app : null; } }),
    window: anotar('window', { addEventListener: () => {} }),
  };
  let resposta = null;
  try { resposta = JSON.parse(JSON.stringify(vm.runInNewContext(consulta, janela) ?? null)); } catch { /* fica null */ }
  return { acessos, resposta };
}

const FORA = ['https://accounts.google.com/o/oauth2/auth', 'https://discord.com/login', 'https://kick.com/', 'https://id.twitch.tv/oauth2',
  'https://exemplo.invalid/', 'https://pokeidle.io.exemplo.invalid/', 'https://xpokeidle.io/', 'https://exemplo.invalid/pokeidle.io', 'https://exemplo.invalid/?a=.pokeidle.io#.pokeidle.io',
  'http://pokeidle.io/', 'about:blank', 'data:text/html,x', 'chrome-error://chromewebdata/', 'file:///C:/pokeidle.io'];

test('fora do jogo a consulta não lê, não guarda e não escuta nada', () => {
  for (const u of FORA) assert.deepEqual(rodar(u), { acessos: [], resposta: { inGame: false } }, u);
});

test('no jogo a consulta lê como antes', () => {
  for (const u of ['https://pokeidle.io/', 'https://beta.pokeidle.io/x?a=1']) {
    const { acessos, resposta } = rodar(u);
    assert.equal(resposta.inGame, true, u);
    assert.equal(resposta.nick, NICK);
    assert.equal(resposta.session.abates, 7);
    // Controle: o documento falso enxerga os acessos que o teste de cima diz não existirem.
    for (const a of ['localStorage.getItem', 'document.querySelector']) assert.ok(acessos.includes(a), a);
    // Sem extensões ligadas, nada de ouvinte de mensagens nem de objeto global do Rotom Sniper.
    assert.deepEqual(acessos.filter(a => a.includes('window') || a.includes('__pokeMultiRotom') || a.includes('addEventListener')), []);
    assert.deepEqual(resposta.purchases, []);
  }
});

test('nada da página de destino chega às telas nem ao registro', () => {
  const log = { tela: 'tela-principal', nome: 'log-read' };
  const [, destino, registro] = falar([{ conta: 0, consulta: rodar('https://exemplo.invalid/').resposta }, log]);
  assert.ok(!JSON.stringify([destino, registro]).includes(NICK));
  assert.match(registro.ok, /Conta 01: fora do jogo;/);
  // Controle: vinda do jogo, a mesma leitura aparece.
  const [, jogo] = falar([{ conta: 0, consulta: rodar('https://pokeidle.io/').resposta }]);
  assert.equal(jogo.telas['tela-principal'].accounts[0].game.nick, NICK);
});

test('erro dentro da consulta aparece como falha, e não como "fora do jogo"', () => {
  const { resposta } = rodar('https://pokeidle.io/', { quebrada: true });
  assert.equal(resposta, null);
  const [, , registro] = falar([{ conta: 0, consulta: resposta }, { tela: 'tela-principal', nome: 'log-read' }]);
  assert.match(registro.ok, /Conta 01: consulta falhou;/);
  assert.doesNotMatch(registro.ok, /Conta 01: fora do jogo/);
});
