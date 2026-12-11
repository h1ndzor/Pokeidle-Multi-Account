const test = require('node:test');
const assert = require('node:assert/strict');
const { parse, sampler } = require('../src/windows-memory');
test('contador em bytes, linhas estritas e todos os PIDs presentes', () => {
  assert.deepEqual([...parse('3:1048576\r\n7:0\r\n', [3,7])], [[3,1],[7,0]]);
  for (const text of ['', '3:1','3:1\n3:4','3:-1','8:0','3:1e8','3:9007199254740992']) assert.throws(() => parse(text,[3,7]));
});
test('amostra falha, vence ou troca de processo: nunca reutiliza o valor', async () => {
  let t=0, failures=0, bad=false;
  const m={pid:3, creationTime:1};
  const s=sampler(() => [m], () => failures++, async () => { if(bad) throw Error(); return new Map([[3,1]]); }, () => t);
  await s.refresh(); assert.equal(s.get(m),1); assert.equal(s.get({...m,creationTime:2}),undefined);
  t=30000; assert.equal(s.get(m),undefined);
  await s.refresh(); bad=true; await s.refresh(); assert.equal(s.get(m),undefined); assert.equal(failures,1);
});
