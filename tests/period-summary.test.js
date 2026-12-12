const test=require('node:test'),a=require('node:assert/strict'),p=require('../src/period-summary');
test('domingo envia semana fechada e troca depois da hora',()=>{
 a.deepEqual(p.period(new Date(2026,11,13,22),true,22).filter((_,i)=>i===0||i===6),['2026-12-06','2026-12-12']);
 a.deepEqual(p.period(new Date(2026,11,13,21),false,22),['2026-12-11']);
});
test('não expõe conta no modo privado nem estima por taxa',()=>{
 const s=p.format({},['2026-11-01'],true,4);a.match(s,/XP: indisponível/);a.doesNotMatch(s,/Conta/);
 a.equal(p.validPref({...p.defaults,secret:'x'}),false);a.equal(p.validPref({...p.defaults,hour:24}),false);
});
