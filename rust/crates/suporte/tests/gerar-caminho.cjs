// Gera fixtures/caminho.json com as contas do node:path (posix e win32) que src/caminho.rs repete.
'use strict';
const path = require('node:path');
const { sorteio, gravar } = require('./gerar-comum.cjs');
const r = sorteio(65);
const caminhos = [];
const pedacos = ['a', 'B c', '.', '..', '', 'x.y', '..x', 'ção', 'Extensions'];
for (const [estilo, raizes] of [['posix', ['/', '//', '/r/']], ['win32', ['C:\\', 'c:/', 'D:\\\\', '\\\\srv\\share\\', '//srv/share/', '\\\\srv\\\\share']]])
  for (let i = 0; i < 200; i++) {
    const m = path[estilo], seps = estilo === 'win32' ? ['\\', '/', '\\\\'] : ['/', '//'];
    const p = r.um(raizes) + (r.chance(0.1) ? '' : seps[0]) + Array.from({ length: r.inteiro(0, 6) }, () => r.um(pedacos)).join(r.um(seps));
    const abs = m.resolve(p);
    caminhos.push({ estilo, p, resolver: abs, pasta: m.dirname(abs), nome: m.basename(abs), juntar: m.resolve(m.join(p, 'u/v', '../w')) });
  }
gravar(path.join(__dirname, 'fixtures'), 'caminho', { caminhos });
