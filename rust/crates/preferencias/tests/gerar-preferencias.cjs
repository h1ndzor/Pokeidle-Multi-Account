// Sorteio de preferências sintéticas (nenhum dado real), usado pelos geradores de backup e sessão.
const UUID = '3f2b8a1c-4d5e-4f6a-9b7c-1d2e3f4a5b6c';
const FALSOS = ['a1b2c3d4e5f60718293a4b5c6d7e8f90', 'enc:QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo=', 'token=abc123', 'senha: 123456', 'pessoa@exemplo.test',
  'C:\\Users\\Ficticio\\x', 'Bearer abcdefgh123', 'https://exemplo.test/caminho?x=1'];

module.exports = function criar(r) {
  const b = () => r.chance(0.5);
  const b4 = () => [b(), b(), b(), b()];
  const de = lista => () => r.um(lista);
  const quatro = f => () => [f(), f(), f(), f()];
  const nome = () => r.um(['Principal', 'Farm', 'Conta 3', 'Ação 👑', '  Borda  ', '', 'x'.repeat(24), 'x'.repeat(25), null, ...(r.chance(0.3) ? FALSOS : [])]);
  const url = () => r.um(['https://pokeidle.io', 'https://pokeidle.io/', 'https://beta.pokeidle.io/jogo', 'HTTPS://POKEIDLE.IO/A/B', 'https://pokeidle.io:443/x',
    'https://pokeidle.io/a/b/c', 'https://pokeidle.io/abcdefghijklmnop', 'https://pokeidle.io/abcdefghijklmnopq', 'https://pokeidle.io/?t=1', 'https://pokeidle.io/#x',
    'http://pokeidle.io', 'https://pokeidle.io.evil.test', 'https://evilpokeidle.io', 'https://u:p@pokeidle.io', 'https://pokeidle.io:8443', 'https://pokeidle.io./',
    'https://exemplo.test', 'pokeidle.io', '', 'https://pokeidle.io/key=abc', 'https://pokeidle.io/' + '👑'.repeat(8), 'https://pokeidle.io/' + '👑'.repeat(9), 7]);
  const faixa = () => ({ days: r.um([[1], [0, 6], [1, 1], [7], [], [0, 1, 2, 3, 4, 5, 6], [1.5]]), start: r.um(['08:00', '22:30', '24:00', '8:00']), end: r.um(['12:00', '06:00', '08:00']) });
  const agenda = () => r.chance(0.6) ? { enabled: false, ranges: [] } : { enabled: b(), ranges: Array.from({ length: r.um([0, 1, 2, 9]) }, faixa) };
  const atalhos = () => {
    const base = { palette: 'Ctrl+K', grid: 'Ctrl+Alt+G', columns: 'Ctrl+Alt+C', focus: 'Ctrl+Alt+F', collapse: 'Ctrl+Alt+J', painel: 'Ctrl+Alt+H',
      contas: 'Ctrl+Alt+N', atividade: 'Ctrl+Alt+A', ajustes: 'Ctrl+Alt+T', ultra: 'Ctrl+Alt+U', global: 'Ctrl+Alt+M', enabled: b() };
    if (r.chance(0.5)) base[r.um(Object.keys(base).slice(0, 11))] = r.um(['Ctrl+Alt+V', 'Ctrl+Shift+Y', 'Ctrl+Shift+N', 'Ctrl+K', 'Ctrl+Alt+G', 'ctrl+alt+v', 'Ctrl+G', 'Alt+G', 'Ctrl+Alt+Shift+A', '', 'Ctrl+Alt+Z']);
    return base;
  };
  const tarefa = () => r.chance(0.1) ? null : {
    id: r.um([UUID, 'a', 'b', 'com espaço', 'x'.repeat(40), 'x'.repeat(41), 5]), text: r.um(['Pegar o Passe', '<b>oi</b>', '<', 'a<b', '<>', '  ', 'x'.repeat(80), 'x'.repeat(81), 'linha\nnova', ...FALSOS]),
    period: r.um(['diaria', 'semanal', 'mensal']), doneAt: r.um([0, 1796000000000, -1, 1.5, '0']) };
  const campos = {
    appearance: () => ({ palette: r.um(['gelo', 'brasa', 'roxo', 1]), density: 'compact', ...(b() ? { text: 'large' } : {}), ...(r.chance(0.1) ? { extra: 'x' } : {}) }),
    rail: () => r.um([{ collapsed: b() }, {}, { collapsed: 1 }, { outro: true }, []]), focusColumn: () => ({ collapsed: b() }),
    performanceProfile: de([null, 'Noite', 'Máximo', 'Outro', 3, ['Noite']]), viewMode: de(['grid', 'colunas', 'foco', 1]), accountCount: de([3, 4, 5, '4']),
    alerts: de([true, false, 'sim']), notify: () => r.um([{ quedas: b(), shiny: b(), objetivos: b() }, { quedas: 1 }, { outra: true }, {}]),
    names: quatro(nome), colors: () => r.um([['#6ee7b7', '#60a5fa', '#fbbf24', '#c084fc'], ['#ABCDEF', '#000000', '#000000', '#00000g'], ['#fff'], 'azul']),
    zoom: quatro(de([1, 1.25, 0.5, 2, 2.5, 0.4, '1', null, 1.1000000000000001])), zoomFull: quatro(de([1, 1.5, 3])), muted: b4, lightPinned: b4, enabled: b4,
    passeAuto: b4, passeRemind: () => r.um([b4(), [true], [1, 0, 0, 0]]), autoHunt: () => r.um([b4(), [true], 'x', [1, 2, 3, 4]]),
    browsers: quatro(de(['default', 'internal', 'edge', 'chrome', 'firefox', 'safari'])),
    lightMode: b, economy: b, memory: () => r.um([{ enabled: b(), limitMb: 800, hours: 4 }, { limitMb: 700 }, { hours: 0.5 }, { hours: 3 }, {}, { limitMb: '800' }]),
    trayMode: b, startWithWindows: b, objectives: () => r.um([{ tasks: Array.from({ length: r.um([0, 1, 2, 3]) }, tarefa) }, { tasks: Array.from({ length: 41 }, (_, i) => ({ id: 't' + i, text: 'x', period: 'diaria', doneAt: 0 })) }, { tasks: 'x' }, { tasks: [], mais: 1 }, {}]),
    order: de([[0, 1, 2, 3], [2, 0, 1, 3], [0, 0, 1, 2], [0, 1, 2], [0, 1, 2, '3']]),
    torreAuto: () => r.um([{ enabled: b4(), alvo: [10, 20, 100, 60], done: ['', '2026-12-24', '', ''], hour: [18, 0, 23, 12], remind: b4(), remindHour: [16, 16, 16, 16] },
      { alvo: [5, 10, 10, 10] }, { done: ['ontem', '', '', ''] }, { hour: ['18:00', '18:00', '18:00', '18:00'] }, { remindHour: [24, 0, 0, 0] }, { enabled: [true] }, { outro: 1 }, {}]),
    torreSwap: () => r.um([{ enabled: b4() }, {}, { enabled: 1 }, { alvo: 1 }]), url,
    schedules: () => r.um([[agenda(), agenda(), agenda(), agenda()], [agenda()], {}]),
    kick: () => r.um([{ priorityEnabled: b(), priority: ['canal_a', 'canal-b'] }, { enabled: true, token: FALSOS[0], priority: ['ok', 'ok', 'A', 'x', 5, 'bom'] },
      { token: FALSOS[0] }, { priority: 'x', priorityEnabled: 1 }, { priority: Array.from({ length: 12 }, (_, i) => 'c' + i + 'x') }, {}, 'x', null]),
    periodSummary: de([{ daily: true, weekly: false, hour: 22 }, { daily: true, weekly: false, hour: 24 }, { daily: 1, weekly: false, hour: 1 }, { daily: true }, null]),
    alertRules: de([[], [{ enabled: true, type: 'xpH', account: -1, limit: 1, minutes: 5 }], [{ enabled: true, type: 'drop', account: 4, limit: 1, minutes: 5 }],
      [{ enabled: true, type: 'missing', account: 0, limit: 1000000001, minutes: 7 }], {}, 'x']),
    updateChannel: de(['stable', 'beta', 'alpha', 1]), shortcuts: atalhos, autoRecover: b, keepAwake: b,
    accountAlerts: () => r.um([{ windows: b4(), remote: b4() }, { windows: [1] }, { outro: b4() }, {}]),
    quietHours: de([{ enabled: true, start: '22:00', end: '06:00' }, { enabled: false, start: '22:00', end: '22:00' }, { enabled: true, start: '25:00', end: '06:00' }, { enabled: true }, { enabled: 1, start: '01:00', end: '02:00' }, { enabled: true, start: 1, end: '02:00' }]),
    privateAlerts: de([true, false, 0]), miniReport: b
  };
  const FORA = { remote: () => ({ secret: FALSOS[1], chat: 'ficticio' }), twitch: () => ({ enabled: true }), window: () => null, votedAt: () => [1, 0, 0, 0],
    sniper: () => ({ autoUpdate: true }), futureOption: () => 1, mobileAccess: () => ({ origin: 'https://ficticio.exemplo.test' }), 7: () => 'número' };
  const solto = (fundo = 0) => r.um([null, true, false, 0, 1, -1.5, 1e21, '', 'x', r.um(FALSOS), 'enc:x', 'é 👑',
    ...(fundo < 9 ? [() => [solto(fundo + 1)], () => [solto(fundo + 1), solto(fundo + 1)], () => ({ [r.um(['a', 'b', '1', '0', 'constructor', 'prototype', 'enabled', 'collapsed', 'priority'])]: solto(fundo + 1) })] : [])]);
  const resolver = v => typeof v === 'function' ? resolver(v()) : Array.isArray(v) ? v.map(resolver) : v;
  const sujar = valor => {
    // Troca, apaga ou acrescenta um ponto qualquer da estrutura.
    if (!valor || typeof valor !== 'object' || r.chance(0.35)) return resolver(solto());
    const copia = Array.isArray(valor) ? [...valor] : { ...valor };
    const chaves = Object.keys(copia);
    const sorte = r.proximo();
    if (!chaves.length || sorte < 0.25) { if (Array.isArray(copia)) copia.push(resolver(solto())); else copia[r.um(['a', '1', 'constructor', 'prototype'])] = resolver(solto()); }
    else if (sorte < 0.4) { if (Array.isArray(copia)) copia.splice(r.inteiro(0, copia.length - 1), 1); else delete copia[r.um(chaves)]; }
    else { const k = r.um(chaves); copia[k] = sujar(copia[k]); }
    return copia;
  };
  const prefs = (quantas, sujeira = 0.25) => {
    const out = {};
    const nomes = Object.keys(campos);
    for (let i = 0; i < quantas; i++) {
      const k = r.um(nomes);
      out[k] = campos[k]();
      if (r.chance(sujeira)) out[k] = sujar(out[k]);
    }
    if (r.chance(sujeira)) { const k = r.um(Object.keys(FORA)); out[k] = FORA[k](); }
    let texto = JSON.stringify(out);
    // __proto__ próprio só nasce do JSON.parse.
    if (r.chance(sujeira / 4)) texto = texto.replace('{', '{"__proto__":{"poluido":1}' + (texto === '{}' ? '' : ','));
    return JSON.parse(texto);
  };
  const completas = () => JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(campos).map(([k, f]) => [k, f()]))));
  // Só valores aceitos pelo original, para exercitar os caminhos de sucesso.
  const atalhosBons = () => ({ palette: 'Ctrl+K', grid: r.um(['Ctrl+Alt+G', 'Ctrl+Alt+V']), columns: 'Ctrl+Alt+C', focus: 'Ctrl+Alt+F', collapse: 'Ctrl+Alt+J', painel: 'Ctrl+Alt+H',
    contas: 'Ctrl+Alt+N', atividade: 'Ctrl+Alt+A', ajustes: 'Ctrl+Alt+T', ultra: 'Ctrl+Alt+U', global: 'Ctrl+Alt+M', enabled: b() });
  const BONS = {
    appearance: () => ({ palette: r.um(['gelo', 'brasa', 'nevoa']), motion: 'off' }), rail: () => ({ collapsed: b() }), focusColumn: () => ({}),
    performanceProfile: de([null, 'Noite', 'Economia']), viewMode: de(['grid', 'colunas']), accountCount: de([3, 4]), alerts: b, notify: () => ({ quedas: b(), kick: b() }),
    names: () => r.um([['Um', 'Dois', 'Três', 'Quatro 👑'], ['A', null, 'C', null], ['Principal', 'Farm', 'x', 'y']]),
    colors: () => ['#6ee7b7', '#60a5fa', '#FBBF24', '#c084fc'], zoom: quatro(de([0.5, 1, 1.25, 2])), zoomFull: quatro(de([1, 1.5])), muted: b4,
    browsers: quatro(de(['default', 'internal', 'edge', 'chrome', 'firefox'])), lightMode: b, lightPinned: b4, economy: b,
    memory: () => ({ enabled: b(), limitMb: r.um([400, 1000]), hours: r.um([0, 0.5, 24]) }), trayMode: b, startWithWindows: b,
    objectives: () => ({ tasks: r.um([[], [null], [{ id: UUID, text: 'Pegar o Passe', period: 'diaria', doneAt: 0 }, { id: 'b', text: '<i>Semana</i>', period: 'semanal', doneAt: 1796000000000 }]]) }),
    order: de([[0, 1, 2, 3], [3, 2, 1, 0]]), autoHunt: b4, torreAuto: () => ({ enabled: b4(), alvo: [10, 50, 100, 30], hour: [18, 0, 23, 5] }), torreSwap: () => ({ enabled: b4() }),
    passeAuto: b4, passeRemind: b4, url: de(['https://pokeidle.io', 'https://beta.pokeidle.io/jogo']),
    schedules: () => quatro(() => r.um([{ enabled: false, ranges: [] }, { enabled: true, ranges: [{ days: [0, 6], start: '22:00', end: '06:00' }] }]))(),
    kick: () => r.um([{ priorityEnabled: b() }, { priority: ['canal_a', 'canal-b'] }, { priorityEnabled: b(), priority: [] }]),
    periodSummary: () => ({ daily: b(), weekly: b(), hour: r.inteiro(0, 23) }), alertRules: () => [{ enabled: b(), type: 'goldH', account: 2, limit: 500, minutes: 30 }],
    updateChannel: de(['stable', 'beta']), shortcuts: atalhosBons, autoRecover: b, enabled: b4, keepAwake: b, accountAlerts: () => ({ windows: b4() }),
    quietHours: () => ({ enabled: b(), start: '23:00', end: '07:00' }), privateAlerts: b, miniReport: b
  };
  const validas = quantas => {
    const out = {};
    for (let i = 0; i < quantas; i++) { const k = r.um(Object.keys(BONS)); out[k] = BONS[k](); }
    return JSON.parse(JSON.stringify(out));
  };
  return { validas, prefs, completas, solto: () => resolver(solto()), FALSOS };
};
