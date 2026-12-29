'use strict';
// As telas REAIS de src/ num Chromium de verdade, com a ponte.js real e o Rust real respondendo (exemplo "falar").
// Só não passa pelo Tauri nem pelo WebView2: isso é da CI do Windows. Roda onde houver Chromium e playwright-core:
//   TELAS_FERRAMENTAS=<pasta com navegador.js> node --test rust/app/ci/telas.test.cjs   (CAPTURAS=<pasta> guarda imagens)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const { spawn } = require('node:child_process');

const raiz = path.join(__dirname, '../../..');
const ferramentas = process.env.TELAS_FERRAMENTAS;
const skip = !ferramentas && 'sem Chromium: defina TELAS_FERRAMENTAS';
const TELAS = { 'tela-trilho': ['rail.html', 208, 900], 'tela-rodape': ['status.html', 1152, 26], 'tela-principal': ['index.html', 1152, 874], 'tela-controles': ['toggle.html', 30, 28],
  'tela-voltar': ['grid-shortcut.html', 36, 36], 'tela-cartao-0': ['cards.html', 576, 412], 'tela-cartao-1': ['cards.html', 230, 825],
  'tela-bloqueio': ['unlock.html', 1360, 900], 'tela-relatorio': ['report.html', 300, 260] };
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png' };

let aoResponder; // Quem quiser ver o que o Rust mandou a janela fazer.
async function abrirTudo(usar, dadosFixos) {
  const dados = dadosFixos ?? fs.mkdtempSync(path.join(os.tmpdir(), 'telas-'));
  const rust = spawn('cargo', ['run', '-q', '--offline', '--locked', '-p', 'ponte', '--example', 'falar', '--', dados], { cwd: path.join(raiz, 'rust'), stdio: ['pipe', 'pipe', 'inherit'] });
  const linhas = readline.createInterface({ input: rust.stdout })[Symbol.asyncIterator]();
  const ler = async () => JSON.parse((await linhas.next()).value);
  const { naoDisponivel, proibido } = await ler();
  const script = fs.readFileSync(path.join(raiz, 'rust/app/ponte.js'), 'utf8').replace('__NAO_DISPONIVEL__', JSON.stringify(naoDisponivel));
  const paginas = {};
  let fila = Promise.resolve();
  const pedir = (tela, nome, valor) => mandar({ tela, nome, valor });
  const mandar = linha => (fila = fila.then(async () => {
    rust.stdin.write(JSON.stringify(linha) + '\n');
    const r = await ler();
    aoResponder?.(r);
    const recebe = t => r.efeitos.includes('Publicar') || (r.efeitos.includes('PublicarMedida') && ['tela-rodape', 'tela-relatorio'].includes(t));
    for (const [t, p] of Object.entries(paginas)) if (recebe(t) && r.telas[t] !== null) await p.evaluate(e => window.__pokeReceber('state', e), r.telas[t]);
    if (r.efeitos.includes('LimparSenhas')) for (const t of ['tela-principal', 'tela-bloqueio']) await paginas[t]?.evaluate(() => window.__pokeReceber('senhas'));
    return r;
  }));
  const { abrir } = require(path.join(ferramentas, 'navegador.js'));
  try {
    await abrir(path.join(raiz, 'src/toggle.html'), { width: 1152, height: 874 }, async primeira => {
      const ctx = await primeira.context().browser().newContext({ serviceWorkers: 'block' });
      await ctx.route('**/*', rota => {
        const u = new URL(rota.request().url());
        const arquivo = path.join(raiz, 'src', u.pathname);
        return u.origin === 'http://tauri.localhost' && fs.existsSync(arquivo) ? rota.fulfill({ body: fs.readFileSync(arquivo), contentType: TIPOS[path.extname(arquivo)] ?? 'text/plain' }) : rota.abort();
      });
      for (const [tela, [arquivo, width, height]] of Object.entries(TELAS)) {
        const p = await ctx.newPage();
        await p.setViewportSize({ width, height });
        await p.exposeFunction('__invocar', async a => { const r = await pedir(tela, a.nome, a.temValor ? a.valor : undefined); return 'erro' in r ? { erro: r.erro } : { ok: r.ok }; });
        await p.addInitScript(`window.__TAURI_INTERNALS__ = { invoke: async (c, a) => { const r = await window.__invocar(a); if ('erro' in r) throw r.erro; return r.ok; } };\n${script}`);
        await p.goto('http://tauri.localhost/' + arquivo);
        paginas[tela] = p;
      }
      await pedir('tela-principal', 'state');
      await pedir('tela-principal', 'rail-indicators', { activity: 0 });
      await usar({ paginas, pedir, mandar, naoDisponivel, proibido, dados, principal: paginas['tela-principal'] });
    });
  } finally { rust.kill(); if (!dadosFixos) fs.rmSync(dados, { recursive: true, force: true }); }
}
const quieto = p => p.waitForTimeout(150);
async function foto(p, nome) {
  if (!process.env.CAPTURAS) return;
  fs.mkdirSync(process.env.CAPTURAS, { recursive: true });
  await p.screenshot({ path: path.join(process.env.CAPTURAS, nome + '.png') });
}

test('as telas atuais funcionam com o Rust respondendo', { skip, timeout: 300000 }, () => abrirTudo(async ({ paginas, pedir, mandar, naoDisponivel, proibido, dados, principal }) => {
  const salvo = () => JSON.parse(fs.readFileSync(path.join(dados, 'preferences.json'), 'utf8'));
  const texto = (p, s) => p.locator(s).first().textContent();

  // Assistente inicial: percorre os quatro passos e conclui.
  assert.equal(await principal.locator('#setup[open]').count(), 1);
  await principal.click('#setup-next');
  await principal.locator('#setup-body input').first().fill('Ana Çã');
  await principal.click('#setup-next'); await quieto(principal);
  await foto(principal, '01-assistente-passo-3');
  assert.deepEqual(await principal.locator('#setup-body label').evaluateAll(l => l.map(x => x.inert)), [false, true], 'avisos funcionam; desempenho parado');
  assert.equal(await principal.locator('#setup-body input[type=checkbox]').isChecked(), true);
  await principal.uncheck('#setup-body input[type=checkbox]');
  assert.match(await texto(principal, '#setup-body small'), /Ajustes > Desempenho/);
  assert.doesNotMatch(await texto(principal, '#setup-body'), /mem[óo]ria|recarreg/i, 'o assistente não fala da recarga que não existe');
  await principal.click('#setup-next'); await principal.click('#setup-next');
  // Fecha quando o Rust responde, e não num prazo certo. Se não fechar, a espera vence e o teste falha.
  await principal.locator('#setup[open]').waitFor({ state: 'detached', timeout: 10000 });
  assert.equal(salvo().names[0], 'Ana Çã');
  assert.equal(salvo().alerts, false);

  // Trilho, rodapé e barra mostram as contas.
  assert.match(await texto(paginas['tela-trilho'], '[data-id=account-0]'), /01 · Ana Çã/);
  assert.equal(await texto(paginas['tela-rodape'], '#count'), '4 contas abertas');
  assert.equal(await principal.locator('#accounts .account:not([hidden])').count(), 4);
  await foto(paginas['tela-trilho'], '02-trilho');

  // Cliques de verdade nas telas mudam o arquivo.
  await principal.click('#columns'); await quieto(principal);
  assert.equal(salvo().viewMode, 'colunas');
  assert.equal(await principal.evaluate(() => document.querySelector('#ultra')), null, 'botão ULTRA saiu');
  await paginas['tela-trilho'].click('[data-id=settings]'); await quieto(principal);
  assert.equal(await principal.locator('#settings-panel').isVisible(), true);
  await principal.click('[data-pref=palette][value=brasa]'); await quieto(principal);
  assert.equal(salvo().appearance.palette, 'brasa');
  assert.equal(await paginas['tela-rodape'].evaluate(() => document.documentElement.dataset.palette), 'brasa');
  await foto(principal, '03-aparencia');

  // Todos os painéis abrem; o que não existe tem aviso e não aceita clique.
  const semAviso = [], clicaveis = [];
  const grupos = await principal.evaluate(() => window.PokePages.groups);
  for (const [pagina, ids] of Object.entries(grupos)) {
    if (!ids.length) continue;
    const secao = await principal.evaluate(p => window.PokePages.rail[p], pagina);
    await pedir('tela-trilho', 'open-section', secao); await quieto(principal);
    for (const id of ids) {
      await principal.click(`[data-panel="${id}"]`);
      const r = await principal.evaluate(id => {
        const painel = document.getElementById(id), nota = painel.querySelector('[data-sem-rust][role=note]');
        const livre = [...painel.querySelectorAll('button, input, select')].filter(e => !e.closest('[inert]') && !e.disabled && e.getClientRects().length).map(e => e.id || e.textContent.trim() || e.type);
        return { visivel: painel.getClientRects().length > 0, nota: Boolean(nota?.getClientRects().length), inteiro: nota?.textContent.startsWith('Ainda não disponível nesta versão'), livre };
      }, id);
      assert.equal(r.visivel, true, id);
      if (!r.nota) semAviso.push(id);
      if (r.inteiro && r.livre.length) clicaveis.push(id + ': ' + r.livre.join(', '));
      await foto(principal, 'painel-' + id);
    }
  }
  assert.deepEqual(semAviso, ['summary-panel', 'objectives-panel', 'activity-panel', 'dailies-panel', 'identity-panel', 'hunt-panel', 'about-panel', 'backup-panel']);
  assert.deepEqual(clicaveis, []);
  // Painéis do vigia no navegador e do celular ficam escondidos; os do Sniper e das automações não existem. A /hunt (só
  // consulta) tem aba e painel próprios, montados pela ponte.js.
  assert.deepEqual(await principal.evaluate(() => ['tab-twitch', 'twitch-panel', 'tab-kick', 'kick-panel', 'tab-mobile', 'mobile-panel'].map(id => document.getElementById(id)?.hidden ?? 'ausente')), [true, true, true, true, true, true]);
  assert.deepEqual(await principal.evaluate(() => ['tab-sniper', 'sniper-panel', 'tab-torre', 'torre-panel', 'tab-passe', 'passe-panel'].map(id => document.getElementById(id))), [null, null, null, null, null, null]);
  assert.deepEqual(await principal.evaluate(() => ['tab-hunt', 'hunt-panel', 'rust-hunt-conta'].map(id => Boolean(document.getElementById(id)))), [true, true, true]);

  // Desempenho: as opções do Windows funcionam. Quando ele recusa uma, a caixa desmarca e a tela diz por quê.
  await pedir('tela-trilho', 'open-section', 'settings'); await quieto(principal);
  await principal.click('[data-panel="performance"]');
  const parado = id => principal.evaluate(id => Boolean(document.getElementById(id).closest('[inert]')), id);
  for (const id of ['tray-mode', 'keep-awake', 'economy', 'hidden-economy', 'start-with-windows']) assert.equal(await parado(id), false, id);
  for (const id of ['memory-enabled', 'memory-limit', 'memory-hours']) assert.equal(await parado(id), true, id);
  assert.equal(await principal.isChecked('#memory-enabled'), false);
  assert.match(await texto(principal, '#performance [data-sem-rust]'), /"Liberar memória recarregando a conta" ainda não existe em Rust/);
  assert.equal(await parado('profile-list'), false, 'os perfis ficam clicáveis');
  // O cartão de memória explica que a recarga não existe aqui, em vez de descrever como ela seria.
  const cartaoMemoria = await principal.evaluate(() => document.querySelector('#memory-enabled').closest('.card').textContent);
  assert.match(cartaoMemoria, /nenhuma conta é recarregada por causa da memória/);
  assert.doesNotMatch(cartaoMemoria, /Uma conta por vez, só quando ela está caçando/);
  // Só neste app: o cartão da memória por grupo pede o relatório ao Rust e mostra o texto dele, sem nada pessoal.
  await principal.click('#rust-memoria-ver'); await quieto(principal);
  const porGrupo = await texto(principal, '#rust-memoria-texto');
  assert.match(porGrupo, /^Relatório de memória do PokeIdle Multi em Rust/);
  assert.match(porGrupo, /Ainda não há medida/);
  assert.equal(await parado('rust-memoria-copiar'), false, 'copiar fica clicável');
  for (const [id, campo, motivo] of [['tray-mode', 'trayMode', /ícone da bandeja \(sem espaço\)/], ['keep-awake', 'keepAwake', /impedir a suspensão do Windows \(sem espaço\)/]]) {
    const clicar = async () => { await principal.locator('#' + id).evaluate(e => e.click()); await quieto(principal); };
    await mandar({ recusar: 'sem espaço' });
    await clicar();
    assert.equal(await principal.isChecked('#' + id), false, id + ': a caixa não pode ficar marcada');
    assert.match(await texto(principal, '#message'), motivo);
    assert.equal(salvo()[campo], false);
    await mandar({ recusar: null });
    await clicar();
    assert.equal(await principal.isChecked('#' + id), true, id);
    assert.deepEqual([await texto(principal, '#message'), salvo()[campo]], ['', true]);
    await clicar();
    assert.equal(salvo()[campo], false);
  }
  // Sem caminho de recusa: ligar e desligar grava o valor.
  for (const [id, campo] of [['economy', 'economy'], ['hidden-economy', 'hiddenEconomy']]) {
    await principal.locator('#' + id).evaluate(e => e.click()); await quieto(principal);
    assert.equal(await principal.isChecked('#' + id), true, id);
    assert.equal(salvo()[campo], true, campo);
    await principal.locator('#' + id).evaluate(e => e.click()); await quieto(principal);
    assert.equal(salvo()[campo], false, campo);
  }
  // No exemplo, o início com o Windows não tem suporte: a caixa fica desabilitada (no .exe instalado ela liga).
  assert.equal(await principal.isDisabled('#start-with-windows'), true);
  // Perfis: as prévias não prometem a recarga por memória e aplicar age de verdade (caixa do impedir suspensão incluída).
  assert.doesNotMatch(await texto(principal, '#preview-Noite'), /Recarga por memória/);
  await principal.click('#profile-list [data-profile=Noite] button'); await quieto(principal);
  assert.deepEqual([salvo().lightMode, salvo().economy, salvo().keepAwake, salvo().memory.enabled], [true, true, true, false]);
  // O nome Noite vale na tela; no arquivo não fica, porque o app atual recalcula o nome com a memória na conta e
  // aqui ela está sempre desligada.
  assert.equal(salvo().performanceProfile, null);
  assert.match(await texto(principal, '#profile-current'), /Perfil ativo: Noite/);
  assert.equal(await principal.isChecked('#keep-awake'), true);
  assert.equal(await principal.isDisabled('#profile-undo'), false);
  // O Windows recusa soltar a suspensão: a tela diz, e a caixa só desmarca quando ele solta, sem a pessoa fazer nada.
  await mandar({ recusar: 'ocupado' });
  await principal.click('#profile-undo'); await quieto(principal);
  assert.match(await texto(principal, '#message'), /soltar o impedimento de suspensão do Windows \(ocupado\)/);
  assert.equal(await principal.isChecked('#keep-awake'), true);
  await mandar({ recusar: null }); await mandar({ passar: 6000 }); await mandar({ bater: true }); await quieto(principal);
  assert.equal(await principal.isChecked('#keep-awake'), false);
  assert.deepEqual([salvo().lightMode, salvo().economy, salvo().keepAwake, salvo().memory.enabled], [false, false, false, false]);
  assert.match(await texto(principal, '#profile-current'), /Perfil ativo: Equilibrado/);
  await foto(principal, '04-desempenho');

  // Avisos do Windows: opções, regras, silêncio e privacidade chegam ao arquivo; o teste espera a resposta do Windows.
  await pedir('tela-trilho', 'open-section', 'settings'); await principal.click('[data-panel="health-panel"]');
  assert.equal(await principal.locator('#notify-options input:enabled').count(), 0, 'com os avisos desligados, os tipos não mudam');
  await principal.check('#health-alerts'); await quieto(principal);
  await principal.uncheck('#notify-options [data-key=shiny]'); await quieto(principal);
  await principal.fill('#quiet-start', '22:30'); await principal.locator('#quiet-start').dispatchEvent('change'); await quieto(principal);
  // Uma por vez: a resposta de cada pedido redesenha as outras.
  const mudar = async (s, liga) => { await principal.locator(s).click(); await quieto(principal); assert.equal(await principal.locator(s).isChecked(), liga, s); };
  for (const s of ['#quiet-enabled', '#private-alerts']) await mudar(s, true);
  await principal.selectOption('#rule-type', 'missing'); await principal.check('#rule-enabled'); await principal.click('#rules-form button');
  const apareceu = (s, t) => principal.waitForFunction(([s, t]) => new RegExp(t).test(document.querySelector(s).textContent), [s, t], { timeout: 5000 });
  await apareceu('#rule-status', '^Regra salva\\.$');
  let s = salvo();
  assert.deepEqual([s.alerts, s.notify.shiny, s.notify.kick, s.quietHours, s.privateAlerts, s.alertRules[0].type], [true, false, true, { enabled: true, start: '22:30', end: '07:00' }, true, 'missing']);
  assert.match(await texto(principal, '#quiet-status'), /22:30|até 07:00/); // Depende da hora em que o teste roda.
  const mostradas = [];
  aoResponder = r => mostradas.push(...r.efeitos.filter(e => e.startsWith('Notificar')));
  await principal.click('#notify-test'); await quieto(principal);
  assert.equal(mostradas.length, 1);
  aoResponder = undefined;
  await foto(principal, '13-avisos');
  await mudar('#notify-options [data-key=shiny]', true); await mudar('#quiet-enabled', false); await mudar('#private-alerts', false);
  await principal.uncheck('#rule-enabled'); await principal.click('#rules-form button'); await quieto(principal);

  // Avisos no celular: cada canal pede o seu link, o valor some da tela depois de salvo e não vai em claro para o arquivo.
  await principal.selectOption('#remote-channel', 'telegram'); await quieto(principal);
  assert.equal(await principal.locator('#remote-test').isDisabled(), true, 'sem token não há o que testar');
  await principal.fill('#remote-secret', '123:curto'); await principal.click('#remote-form [type=submit]');
  await apareceu('#message', 'Cole o token do bot');
  await principal.fill('#remote-secret', '12345:SEGREDO_falso_0123456789'); await principal.click('#remote-discover');
  await apareceu('#message', 'Chat encontrado e salvo');
  assert.deepEqual([await principal.inputValue('#remote-secret'), await principal.inputValue('#remote-chat')], ['', '777888']);
  assert.match(await texto(principal, '#remote-status'), /Último envio .* ✅ chegou/);
  await principal.click('#remote-test'); await quieto(principal);
  assert.equal(await principal.locator('#remote-types input:enabled').count(), 12);
  await mudar('#remote-types [data-key=estoque]', true);
  await foto(principal, '14-avisos-no-celular');
  s = salvo();
  assert.deepEqual([s.remote.channel, s.remote.chat, s.remote.types.estoque, s.remote.types.kick], ['telegram', '777888', true, true]);
  assert.match(s.remote.secret, /^enc:/);
  assert.ok(!JSON.stringify(s).includes('SEGREDO') && !(await principal.evaluate(() => document.documentElement.outerHTML)).includes('SEGREDO'));
  await mudar('#period-daily', true); await principal.selectOption('#period-hour', '9'); await quieto(principal);
  assert.deepEqual(salvo().periodSummary, { daily: true, weekly: false, hour: 9 });
  const envios = [];
  aoResponder = r => envios.push(...r.efeitos.filter(e => e.startsWith('Enviar')));
  await principal.click('#period-test'); await quieto(principal);
  aoResponder = undefined;
  assert.deepEqual(envios.map(e => /Pedido\((POST), oculto\)/.exec(e)?.[1]), ['POST'], 'um envio, sem mostrar endereço nem token');
  await principal.selectOption('#remote-channel', 'off'); await quieto(principal);
  assert.equal(salvo().remote.secret, '');

  // Pedidos proibidos são recusados com o motivo, e nada é gravado.
  await pedir('tela-trilho', 'close-panels'); await quieto(principal);
  const antes = salvo();
  const recusados = await principal.evaluate(async () => Promise.all(['ultra', 'torre-auto', 'sniper-import', 'mobile-start'].map(n => window.poke.command(n).then(() => n + ':ACEITOU', e => n + ':' + e.message))));
  assert.deepEqual(recusados, ['ultra', 'torre-auto', 'sniper-import', 'mobile-start'].map(n => n + ':' + proibido));
  assert.deepEqual(salvo(), antes);

  // Relatório flutuante: os três botões mandam na mesma janela, e a faixa mini troca o modo.
  const relatorio = paginas['tela-relatorio'], janelas = [];
  aoResponder = r => janelas.push(...r.efeitos.filter(e => /Relatorio|MostrarJanela|FocarConta/.test(e)));
  const fez = async (...esperado) => { await quieto(relatorio); assert.deepEqual(janelas.splice(0), esperado); };
  await paginas['tela-trilho'].click('[data-id=report]'); await fez('AbrirRelatorio');
  assert.equal(await paginas['tela-rodape'].getAttribute('#report', 'aria-pressed'), 'true');
  assert.equal(await principal.getAttribute('#report-toggle', 'aria-pressed'), 'true');
  assert.equal(await relatorio.locator('.account-row').count(), 4);
  assert.match(await texto(relatorio, '#report-account-0'), /01 · Ana Çã/);
  assert.match(await texto(relatorio, '#report-total'), /indisponível/);
  // Medidas: antes da primeira, traço; depois, o rodapé e o relatório mudam sem esperar o resto das telas.
  const rodape = async () => [await texto(paginas['tela-rodape'], '#cpu'), await texto(paginas['tela-rodape'], '#memory')];
  assert.deepEqual(await rodape(), ['CPU —', 'RAM —']);
  const medir = cpu => mandar({ medida: { todos: [[1, 0, 40], [2, cpu, 900], [3, 0, 310]], contas: [3, null, null, null] } });
  await medir(0); await mandar({ passar: 3000 }); await medir(3000);
  assert.match((await rodape()).join(' '), /^CPU 2[345](,\d)?% RAM 1\.250 MB$/);
  assert.match(await texto(relatorio, '#report-total'), /1250 MB/);
  // Um processo que o Windows não deixou medir: a CPU fica sem dado, e não 0% nem a soma dos outros. A memória continua.
  const semCpu = () => mandar({ medida: { todos: [[1, 0, 40], [2, 6000, 900], [3, null, 310]], contas: [3, 2, null, null] } });
  await mandar({ passar: 3000 }); await semCpu();
  assert.deepEqual(await rodape(), ['CPU —', 'RAM 1.250 MB']);
  await foto(relatorio, '11-relatorio');
  await relatorio.click('#report-account-1'); await fez('MostrarJanela', 'FocarConta(1)');
  await relatorio.click('#report-mode'); await fez('FecharRelatorio', 'AbrirRelatorio');
  await relatorio.setViewportSize({ width: 686, height: 28 });
  assert.equal(await relatorio.locator('.mini-account').count(), 4);
  await foto(relatorio, '12-relatorio-mini');
  await relatorio.click('#report-mini-open'); await fez('MostrarJanela');
  assert.equal(salvo().miniReport, true);
  await paginas['tela-rodape'].click('#report'); await fez('FecharRelatorio');
  aoResponder = undefined;
  await pedir('tela-principal', 'grid');

  // Modo leve e foco: os cartões recebem o conteúdo certo.
  await pedir('tela-principal', 'focus', { id: 1 }); await quieto(principal);
  assert.equal(await paginas['tela-cartao-1'].locator('.peer').count(), 3);
  await foto(paginas['tela-cartao-1'], '05-coluna-do-foco');
  await pedir('tela-principal', 'grid'); await pedir('tela-principal', 'light-mode', true); await quieto(principal);
  assert.match(await texto(paginas['tela-cartao-0'], '#cards'), /Ana Çã/);
  await foto(paginas['tela-cartao-0'], '06-cartao');

  // Leitura do jogo: mensagens e consulta sintéticas da conta 1 aparecem nas telas, e só nela.
  await pedir('tela-principal', 'light-mode', false);
  await pedir('tela-principal', 'rail-collapse', false);
  const rede = (metodo, dados) => mandar({ conta: 0, rede: ['Network.' + metodo, { requestId: 'a', ...dados }] });
  const quadro = m => rede('webSocketFrameReceived', { response: { opcode: 1, payloadData: JSON.stringify(m) } });
  const consulta = (extra = {}) => mandar({ conta: 0, consulta: { inGame: true, taken: false, alert: null, vote: true, nick: 'Ana', purchases: [], session: { ms: 3600000, xpTreinador: 1234567, gold: 5000, abates: 321 }, ...extra } });
  await rede('webSocketCreated', { url: 'wss://pokeidle.io/ws' });
  await quadro({ t: 'welcome', estado: { nick: 'Ana', huntSlug: 'rota-1', items: { 10: 40 }, automation: { potionIds: [10], autoPotion: true } } });
  await quadro({ t: 'batalha', ev: [{ k: 'capturado', pokemon: { nome: 'Raro', level: 9, shiny: true } }] });
  await consulta(); await quieto(principal);
  const cartaoDoTrilho = i => texto(paginas['tela-trilho'], `[data-id=account-${i}]`);
  assert.match(await cartaoDoTrilho(0), /1,2/);
  assert.match(await cartaoDoTrilho(1), /—/);
  await foto(paginas['tela-trilho'], '07-trilho-com-leitura');
  await pedir('tela-trilho', 'open-section', 'summary'); await quieto(principal);
  assert.match(await texto(principal, '#home-rows'), /Ana Çã[^]*1,2/);
  assert.match(await texto(principal, '#home-news'), /Shiny capturado: Raro/);
  await medir(3000); await quieto(principal);
  assert.match(await texto(principal, '#home-measures'), /CPU: 0%[^]*Memória: 1\.?250 MB/);
  assert.match(await texto(principal, '#home-rows'), /310 MB/);
  await foto(principal, '08-painel-com-leitura');
  await semCpu(); await quieto(principal);
  assert.match(await texto(principal, '#home-measures'), /^CPU indisponível[^]*Memória: 1\.?250 MB/);
  const uso = await texto(principal, '#usage');
  assert.match(uso, /^Total do app: CPU indisponível · 1250 MB RAM\n.*Ana Çã: CPU indisponível · 310 MB RAM\n.*: \d+\.\d% CPU · 900 MB RAM\n/);
  // A resposta de um pedido também redesenha a tela, sem passar pelo aviso de estado. Um erro ao desenhar daria false.
  assert.equal(await principal.evaluate(() => command('state')), true); await quieto(principal);
  assert.match(await texto(principal, '#home-measures'), /^CPU indisponível/);
  await medir(3000); await quieto(principal);
  assert.match(await texto(principal, '#home-measures'), /^CPU: 0%/, 'zero medido continua zero');
  await pedir('tela-trilho', 'open-section', 'activity'); await quieto(principal);
  assert.match(await texto(principal, '#activity-list'), /Shiny capturado: Raro/);
  await principal.click('#rare-section summary');
  assert.match(await texto(principal, '#rare-lines'), /1 shinies/);
  await principal.click('#history-section summary');
  await principal.waitForFunction(() => document.querySelector('#history-account').options.length === 5);
  assert.equal(await texto(principal, '#history-status'), '');
  await principal.click('#history-export');
  await principal.waitForFunction(() => document.querySelector('#history-status').textContent === 'CSV salvo.');
  const csv = fs.readdirSync(dados).filter(f => f.endsWith('.csv'));
  assert.equal(csv.length, 1);
  assert.match(fs.readFileSync(path.join(dados, csv[0]), 'utf8').split('\n')[0], /[;,]/);
  await foto(principal, '09-atividade-com-leitura');

  // Queda da conexão: o cartão entra no lugar do jogo, e Recarregar pede só a recarga desta conta.
  await pedir('tela-trilho', 'close-panels');
  await rede('webSocketClosed'); await mandar({ passar: 61000 }); await consulta(); await consulta(); await quieto(principal);
  const cartao = paginas['tela-cartao-0'];
  assert.equal(await cartao.locator('#issue').isVisible(), true);
  assert.match(await texto(cartao, '#reason'), /Sem conexão com o servidor/);
  await foto(cartao, '10-cartao-de-queda');
  let recargas = [];
  aoResponder = r => recargas.push(...r.efeitos.filter(e => /^(Recarregar|AbrirNavegador)/.test(e)));
  await cartao.click('#external'); await quieto(cartao);
  assert.deepEqual(recargas.splice(0), ['AbrirNavegador("https://pokeidle.io")']);
  assert.equal(await texto(cartao, '#issue-error'), '');
  await cartao.click('#retry'); await quieto(cartao);
  assert.deepEqual(recargas, ['Recarregar { conta: 0, sem_cache: false }']);

  // O baú e o Daily clicariam na página da live: as opções ficam paradas. O saldo, que só lê, não.
  assert.deepEqual(await principal.evaluate(() => ['livesAppAutoBau', 'livesAppDailyKick', 'livesAppMostrarPontos'].map(i => Boolean(document.getElementById(i).closest('[inert]')))), [true, true, false]);

  // Senha: guardar, travar, errar, abrir e remover, pelas telas reais.
  const porta = paginas['tela-bloqueio'], arquivoDaSenha = path.join(dados, 'password-lock.json');
  await pedir('tela-trilho', 'open-section', 'settings'); await principal.click('[data-panel="password-panel"]'); await quieto(principal);
  assert.deepEqual(await principal.evaluate(() => ['#pw-new', '#estrito-sites'].map(s => Boolean(document.querySelector(s).closest('[inert]')))), [false, true]);
  assert.equal(await principal.locator('#pw-lock').isVisible(), false, 'sem senha não há o que travar');
  const nova = async (atual, senha, outra = senha) => {
    if (atual) await principal.fill('#pw-current', atual);
    await principal.fill('#pw-new', senha); await principal.fill('#pw-confirm', outra); await principal.click('#password-settings .action-primary');
  };
  await nova('', 'SECRETA-1', 'SECRETA-2'); await apareceu('#pw-result', '^Informe e confirme');
  await nova('', 'SECRETA-1'); await apareceu('#pw-result', '^Proteção atualizada');
  await principal.locator('#pw-lock').waitFor();
  await foto(principal, '15-senha');
  // O app atual abre com o arquivo gravado aqui: a volta também funciona.
  const copia = path.join(dados, 'copia.json');
  fs.copyFileSync(arquivoDaSenha, copia);
  require(path.join(raiz, 'src/password-lock.js')).passwordLock(copia).unlock('SECRETA-1');
  await principal.fill('#pw-current', 'rascunho SECRETA');
  await principal.evaluate(() => { document.querySelector('#remote-secret').value = 'rascunho SECRETA'; });
  await principal.click('#pw-lock'); await quieto(principal);
  assert.deepEqual(await principal.evaluate(() => ['#pw-current', '#pw-new', '#remote-secret'].map(s => document.querySelector(s).value)), ['', '', ''], 'travar apaga os rascunhos');
  assert.match(await principal.evaluate(() => window.poke.command('state').catch(e => e.message)), /^Aplicativo bloqueado\.$/);
  // Os pedidos novos também não passam, e a janela pedida pela bandeja não leva nada das contas às telas.
  for (const [nome, valor] of [['profile-apply', 'Noite'], ['profile-undo'], ['release-notes-dismiss'], ['problem-report-copy'], ['report-toggle'], ['schedule-save', { id: 0, pref: { enabled: false, ranges: [] } }]]) {
    assert.equal(await principal.evaluate(([n, v]) => window.poke.command(n, v).catch(e => e.message), [nome, valor]), 'Aplicativo bloqueado.', nome);
  }
  const travado = await mandar({ mostrar: true });
  assert.deepEqual(travado.efeitos, ['MostrarJanela', 'FocarTela(Bloqueio)']);
  assert.deepEqual(Object.values(travado.telas).filter(Boolean), [{ locked: true }]);
  await foto(porta, '16-travado');
  const abrirCom = async senha => { await porta.fill('#unlock-input', senha); await porta.click('#unlock-form button'); };
  await abrirCom('SECRETA-errada');
  await porta.waitForFunction(() => document.querySelector('#unlock-error').textContent === 'Senha incorreta. Aguarde 1 s.');
  assert.equal(await porta.inputValue('#unlock-input'), '');
  await foto(porta, '17-senha-errada');
  await mandar({ passar: 60000 });
  await abrirCom('SECRETA-1');
  await porta.waitForFunction(() => document.querySelector('#unlock-error').textContent === '');
  await principal.waitForFunction(() => window.poke.command('state').then(s => s.passwordLock.enabled, () => false));
  await principal.fill('#pw-current', 'SECRETA-1'); await principal.click('#pw-remove'); await apareceu('#pw-result', '^Proteção atualizada');
  assert.equal(fs.existsSync(arquivoDaSenha), false);
  for (const p of [principal, porta]) assert.ok(!(await p.evaluate(() => document.documentElement.outerHTML)).includes('SECRETA'));

  for (const [t, p] of Object.entries(paginas)) assert.deepEqual(await p.evaluate(() => window.__pokeErros), [], t);
}));

// A /hunt pelas telas reais, com o Rust de verdade e um Chrome de mentira na pasta de dados. Duas aberturas na mesma pasta:
// na primeira o navegador das contas nasce sem extensões (nada importado), e ligar pede para reabrir; na segunda, ligar e
// desligar por conta funcionam, no painel da /hunt e no "Por conta". O WebView2 de verdade fica para a CI do Windows.
test('a /hunt: importar, reabrir, ligar e desligar por conta e remover, pelas telas', { skip, timeout: 300000 }, async () => {
  const dados = fs.mkdtempSync(path.join(os.tmpdir(), 'telas-hunt-'));
  const salvo = () => JSON.parse(fs.readFileSync(path.join(dados, 'preferences.json'), 'utf8'));
  const ID = 'mhnplloljgchpfpcpbhmcokmnefodjnh';
  const pasta = path.join(dados, 'navegadores/LOCALAPPDATA/Google/Chrome/User Data/Default/Extensions', ID, '1.0.36_0');
  fs.mkdirSync(path.join(pasta, 'src'), { recursive: true });
  fs.writeFileSync(path.join(pasta, 'manifest.json'), JSON.stringify({ update_url: 'https://clients2.google.com/service/update2/crx', manifest_version: 3,
    name: '/hunt for PokeIdle', version: '1.0.36', content_scripts: [{ matches: ['https://pokeidle.io/*'], js: ['src/hook.js'], world: 'MAIN', run_at: 'document_start' }] }));
  fs.writeFileSync(path.join(pasta, 'src/hook.js'), '// de mentira');
  const abrirHunt = async (principal, pedir) => {
    await pedir('tela-trilho', 'open-section', 'settings'); await quieto(principal);
    await principal.click('[data-panel="hunt-panel"]'); await quieto(principal);
  };
  const estado = (p, s) => p.evaluate(s => document.querySelector(s).textContent, s);
  try {
    await abrirTudo(async ({ pedir, principal, proibido }) => {
      await principal.evaluate(() => document.querySelector('#setup-skip')?.click()); await quieto(principal);
      await abrirHunt(principal, pedir);
      assert.equal(await principal.locator('#hunt-panel').isVisible(), true);
      const aviso = await estado(principal, '#hunt-aviso');
      for (const t of ['página do jogo', 'login', 'servidor do autor', 'Vem desligada']) assert.ok(aviso.includes(t), t);
      assert.equal(await estado(principal, '#hunt-version'), 'não importada');
      assert.equal(await principal.locator('#hunt-accounts-card').isVisible(), false);
      assert.equal(await principal.locator('#hunt-remove').isVisible(), false);
      assert.equal(await principal.locator('#hunt-folder').count(), 0, 'sem o botão da pasta escolhida');
      assert.equal(await principal.evaluate(() => window.poke.command('hunt-folder').then(() => 'ACEITOU', e => e.message)), proibido);
      await foto(principal, '20-hunt-nao-importada');
      // O Sniper não existe: nem o pedido dele, nem a atualização sozinha da /hunt.
      for (const n of ['sniper-import', 'sniper-enabled', 'hunt-auto-update']) {
        assert.equal(await principal.evaluate(n => window.poke.command(n, n === 'sniper-enabled' ? { id: 0, enabled: true } : undefined).then(() => 'ACEITOU', e => e.message), n), proibido, n);
      }
      await principal.click('#hunt-import');
      await principal.waitForFunction(() => document.querySelector('#hunt-version').textContent === 'v1.0.36');
      const msg = await estado(principal, '#hunt-status');
      assert.match(msg, /^v1\.0\.36 importada de Google Chrome \(Default\)\. Para ligar nas contas, feche e abra o app/);
      assert.deepEqual(salvo().hunt.enabled, [false, false, false, false]);
      await principal.locator('#hunt-conta-1').evaluate(e => e.click()); await quieto(principal);
      await principal.waitForFunction(() => /feche e abra o app/.test(document.querySelector('#hunt-status').textContent) && !document.querySelector('#hunt-conta-1').checked);
      assert.deepEqual(salvo().hunt.enabled, [false, false, false, false], 'ligar sem reabrir não grava');
      await foto(principal, '21-hunt-importada-reabrir');
    }, dados);
    await abrirTudo(async ({ pedir, mandar, principal }) => {
      await abrirHunt(principal, pedir);
      assert.equal(await estado(principal, '#hunt-version'), 'v1.0.36');
      assert.equal(await estado(principal, '#hunt-status'), 'Falta ligar: marque as contas em que deve rodar.');
      const efeitos = [];
      aoResponder = r => efeitos.push(...r.efeitos.filter(e => /^(AcertarExtensoes|Recarregar)/.test(e)));
      await principal.locator('#hunt-conta-1').evaluate(e => e.click());
      await principal.waitForFunction(() => document.querySelector('#hunt-conta-1 ~ small').textContent === 'carregada nesta conta');
      assert.equal(await principal.isChecked('#hunt-conta-1'), true);
      assert.deepEqual(salvo().hunt.enabled, [false, true, false, false]);
      assert.ok(efeitos.some(e => e.startsWith('AcertarExtensoes { conta: 1,') && e.includes('hunt-for-pokeidle')), efeitos.join(' | '));
      assert.ok(efeitos.includes('Recarregar { conta: 1, sem_cache: false }'), efeitos.join(' | '));
      assert.ok(!efeitos.some(e => /conta: [023],.*hunt-for-pokeidle/.test(e)), 'só a conta 2 recebe a /hunt');
      await foto(principal, '22-hunt-ligada-conta-2');
      // No painel "Por conta", com a conta 2 escolhida: o interruptor mostra e desliga só ela.
      await pedir('tela-trilho', 'open-section', 'settings'); await principal.click('[data-panel="account-panel"]'); await quieto(principal);
      await principal.click('#pa-picker > :nth-child(2)'); await quieto(principal);
      assert.equal(await principal.isChecked('#rust-hunt-conta'), true);
      assert.equal(await estado(principal, '#rust-hunt-conta-nota'), 'carregada nesta conta');
      await principal.click('#pa-picker > :nth-child(1)'); await quieto(principal);
      assert.equal(await principal.isChecked('#rust-hunt-conta'), false);
      await principal.click('#pa-picker > :nth-child(2)'); await quieto(principal);
      await principal.locator('#rust-hunt-conta').evaluate(e => e.click());
      await principal.waitForFunction(() => !document.querySelector('#rust-hunt-conta').checked && document.querySelector('#rust-hunt-conta-nota').textContent === 'desligada');
      assert.deepEqual(salvo().hunt.enabled, [false, false, false, false]);
      await foto(principal, '23-hunt-por-conta');
      // A reprodução da revisão de 29/12: ligada na conta 2, a origem muda só no comentário e se importa de novo. A cópia nova
      // não herda a escolha: volta desligada, e nenhuma conta recebe carga dela.
      await abrirHunt(principal, pedir);
      await principal.locator('#hunt-conta-1').evaluate(e => e.click());
      await principal.waitForFunction(() => document.querySelector('#hunt-conta-1 ~ small').textContent === 'carregada nesta conta');
      fs.writeFileSync(path.join(pasta, 'src/hook.js'), '// de mentira, B');
      efeitos.length = 0;
      await principal.click('#hunt-import');
      await principal.waitForFunction(() => /^Atualizado|importada/.test(document.querySelector('#hunt-status').textContent) || /Falta ligar/.test(document.querySelector('#hunt-status').textContent));
      await principal.waitForFunction(() => !document.querySelector('#hunt-conta-1').checked);
      assert.deepEqual(salvo().hunt.enabled, [false, false, false, false]);
      assert.ok(!efeitos.some(e => /^AcertarExtensoes.*hunt-for-pokeidle/.test(e)), efeitos.join(' | '));
      assert.ok(efeitos.includes('Recarregar { conta: 1, sem_cache: false }'), 'a conta 2 recarrega sem a cópia anterior: ' + efeitos.join(' | '));
      // Remover pede confirmação (dois cliques), e tira a cópia do disco.
      await abrirHunt(principal, pedir);
      await principal.click('#hunt-remove'); await quieto(principal);
      assert.equal(await estado(principal, '#hunt-version'), 'v1.0.36', 'o primeiro clique só arma a confirmação');
      await principal.click('#hunt-remove');
      await principal.waitForFunction(() => document.querySelector('#hunt-version').textContent === 'não importada');
      assert.equal(fs.existsSync(path.join(dados, 'extensoes/hunt-for-pokeidle')), false);
      assert.match(await estado(principal, '#hunt-status'), /removida do app\./);
      aoResponder = undefined;
      void mandar;
    }, dados);
  } finally { aoResponder = undefined; fs.rmSync(dados, { recursive: true, force: true }); }
});
