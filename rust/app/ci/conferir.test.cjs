'use strict';
// Roda o conferir.ps1 REAL com um programa falso (simulacao/). Fora do Windows, com o PowerShell em PWSH=<caminho> ou no
// PATH. Sem PowerShell, ou no Windows, os testes são pulados e dizem por quê.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const PWSH = process.env.PWSH || 'pwsh';
const env = { ...process.env, DOTNET_SYSTEM_GLOBALIZATION_INVARIANT: '1' };
const semPwsh = spawnSync(PWSH, ['-NoProfile', '-Command', 'exit 0'], { env }).status !== 0 && 'PowerShell não encontrado (use PWSH=<caminho>)';
const skip = process.platform === 'win32' ? 'no Windows, a própria CI roda o script com o programa de verdade' : semPwsh;
// A prova da lista completa roda também na CI: lá, ficar sem PowerShell reprova em vez de pular.
const skipLote = process.platform !== 'win32' && semPwsh;

const LISTA = JSON.parse(fs.readFileSync(path.join(__dirname, 'passos.json'), 'utf8'));
const PORCONTA = LISTA.porConta.sempre;
const passos = fase => [
  ...LISTA.gerais.sempre, ...LISTA.gerais[fase], ...LISTA.telas.flatMap(t => LISTA.porTela.map(p => `${t}: ${p}`)),
  ...[1, 2, 3, 4].flatMap(n => [...PORCONTA, ...LISTA.porConta[fase]].map(p => `conta ${n}: ${p}`)),
].map(passo => ({ passo, ok: true, detalhe: 'd' }));

// Nos dois sentidos: um passo do autoteste.rs fora da lista, ou da lista fora do autoteste.rs, reprova aqui antes de compilar.
test('a lista tem exatamente os passos do autoteste.rs, sem nome repetido', () => {
  const fonte = fs.readFileSync(path.join(__dirname, '../src/autoteste.rs'), 'utf8');
  const nomes = [...fonte.matchAll(/\bpasso\((?:format!\()?"([^"\\]+)"/g)].map(m => m[1].replace(/^conta \{n?\}: /, 'CONTA ').replace(/^\{\} \(\{\}\): /, 'TELA '));
  assert.equal(nomes.length, [...fonte.matchAll(/\bpasso\(/g)].length, 'todo passo tem o nome escrito na chamada');
  const { gerais, porConta, porTela } = LISTA;
  const daLista = [...Object.values(gerais).flat(), ...Object.values(porConta).flat().map(p => 'CONTA ' + p), ...porTela.map(p => 'TELA ' + p)];
  assert.deepEqual(nomes.sort(), daLista.sort());
  // Conta feita à mão: gravar 58 gerais + 9 telas × 2 + 4 contas × 14; reler 9 + 9 × 2 + 4 × 13 (a tela da senha saiu: eram 10 telas).
  for (const [fase, total] of [['gravar', 132], ['reler', 79]]) {
    assert.equal(passos(fase).length, total);
    assert.equal(new Set(passos(fase).map(p => p.passo)).size, total);
  }
});

// A conferência do registro tem de pedir a CATEGORIA fixa do site bloqueado, nunca o domínio (CI de 30/12, run 52664966247).
test('o autoteste do registro exige a categoria e proíbe o domínio', () => {
  const fonte = fs.readFileSync(path.join(__dirname, '../src/autoteste.rs'), 'utf8');
  assert.ok(!fonte.includes('domínio fora.invalid'), 'o registro não grava mais o domínio');
  assert.ok(fonte.includes('site bloqueado (site de outro tipo (https))'));
});

// O efeito é conferido no Windows (autoteste.rs). Aqui, que ninguém ligue o COM por fora da guarda nem a solte cedo demais.
test('o COM só é ligado pela guarda, que o desliga', () => {
  const pasta = path.join(__dirname, '../src');
  const fontes = fs.readdirSync(pasta).map(f => fs.readFileSync(path.join(pasta, f), 'utf8').replace(/\r/g, ''));
  const vezes = t => fontes.join('\n').split(t).length - 1;
  assert.deepEqual(['CoInitializeEx(', 'CoInitialize(', 'OleInitialize(', 'CoUninitialize('].map(vezes), [1, 0, 0, 1]);
  const sistema = fontes.find(f => f.includes('pub struct Com('));
  const bloco = inicio => { const i = sistema.indexOf(inicio); assert.ok(i >= 0, inicio); return sistema.slice(i, sistema.indexOf('\n}\n', i)); };
  assert.match(bloco('impl Com {'), /CoInitializeEx\(.*\.ok\(\)\?;/);
  assert.match(bloco('impl Drop for Com {'), /CoUninitialize\(\)/);
  // "let _ =" soltaria a guarda na mesma linha, antes do uso.
  // Cada função da lista usa uma vez só, depois da própria guarda, e fora delas ninguém usa.
  const usos = { 'CoCreateInstance(': ['fn escolher(', 'fn abrir_dialogo('], 'ShellExecuteW(': ['pub fn abrir_no_navegador('] };
  for (const [uso, funcoes] of Object.entries(usos)) {
    for (const funcao of funcoes) {
      const partes = bloco(funcao).split(uso);
      assert.equal(partes.length, 2, `${funcao} usa ${uso} uma vez`);
      assert.match(partes[0], /\n  let _com = Com::iniciar\(\)/, funcao);
    }
    assert.equal(vezes(uso), funcoes.length, `todo uso de ${uso} passa por ${funcoes.join(' ou ')}`);
  }
});

// O .exe só pode ser publicado depois de todas as conferências: nenhum passo pode ignorar a falha de outro.
test('a CI publica o .exe e o guia por último, e só se tudo passou', () => {
  const ler = p => fs.readFileSync(path.join(__dirname, p), 'utf8').replace(/\r/g, '');
  const passosDaCi = ler('../../../.github/workflows/rust-montagem.yml').replace(/^ *#.*\n/gm, '').split(/\n(?=      - )/).slice(1);
  const nomes = passosDaCi.map(p => /- (?:name|uses): (.+)/.exec(p)[1]);
  assert.deepEqual(nomes.slice(2), ['Testes dos crates', 'Nomes dos passos e consulta à página conferidos', 'Clippy sem avisos', 'JavaScript das telas geradas confere (node --check)', 'Compilar o .exe',
    'Conferir o .exe (páginas sintéticas, sem abrir o jogo)', 'Guardar o resultado da conferência', 'Separar o .exe e o LEIA-ME', 'Guardar o .exe para baixar']);
  for (const p of passosDaCi) {
    assert.ok(!p.includes('continue-on-error'), p);
    if (/^ +if:/m.test(p)) assert.match(p, /name: conferencia-montagem\n/, 'só o resultado da conferência sai mesmo com falha');
  }
  assert.ok(!passosDaCi.find(p => p.includes('conferencia-montagem')).includes('.exe'));
  const guia = ler('../LEIA-ME.md');
  for (const t of ['pokeidle-multi-rust.exe', '**Artifacts**, clique em **pokeidle-multi-rust**', '**PokeIdleMultiRust**', 'Feche o PokeIdle Multi', 'entrar de novo nas 4 contas', 'Não desligue essa proteção', 'Nunca mande a pasta de dados',
    // O que ainda não avisa, para não virar defeito anotado; e o que o programa deixa fora da pasta dele.
    'Toda automação do jogo', 'AppUserModelId\\PokeIdleMultiRust'])
    assert.ok(guia.includes(t), t);
});

function rodar({ gravar = passos('gravar'), reler = passos('reler'), terminou = true, ...extra } = {}) {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'conferir-'));
  try {
    const exe = path.join(t, 'falso');
    fs.writeFileSync(exe, `#!/bin/sh\nexec "${PWSH}" -NoProfile -File "${path.join(__dirname, 'simulacao/programa-falso.ps1')}" "$@"\n`, { mode: 0o755 });
    const json = l => JSON.stringify({ terminou, passos: l, motor: '150.0' });
    const r = spawnSync(PWSH, ['-NoProfile', '-File', path.join(__dirname, 'simulacao/rodar.ps1'), path.join(__dirname, 'conferir.ps1'), exe, path.join(t, 's')], {
      encoding: 'utf8', timeout: 120000, env: { ...env, LOCALAPPDATA: path.join(t, 'l'), APPDATA: path.join(t, 'a'), FALSO_GRAVAR: json(gravar), FALSO_RELER: json(reler), ...extra } });
    const linhas = r.stdout.split('\n');
    return { codigo: r.status, erros: linhas.filter(l => l.startsWith('::error')), avisos: linhas.filter(l => l.startsWith('::notice')), tudo: r.stdout + r.stderr };
  } finally { fs.rmSync(t, { recursive: true, force: true }); }
}

test('tudo certo: aprova as duas fases', { skip }, () => {
  const r = rodar();
  assert.equal(r.codigo, 0, r.tudo);
  assert.deepEqual(r.erros, []);
  assert.equal(r.avisos.length, 2);
});

test('reprovado, ausente ou parado no meio vira anotação, dentro do limite do GitHub', { skip }, () => {
  const gravar = passos('gravar').filter(p => p.passo !== 'conta 3: ' + PORCONTA[1]);
  for (const p of gravar) if (p.passo.endsWith(PORCONTA[2])) Object.assign(p, { ok: false, detalhe: '100% sintético\nlinha 2 ' + 'x'.repeat(3000) });
  for (let n = 0; n < 40; n++) gravar.push({ passo: `outro ${n}`, ok: false, detalhe: 'y'.repeat(2000) });
  const r = rodar({ gravar, terminou: false });
  assert.equal(r.codigo, 1, r.tudo);
  assert.ok(r.erros.length >= 2 && r.erros.length <= 9, String(r.erros.length));
  assert.ok(r.erros.every(e => e.length < 4700));
  for (const t of [`gravar: ${PORCONTA[2]} (contas 1, 2, 3, 4)`, `NÃO CONFIRMADO, não rodou: conta 3: ${PORCONTA[1]}`, 'gravar: outro 39', 'reler: a conferência parou no meio'])
    assert.ok(r.erros[0].includes(t), t + '\n' + r.erros[0]);
  assert.ok(r.erros.some(e => e.includes('100%25 sintético%0Alinha 2')));
});

test('programa que sai com erro ou abre depuração reprova', { skip }, () => {
  const caiu = rodar({ FALSO_CODIGO: '7' });
  assert.equal(caiu.codigo, 1);
  assert.match(caiu.erros.join('\n'), /código 7 /);
  // Onde ele caiu sai num aviso à parte, sem ocupar as anotações de erro. Sem falha, uma exceção já tratada não aparece.
  const queda = l => l.tudo.split('\n').filter(x => x.startsWith('::warning'));
  const FALSO_QUEDA = 'exceção 0xc0000005 em x.dll+0x10\n   3: app::medir\n             at /rustc/abc/library/std/src/x.rs:1';
  const onde = queda(rodar({ FALSO_CODIGO: '7', FALSO_QUEDA }));
  assert.equal(onde.length, 2);
  assert.ok(onde[0].endsWith('queda em gravar::exceção 0xc0000005 em x.dll+0x10%0A   3: app::medir'), onde[0]);
  const bom = rodar({ FALSO_QUEDA });
  assert.deepEqual([bom.codigo, queda(bom)], [0, []]);
  const porta = rodar({ FALSO_LINHA: '--remote-debugging-port=9333' });
  assert.equal(porta.codigo, 1);
  assert.match(porta.erros.join('\n'), /depuração remota/);
});

/** Roda o conferir.ps1 real em cada caso, num processo só (simulacao/lote.ps1). Sem relatório de uma fase, ela não grava nada. */
function lote(casos, extra = {}) {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'conferir-lote-'));
  try {
    casos.forEach((caso, i) => {
      const pasta = path.join(t, 'casos', String(i).padStart(4, '0'));
      fs.mkdirSync(path.join(pasta, 'saida'), { recursive: true });
      for (const fase of ['gravar', 'reler']) {
        const relatorio = l => JSON.stringify({ terminou: true, passos: l, motor: '150.0' });
        if (caso[fase]) fs.writeFileSync(path.join(pasta, `${fase}.json`), relatorio(caso[fase]));
        if (caso.velho) fs.writeFileSync(path.join(pasta, 'saida', `${fase}.json`), relatorio(caso.velho[fase]));
      }
      // A medição de memória lê os dois relatórios dela na pasta do caso (o autoteste.rs grava o mesmo formato).
      for (const fase of ['memoria-antes', 'memoria-depois']) {
        if (caso[fase]) fs.writeFileSync(path.join(pasta, `${fase}.json`), JSON.stringify(caso[fase]));
      }
    });
    const saida = path.join(t, 'resultado.json');
    const r = spawnSync(PWSH, ['-NoProfile', '-File', path.join(__dirname, 'simulacao/lote.ps1'), path.join(__dirname, 'conferir.ps1'), path.join(t, 'casos'), saida], {
      encoding: 'utf8', timeout: 600000, env: { ...env, LOCALAPPDATA: path.join(t, 'l'), APPDATA: path.join(t, 'a'), ...extra } });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const lidos = JSON.parse(fs.readFileSync(saida, 'utf8'));
    assert.equal(lidos.length, casos.length);
    return lidos.map(({ codigo, linhas }) => ({ codigo, resumo: linhas.find(l => l.startsWith('::error')) ?? '', memoria: linhas.find(l => l.includes('Montagem em Rust: memória')) ?? '' }));
  } finally { fs.rmSync(t, { recursive: true, force: true }); }
}

test('cada passo que falta reprova, mesmo com outro repetido no lugar', { skip: skipLote }, () => {
  const completo = { gravar: passos('gravar'), reler: passos('reler') };
  const casos = [completo], esperado = [[]];
  const caso = (fase, lista, ...erros) => { casos.push({ ...completo, [fase]: lista }); esperado.push(erros.map(e => `${fase}: ${e}`)); };
  for (const fase of ['gravar', 'reler']) {
    const todos = completo[fase];
    todos.forEach((p, i) => {
      const resto = todos.filter(x => x !== p);
      // O vizinho é o mais parecido: outra conferência da mesma tela ou conta.
      const outro = todos[(i + 1) % todos.length];
      const falta = `NÃO CONFIRMADO, não rodou: ${p.passo}`, repetido = `REPETIDO, apareceu 2 vezes: ${outro.passo}`;
      caso(fase, resto, falta);
      caso(fase, [...resto, outro], falta, repetido);
      caso(fase, [...todos, outro], repetido);
    });
    // Um cartão no lugar do outro, na mesma conferência.
    const cartao = n => todos.find(p => p.passo === `tela-cartao-${n} (cards.html): carrega e recebe o estado`);
    caso(fase, todos.map(p => p === cartao(3) ? cartao(0) : p), `NÃO CONFIRMADO, não rodou: ${cartao(3).passo}`, `REPETIDO, apareceu 2 vezes: ${cartao(0).passo}`);
    caso(fase, [...todos, { passo: 'passo novo', ok: true, detalhe: '' }], 'FORA DA LISTA de passos.json: passo novo');
    caso(fase, todos.map(p => p.passo === 'a janela abre' ? { ...p, passo: 'A janela abre' } : p), 'NÃO CONFIRMADO, não rodou: a janela abre', 'FORA DA LISTA de passos.json: A janela abre');
  }
  // Relatório completo que sobrou de outra rodada, e o programa agora não gravou nada.
  casos.push({ velho: completo });
  esperado.push(['gravar: o programa não gravou resultado', 'reler: o programa não gravou resultado']);
  // Fecha com outro completo: prova que nada passou de um caso para o seguinte.
  casos.push(completo);
  esperado.push([]);

  lote(casos).forEach((r, i) => {
    assert.equal(r.codigo, esperado[i].length ? 1 : 0, `caso ${i}: ${esperado[i]}\n${r.resumo}`);
    assert.deepEqual(r.resumo.split('%0A- ').slice(1).sort(), [...esperado[i]].sort(), `caso ${i}`);
  });
});

// O relatório de memória é SÓ informação (nunca reprova) e usa lista com nome próprio: a medição não pode apagar falha
// obrigatória anterior nem reprovar por conta própria, e uma falha de pasta DEPOIS dela continua com o motivo real.
test('a medição de memória informa sem aprovar falha obrigatória nem reprovar sozinha', { skip: skipLote }, () => {
  const completo = { gravar: passos('gravar'), reler: passos('reler') };
  const semJanela = { ...completo, gravar: completo.gravar.filter(p => p.passo !== 'a janela abre') };
  const limpa = { terminou: true, alavancas: true, lives: 0, motor: '150.0', paginasDasLives: [], erros: [],
    aVista: { total: { mb: 300, processos: 7, semDado: 0 } }, minimizado: { total: { mb: 210, processos: 7, semDado: 0 } } };
  const comAviso = { ...limpa, erros: ['live indisponível'] };
  const comMemoria = extra => ({ ...completo, 'memoria-antes': limpa, 'memoria-depois': limpa, ...extra });
  const r = lote([{ ...semJanela, 'memoria-antes': limpa, 'memoria-depois': limpa }, comMemoria(), comMemoria({ 'memoria-antes': comAviso })]);
  assert.deepEqual(r.map(x => x.codigo), [1, 0, 0], JSON.stringify(r));
  assert.ok(r[0].resumo.includes('NÃO CONFIRMADO, não rodou: a janela abre'), r[0].resumo);
  assert.deepEqual([r[1].resumo, r[2].resumo], ['', ''], 'a medição não vira anotação de erro');
  assert.ok(r[1].memoria.includes('erros (0):'), r[1].memoria);
  assert.ok(r[2].memoria.includes('erros (1): live indisponível'), r[2].memoria);

  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'conferir-local-'));
  try {
    fs.mkdirSync(path.join(pasta, 'PokeIdleMultiRust'));
    const ultima = lote([comMemoria()], { LOCALAPPDATA: pasta });
    assert.deepEqual(ultima.map(x => x.codigo), [1], JSON.stringify(ultima));
    assert.ok(ultima[0].resumo.includes('a conferência mexeu na pasta de uso real'), ultima[0].resumo);
  } finally { fs.rmSync(pasta, { recursive: true, force: true }); }
});
