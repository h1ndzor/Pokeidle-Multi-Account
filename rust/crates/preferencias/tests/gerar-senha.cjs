// Gera tests/fixtures/senha.json: vetores do scrypt do Node com os parâmetros do password-lock, e registros inteiros gravados
// pelo src/password-lock.js real, com o disco e o scrypt de verdade, numa pasta temporária. Senhas inventadas.
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { gravar } = require('../../registro/tests/gerar-comum.cjs');
const { passwordLock } = require('../../../../src/password-lock');

const SENHAS = ['abcdef', 'ficticia-1', ' espaço nas pontas ', 'Ação à noite', 'ñañaña', '👑👑👑👑👑👑', 'a\u0301e\u0301i\u0301o\u0301', 'com\0zero', '"aspas"\\\n', '', 'x'.repeat(64), 'x'.repeat(65), 'x'.repeat(256), 'é'.repeat(256)];
const SAIS = ['00'.repeat(16), 'ff'.repeat(16), '000102030405060708090a0b0c0d0e0f'];
const params = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const vetores = SENHAS.map((senha, i) => {
  const sal = SAIS[i % SAIS.length];
  return { senha, sal, hash: crypto.scryptSync(senha, Buffer.from(sal, 'hex'), 32, params).toString('hex') };
});

const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'gerar-senha-'));
const registros = ['ficticia-1', 'Ação à noite', '👑👑👑👑👑👑'].map((senha, i) => {
  const arquivo = path.join(pasta, i + '.json');
  let agora = 1796000000000;
  const trava = passwordLock(arquivo, { now: () => agora });
  trava.update('save', { current: '', password: senha, confirmation: senha, minutes: [0, 15, 60][i] });
  // O último foi gravado depois de uma tentativa errada.
  if (i === 2) { trava.lock(); try { trava.unlock('errada'); } catch { /* É o esperado. */ } }
  return { senha, minutos: [0, 15, 60][i], conteudo: fs.readFileSync(arquivo, 'utf8') };
});
fs.rmSync(pasta, { recursive: true, force: true });
gravar(process.env.SAIDA || path.join(__dirname, 'fixtures'), 'senha', { vetores, registros });
