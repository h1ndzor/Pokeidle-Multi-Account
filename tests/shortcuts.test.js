const test=require('node:test'), a=require('node:assert/strict'), s=require('../src/shortcuts'), {allowed}=require('../src/command-guard');
test('padrões válidos e global desligado',()=>{a.ok(s.valid(s.defaults));a.equal(s.defaults.enabled,false);a.equal(s.accelerator('alt+ctrl+g'),'Control+Alt+G');});
test('reservas e valores hostis',()=>{for(const x of [null, [],{...s.defaults,evil:1},{...s.defaults,global:'Alt+F4'},{...s.defaults,grid:'Ctrl+Alt+J'},{...s.defaults,global:'Ctrl+Alt+V',grid:'Ctrl+Alt+V'}])a.equal(s.valid(x),false);});
test('atalhos exigem UI desbloqueada',()=>{for(const [o,l,want] of [['ui',false,true],['ui',true,false],['rail',false,false]])a.equal(allowed(o,'shortcuts-save',s.defaults,l),want);});
