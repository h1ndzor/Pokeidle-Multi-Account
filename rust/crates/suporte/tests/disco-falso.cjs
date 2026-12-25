// Disco em memória para rodar o JS original, com links, tamanhos inventados e falhas marcadas.
// Árvore: [[caminho, { t: 'd' | 'f' | 'l' | 'o', c: texto, b: base64, n: nlink, z: tamanho }], ...].
// Falha: { op, p: caminho, n: na enésima vez } — op: lstat, readdir, read, mkdir, rm, rename, copy.
'use strict';
const erro = code => Object.assign(new Error(code + ': falha'), { code });
function criarDisco(arvore, path, falhas = []) {
  const nos = new Map(arvore.map(([p, no]) => [p, { ...no }]));
  const vezes = new Map();
  const talvezFalhe = (op, p) => {
    for (const f of falhas) if (f.op === op && f.p === p) { const k = op + p, v = (vezes.get(k) ?? 0) + 1; vezes.set(k, v); if (v === f.n) throw erro('EPERM'); }
  };
  const normal = p => path.resolve(p);
  const no = p => { const n = nos.get(normal(p)); if (!n) throw erro('ENOENT'); return n; };
  const dentro = p => { const base = normal(p); const pre = base.endsWith(path.sep) ? base : base + path.sep; return [...nos.keys()].filter(k => k !== base && k.startsWith(pre)); };
  const filhos = p => dentro(p).filter(k => path.dirname(k) === normal(p)).map(k => path.basename(k));
  const estado = n => ({ isFile: () => n.t === 'f', isDirectory: () => n.t === 'd', isSymbolicLink: () => n.t === 'l', nlink: n.n ?? 1, size: n.z ?? conteudo(n).length });
  const conteudo = n => n.b !== undefined ? Buffer.from(n.b, 'base64') : Buffer.from(n.c ?? '');
  const mudancas = [];
  const fs = {
    lstatSync(p) { talvezFalhe('lstat', normal(p)); return estado(no(p)); },
    existsSync(p) { return nos.has(normal(p)); },
    readdirSync(p, o) { talvezFalhe('readdir', normal(p)); if (no(p).t !== 'd') throw erro('ENOTDIR'); const f = filhos(p);
      return o?.withFileTypes ? f.map(name => ({ name, isDirectory: () => nos.get(path.join(normal(p), name)).t === 'd' })) : f; },
    readFileSync(p, enc) { talvezFalhe('read', normal(p)); const n = no(p); if (n.t !== 'f') throw erro('EISDIR'); return enc ? conteudo(n).toString(enc) : conteudo(n); },
    mkdirSync(p) { talvezFalhe('mkdir', normal(p)); const falta = []; let c = normal(p); while (!nos.has(c)) { falta.unshift(c); c = path.dirname(c); } if (nos.get(c).t !== 'd') throw erro('ENOTDIR'); for (const f of falta) nos.set(f, { t: 'd' }); },
    rmSync(p) { talvezFalhe('rm', normal(p)); if (nos.has(normal(p))) mudancas.push(['rm', normal(p)]); for (const k of [...dentro(p), normal(p)]) nos.delete(k); },
    renameSync(a, b) { talvezFalhe('rename', normal(a)); no(a); if (nos.has(normal(b)) && dentro(b).length) throw erro('ENOTEMPTY'); mudancas.push(['rename', normal(a), normal(b)]);
      const itens = [normal(a), ...dentro(a)].map(k => [normal(b) + k.slice(normal(a).length), nos.get(k)]); for (const k of [...dentro(a), normal(a)]) nos.delete(k); for (const [k, v] of itens) nos.set(k, v); },
    cpSync(a, b, { filter }) {
      const copiar = (de, para) => { if (!filter(de, para)) return; const n = no(de);
        if (n.t === 'd') { nos.set(normal(para), { t: 'd' }); for (const f of filhos(de)) copiar(path.join(de, f), path.join(para, f)); }
        else { talvezFalhe('copy', normal(de)); nos.set(normal(para), { ...n, n: 1 }); } };
      copiar(a, b);
    }
  };
  return { fs, mudancas, arvore: () => [...nos].map(([k, n]) => [k, n.t === 'f' ? 'f:' + (n.b ?? n.c ?? '') : n.t]).sort((x, y) => x[0] < y[0] ? -1 : 1) };
}
module.exports = { criarDisco };
