// Registro de erros e eventos do aplicativo: um arquivo de log rotativo na pasta do app, para a pessoa
// copiar as últimas linhas quando pede ajuda (Ajustes → Registro de erros).
//
// - Cada linha tem data-hora, nível (info, aviso ou erro), origem e mensagem, sempre em uma linha só.
// - Antes de gravar, o texto passa por sanitize(): esconde e-mails, senhas e tokens, cookies, a parte
//   sensível dos endereços e o nome da pasta do usuário do Windows.
// - app.log vira app.1.log quando enche, até maxFiles cópias; a mais antiga é descartada.
// - Gravar nunca derruba o app: falha de disco é engolida, e as últimas linhas ficam também na memória
//   para a tela (as de sessões anteriores são lidas do disco ao abrir).
// - createBurstGuard conta as falhas repetidas do processo principal, para o registro avisar que o app pode estar instável.
// - Sem Electron: a pasta, o fs e o relógio entram por parâmetro, para dar para testar no Node.
const path = require('node:path');

const HIDDEN = '<oculto>';
const MAX_MESSAGE = 500; // Limite de caracteres por mensagem.
const MAX_ORIGIN = 20;
const MAX_BUFFER = 200; // Linhas guardadas na memória para a tela.
const MAX_KEPT = 2000; // Tamanho máximo de uma linha lida do disco.
const MAX_INPUT = 4000; // Entrada maior é cortada antes de analisar, para o texto nunca travar o app.

const CONTROLS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;
const INVISIBLES = /[\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g;
const URL_LIKE = /\b[a-z][a-z0-9+.-]*:\/\/[^\s<>"'\x60\\\u0000-\u001f]+/gi;
const URL_PARTS = /^([a-z][a-z0-9+.-]*:\/\/)([^/]*)(\/.*)?$/i;
const HEADER = /\b(set-cookie|cookie|authorization)\s*[:=].*/gi;
const SCHEME = /\b(bearer|basic)\s+[A-Za-z0-9+/=._~-]{8,}/gi;
const ENCRYPTED = /\benc:[A-Za-z0-9+/=]+/g;
const SECRET = /\b([\w.-]*(?:token|key|secret|senha|password|passwd|pwd|session|sid|sig|jwt|auth)[\w.-]*)("?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s&,;"']+)/gi;
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const USER_FOLDER = /[a-z]:[\\/]users[\\/][^\\/<>"|?*\u0000-\u001f]+([\\/])?/gi;
const LONG = /[A-Za-z0-9+/_=-]{20,}/g;
const PAIRS = { ')': '(', ']': '[', '}': '{' };

// Sequência longa que parece chave ou hash: tem número, ou é um bloco de 32+ caracteres sem barra de caminho.
// Constantes em MAIÚSCULAS_COM_TRAÇO (códigos de erro do Chromium e do Node) ficam como estão.
const secretish = run => !(/^[A-Z0-9_]+$/.test(run) && run.includes('_')) && (/\d/.test(run) || (run.length >= 32 && !run.includes('/')));

// Separa da ponta do endereço a pontuação da frase (ela volta depois); um fecha-parênteses só sai se estiver sobrando no texto.
function splitURL(url, before) {
  const count = (char, end) => [...before, ...url.slice(0, end)].filter(item => item === char).length;
  let end = url.length;
  while (end > 0 && (/[.,;:!?]/.test(url[end - 1]) || (')]}'.includes(url[end - 1]) && count(url[end - 1], end) > count(PAIRS[url[end - 1]], end)))) end--;
  return [url.slice(0, end), url.slice(end)];
}

// Endereço sem a parte sensível: guarda o esquema, o servidor e o começo do caminho.
// Trechos longos do caminho (ids e tokens de links de webhook) e tudo depois de ? ou # somem.
function shortURL(url) {
  const cut = url.search(/[?#]/);
  const parts = URL_PARTS.exec(cut === -1 ? url : url.slice(0, cut));
  const tail = cut === -1 ? '' : url[cut] + '…';
  if (!parts) return HIDDEN + tail;
  const at = parts[2].lastIndexOf('@');
  const host = at === -1 ? parts[2] : HIDDEN + '@' + parts[2].slice(at + 1);
  if (/^file:/i.test(parts[1])) return parts[1] + host + (parts[3] ?? '') + tail; // Arquivo local: a pasta do usuário é escondida em seguida.
  const route = parts[3] ? parts[3].slice(1).split('/') : [];
  const kept = route.slice(0, 2).map(part => part.length > 16 ? HIDDEN : part).join('/');
  return parts[1] + host + (route.length ? '/' + kept : '') + (route.length > 2 ? '/…' : '') + tail;
}

// Tira do texto tudo que pode identificar a pessoa ou dar acesso às contas. Pura: mesma entrada, mesma saída.
function sanitize(text, limit = MAX_MESSAGE) {
  let out;
  try { out = String(text ?? ''); } catch { out = ''; }
  const chars = Array.from(out);
  if (chars.length > MAX_INPUT) out = chars.slice(0, MAX_INPUT).join('').replace(/\S+$/, ''); // Corta descartando o último pedaço, que pode ser meio segredo.
  out = out.replace(INVISIBLES, '').replace(CONTROLS, ' ');
  out = out.replace(URL_LIKE, (url, offset) => { const [core, rest] = splitURL(url, out.slice(0, offset)); return shortURL(core) + rest; });
  out = out.replace(HEADER, '$1: ' + HIDDEN).replace(SCHEME, '$1 ' + HIDDEN).replace(ENCRYPTED, 'enc:' + HIDDEN);
  out = out.replace(SECRET, '$1$2' + HIDDEN).replace(EMAIL, '<e-mail>').replace(USER_FOLDER, '<usuario>$1');
  out = out.replace(LONG, run => secretish(run) ? HIDDEN : run);
  out = out.replace(/\s+/g, ' ').trim();
  const kept = Array.from(out);
  return kept.length > limit ? kept.slice(0, limit - 1).join('') + '…' : out;
}

// Texto de um erro para o registro: a pilha de chamadas quando existe (os caminhos são mascarados depois).
// Nunca lança: um objeto cujo `stack` (ou `message`) lança ao ser lido, ou um Proxy hostil, não pode derrubar o
// ouvinte de exceções do processo principal.
function describe(error) {
  if (typeof error === 'string') return error;
  if (error == null) return 'sem detalhes';
  const read = key => { try { const value = error?.[key]; return typeof value === 'string' && value.trim() ? value.trim() : ''; } catch { return ''; } };
  const text = read('stack') || read('message');
  if (text) return text;
  try { return JSON.stringify(error) ?? String(error); } catch { return 'valor não legível'; }
}

// Motivo e código de um processo que terminou (página ou processo auxiliar): texto curto, sem caminho nem endereço.
function gone(details) {
  const clean = value => String(value ?? '').replace(/[^\w.-]/g, '').slice(0, 40) || 'desconhecido';
  return (details?.type ? 'tipo: ' + clean(details.type) + ', ' : '') + 'motivo: ' + clean(details?.reason) + ', código: ' + clean(details?.exitCode);
}

// Horário do computador, no formato ISO 8601 com o fuso, para a pessoa reconhecer a hora do problema.
function localStamp(ms) {
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return 'data-inválida';
  const pad = value => String(value).padStart(2, '0');
  const offset = -date.getTimezoneOffset();
  const zone = (offset < 0 ? '-' : '+') + pad(Math.floor(Math.abs(offset) / 60)) + ':' + pad(Math.abs(offset) % 60);
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + 'T' +
    pad(date.getHours()) + ':' + pad(date.getMinutes()) + ':' + pad(date.getSeconds()) + '.' + String(date.getMilliseconds()).padStart(3, '0') + zone;
}

// Valor inteiro válido ou o padrão.
const whole = (value, fallback, min) => Number.isInteger(value) && value >= min ? value : fallback;

// Conta as falhas repetidas do processo principal. Cada chamada é uma falha no instante now(); a resposta diz se é hora de
// avisar que o app pode estar instável: chegou a `limit` falhas dentro de `windowMs` e faz pelo menos `windowMs` do último aviso.
// Como o aviso sai no instante da última falha, no próximo aviso só contam falhas posteriores a ele. O relógio entra por
// parâmetro e o estado fica no fechamento: mesma sequência de instantes, mesma resposta.
function createBurstGuard({ now = Date.now, limit = 3, windowMs = 60_000 } = {}) {
  const need = whole(limit, 3, 1), span = whole(windowMs, 60_000, 1);
  let hits = []; // Instantes das falhas que ainda estão dentro da janela.
  let warned = -Infinity; // Instante do último aviso.
  return function hit() {
    const time = now();
    hits = hits.filter(at => time - at >= 0 && time - at < span); // O que ficou "no futuro" (relógio atrasado) também sai.
    hits.push(time);
    const since = time - warned;
    if (hits.length < need || (since >= 0 && since < span)) return false;
    warned = time;
    return true;
  };
}

// Cria o registro. Gravação síncrona e pequena: pode ser chamada até no encerramento do app.
function createAppLog({ dir, fs, now = Date.now, stamp = ms => new Date(ms).toISOString(), maxBytes = 1_000_000, maxFiles = 5, maxBuffer = MAX_BUFFER } = {}) {
  const file = path.join(dir, 'app.log');
  const copies = Array.from({ length: whole(maxFiles, 5, 1) }, (_, i) => path.join(dir, 'app.' + (i + 1) + '.log'));
  const limit = whole(maxBytes, 1_000_000, 1), keep = whole(maxBuffer, MAX_BUFFER, 1);
  const lines = [];
  const safe = action => { try { return action(); } catch { return undefined; } };
  function remember(line) {
    lines.push(line.length > MAX_KEPT ? line.slice(0, MAX_KEPT) + '…' : line);
    if (lines.length > keep) lines.splice(0, lines.length - keep);
  }
  // app.log → app.1.log → … → app.<maxFiles>.log; o último apaga. Cada passo é isolado: um arquivo travado não impede os demais.
  function rotate() {
    safe(() => fs.rmSync(copies[copies.length - 1], { force: true }));
    for (let i = copies.length - 2; i >= 0; i--) safe(() => fs.renameSync(copies[i], copies[i + 1]));
    safe(() => fs.renameSync(file, copies[0]));
  }
  function append(text) {
    const size = safe(() => fs.statSync(file).size) ?? 0;
    if (size > 0 && size + Buffer.byteLength(text) > limit) rotate();
    const saveLine = () => fs.appendFileSync(file, text, 'utf8');
    try { saveLine(); } catch { safe(() => fs.mkdirSync(dir, { recursive: true })); try { saveLine(); } catch { /* Sem disco por ora: a linha fica na memória. */ } }
  }
  // Lê do disco as últimas linhas de sessões anteriores, da mais nova para a mais antiga.
  function load() {
    for (const name of [file, ...copies]) {
      const text = safe(() => fs.readFileSync(name, 'utf8'));
      if (typeof text !== 'string') continue;
      if (text && !text.endsWith('\n')) safe(() => fs.appendFileSync(name, '\n')); // Linha cortada no meio: a próxima começa em outra linha.
      for (const raw of text.split('\n').reverse()) {
        const line = raw.replace(/\r$/, '');
        if (!line.trim()) continue;
        lines.unshift(line.slice(0, MAX_KEPT));
        if (lines.length >= keep) return;
      }
    }
  }
  function write(level, origin, message) {
    try {
      const time = safe(() => stamp(now())) ?? 'sem-data';
      const source = (typeof origin === 'string' ? origin : '').replace(/[^a-z0-9_-]/gi, '').slice(0, MAX_ORIGIN) || 'app';
      const line = time + ' [' + level + '] [' + source + '] ' + sanitize(typeof message === 'string' ? message : describe(message));
      remember(line); append(line + '\n');
    } catch { /* O registro nunca derruba o aplicativo. */ }
  }
  safe(() => fs.mkdirSync(dir, { recursive: true }));
  load();
  return {
    folder: dir,
    info: (origin, message) => write('info', origin, message),
    warn: (origin, message) => write('aviso', origin, message),
    error: (origin, message) => write('erro', origin, message),
    // Devolve as últimas linhas, mais antiga primeiro.
    read(count = keep) {
      const total = Math.min(Number.isInteger(count) && count > 0 ? count : 0, lines.length);
      return total ? lines.slice(-total) : [];
    },
    // Apaga o registro (arquivo que não sai é esvaziado). Devolve false se algum não pôde ser limpo; nesse caso a memória também fica.
    clear() {
      let ok = true;
      for (const name of [file, ...copies]) {
        try { fs.rmSync(name, { force: true }); }
        catch { if (!safe(() => { fs.truncateSync(name, 0); return true; })) ok = false; }
      }
      if (ok) lines.length = 0;
      return ok;
    }
  };
}

module.exports = { createAppLog, createBurstGuard, sanitize, describe, gone, localStamp };
