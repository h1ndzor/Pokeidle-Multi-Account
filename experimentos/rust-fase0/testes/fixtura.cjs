'use strict';
// Fixtura dos testes do avaliador: monta a pasta de um cenário no formato gravado por rodar-cenario.ps1 e pelos
// apps (dados sintéticos, sem Git nem rede). Por padrão tudo está certo; cada teste quebra uma coisa com `mudar`.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ID = 'abcdefghijklmnopabcdefghijklmnop';
const BASE_MS = 1_800_000_000_000; // relógio de parede fictício
const ANTES_MS = 40_000; // foto antesOcultar; o app oculta 100 ms depois
const RAIZ_PID = 10; // processo do app

function relatorio({ conta, nonce, antes, agora, ticks, rec, env, mono, janelas, vis }) {
  return {
    conta, nonce, antes: { ls: antes, cookie: antes }, agora: { ls: agora, cookie: agora },
    injetado: { em: 1, principal: true, noInicio: true },
    ext: { id: ID, mv: '3', sw: { sw: true, conta, nonce, gravou: true, erro: null } },
    est: { ticks, wsRecebidos: rec, wsEnviados: env, wsContaErrada: 0, janelas },
    visibilidade: vis, monoMs: mono, paginaMs: BASE_MS + mono
  };
}

// Uma rodada com as 4 contas; `segundos` oculta, ritmo nominal (10 ticks/s, 1 quadro/s em cada sentido).
function rodada({ app, modo, isolamento, numero, segundos, nonce }) {
  const tVis = 20_000, tAntes = ANTES_MS, tOculta = tAntes + segundos * 1000;
  const contas = [1, 2, 3, 4].map(n => {
    const c = String(n);
    const antes = numero === 1 ? null : c;
    const janelas = {};
    for (let k = 0; k < Math.floor(tOculta / 10_000); k++) janelas[k] = { t: 100, r: 10, e: 10 };
    const em = (mono, vis) => {
      const s = mono / 1000;
      return { pagina: { relatorio: relatorio({ conta: c, nonce, antes, agora: c, ticks: 10 * s, rec: s, env: s, mono, janelas: vis === 'hidden' ? janelas : {}, vis }), gesto: true, esperouMs: 201 }, hostMs: BASE_MS + mono };
    };
    const janelasCdp = Object.fromEntries(Object.entries(janelas).map(([k, j]) => [k, { r: j.r, e: j.e }]));
    const cdp = mono => ({ criados: 1, recebidos: mono / 1000, recebidosJogo: mono / 1000, enviados: mono / 1000, enviadosJogo: mono / 1000, fora: 0, duplicados: 0,
      fechados: 0, socketsConta: 1, amostra: `{"t":"tick","n":1,"c":"${c}"}`, janelas: janelasCdp, agoraMs: BASE_MS + mono, monoMs: mono });
    return {
      conta: n, motor: { versao: '143.0', pidNavegador: isolamento === 'diretorio' ? 100 + n : 100 }, networkEnable: { ok: true },
      extensao: { ok: true, id: ID, nome: 'PokeIdle Fase0 Sintetica', via: numero === 1 ? 'AddBrowserExtension' : 'GetBrowserExtensions' },
      controleGesto: false,
      visivel: em(tVis, 'visible'), antesOcultar: em(tAntes, 'visible'), oculta: em(tOculta, 'hidden'),
      cockpit: { ok: true, leitura: { valor: { conta: c, nonce, em: 1 }, id: ID, url: `chrome-extension://${ID}/cockpit.html` } },
      cdp: { visivel: cdp(tVis), antesOcultar: cdp(tAntes), oculta: cdp(tOculta) }
    };
  });
  return { app, modo, isolamento, rodada: numero, segundosOculta: segundos, nonce, pid: RAIZ_PID, ocultouMs: BASE_MS + ANTES_MS + 100, contas, erros: [] };
}

// Contagem do servidor numa rodada: o que a página viu na última foto mais 5 s até o app fechar.
const contagem = segundos => Object.fromEntries([1, 2, 3, 4].map(n => {
  const total = ANTES_MS / 1000 + segundos + 5;
  return [n, { conexoes: 1, enviados: total, recebidos: total }];
}));

// Inventário completo: raiz (10), processos que o motor informa (navegadores e um renderizador) e os totais somados.
function medicao(mb, { app = 'tauri', isolamento = 'perfil', emMs = BASE_MS + ANTES_MS - 5000 } = {}) {
  const motor = app === 'electron' ? [RAIZ_PID, 201] : isolamento === 'diretorio' ? [101, 102, 103, 104, 201] : [100, 201];
  const pids = [...new Set([RAIZ_PID, ...motor])];
  const cada = Math.round(mb * 1048576 / pids.length);
  const itens = pids.map(pid => ({ nome: 'teste.exe', pid, ws: cada * 2, privado: cada + 4096, wsPrivado: cada }));
  const soma = campo => itens.reduce((s, i) => s + i[campo], 0);
  return { emMs, processos: itens.length, raizPid: RAIZ_PID, fonte: 'teste', errosMotor: [], esperados: motor, faltando: [], foraDaArvore: [], semPrivado: [],
    wsPrivadoBytes: soma('wsPrivado'), privadoBytes: soma('privado'), wsPrivadoMB: mb, privadoMB: mb, wsMB: mb * 2, itens };
}

function janela(modo, segundos) {
  const ocultou = BASE_MS + ANTES_MS + 400, reexibir = BASE_MS + ANTES_MS + segundos * 1000 + 300;
  const amostras = [];
  for (let ms = ocultou + 5; ms < reexibir; ms += 10_000) amostras.push({ ms, janelas: [{ visivel: modo !== 'oculta', minimizada: modo === 'minimizada', titulo: 'Prova fase 0 (sintética)' }] });
  return { prefixo: 'Prova fase 0', modo, controle: { ms: ocultou - 15_000, janelas: [{ visivel: true, minimizada: false, titulo: 'Prova fase 0 (sintética)' }] },
    ocultouMs: ocultou, reexibirMs: reexibir, amostras };
}

// Objetos do cenário (antes de gravar). `mudar(d)` recebe { execucao, servidor, r1, r2, janela, memoria }.
function dadosCenario(nome, { app = 'tauri', modo = 'oculta', isolamento, segundos = 360, grupo = '', ordem = 0, mb = 400, maquina = 'vm-a', mudar } = {}) {
  isolamento ??= app === 'electron' ? 'particao' : 'perfil';
  const n1 = `${nome}-r1`, n2 = `${nome}-r2`;
  const d = {
    execucao: { cenario: nome, app, isolamento, modo, semThrottle: app === 'tauri', segundosOculta: segundos, grupo, ordem,
      commit: 'c0ffee', imagem: 'win25 20261220.1', maquina, servidor: 'ok',
      rodadas: [{ rodada: 1, codigo: 0, segundos: 60, resultado: true, nonce: n1, vigia: false, erroApp: false },
        { rodada: 2, codigo: 0, segundos: 430, resultado: true, nonce: n2, vigia: false, erroApp: false }] },
    servidor: { rodadas: { [n1]: contagem(10), [n2]: contagem(segundos) } },
    r1: rodada({ app, modo, isolamento, numero: 1, segundos: 10, nonce: n1 }),
    r2: rodada({ app, modo, isolamento, numero: 2, segundos, nonce: n2 }),
    janela: janela(modo, segundos),
    memoria: { visivel: medicao(mb, { app, isolamento }), oculta: medicao(mb * 0.9, { app, isolamento, emMs: BASE_MS + ANTES_MS + (segundos - 15) * 1000 }) }
  };
  if (mudar) mudar(d);
  return d;
}

function gravar(d) {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'fase0-'));
  const escrever = (rel, obj, bom = false) => {
    if (obj === undefined) return;
    fs.mkdirSync(path.dirname(path.join(pasta, rel)), { recursive: true });
    fs.writeFileSync(path.join(pasta, rel), (bom ? '\uFEFF' : '') + JSON.stringify(obj));
  };
  escrever('execucao.json', d.execucao, true); // o PowerShell grava UTF-8 com BOM
  escrever('servidor.json', d.servidor);
  escrever('rodada1/resultado.json', d.r1);
  escrever('rodada2/resultado.json', d.r2);
  escrever('rodada2/janela.json', d.janela, true);
  escrever('rodada2/memoria.json', d.memoria, true);
  return pasta;
}

const pastaCenario = (nome, opcoes) => gravar(dadosCenario(nome, opcoes));

module.exports = { ID, dadosCenario, gravar, pastaCenario, medicao };
