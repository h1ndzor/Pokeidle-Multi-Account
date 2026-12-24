// Gera tests/fixtures/history_command.json rodando o JS original com um ambiente sintético.
process.env.TZ = 'UTC';
const run = require('../../../../src/history-command');
const { allowed } = require('../../../../src/command-guard');
const { sorteio, gravar } = require('./gerar-comum.cjs');

const r = sorteio(5);
const linha = (xp = 120, gold = 60) => [xp, gold, 12, 1, 3600000];
const historicos = [
  { version: 2, days: {}, daily: null, weekly: null },
  { version: 2, days: { [hoje(-1)]: [linha(), linha(5, 0), linha(null, null), linha()] }, daily: null, weekly: null },
  null
];
// O original usa o relógio real; o relógio é fixado para a fixture não envelhecer.
function hoje(delta = 0) { return new Date(Date.UTC(2026, 11, 12 + delta)).toISOString().slice(0, 10); }
const Real = Date;
global.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(2026, 11, 12, 15); } };

async function caso() {
  const comando = r.um(['history-read', ...Array(9).fill('history-export'), 'history-apagar', 'rare-reset', 'state']);
  const valor = r.um([...Array(14).fill(undefined), null, false, 'teste.csv']);
  const estado = () => ({
    bloqueado: r.chance(0.08), privado: r.chance(0.3), contas: r.um([1, 2, 4]), historico: r.um([0, 1, 1, 1, 2]), falha: r.chance(0.1)
  });
  const antes = estado();
  // O que muda enquanto o diálogo está aberto.
  const durante = r.chance(0.5) ? estado() : { ...antes };
  const escolha = r.um([{ filePath: 'a.csv' }, { filePath: 'a.csv' }, { filePath: 'b.csv' }, { filePath: 'b.csv' }, { filePath: 'A.CSV' }, { filePath: 'ç.Csv' }, { canceled: true }, { canceled: true, filePath: 'a.csv' },
    { filePath: '' }, {}, { filePath: 'a.json' }, { filePath: 'csv' }, { filePath: '.csv' }, { filePath: 'a.csv\n' }, { filePath: 'ç' }]);
  let atual = antes;
  const chamadas = [], escritos = [];
  let dialogo = null, saida = null, erro = null;
  const io = {
    ensureActive() { chamadas.push('ativo'); if (atual.bloqueado) throw Error('Bloqueado'); },
    options() { chamadas.push('opcoes'); return { privacy: atual.privado, accountCount: atual.contas }; },
    snapshot() { chamadas.push('snapshot'); if (atual.historico === 2) throw Error('Arquivo de resumo inválido.'); return historicos[atual.historico]; },
    async choose(o) { chamadas.push('dialogo'); dialogo = o; atual = durante; return escolha; },
    write(arquivo, csv) { chamadas.push('gravar'); if (atual.falha) throw Error('disco'); escritos.push([arquivo, csv]); }
  };
  try { saida = await run(comando, valor, io); } catch (e) { erro = e.message; }
  return { comando, valor: valor === undefined ? [] : [valor], permitido: allowed('ui', comando, valor), antes, durante, escolha,
    chamadas, dialogo, escritos, saida, erro };
}

(async () => {
  const casos = [];
  for (let i = 0; i < 200; i++) casos.push(await caso());
  gravar('history_command', { hoje: hoje(), historicos, casos });
})();
