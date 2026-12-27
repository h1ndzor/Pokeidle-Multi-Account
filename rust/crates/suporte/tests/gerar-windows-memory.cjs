// Gera fixtures/windows_memory.json rodando src/windows-memory.js. Nenhum processo é executado: child_process é trocado.
'use strict';
const path = require('node:path');
const child = require('node:child_process');
const { promisify } = require('node:util');
const { sorteio, gravar } = require('./gerar-comum.cjs');
const chamadas = [];
const falso = () => { throw Error('não usar'); };
falso[promisify.custom] = async (executavel, argumentos, opcoes) => { chamadas.push({ executavel, argumentos, opcoes }); return { stdout: argumentos.at(-1).match(/IDProcess=\d+/g).map(s => s.slice(10) + ':1048576').join('\r\n') }; };
child.execFile = falso;
const memoria = require('../../../../src/windows-memory');
const r = sorteio(66);
const tenta = f => { try { return f(); } catch (e) { return { erro: e.message }; } };

(async () => {
  const comandos = [];
  for (const [raiz, pids] of [['C:\\Windows', [12]], ['C:\\Windows\\', [1, 22, 333]], ['D:/Win', [9007199254740991]], ['C:\\Windows', []], ['C:\\Windows', [0]], ['C:\\Windows', [5, -1]], ['C:\\Windows', [9007199254740992]]]) {
    process.env.SystemRoot = raiz; chamadas.length = 0;
    let erro = null;
    await new Promise(fim => { const m = memoria.sampler(() => pids.map(pid => ({ pid, creationTime: 1 })), () => { erro = true; }); m.refresh().then(fim); });
    comandos.push({ raiz, pids: pids.map(String), erro, chamada: chamadas[0] ?? null });
  }
  const parses = [];
  const linhas = ['3:1048576', '7:0', '3:4', '3:-1', '8:0', '3:1e8', '3:9007199254740992', '3:9007199254740991', '7:123456789', '03:5', '7:0005', ' 7:1', '7:1 ', '', '3', '3:', ':3', '3:4:5', '٣:1', '7:999999999999999999999999'];
  const pedidos = [[3, 7], [3], [7], [], [3, 3]];
  for (const t of ['', '3:1048576\r\n7:0\r\n', '\ufeff3:1', '3:1\r7:1', '3:1\r\r\n7:1', '3:1\n\n7:1']) for (const pids of pedidos) parses.push({ t, pids });
  for (let i = 0; i < 400; i++) parses.push({ t: Array.from({ length: r.inteiro(1, 3) }, () => r.um(linhas)).join(r.um(['\n', '\r\n'])) + r.um(['', '\r\n', '  ']), pids: r.um(pedidos) });
  for (const c of parses) c.sai = tenta(() => [...memoria.parse(c.t, c.pids)].sort((a, b) => a[0] - b[0]));

  const amostras = [];
  for (let n = 0; n < 40; n++) {
    let agora = 1000, falhas = 0, metricas = [], soltar;
    const s = memoria.sampler(() => metricas, () => falhas++, pids => new Promise((ok, nao) => { soltar = { pids, ok, nao }; }), () => agora);
    const passos = [];
    for (let i = 0; i < 25; i++) {
      agora += r.um([0, 1000, 20000, 25000, 25001, -30000]);
      const op = r.um(['iniciar', 'concluir', 'get', 'get']), p = { op, agora };
      if (op === 'iniciar') {
        metricas = Array.from({ length: r.inteiro(1, 3) }, () => ({ pid: r.inteiro(1, 3), creationTime: r.inteiro(1, 2) }));
        const antes = soltar; void s.refresh(); await new Promise(setImmediate);
        p.metricas = metricas; p.pids = soltar !== antes ? soltar.pids : null;
      } else if (op === 'concluir') {
        if (!soltar || soltar.usado) continue;
        p.ok = r.chance(0.7); p.valores = soltar.pids.map(pid => [pid, r.inteiro(0, 99)]); soltar.usado = true;
        const f = falhas; if (p.ok) soltar.ok(new Map(p.valores)); else soltar.nao(Error('x')); await new Promise(setImmediate); p.falhou = falhas > f;
      } else { p.m = { pid: r.inteiro(1, 3), creationTime: r.inteiro(1, 2) }; p.sai = s.get(p.m) ?? null; }
      passos.push(p);
    }
    amostras.push(passos);
  }
  gravar(path.join(__dirname, 'fixtures'), 'windows_memory', { comandos, parses, amostras });
})();
