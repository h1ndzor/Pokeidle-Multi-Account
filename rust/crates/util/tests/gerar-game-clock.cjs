// Gera tests/fixtures/game-clock.json rodando o JS original. Entradas sinteticas.
const fs = require('node:fs');
const path = require('node:path');
const clock = require('../../../../src/game-clock.js');
const BRT = 3 * 3600000;
const meiaNoite = Date.UTC(2026, 11, 24, 3, 0, 0); // 24/12/2026 00:00 em Brasilia
const tente = fn => { try { return { ok: fn() }; } catch (e) { return { erro: e.constructor.name }; } };
const ms = [0, 1, -1, 60000, BRT, BRT - 1, BRT + 1, 18 * 3600000, 18 * 3600000 - 1, 18 * 3600000 + 1,
  meiaNoite, meiaNoite - 1, meiaNoite + 1, meiaNoite + 18 * 3600000 - 1, meiaNoite + 18 * 3600000,
  meiaNoite + 18 * 3600000 + 1, meiaNoite + 24 * 3600000 - 1, meiaNoite - 18 * 3600000,
  Date.UTC(1969, 11, 31, 21, 59, 59), Date.UTC(2000, 0, 1, 12, 30, 45), Date.UTC(2026, 0, 1, 0, 30),
  Date.UTC(2100, 1, 28, 21, 0, 0), 8.64e15 - 1, -8.64e15 + 1, -8.64e15 + 4 * 3600000, 1234567890123, 1777777777777,
  // Contraprovas da revisao: bordas do toISOString (±8.64e15 ms) e anos 0-99 no Date.UTC.
  8640000000000000, 8640000000000001, -8640000000000001, 8640000010800000, 8640000010800001,
  -8640000010800000, -8640000010800001, -62135586000000, -62135586000001];
const cases = ms.map(m => ({ ms: m, day: tente(() => clock.dayKey(m)), hour: clock.hourOf(m), torre: tente(() => clock.torreDayKey(m)), reset: clock.nextTorreReset(m) }));
cases.push({ TORRE_RESET_HOUR: clock.TORRE_RESET_HOUR });
fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'fixtures', 'game-clock.json'), JSON.stringify(cases) + '\n');
console.log(cases.length + ' casos');
