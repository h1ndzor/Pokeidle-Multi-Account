const test=require('node:test'), a=require('node:assert/strict'), s=require('../src/shortcuts'), {allowed}=require('../src/command-guard');
test('padrões válidos e global desligado',()=>{a.ok(s.valid(s.defaults));a.equal(s.defaults.enabled,false);a.equal(s.accelerator('alt+ctrl+g'),'Control+Alt+G');});
test('reservas e valores hostis',()=>{for(const x of [null, [],{...s.defaults,evil:1},{...s.defaults,global:'Alt+F4'},{...s.defaults,grid:'Ctrl+Alt+J'},{...s.defaults,global:'Ctrl+Alt+V',grid:'Ctrl+Alt+V'}])a.equal(s.valid(x),false);});
test('atalhos exigem UI desbloqueada',()=>{for(const [o,l,want] of [['ui',false,true],['ui',true,false],['rail',false,false]])a.equal(allowed(o,'shortcuts-save',s.defaults,l),want);});

test('captura só aceita booleano da UI desbloqueada', () => {
  for (const active of [true, false]) {
    a.equal(allowed('ui', 'shortcut-capture', active), true);
    a.equal(allowed('ui', 'shortcut-capture', active, true), false);
    a.equal(allowed('rail', 'shortcut-capture', active), false);
  }
  a.equal(allowed('ui', 'shortcut-capture', 1), false);
});
test('despacho local não inclui global, teclas fixas, tecla antiga ou Meta', () => {
  const bindings = { ...s.defaults, grid:'Ctrl+Alt+Y', enabled:true };
  a.equal(s.localAction(bindings, s.chord('y', true, true, false, false)), 'grid');
  for (const combo of [bindings.global, s.defaults.grid, s.chord('y',true,true,false,true), null])
    a.equal(s.localAction(bindings, combo), undefined);
  for (const key of ['1','2','3','4','5','P','S','R','F5'])
    a.equal(s.chord(key, true, true, false, false), null);
});
