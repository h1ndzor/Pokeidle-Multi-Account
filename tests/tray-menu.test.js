const test = require('node:test');
const assert = require('node:assert/strict');
const { trayMenu } = require('../src/tray-menu');
const scenarios = [
  ['quatro contas', { count: 4, visible: true, accounts: [{on:true, game:{place:'hunt'}},{on:true,game:{slow:true}},{on:true,pageProblem:true},{on:true}] }, ['caçando','ritmo caindo','problema','aguardando dados']],
  ['agenda e fora do modo', {count:2, accounts:[{hibernated:true},{on:false},{on:true},{on:true}]}, ['hibernada (agenda)','desativada']],
  ['ocupada', {count:1, accounts:[{on:true,game:{place:'city'}}]}, ['ocupada']],
  ['bloqueada', {locked:true, count:4, get accounts() { return []; }}, []]
];
for (const [scenario, state, statuses] of scenarios) test(scenario, () => {
  const items = trayMenu({...state, accounts:state.accounts.map(a => ({...a, name:'Segredo', nick:'Privado'}))});
  const labels = items.map(i => i.label ?? '──');
  console.log(scenario + ': ' + labels.join(' | '));
  assert.deepEqual(labels, state.locked ? ['Desbloquear','Sair'] : [
    ...statuses.map((s,i) => 'Conta '+(i+1)+': '+s), '──', state.visible ? 'Ocultar janela':'Mostrar janela',
    'ULTRA','Abrir Passe','Copiar relatório de problema','Sair']);
  assert.ok(items.slice(0,statuses.length).every(i => i.enabled === false));
});
