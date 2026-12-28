// Exercita o listener real do main com WebContents falsos, sem abrir sessões.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');
const shortcuts = require('../src/shortcuts');
const main = fs.readFileSync(require.resolve('../src/main'), 'utf8');
const listener = main.slice(main.indexOf('function installReloadKeys('), main.indexOf('// Twitch: sessão exclusiva'));
function setup() {
  const calls = [], game = new EventEmitter(), ui = new EventEmitter();
  ui.focus = () => calls.push('focus');
  ui.send = (event, id) => calls.push([event, id]);
  const ctx = {
    game, ui, uiView:{webContents:ui}, gate:{locked:false}, lockView:null, win:{isFocused:()=>true},
    config:{shortcuts:{...shortcuts.defaults, palette:'Ctrl+Alt+V'}, focusColumn:{collapsed:false}},
    setupOpen:false, page:'contas', selected:1, headerHidden:false, capturingShortcut:false, shortcuts,
    collapseFocus:v=>calls.push(['collapse',v]),
    refreshAccount:(...args)=>calls.push(args)
  };
  vm.runInNewContext(listener + '\ninstallReloadKeys(game, 1); installReloadKeys(ui);',ctx);
  function press(key, wc=game, options={}) {
    let stopped = false;
    wc.emit('before-input-event', {preventDefault(){stopped=true;}}, {key,type:'keyDown',control:true,alt:true,...options});
    return stopped;
  }
  return {ctx, calls, press, ui};
}
test('jogo: paleta remapeada, foco, repetição, bloqueio e global fora do despacho', () => {
  const {ctx,calls,press} = setup();
  assert.equal(press('k',undefined,{alt:false}),false);
  assert.equal(press('v'),true);
  assert.equal(press('m'),false);
  assert.equal(press('v',undefined,{isAutoRepeat:true}),false);
  ctx.win.isFocused = () => false;
  assert.equal(press('v'),false);
  ctx.win.isFocused = () => true;
  ctx.gate.locked = true;
  assert.equal(press('v'),true);
  assert.deepEqual(calls,['focus',['command-shortcut','palette']]);
});
test('coluna não rouba foco; barra oculta preserva a recarga; Ctrl+Alt+U, P e S não fazem mais nada', () => {
  const {ctx,calls,press} = setup();
  press('j');
  ctx.headerHidden = true;
  press('j');
  ctx.headerHidden = false;
  for (const gone of ['u','p','s']) assert.equal(press(gone),false,gone);
  press('F5',undefined,{alt:false});
  assert.deepEqual(calls,[['collapse',true],[1,true]]);
});
test('em Ajustes a captura não aciona comandos fixos e a UI recebe seus próprios atalhos', () => {
  const {ctx,calls,press,ui} = setup();
  ctx.page = 'ajustes';
  ctx.capturingShortcut = true;
  assert.equal(press('F5',ui,{alt:false}),false);
  ctx.capturingShortcut = false;
  assert.equal(press('F5',ui,{alt:false}),true);
  assert.equal(press('v',ui),false);
  assert.deepEqual(calls,[[1,true]]);
});

test('assistente não dispara ações do jogo', () => {
  const {ctx,calls,press,ui} = setup();
  ctx.setupOpen = true;
  press('v',ui); press('u');
  assert.deepEqual(calls,[]);
});
