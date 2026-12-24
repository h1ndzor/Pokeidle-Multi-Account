'use strict';
// Avalia os resultados da prova fase 0 e publica anotações da CI (::notice/::warning/::error) e resumo.
// Uso: node avaliar.cjs [--falhar] [--resumo arquivo.md] [--grupos=g1,g2] <pasta-cenário>...
// Cada pasta tem execucao.json, servidor.json, rodada{1,2}/resultado.json, rodada{1,2}/janela.json e
// rodada2/memoria.json (gerados por rodar-cenario.ps1).
// Regra do veredito: só "confirmado" (e "medido", na memória) passa. Parcial, refutado, ausente ou inválido
// reprova com --falhar. O cenário de controle (-padrao) só fica dispensado do item 4.
// --grupos: grupos de pareamento de memória obrigatórios (Tauri e Electron alternados na mesma VM).
const fs = require('node:fs');
const path = require('node:path');

const CONFIRMADO = 'confirmado', PARCIAL = 'parcial', REFUTADO = 'refutado', NAO = 'não confirmado', MEDIDO = 'medido';
const ITENS = {
  execucao: '0. Execução limpa (códigos de saída, erros, rodadas)',
  isolamento: '1. 4 contas com armazenamento isolado',
  extensao: '2. Extensão MV3 em cada conta',
  injecaoWs: '3. Script injetado + quadros de WebSocket pelo CDP',
  oculta: '4. Contas rodando com a janela oculta/minimizada',
  memoria: '5. Memória medida (todos os processos)'
};
const FUNCIONAIS = ['execucao', 'isolamento', 'extensao', 'injecaoWs', 'oculta'];
const CONTAS = ['1', '2', '3', '4'];
const ID_EXTENSAO = /^[a-p]{32}$/;
// Ritmo esperado: timer de 100 ms (10/s), ping de 1 s e tick do servidor de 1 s. Aceita 80–85% por folga da CI.
const MIN_TICKS_S = 8, MIN_ENVIO_S = 0.85, MIN_RECEBE_S = 0.85;
// Por janela de 10 s do relógio monotônico da página: mesmo piso, sem média que esconda um trecho parado.
const JANELA_MS = 10000, MIN_TICKS_JANELA = 80, MIN_WS_JANELA = 8;
const APOS_MS = 300000; // o corte intenso do Chromium começa depois de 5 min oculta
const MIN_FRACAO_OCULTA = 0.9; // duração monotônica efetiva mínima em relação ao pedido
const MAX_BORDA_AMOSTRA_MS = 20000, MAX_INTERVALO_AMOSTRA_MS = 30000; // amostras do estado nativo da janela
const MIN_ESPERA_PROMESSA_MS = 150; // a promessa do relatório espera um setTimeout de 200 ms
const FOLGA_QUADROS = 3; // diferença máxima entre CDP e página, e quadros em trânsito até o servidor
const FOLGA_FIM_QUADROS = 60; // pings que ainda chegam ao servidor entre a última foto e o fim do app
const FOTOS = ['visivel', 'antesOcultar', 'oculta'];
const MIN_PARES = 2; // pares Tauri/Electron por grupo para haver dispersão
const LIMITE_DECISAO = 0.7; // critério de decisão da fase 1 (informativo; não é teste da CI)

function lerJson(arquivo) {
  try { return JSON.parse(fs.readFileSync(arquivo, 'utf8').replace(/^\uFEFF/, '')); } catch { return null; }
}

function carregar(pasta) {
  return {
    pasta,
    execucao: lerJson(path.join(pasta, 'execucao.json')),
    servidor: lerJson(path.join(pasta, 'servidor.json')),
    r1: lerJson(path.join(pasta, 'rodada1', 'resultado.json')),
    r2: lerJson(path.join(pasta, 'rodada2', 'resultado.json')),
    janela: lerJson(path.join(pasta, 'rodada2', 'janela.json')),
    memoria: lerJson(path.join(pasta, 'rodada2', 'memoria.json'))
  };
}

const rel = foto => foto?.pagina?.relatorio ?? null;
const num = v => typeof v === 'number' && Number.isFinite(v);
const r2c = n => Math.round(n * 100) / 100;
const lista = arr => Array.isArray(arr) ? arr : [];

// Junta conferências nomeadas; devolve as que falharam.
function conferir(checagens) { return checagens.filter(([, ok]) => !ok).map(([nome]) => nome); }
function resumoFalhas(falhas, max = 6) {
  if (!falhas.length) return '';
  return falhas.slice(0, max).join('; ') + (falhas.length > max ? `; +${falhas.length - max}` : '');
}

const inteiro = v => Number.isInteger(v) && v >= 0;
const pidValido = v => Number.isInteger(v) && v > 0;
const mesmoTexto = (a, b) => typeof a === 'string' && a !== '' && a === b;

// Cada foto tem de ser da própria conta e desta rodada: a página diz os dois (número da conta e nonce).
function identidadeFoto(c, foto, r) {
  const p = rel(c[foto]);
  if (!p) return `sem relatório (${foto})`;
  if (String(p.conta) !== String(c.conta)) return `a página diz ser a conta ${p.conta} (${foto})`;
  if (!mesmoTexto(p.nonce, r.nonce)) return `foto de outra rodada (${foto})`;
  return null;
}

// Quatro contas com números 1–4, sem repetir.
function contasCertas(r) {
  const ids = lista(r?.contas).map(c => String(c?.conta));
  return ids.length === 4 && [...ids].sort().join(',') === CONTAS.join(',');
}

function itemExecucao(d) {
  const e = d.execucao;
  if (!e) return { veredito: NAO, detalhe: 'sem execucao.json' };
  const rodadas = lista(e.rodadas);
  const f = [];
  if (e.servidor !== 'ok') f.push(`servidor sintético: ${e.servidor ?? 'sem registro'}`);
  if (rodadas.length !== 2 || rodadas[0]?.rodada !== 1 || rodadas[1]?.rodada !== 2) f.push(`rodadas registradas: ${rodadas.length} (esperado 1 e 2)`);
  for (const r of rodadas) {
    if (r.codigo !== 0) f.push(`rodada ${r.rodada}: código de saída ${JSON.stringify(r.codigo)}`);
    if (r.resultado !== true) f.push(`rodada ${r.rodada}: sem resultado.json`);
    if (r.vigia === true) f.push(`rodada ${r.rodada}: vigia estourou`);
    if (r.erroApp === true) f.push(`rodada ${r.rodada}: o app gravou erro`);
    if (typeof r.nonce !== 'string' || !r.nonce) f.push(`rodada ${r.rodada}: sem nonce`);
  }
  if (rodadas.length === 2 && rodadas[0].nonce === rodadas[1].nonce) f.push('o nonce se repetiu entre as rodadas');
  for (const [k, r] of [[1, d.r1], [2, d.r2]]) {
    if (!r) { f.push(`rodada ${k}: resultado ausente ou ilegível`); continue; }
    if (r.rodada !== k) f.push(`rodada ${k}: resultado diz rodada ${r.rodada}`);
    if (r.app !== e.app || r.modo !== e.modo || r.isolamento !== e.isolamento) f.push(`rodada ${k}: configuração diferente da pedida (${r.app}/${r.modo}/${r.isolamento})`);
    if (rodadas[k - 1] && r.nonce !== rodadas[k - 1].nonce) f.push(`rodada ${k}: nonce do resultado não é o da rodada`);
    if (!Array.isArray(r.erros)) f.push(`rodada ${k}: sem lista de erros`);
    else if (r.erros.length) f.push(`rodada ${k}: erros do roteiro: ${String(r.erros.slice(0, 2).join(' | ')).slice(0, 200)}`);
  }
  if (d.r2 && num(e.segundosOculta) && d.r2.segundosOculta !== e.segundosOculta) f.push(`rodada 2 oculta por ${d.r2.segundosOculta} s (pedido ${e.segundosOculta})`);
  return f.length ? { veredito: REFUTADO, detalhe: resumoFalhas(f), falhas: f } : { veredito: CONFIRMADO, detalhe: 'as 2 rodadas saíram com código 0, com resultado, nonce próprio e sem erros' };
}

function itemIsolamento(d) {
  if (!d.r1 || !d.r2) return { veredito: NAO, detalhe: 'faltou resultado de alguma rodada' };
  const f = [];
  for (const [k, r] of [[1, d.r1], [2, d.r2]]) {
    if (!contasCertas(r)) { f.push(`rodada ${k}: contas ${JSON.stringify(lista(r.contas).map(c => c?.conta))} (esperado 1–4, sem repetir)`); continue; }
    for (const c of r.contas) {
      for (const foto of FOTOS) {
        const falha = identidadeFoto(c, foto, r);
        if (falha) f.push(`rodada ${k} conta ${c.conta}: ${falha}`);
      }
    }
  }
  if (f.length) return { veredito: REFUTADO, detalhe: resumoFalhas(f), falhas: f };
  const k = c => String(c.conta);
  const agora = r => r.contas.every(c => { const p = rel(c.visivel); return p?.agora?.ls === k(c) && p?.agora?.cookie === k(c); });
  const atual = agora(d.r1) && agora(d.r2);
  const limpoNa1 = d.r1.contas.every(c => { const p = rel(c.visivel); return p?.antes?.ls === null && p?.antes?.cookie === null; });
  const persistiuLs = d.r2.contas.every(c => rel(c.visivel)?.antes?.ls === k(c));
  const persistiuCookie = d.r2.contas.every(c => rel(c.visivel)?.antes?.cookie === k(c));
  // Topologia anunciada: modo perfil = um só navegador WebView2; modo diretório = um por conta.
  let topologia = true, textoTopologia = 'n/a (Electron)';
  if (d.r2.app === 'tauri') {
    const pids = d.r2.contas.map(c => c.motor?.pidNavegador);
    const distintos = new Set(pids).size;
    const esperado = d.r2.isolamento === 'diretorio' ? 4 : 1;
    topologia = pids.every(p => Number.isInteger(p) && p > 0) && distintos === esperado;
    textoTopologia = `${distintos} navegador(es) WebView2 (esperado ${esperado})`;
  }
  const detalhe = `contas 1–4 nas 2 rodadas, página atual=${atual}, rodada 1 começou limpa=${limpoNa1}, persistiu entre rodadas (localStorage=${persistiuLs}, cookie=${persistiuCookie}), topologia: ${textoTopologia}`;
  if (atual && limpoNa1 && persistiuLs && persistiuCookie && topologia) return { veredito: CONFIRMADO, detalhe };
  if (atual && limpoNa1 && topologia) return { veredito: PARCIAL, detalhe: detalhe + ' (isolado, mas sem persistência entre execuções)' };
  return { veredito: REFUTADO, detalhe };
}

// Carga da extensão, content script, service worker, storage e cockpit, com o nonce DESTA rodada e o mesmo ID em
// todos os pontos (carga, DOM, cockpit, URL do cockpit). Confere as duas rodadas: instalação e reabertura.
function itemExtensao(d) {
  if (!d.r1 || !d.r2) return { veredito: NAO, detalhe: 'faltou resultado de alguma rodada' };
  const f = [];
  let primeiroErro = null;
  for (const [k, r] of [[1, d.r1], [2, d.r2]]) {
    if (!contasCertas(r)) { f.push(`rodada ${k}: contas inválidas`); continue; }
    const nonce = r.nonce;
    if (typeof nonce !== 'string' || !nonce) { f.push(`rodada ${k}: sem nonce`); continue; }
    for (const c of r.contas) {
      const n = String(c.conta), rot = `rodada ${k} conta ${n}`;
      const e = c.extensao ?? {}, p = rel(c.visivel), sw = p?.ext?.sw, ck = c.cockpit ?? {};
      primeiroErro ??= e.erro || sw?.erro || (ck.ok ? null : ck.erro) || null;
      const id = e.id;
      const falhas = conferir([
        ['carga', e.ok === true && ID_EXTENSAO.test(String(id))],
        ['content script (ID no DOM)', p?.ext?.id === id],
        ['MV3', p?.ext?.mv === '3'],
        ['service worker', sw?.sw === true && sw.conta === n && sw.gravou === true && !sw.erro],
        ['nonce no service worker', sw?.nonce === nonce],
        ['cockpit', ck.ok === true],
        ['ID no cockpit', ck.leitura?.id === id],
        ['URL do cockpit', ck.leitura?.url === `chrome-extension://${id}/cockpit.html`],
        ['chrome.storage da conta', String(ck.leitura?.valor?.conta) === n],
        ['storage desta rodada (nonce)', ck.leitura?.valor?.nonce === nonce]
      ]);
      if (falhas.length) f.push(`${rot}: ${falhas.join(', ')}`);
    }
  }
  if (f.length) return { veredito: REFUTADO, detalhe: resumoFalhas(f, 4) + (primeiroErro ? `; erro: ${String(primeiroErro).slice(0, 160)}` : ''), falhas: f };
  return { veredito: CONFIRMADO, detalhe: 'nas 2 rodadas e 4 contas: carga, content script MV3, service worker e cockpit com o mesmo ID, e o storage lido no cockpit é o gravado nesta rodada (nonce)' };
}

// Injeção antes da primeira instrução da página, espera real de promessa, gesto com controle negativo e quadros
// do socket certo reconciliados nos dois sentidos e nas três fotos (CDP x página) e no total da rodada (servidor).
function itemInjecaoWs(d) {
  if (!d.r2) return { veredito: NAO, detalhe: 'sem resultado da rodada 2' };
  if (!contasCertas(d.r2)) return { veredito: REFUTADO, detalhe: 'contas inválidas na rodada 2' };
  const f = [];
  for (const c of d.r2.contas) {
    const n = String(c.conta), rot = `conta ${n}`;
    const p = rel(c.visivel);
    const ultimo = c.cdp?.oculta ?? {}, ultimaPagina = rel(c.oculta)?.est;
    const amostraDaConta = foto => { try { const a = JSON.parse(c.cdp[foto].amostra); return a.t === 'tick' && a.c === n; } catch { return false; } };
    const coerente = foto => {
      const pg = rel(c[foto])?.est, cd = c.cdp?.[foto];
      if (!pg || !cd) return false;
      const ok = (pag, cdp) => inteiro(pag) && inteiro(cdp) && pag > 0 && Math.abs(cdp - pag) <= FOLGA_QUADROS;
      return ok(pg.wsRecebidos, cd.recebidosJogo) && ok(pg.wsEnviados, cd.enviadosJogo);
    };
    // O servidor conta por rodada (nonce): o que ficou da outra rodada não encobre quadro que não chegou nesta.
    const srv = d.servidor?.rodadas?.[d.r2.nonce]?.[n];
    const entregues = !!srv && inteiro(srv.recebidos) && inteiro(ultimaPagina?.wsEnviados) &&
      srv.recebidos >= ultimaPagina.wsEnviados - FOLGA_QUADROS && srv.recebidos <= ultimaPagina.wsEnviados + FOLGA_FIM_QUADROS;
    const recebidos = !!srv && inteiro(srv.enviados) && inteiro(ultimo.recebidosJogo) &&
      srv.enviados >= ultimo.recebidosJogo && srv.enviados <= ultimo.recebidosJogo + FOLGA_FIM_QUADROS;
    const falhas = conferir([
      ['avaliação com espera de promessa', !!p && num(c.visivel?.pagina?.esperouMs) && c.visivel.pagina.esperouMs >= MIN_ESPERA_PROMESSA_MS],
      ['injetado antes da página', p?.injetado?.noInicio === true && p.injetado.principal === true],
      ['gesto de usuário', c.visivel?.pagina?.gesto === true],
      ['controle sem gesto', c.controleGesto === false],
      ['socket da conta no CDP', (c.cdp?.visivel?.socketsConta ?? 0) >= 1],
      ['quadros recebidos/enviados no CDP', (c.cdp?.visivel?.recebidosJogo ?? 0) > 0 && (c.cdp?.visivel?.enviadosJogo ?? 0) > 0],
      ['amostra do quadro da conta', FOTOS.every(amostraDaConta)],
      ['sem quadro de outra conta ou fora do formato', ultimo.fora === 0 && ultimaPagina?.wsContaErrada === 0],
      ['sem sequência repetida', ultimo.duplicados === 0],
      ...FOTOS.map(foto => [`CDP coerente com a página (${foto})`, coerente(foto)]),
      [`servidor recebeu os envios desta rodada (${srv?.recebidos ?? '?'} de ${ultimaPagina?.wsEnviados ?? '?'})`, entregues],
      [`servidor enviou o que a conta recebeu nesta rodada (${srv?.enviados ?? '?'} para ${ultimo.recebidosJogo ?? '?'})`, recebidos]
    ]);
    if (falhas.length) f.push(`${rot}: ${falhas.join(', ')}`);
  }
  if (f.length) return { veredito: REFUTADO, detalhe: resumoFalhas(f, 4), falhas: f };
  return { veredito: CONFIRMADO, detalhe: 'injetado antes da 1ª instrução, promessa adiada esperada, gesto com controle negativo, quadros só do socket da conta, sem duplicados, iguais na página e no CDP nas 3 fotos e coerentes com o total do servidor na rodada' };
}

// Janelas de 10 s inteiras entre dois instantes do mesmo relógio monotônico; a que não existe teve zero atividade.
function janelasInteiras(mapa, deMs, ateMs, campos) {
  const saida = [];
  for (let k = Math.ceil(deMs / JANELA_MS); k <= Math.floor(ateMs / JANELA_MS) - 1; k++) {
    const j = { k, inicioS: r2c((k * JANELA_MS - deMs) / 1000) };
    for (const campo of campos) { const v = mapa?.[k]?.[campo]; j[campo] = inteiro(v) ? v : 0; }
    saida.push(j);
  }
  return saida;
}

function taxas(c, segundosPedidos) {
  const a = rel(c.antesOcultar), b = rel(c.oculta);
  const ca = c.cdp?.antesOcultar, cb = c.cdp?.oculta;
  if (!a || !b || !ca || !cb || !num(a.monoMs) || !num(b.monoMs) || !num(ca.monoMs) || !num(cb.monoMs)) return null;
  const dt = (b.monoMs - a.monoMs) / 1000, dtHost = (cb.monoMs - ca.monoMs) / 1000;
  if (!(dt > 0) || !(dtHost > 0)) return null;
  if (![a, b].every(p => ['ticks', 'wsEnviados', 'wsRecebidos'].every(k => inteiro(p.est?.[k]))) || ![ca, cb].every(x => inteiro(x.recebidosJogo) && inteiro(x.enviadosJogo))) return null;
  const porJanela = janelasInteiras(b.est.janelas, a.monoMs, b.monoMs, ['t', 'r', 'e']);
  const porJanelaCdp = janelasInteiras(cb.janelas, ca.monoMs, cb.monoMs, ['r', 'e']);
  const ruins = porJanela.filter(j => j.t < MIN_TICKS_JANELA || j.r < MIN_WS_JANELA || j.e < MIN_WS_JANELA);
  const ruinsCdp = porJanelaCdp.filter(j => j.r < MIN_WS_JANELA || j.e < MIN_WS_JANELA);
  return {
    segundos: r2c(dt), segundosHost: r2c(dtHost),
    duracaoOk: dt >= MIN_FRACAO_OCULTA * segundosPedidos && Math.abs(dt - dtHost) <= Math.max(2, 0.05 * dt),
    ticksS: r2c((b.est.ticks - a.est.ticks) / dt),
    envioS: r2c((b.est.wsEnviados - a.est.wsEnviados) / dt),
    recebePaginaS: r2c((b.est.wsRecebidos - a.est.wsRecebidos) / dt),
    recebeS: r2c((cb.recebidosJogo - ca.recebidosJogo) / dtHost),
    envioCdpS: r2c((cb.enviadosJogo - ca.enviadosJogo) / dtHost),
    janelas: porJanela.length, janelasRuins: ruins.length, primeiraRuim: ruins[0] ?? null,
    janelasCdp: porJanelaCdp.length, janelasRuinsCdp: ruinsCdp.length, primeiraRuimCdp: ruinsCdp[0] ?? null,
    aposCincoMin: porJanela.filter(j => j.inicioS * 1000 >= APOS_MS).length,
    visibilidade: b.visibilidade
  };
}

// Trecho oculto segundo o app (relógio de parede da mesma máquina): da 1ª foto antes de ocultar à última com a
// janela oculta. As amostras do Windows têm de cobrir ESTE trecho, que é onde o ritmo é medido.
function trechoOculto(r) {
  const de = lista(r?.contas).map(c => c?.antesOcultar?.hostMs), ate = lista(r?.contas).map(c => c?.oculta?.hostMs);
  if (!de.length || ![...de, ...ate, r.ocultouMs].every(num)) return null;
  const t = { deMs: Math.max(...de), ocultouMs: r.ocultouMs, ateMs: Math.max(...ate) };
  return t.deMs <= t.ocultouMs && t.ocultouMs < t.ateMs ? t : null;
}

// Estado nativo da janela lido pelo PowerShell no Windows (não pelo app): controle positivo com a janela visível
// e amostras a cada ~10 s cobrindo todo o trecho oculto. Sem tempo válido em todas as amostras não há cobertura.
function conferirJanela(j, r, segundosPedidos) {
  if (!j) return ['estado nativo da janela não medido (sem janela.json)'];
  const f = [], minimizada = r.modo === 'minimizada';
  const lida = w => typeof w?.visivel === 'boolean' && typeof w?.minimizada === 'boolean';
  const condicao = w => lida(w) && (minimizada ? w.minimizada : !w.visivel);
  const trecho = trechoOculto(r);
  if (!trecho) f.push('o app não registrou quando a janela ficou oculta');
  const ctl = j.controle;
  if (!lista(ctl?.janelas).length) f.push('controle: janela não encontrada no Windows com ela visível');
  else if (!ctl.janelas.every(w => lida(w) && w.visivel && !w.minimizada)) f.push('controle: o Windows não a viu visível antes de ocultar');
  if (!num(ctl?.ms) || (trecho && !(ctl.ms <= trecho.ocultouMs))) f.push('controle: sem horário anterior à ocultação');
  const am = lista(j.amostras);
  if (!am.length) return [...f, 'nenhuma amostra do estado nativo com a janela oculta'];
  const semJanela = am.filter(a => !lista(a?.janelas).length).length;
  const fora = am.filter(a => lista(a?.janelas).length && !a.janelas.every(condicao)).length;
  if (semJanela) f.push(`${semJanela} amostra(s) sem a janela`);
  if (fora) f.push(`${fora} de ${am.length} amostra(s) com a janela ${minimizada ? 'não minimizada' : 'visível'} no Windows`);
  if (!num(j.ocultouMs) || !num(j.reexibirMs)) return [...f, 'marcadores de ocultação não vistos'];
  const ms = am.map(a => a?.ms);
  if (!ms.every(num)) return [...f, `${ms.filter(v => !num(v)).length} amostra(s) sem horário: cobertura não demonstrada`];
  if (ms.some((v, i) => i > 0 && v <= ms[i - 1])) f.push('amostras fora de ordem ou repetidas');
  if (ms[0] < j.ocultouMs || ms[ms.length - 1] > j.reexibirMs) f.push('amostras fora do trecho oculto');
  if (ms.some((v, i) => i > 0 && v - ms[i - 1] > MAX_INTERVALO_AMOSTRA_MS)) f.push('buraco de mais de 30 s entre amostras');
  if (j.reexibirMs - j.ocultouMs < MIN_FRACAO_OCULTA * segundosPedidos * 1000) f.push(`janela ficou oculta só ${r2c((j.reexibirMs - j.ocultouMs) / 1000)} s no Windows`);
  const de = trecho ? Math.min(j.ocultouMs, trecho.ocultouMs) : j.ocultouMs, ate = trecho ? Math.max(j.reexibirMs, trecho.ateMs) : j.reexibirMs;
  if (ms[0] - de > MAX_BORDA_AMOSTRA_MS || ate - ms[ms.length - 1] > MAX_BORDA_AMOSTRA_MS) f.push('amostras não cobrem o começo/fim do trecho oculto');
  return f;
}

function itemOculta(d) {
  if (!d.r2) return { veredito: NAO, detalhe: 'sem resultado da rodada 2' };
  if (!contasCertas(d.r2)) return { veredito: REFUTADO, detalhe: 'contas inválidas na rodada 2' };
  const pedidos = num(d.r2.segundosOculta) ? d.r2.segundosOculta : (d.execucao?.segundosOculta ?? 0);
  const fJanela = conferirJanela(d.janela, d.r2, pedidos);
  const identidade = d.r2.contas.flatMap(c => ['antesOcultar', 'oculta'].map(foto => [c, identidadeFoto(c, foto, d.r2)])).filter(([, falha]) => falha).map(([c, falha]) => `conta ${c.conta}: ${falha}`);
  const t = d.r2.contas.map(c => taxas(c, pedidos));
  if (t.some(x => !x)) return { veredito: REFUTADO, detalhe: ['não foi possível ler as contas com a janela oculta', ...identidade, ...fJanela].join('; '), taxas: t };
  const pior = {
    ticksS: Math.min(...t.map(x => x.ticksS)), envioS: Math.min(...t.map(x => x.envioS)),
    recebeS: Math.min(...t.map(x => x.recebeS)), envioCdpS: Math.min(...t.map(x => x.envioCdpS)), recebePaginaS: Math.min(...t.map(x => x.recebePaginaS))
  };
  const segundos = Math.min(...t.map(x => x.segundos));
  const fRitmo = [...identidade, ...conferir([
    [`duração monotônica efetiva ${segundos} s (pedido ${pedidos} s) coerente entre página e host`, t.every(x => x.duracaoOk)],
    [`timer 100 ms ${pior.ticksS}/s`, pior.ticksS >= MIN_TICKS_S],
    [`ping enviado na página ${pior.envioS}/s`, pior.envioS >= MIN_ENVIO_S],
    [`ping enviado no CDP ${pior.envioCdpS}/s`, pior.envioCdpS >= MIN_ENVIO_S],
    [`quadros recebidos no CDP ${pior.recebeS}/s`, pior.recebeS >= MIN_RECEBE_S],
    [`quadros recebidos na página ${pior.recebePaginaS}/s`, pior.recebePaginaS >= MIN_RECEBE_S],
    ['janelas de 10 s no trecho oculto', t.every(x => x.janelas >= 1 && x.janelasCdp >= 1)],
    [`janelas de 10 s abaixo do piso na página (${t.reduce((s, x) => s + x.janelasRuins, 0)})`, t.every(x => x.janelasRuins === 0)],
    [`janelas de 10 s abaixo do piso no CDP (${t.reduce((s, x) => s + x.janelasRuinsCdp, 0)})`, t.every(x => x.janelasRuinsCdp === 0)]
  ])];
  const cobriuApos5 = t.every(x => x.aposCincoMin >= 1);
  const vis = [...new Set(t.map(x => x.visibilidade))].join('/');
  const detalhe = `${d.r2.modo}, ${segundos} s: pior conta timer=${pior.ticksS}/s (10), ping=${pior.envioS}/s na página e ${pior.envioCdpS}/s no CDP (1), recebidos=${pior.recebePaginaS}/s na página e ${pior.recebeS}/s no CDP (1), ` +
    `${Math.min(...t.map(x => x.janelas))} janelas de 10 s, ${Math.min(...t.map(x => x.aposCincoMin))} após 5 min, visibilityState=${vis}` +
    (fJanela.length || fRitmo.length ? `; falhou: ${resumoFalhas([...fJanela, ...fRitmo])}` : '; estado nativo conferido no Windows');
  if (fJanela.length || fRitmo.length) return { veredito: REFUTADO, detalhe, taxas: t, pior, segundos, falhas: [...fJanela, ...fRitmo] };
  if (!cobriuApos5) return { veredito: PARCIAL, detalhe: detalhe + '; o trecho após 5 min (corte intenso do Chromium) não foi coberto', taxas: t, pior, segundos };
  return { veredito: CONFIRMADO, detalhe, taxas: t, pior, segundos };
}

// Medição válida: inventário sem erro do motor, com a raiz e todos os PIDs conhecidos, um registro completo por
// processo e totais que batem com a soma dos registros. Qualquer falta = cobertura não demonstrada (não medido).
function medicaoValida(x, d) {
  if (!x) return ['medição ausente'];
  if (x.erro) return [String(x.erro)];
  const itens = lista(x.itens), esperados = lista(x.esperados);
  const pids = new Set(itens.map(i => i?.pid));
  const soma = campo => itens.reduce((s, i) => s + i[campo], 0);
  const registros = itens.length > 0 && itens.every(i => pidValido(i?.pid) && num(i.wsPrivado) && i.wsPrivado > 0 && num(i.privado) && i.privado > 0);
  // PIDs que têm de estar na lista do motor: os navegadores que as contas do Tauri informaram; no Electron, a raiz.
  const conhecidos = d.r2?.app === 'tauri' ? lista(d.r2.contas).map(c => c?.motor?.pidNavegador) : [x.raizPid];
  const foraDoMotor = [...new Set(conhecidos)].filter(p => !pidValido(p) || !esperados.includes(p));
  const foraDosItens = [...new Set([x.raizPid, ...esperados])].filter(p => !pids.has(p));
  return conferir([
    [`o motor não listou todos os processos: ${Array.isArray(x.errosMotor) ? x.errosMotor.slice(0, 2).join(' | ').slice(0, 160) : 'sem registro de erros'}`, Array.isArray(x.errosMotor) && x.errosMotor.length === 0],
    [`processo raiz ${x.raizPid} não é o do app (${d.r2?.pid})`, pidValido(x.raizPid) && x.raizPid === d.r2?.pid],
    ['lista de processos do motor', esperados.length >= 1 && esperados.every(pidValido)],
    [`PIDs conhecidos fora da lista do motor: ${JSON.stringify(foraDoMotor)}`, conhecidos.length >= 1 && foraDoMotor.length === 0],
    [`processos do motor fora da medição: ${JSON.stringify(lista(x.faltando))}`, Array.isArray(x.faltando) && x.faltando.length === 0],
    [`processos sem registro individual: ${JSON.stringify(foraDosItens)}`, foraDosItens.length === 0],
    [`processos=${x.processos}, registros=${itens.length}, PIDs distintos=${pids.size}`, Number.isInteger(x.processos) && x.processos >= 2 && x.processos === itens.length && pids.size === itens.length],
    [`processos sem privado-WS: ${JSON.stringify(lista(x.semPrivado))}`, Array.isArray(x.semPrivado) && x.semPrivado.length === 0],
    ['registro de processo sem memória', registros],
    [`soma privado-WS=${x.wsPrivadoBytes}`, num(x.wsPrivadoBytes) && x.wsPrivadoBytes > 0 && registros && x.wsPrivadoBytes === soma('wsPrivado')],
    [`soma commit=${x.privadoBytes}`, num(x.privadoBytes) && registros && x.privadoBytes === soma('privado')]
  ]);
}

function itemMemoria(d) {
  const m = d.memoria;
  if (!m) return { veredito: NAO, detalhe: 'medição ausente' };
  const f = [...medicaoValida(m.visivel, d).map(s => `visível: ${s}`), ...medicaoValida(m.oculta, d).map(s => `oculta: ${s}`)];
  // Cada medição tem de ter terminado no próprio trecho: a visível antes de ocultar, a oculta antes da última foto oculta.
  const t = trechoOculto(d.r2);
  if (!t || !num(m.visivel?.emMs) || !(m.visivel.emMs <= t.ocultouMs)) f.push('visível: sem prova de que foi medida antes de ocultar');
  if (!t || !num(m.oculta?.emMs) || !(m.oculta.emMs > t.ocultouMs && m.oculta.emMs <= t.ateMs)) f.push('oculta: sem prova de que foi medida com a janela oculta');
  if (f.length) return { veredito: NAO, detalhe: 'medição incompleta: ' + resumoFalhas(f), falhas: f };
  const fmt = x => `${x.wsPrivadoMB} MB privado-WS (commit ${x.privadoMB} MB, ${x.processos} processos, ${lista(x.foraDaArvore).length} fora da árvore do host)`;
  return { veredito: MEDIDO, detalhe: `visível ${fmt(m.visivel)}; oculta ${fmt(m.oculta)}`, visivel: m.visivel, oculta: m.oculta };
}

function avaliarCenario(d) {
  const nome = d.execucao?.cenario || path.basename(d.pasta || '?').replace(/^resultados-/, '');
  const e = d.execucao ?? {};
  return {
    nome, controle: /-padrao$/.test(nome), app: d.r2?.app || e.app || (nome.startsWith('electron') ? 'electron' : 'tauri'), modo: d.r2?.modo || e.modo, isolamento: d.r2?.isolamento || e.isolamento,
    motor: d.r2?.contas?.[0]?.motor?.versao ?? null,
    grupo: e.grupo || null, ordem: e.ordem ?? null,
    condicoes: { modo: e.modo ?? null, segundosOculta: e.segundosOculta ?? null, maquina: e.maquina || null, imagem: e.imagem || null, commit: e.commit || null },
    execucao: e.rodadas ?? null,
    erros: [...lista(d.r1?.erros), ...lista(d.r2?.erros)],
    itens: { execucao: itemExecucao(d), isolamento: itemIsolamento(d), extensao: itemExtensao(d), injecaoWs: itemInjecaoWs(d), oculta: itemOculta(d), memoria: itemMemoria(d) }
  };
}

function estatistica(v) {
  if (!v.length) return null;
  const s = [...v].sort((a, b) => a - b), m = s.length >> 1;
  return { min: s[0], max: s[s.length - 1], mediana: s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2, n: s.length };
}

// Compara Tauri x Electron só DENTRO de um grupo (mesma VM, execuções alternadas, mesma carga e tempos).
// Cada par só entra se os dois lados confirmaram os itens 0–4 (mesma carga funcional) e mediram tudo.
// Razões ficam sem arredondar (o arredondado é só para exibição).
function compararMemoria(avaliados, exigidos = []) {
  const nomesGrupos = [...new Set([...exigidos, ...avaliados.map(a => a.grupo).filter(Boolean)])];
  const grupos = nomesGrupos.map(grupo => {
    const membros = avaliados.filter(a => a.grupo === grupo);
    const ordens = [...new Set(membros.map(a => a.ordem))].sort((x, y) => x - y);
    const pares = ordens.map(ordem => {
      const t = membros.filter(a => a.ordem === ordem && a.app === 'tauri'), e = membros.filter(a => a.ordem === ordem && a.app === 'electron');
      const motivos = [];
      if (t.length !== 1 || e.length !== 1) motivos.push(`par ${ordem}: ${t.length} Tauri e ${e.length} Electron (esperado 1 e 1)`);
      else {
        for (const lado of [t[0], e[0]]) {
          for (const k of FUNCIONAIS) if (lado.itens[k].veredito !== CONFIRMADO) motivos.push(`${lado.nome}: item ${ITENS[k].split('.')[0]} ${lado.itens[k].veredito} (carga não equivalente)`);
          if (lado.itens.memoria.veredito !== MEDIDO) motivos.push(`${lado.nome}: memória ${lado.itens.memoria.veredito}`);
        }
        for (const c of ['modo', 'segundosOculta', 'maquina', 'imagem', 'commit']) {
          const vt = t[0].condicoes[c], ve = e[0].condicoes[c];
          if (vt === null || vt === undefined || vt === '' || vt !== ve) motivos.push(`condição "${c}" diferente ou ausente (${vt} x ${ve})`);
        }
      }
      if (motivos.length) return { ordem, tauri: t[0]?.nome ?? null, electron: e[0]?.nome ?? null, valido: false, motivos };
      const mt = t[0].itens.memoria, me = e[0].itens.memoria;
      return {
        ordem, tauri: t[0].nome, electron: e[0].nome, valido: true,
        razaoVisivel: mt.visivel.wsPrivadoBytes / me.visivel.wsPrivadoBytes,
        razaoOculta: mt.oculta.wsPrivadoBytes / me.oculta.wsPrivadoBytes,
        tauriMB: { visivel: mt.visivel.wsPrivadoMB, oculta: mt.oculta.wsPrivadoMB },
        electronMB: { visivel: me.visivel.wsPrivadoMB, oculta: me.oculta.wsPrivadoMB }
      };
    });
    const validos = pares.filter(p => p.valido);
    const motivos = pares.flatMap(p => p.motivos ?? []);
    if (!membros.length) motivos.push('grupo obrigatório sem nenhum cenário');
    else if (pares.length < MIN_PARES) motivos.push(`só ${pares.length} par(es) (mínimo ${MIN_PARES})`);
    const ok = !motivos.length && validos.length >= MIN_PARES;
    const saida = { grupo, veredito: ok ? MEDIDO : NAO, pares, motivos };
    if (ok) {
      saida.razaoVisivel = estatistica(validos.map(p => p.razaoVisivel));
      saida.razaoOculta = estatistica(validos.map(p => p.razaoOculta));
      saida.criterio = { limite: LIMITE_DECISAO, piorRazaoOculta: saida.razaoOculta.max, atende: saida.razaoOculta.max <= LIMITE_DECISAO, nota: 'critério de decisão, não teste da CI' };
    }
    return saida;
  });
  // Cenários fora de grupo: memória só diagnóstica (rodaram em outra VM ou com outra opção de isolamento).
  const diagnosticos = avaliados.filter(a => !a.grupo && a.itens.memoria.veredito === MEDIDO)
    .map(a => ({ cenario: a.nome, app: a.app, nota: 'medido em VM própria; não comparável com outro cenário' }));
  return { grupos, diagnosticos };
}

const NAO_COMPARAVEL = [
  'Só se compara Tauri x Electron dentro de um grupo: mesma VM, mesma imagem e commit, execuções alternadas (Tauri, Electron, Electron, Tauri), mesma página, extensão, tempos e marcadores.',
  'Grupos diferentes e cenários fora de grupo rodaram em VMs diferentes: não se comparam entre si.',
  'diretorio-oculta (uma pasta e um navegador por conta) e perfil-oculta-padrao (sem anti-throttle) medem outras opções: o número deles não vale para o modo perfil.',
  'A soma é a árvore do processo raiz mais os processos que o motor informa (GetProcessInfos / getAppMetrics), sem repetir; o servidor sintético (Node) fica fora dos dois lados.',
  'A VM da CI não tem GPU real e não representa a máquina de referência; 2 pares por modo mostram mínimo e máximo, não são estatística.',
  'É o motor sozinho com página sintética, não o app inteiro: o processo principal do app (Node, ~100 módulos) não entra.'
];

const escapar = s => String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const fmtRazao = e => e ? `${r2c(e.mediana)}× (mín ${r2c(e.min)}, máx ${r2c(e.max)}, n=${e.n})` : '?';

function anotacoes(avaliados, comparacao) {
  const linhas = [];
  for (const a of avaliados) {
    for (const [chave, item] of Object.entries(a.itens)) {
      const passou = item.veredito === CONFIRMADO || item.veredito === MEDIDO;
      const nivel = passou ? 'notice' : a.controle && chave === 'oculta' ? 'warning' : 'error';
      linhas.push(`::${nivel} title=${escapar(`Fase 0 · ${a.nome} · ${ITENS[chave]}`)}::${escapar(`${item.veredito.toUpperCase()}: ${item.detalhe}`)}`);
    }
  }
  for (const g of comparacao.grupos) {
    if (g.veredito !== MEDIDO) { linhas.push(`::error title=${escapar(`Fase 0 · memória ${g.grupo} (Tauri x Electron)`)}::${escapar(`NÃO CONFIRMADO: ${resumoFalhas(g.motivos, 4)}`)}`); continue; }
    linhas.push(`::notice title=${escapar(`Fase 0 · memória ${g.grupo} (Tauri x Electron)`)}::${escapar(`privado-WS Tauri/Electron: visível ${fmtRazao(g.razaoVisivel)}, oculta ${fmtRazao(g.razaoOculta)}; critério ≤ ${LIMITE_DECISAO} na oculta (pior par): ${g.criterio.atende ? 'atende' : 'não atende'} (decisão, não teste)`)}`);
  }
  return linhas;
}

function resumo(avaliados, comparacao) {
  const l = ['## Prova Rust fase 0 (páginas sintéticas)', '', '| Cenário | Motor | ' + Object.values(ITENS).join(' | ') + ' |', '|' + ' --- |'.repeat(2 + Object.keys(ITENS).length)];
  for (const a of avaliados) l.push(`| ${a.nome}${a.controle ? ' (controle)' : ''}${a.grupo ? ` [${a.grupo} #${a.ordem}]` : ''} | ${a.motor ?? '?'} | ` + Object.values(a.itens).map(i => i.veredito).join(' | ') + ' |');
  l.push('', '### Detalhes');
  for (const a of avaliados) { l.push(`- **${a.nome}**`); for (const [k, i] of Object.entries(a.itens)) l.push(`  - ${ITENS[k]}: ${i.veredito} — ${i.detalhe}`); }
  l.push('', '### Memória Tauri x Electron (privado-WS de todos os processos de cada lado)');
  for (const g of comparacao.grupos) {
    if (g.veredito !== MEDIDO) { l.push(`- ${g.grupo}: não confirmado — ${resumoFalhas(g.motivos, 4)}`); continue; }
    l.push(`- ${g.grupo}: visível ${fmtRazao(g.razaoVisivel)}, oculta ${fmtRazao(g.razaoOculta)}; critério de decisão ≤ ${LIMITE_DECISAO} na oculta: ${g.criterio.atende ? 'atende' : 'não atende'}`);
    for (const p of g.pares) l.push(`  - par ${p.ordem}: ${p.tauri} ${p.tauriMB.visivel}/${p.tauriMB.oculta} MB x ${p.electron} ${p.electronMB.visivel}/${p.electronMB.oculta} MB (visível/oculta)`);
  }
  for (const x of comparacao.diagnosticos) l.push(`- ${x.cenario}: ${x.nota}`);
  l.push('', '**O que não é comparável:**', ...NAO_COMPARAVEL.map(s => `- ${s}`));
  return l.join('\n') + '\n';
}

// Motivos que reprovam a CI (vazio = passou).
function reprovacoes(avaliados, comparacao) {
  const r = [];
  if (!avaliados.length) r.push('nenhum cenário avaliado');
  for (const a of avaliados) {
    for (const [k, i] of Object.entries(a.itens)) {
      if (a.controle && k === 'oculta') continue;
      const passou = k === 'memoria' ? i.veredito === MEDIDO : i.veredito === CONFIRMADO;
      if (!passou) r.push(`${a.nome}: ${ITENS[k]} = ${i.veredito}`);
    }
  }
  for (const g of comparacao.grupos) if (g.veredito !== MEDIDO) r.push(`memória ${g.grupo}: ${g.veredito}`);
  return r;
}

function principal(argv) {
  const falhar = argv.includes('--falhar');
  const iResumo = argv.indexOf('--resumo');
  const arquivoResumo = iResumo >= 0 ? argv[iResumo + 1] : process.env.GITHUB_STEP_SUMMARY;
  const exigidos = argv.filter(a => a.startsWith('--grupos=')).flatMap(a => a.slice('--grupos='.length).split(',')).map(s => s.trim()).filter(Boolean);
  const pastas = argv.filter((a, i) => !a.startsWith('--') && !(iResumo >= 0 && i === iResumo + 1));
  const avaliados = pastas.map(p => avaliarCenario(carregar(p)));
  const comparacao = compararMemoria(avaliados, exigidos);
  for (const linha of anotacoes(avaliados, comparacao)) console.log(linha);
  const motivos = reprovacoes(avaliados, comparacao);
  if (motivos.length) console.log(`::error title=Fase 0 · veredito::${escapar(`REPROVADO (${motivos.length}): ${resumoFalhas(motivos, 8)}`)}`);
  if (arquivoResumo) fs.appendFileSync(arquivoResumo, resumo(avaliados, comparacao) + `\n**Veredito da CI:** ${motivos.length ? `reprovado (${motivos.length} motivo(s))` : 'todos os itens obrigatórios confirmados'}\n`);
  fs.writeFileSync(path.join(process.cwd(), 'avaliacao-fase0.json'), JSON.stringify({ avaliados, comparacao, reprovacoes: motivos }, null, 2));
  return falhar && motivos.length ? 1 : 0;
}

module.exports = { avaliarCenario, compararMemoria, anotacoes, resumo, carregar, taxas, reprovacoes, principal, LIMITE_DECISAO };

if (require.main === module) process.exitCode = principal(process.argv.slice(2));
