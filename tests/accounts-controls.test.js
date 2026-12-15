// Inventário de migração: os comandos continuam ligados aos controles locais.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const renderer = fs.readFileSync(require.resolve('../src/renderer'), 'utf8');
const html = fs.readFileSync(require.resolve('../src/index.html'), 'utf8');
test('controles antigos permanecem na cápsula, menu individual ou ações da barra', () => {
  for (const [local, comandos] of Object.entries({
    capsula:['focus'], menu:['identity','order','zoom','mute','refresh','sniper-cockpit','light-pin','browsers'],
    barra:['view-mode','ultra','passe','update']
  })) for (const c of comandos) assert.ok(renderer.includes("command('" + c + "'"), local + ': ' + c);
  for (const id of ['lives','dailies','update-ready','view-modes']) assert.ok(html.includes('id="'+id+'"'));
  assert.match(renderer,/tools.append\(\.\.\.card.querySelectorAll\('\.minus,\.zoom,\.plus,\.refresh,\.sniper,\.mute'\)/);
});
test('CSS e geometria nativa usam a mesma largura local e as duas alturas', () => {
  const css = fs.readFileSync(require.resolve('../src/styles.css'), 'utf8');
  const {COMPACT_WIDTH,frame} = require('../src/ui-layout');
  const height = w => frame({width:w+56,height:703,collapsed:true}).bar.height;
  assert.ok(css.includes('--toolbar-height: '+height(COMPACT_WIDTH+1)+'px'));
  assert.ok(css.includes('@media (max-width: '+COMPACT_WIDTH+'px) {\n  :root { --toolbar-height: '+height(COMPACT_WIDTH)+'px;'));
});
test('XP/h e Gold/h usam fonte mono de pelo menos 12 px e a cor de alto contraste', () => {
  const css = fs.readFileSync(require.resolve('../src/styles.css'), 'utf8');
  const rule = css.match(/\.controls :is\(\.xph,\.goldh\)\s*\{([^}]+)\}/)?.[1];
  assert.ok(rule, 'regra comum às duas taxas');
  const size = rule.match(/font:\s*([\d.]+)px\/1\s+var\(--font-mono\)/)?.[1];
  assert.ok(Number(size) >= 12, 'tamanho das taxas');
  assert.match(rule, /color:\s*var\(--text\)/);
});
test('contraste AA dos textos, seleção e recuperação nas três paletas', () => {
  const css = fs.readFileSync(require.resolve('../src/tokens.css'), 'utf8');
  const colors = block => Object.fromEntries([...block.matchAll(/--([\w-]+): #(\w{6});/g)].map(m => [m[1],m[2]]));
  const luma = hex => hex.match(/../g).map(c => parseInt(c,16)/255).map(v => v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);
  const base=colors(css.split('}')[0]);
  for(const theme of ['gelo','brasa','nevoa']){
    const palette={...base,...colors(css.split('data-palette="'+theme+'"]').at(1)?.split('}')[0]||'')};
    for(const [fg,bg] of [['text','ink-850'],['text','danger-ink'],['text','ink-600'],['text','signal-ink'],['text-dim','ink-850'],['signal','signal-ink'],['danger-text','danger-ink'],['ink-950','signal']]){
      const [lo,hi]=[luma(palette[fg]),luma(palette[bg])].sort((a,b)=>a-b);
      assert.ok((hi+.05)/(lo+.05)>=4.5,theme+': '+fg+'/'+bg);
    }
  }
});
