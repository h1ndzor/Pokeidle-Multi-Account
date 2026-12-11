const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { passwordLock } = require('../src/password-lock');
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'lock-'));
  t.after(() => fs.rmSync(dir, { recursive:true, force:true }));
  return path.join(dir, 'lock.json');
}
const values = { password:'segredo1', confirmation:'segredo1', minutes:5 };
test('registro restrito, salt aleatório e abertura bloqueada', t => {
  const file = fixture(t), lock = passwordLock(file);
  assert.equal(lock.state().enabled,false);
  lock.update('save', values);
  const raw = fs.readFileSync(file,'utf8');
  assert.ok(!raw.includes(values.password));
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777,0o600);
  const again = passwordLock(file); assert.ok(again.locked);
  again.unlock(values.password); assert.ok(!again.locked);
  again.update('save',{...values,current:values.password});
  assert.notEqual(JSON.parse(raw).salt, JSON.parse(fs.readFileSync(file)).salt);
});
test('troca e remoção exigem a atual; erros aumentam a espera', t => {
  let now = 0;
  const lock = passwordLock(fixture(t), {now:()=>now});
  lock.update('save',values);
  for (const [i,action] of ['save','remove'].entries()) {
    assert.throws(()=>lock.update(action,values),new RegExp((2 ** i)+' s'));
    assert.throws(()=>lock.update(action,{...values,current:values.password}),/Aguarde/);
    now += 1000 * 2 ** i;
  }
  lock.update('remove',{current:values.password}); assert.ok(!lock.state().enabled);
});
test('inatividade tem limiar fechado e registro corrompido não libera', t => {
  const file = fixture(t), lock = passwordLock(file);
  assert.throws(()=>lock.update('save',{...values, minutes:1}));
  lock.update('save',values); assert.equal(lock.idle(299),false); assert.equal(lock.idle(300),true);
  fs.writeFileSync(file,'{}'); const bad=passwordLock(file); assert.ok(bad.locked);
  assert.throws(()=>bad.update('remove')); assert.throws(()=>bad.unlock('x'));
});
test('reinício e relógio atrasado preservam a espera; contador inválido falha fechado', t => {
  const file = fixture(t); let time = 1000;
  const open = () => passwordLock(file,{now:()=>time});
  open().update('save',values);
  assert.throws(()=>open().unlock('erro'), /1 s/);
  time = 0; assert.throws(()=>open().unlock(values.password), /Aguarde/);
  time = 2000; assert.throws(()=>open().unlock('erro'), /2 s/);
  time = 4000; open().unlock(values.password);
  const record = JSON.parse(fs.readFileSync(file)); assert.equal(record.failures,0);
  for (const bad of [{failures:'0'},{lastFailure:-1},{failures:8}]) {
    fs.writeFileSync(file,JSON.stringify({...record,...bad}));
    assert.throws(()=>open().unlock(values.password), /indisponível/);
  }
});
test('bloqueado só aceita estado e senha da view de desbloqueio', () => {
  const {allowed} = require('../src/command-guard');
  for(const origin of ['lock','ui','rail','status','focus-column','report','toggle','recovery']) {
    for(const [cmd,value] of [['password-now'],['backup-apply'],['report-focus',0],['rail-collapse',true],['password-remove',{current:'x'}]]) assert.equal(allowed(origin,cmd,value,true),false);
    assert.equal(allowed(origin,'state',undefined,true),origin==='lock');
    assert.equal(allowed(origin,'password-unlock','x',true),origin==='lock');
  }
});
test('troca só do tempo preserva a senha, persiste e exige autenticação', t => {
  const file = fixture(t), lock = passwordLock(file); lock.update('save',values);
  lock.update('save',{current:values.password,password:'',confirmation:'',minutes:30});
  const reopened = passwordLock(file); assert.equal(reopened.state().minutes,30);
  reopened.unlock(values.password);
  assert.throws(()=>reopened.update('save',{current:'errada',password:'',confirmation:'',minutes:0}));
  assert.equal(reopened.state().minutes,30);
});
