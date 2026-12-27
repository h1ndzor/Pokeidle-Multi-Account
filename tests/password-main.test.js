// Executa o handler real, como nos testes de integração do backup. Dependências
// normais de comandos deliberadamente ausentes: um fallthrough falha o teste.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const {pathToFileURL} = require('node:url');
const dir = path.resolve(__dirname,'../src'), main = fs.readFileSync(path.join(dir,'main.js'),'utf8');
test('IPC bloqueado: autentica view, frame, URL e valor antes de qualquer despacho normal',async () => {
  const start = main.indexOf("ipcMain.handle('command'"), end = main.indexOf("    if (process.platform === 'win32') {\n      privateSet.refresh();",start);
  let run, unlocked = 0, resumed = 0;
  const frame = {url:pathToFileURL(path.join(dir,'unlock.html')).href}, sender = {mainFrame:frame};
  const ctx = {ipcMain:{handle:(_,fn)=>{run=fn;}},lockEpoch:1,gate:{locked:true,unlock:value=>{if(value !== 'abcdef') throw Error('Senha incorreta'); unlocked++;}},
    resumeShortcut(){ assert.equal(unlocked, 1); resumed++; },
    updates:null,closing:false,lockView:{webContents:sender},path,pathToFileURL,__dirname:dir,
    allowed:require('../src/command-guard').allowed,accounts:[],layout(){},publish(){},uiView:{webContents:{focus(){}}},applyKick(){}};
  vm.runInNewContext(main.slice(start,end),ctx);
  for (const bad of [{sender:{mainFrame:frame},senderFrame:frame},{sender,senderFrame:{...frame}}]) {
    await assert.rejects(run(bad,'state'),/bloqueado/);
    await assert.rejects(run(bad,'password-unlock','abcdef'),/bloqueado/);
  }
  const good={sender,senderFrame:frame};
  assert.equal(JSON.stringify(await run(good,'state')),'{"locked":true}');
  for (const cmd of ['shortcuts-save','shortcut-capture','backup-apply','report-focus','toggle-header','password-remove','remote-test','kick-install']) await assert.rejects(run(good,cmd),/bloqueado/);
  frame.url += '#outro'; await assert.rejects(run(good,'password-unlock','abcdef'),/bloqueado/);
  frame.url = pathToFileURL(path.join(dir,'unlock.html')).href;
  await assert.rejects(run(good,'password-unlock','errada'),/incorreta/);
  assert.equal(resumed,0);
  assert.equal(unlocked,0); await run(good,'password-unlock','abcdef'); assert.equal(unlocked,1); assert.equal(resumed,1);
});
test('layout bloqueado oculta até uma nova view e cobre a área inteira na mudança de tamanho',() => {
  const view = () => ({setVisible(v){this.visible=v;},setBounds(b){this.bounds=b;}});
  const lockView=view(), children=[view(),view(),lockView]; let size=[800,600];
  const win={isDestroyed:()=>false,getContentSize:()=>size,contentView:{children}};
  const start=main.indexOf('function layout()'),end=main.indexOf('function loadAccount(',start);
  const ctx={gate:{locked:true},win,lockView}; vm.runInNewContext(main.slice(start,end),ctx);
  for (size of [[800,600],[640,480]]) {
    children.push(view()); ctx.layout();
    assert.ok(children.every(v=>v.visible===(v===lockView)));
    assert.deepEqual({...lockView.bounds},{x:0,y:0,width:size[0],height:size[1]});
  }
});
