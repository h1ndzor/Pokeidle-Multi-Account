'use strict';
// Gera tests/fixtures/hunt_evento.json rodando o JS original. Entradas sintéticas.
const fs = require('node:fs');
const path = require('node:path');
const { parseEvento, MAX_BONUS, MAX_RESTA } = require('../../../../src/hunt-evento');

const casos = [];
function add(entrada) {
  const e = entrada === undefined ? null : entrada;
  casos.push({ entrada: e, esperado: parseEvento(entrada) });
}

// --- exemplos base e variações de texto ---
for (const texto of [
  'EVENTO! +500% XP · +50% farm',
  'EVENTO! farm +25% · XP +300% · shiny +15%',
  'xp: +250% evento',
  'EVENTO! +500% XP',
  'EVENTO!',
  'evento!',
  'Evento   !',
  'evento\n!',
  'evento\t! +10% xp',
  'meu evento !',
  'EVENTOS! +500% XP',
  'evento? +500% XP',
  '',
  '   ',
  'sem evento',
  'chat do jogador',
  'ranking da /hunt',
  '+500% XP',
  '+500% xp',
  'farm +10%',
  'shiny +15%',
  'shiny +0%',
  '-5% xp',
  '+0% XP',
  'EVENTO! +500% XP — área com acento',
  'EVENTO! +500% XP · coração ❤',
  'EVENTO\u00a0!\u00a0+500\u00a0%\u00a0XP',
  'EVENTO!\n+500% XP',
  'EVENTO\t+500% XP',
  'EVENTO! +12,5% shoot',
  'EVENTO! +99999% XP',
  'EVENTO! -50% XP · +0% farm',
  'EVENTO! +10001% XP',
  'EVENTO! +5,5% xp',
  'EVENTO! +5.5% xp',
  'EVENTO! +5% xp +5% XP',
  'EVENTO! +5% xp +7% xp',
  'EVENTO! +5% xp +5.0% xp',
  'EVENTO! +500% xpz',
  'EVENTO! xp +500% farm +20%',
  'EVENTO! +500% farm +20% xp',
  'EVENTO! +500% XP +500% FARM',
  'EVENTO! xp + 250 %',
  'EVENTO! xp: +250%',
  'EVENTO! xp = +250%',
  'EVENTO! xp : 250%',
  'EVENTO! xp250%',
  'EVENTO! xperts +500%',
  'EVENTO! farm+5%xp+7%',
  'EVENTO! shiny +15 %',
  'EVENTO! XP=250%',
  'EVENTO! xp +250 %',
  'EVENTO! xp:+250%',
  'EVENTO! SHINY +5% FARM +6% XP +7%',
  'EVENTO! +' + '9'.repeat(310) + '% XP',
  '\u0000EVENTO!\u0007 +500% XP',
  'texto com acento: ação, ç, ã, é',
  'EVENTO! + 500% XP'
]) add({ texto, tempo: '24:01:13' });

// --- tempo: formatos, limites e lixo ---
const tempos = [
  '00:00:00', '24:01:13', '01:02:03', '59:59', '168:00:00', '9999:00:00', '0000:00:00',
  '0001:02:03', '1:2:3', '123:4:5', '00001:00', '99999:59', '0:0', '00000:00',
  ' 1:00 ', '\u00001:00\u0000', '1:00\n', ' 24:01:13 ', '1:00:00 ',
  '24:60:00', '24:00:60', '10:99', '-1:00', '+1:00', '1:2:3:4', 'abc', '', '  ', null, 123, {}, [],
  '1'.repeat(100), '00000:00:00', '12345:00:00', '1 :00', '1: 00', '1\t:00', '1:00:0.5',
  ' '.repeat(27) + '01:00', ' '.repeat(28) + '01:00',
  ' '.repeat(22) + '24:01:13', ' '.repeat(24) + '24:01:13',
  '1:2', '59:59:59', '60:00:00', '100:00:00', '999:59:59', '1000:00:00'
];
for (const tempo of tempos) add({ texto: 'EVENTO! +500% XP', tempo });

// --- texto exatamente no limite de 500 unidades UTF-16 e um acima ---
const base = 'EVENTO! +500% XP ';
const exato = base + 'a'.repeat(500 - base.length);
const exatoEmoji = base + '😀'.repeat(Math.floor((500 - base.length) / 2)) + 'a'.repeat((500 - base.length) % 2);
add({ texto: exato, tempo: '01:00' });
add({ texto: exato + 'a', tempo: '01:00' });
add({ texto: exatoEmoji, tempo: '01:00' });
add({ texto: exatoEmoji + 'a', tempo: '01:00' });

// --- entradas inválidas e hostis ---
for (const entrada of [
  null, undefined, 0, 1, 'texto', ['EVENTO! +500% XP'], ['EVENTO!'], true,
  { texto: 123 }, { texto: {} }, { texto: null, tempo: '01:00' }, { texto: 'só texto', tempo: 3600 },
  { texto: '\u0000\u0001\u0007', tempo: '01:00' }, {}, { tempo: '01:00' },
  { texto: 'EVENTO!', tempo: null }, { texto: 'EVENTO!', tempo: 45 }, { texto: 'EVENTO!', tempo: [] },
  { texto: 'EVENTO! +500% XP', tempo: { x: 1 } },
  { texto: 'EVENTO! +500% XP ' + 'x'.repeat(10000), tempo: '01:00' }
]) add(entrada);

const dados = { casos, maximos: { bonus: MAX_BONUS, resta: MAX_RESTA } };
fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'fixtures', 'hunt_evento.json'), JSON.stringify(dados) + '\n');
console.log(`${casos.length} casos`);
