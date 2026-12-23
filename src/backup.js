// Backup das configurações: o que vai para o arquivo de backup e o que volta dele. Sem Electron e sem disco: funções puras.
//
// - exportOf escolhe, pela LISTA PERMITIDA de chaves do preferences.json (padrões e carregamento em src/main.js), o que
//   pode sair. Nunca saem segredos nem dados da máquina ou de outros serviços: `remote` (canal, chat e token cifrado),
//   as credenciais da ponte da Kick, o consentimento e o canal da Twitch (`twitch`), valores `enc:` (cifrados pelo safeStorage),
//   posição das janelas (`window`, `reportBounds`), datas de voto (`votedAt`), regras das extensões (`sniper`, `hunt`) e
//   qualquer chave desconhecida.
// - Rede de segurança para cada texto exportado: nenhum pode mudar ao passar por sanitize (de app-log.js). Se muda, é
//   porque parece senha, token, cookie ou e-mail: o valor é descartado e contado.
// - O endereço do jogo (`url`) só sai e só volta se for https, sem usuário e senha, na porta padrão e no servidor do jogo
//   (pokeidle.io) ou em um subdomínio dele. O carregamento normal só confere o https: sem esta regra, um backup de outra
//   pessoa poderia apontar as contas para um site falso. O que não passa é descartado e contado.
// - parseBackup lê o texto do arquivo: até 256 KB, JSON com `app` e `formato` certos, só dados simples (sem funções),
//   sem as chaves perigosas __proto__, constructor e prototype em qualquer nível e com até 6 níveis. O envelope só pode
//   ter as chaves históricas app, formato, versao, criadoEm e preferencias: qualquer outra recusa o arquivo. Dentro de
//   `preferencias`, o que não está na lista é descartado e contado (e, com strict, recusado). As mensagens de erro são
//   em português e nunca repetem o conteúdo do arquivo.
// - Com `{ strict: true }` (usado ao importar), validatePreferences confere o conteúdo cru com as mesmas regras de
//   tipos, tamanhos, faixas e chaves conhecidas que o carregamento de preferências aplica (src/main.js): qualquer
//   configuração desconhecida, tipo errado ou valor fora do limite recusa o backup inteiro, sem ecoar valores. As
//   listas do formato legado (versões 1.0 a 1.3) podem trazer null onde o filtro barrou um texto: em `names` a posição
//   fica reservada e em `objectives.tasks` a tarefa é ignorada; null em qualquer outra lista é recusado.
// - mergeInto devolve uma cópia das preferências atuais com as chaves importadas por cima. Tudo o que não está na lista
//   (inclusive os segredos) fica como estava, e nenhum objeto recebido é alterado.
// - As três funções nunca lançam: entrada estranha vira resultado vazio ou erro.
const { sanitize } = require('./app-log');

const APP = 'pokeidle-multi';
const FORMAT = 1;
const MAX_BYTES = 256 * 1024; // Tamanho máximo do arquivo de backup.
const MAX_DEPTH = 6; // Níveis de listas e objetos abaixo de preferencias; o valor de uma chave de primeiro nível está no nível 1.
const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);
const DROP = Symbol('descartado');

// Chaves que vão para o backup. O que não está aqui fica fora de propósito: antes de acrescentar aqui a chave de uma
// opção nova do app, confira se ela pode sair do computador da pessoa.
// O registro password-lock.json (hash, salt, tentativas e inatividade) nunca integra esta lista.
const ALLOWED = [
  // Aparência, trilho, coluna do foco, modo de visão, número de contas, alertas gerais e avisos por tipo (notify).
  'appearance', 'rail', 'focusColumn', 'performanceProfile', 'viewMode', 'accountCount', 'alerts', 'notify',
  // Contas: nome, cor, zoom, som e navegador dos links. Depois modo leve (e fixadas), economia, recarga por memória,
  // bandeja, iniciar com o Windows e objetivos próprios.
  'names', 'colors', 'zoom', 'muted', 'browsers', 'lightMode', 'lightPinned', 'economy', 'memory', 'trayMode', 'startWithWindows', 'objectives',
  // Ordem das contas, Torre e Passe por conta e endereço do jogo.
  'order', 'autoHunt', 'torreAuto', 'torreSwap', 'passeAuto', 'passeRemind', 'url',
  // Contas ligadas, zoom de cada conta ampliada, manter o computador acordado, recuperação automática e avisos de cada
  // conta: só marcas de ligado e números, sem segredo.
  'schedules', 'kick', 'periodSummary', 'alertRules', 'updateChannel', 'shortcuts',
  'autoRecover', 'enabled', 'zoomFull', 'keepAwake', 'accountAlerts',
  // "Não incomodar" (janela de horário e marca de ligado) e modo privacidade: só horários e marcas de ligado, sem segredo.
  'quietHours', 'privateAlerts', 'miniReport'
];

// Servidor do jogo: ele próprio ou um subdomínio (beta.pokeidle.io, por exemplo).
const GAME_HOST = 'pokeidle.io';
const isGameHost = host => host === GAME_HOST || host.endsWith('.' + GAME_HOST);

// Texto que não é da pessoa e só precisa de formato válido: o identificador de um objetivo é sorteado pelo app (UUID),
// e o sanitize o esconderia por parecer código. Sem ele, o app descarta o objetivo ao carregar.
const IDENTIFIERS = new Set(['objectives.tasks.id']);
const validId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,40}$/.test(id);

// Endereço do jogo que pode sair e voltar: https, sem usuário e senha, na porta padrão (a 443 some em url.port) e no
// servidor do jogo. `new URL` é o mesmo leitor de endereços do carregamento (src/main.js) e do Chromium: o que ele não lê
// como pokeidle.io aqui também não conta. Nunca lança: o que não é texto nem endereço fica fora.
function gameURL(value) {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && url.port === '' && isGameHost(url.hostname);
  } catch { return false; }
}

// Objeto que veio de um literal ou do JSON (protótipo padrão, sem métodos); container aceita também objeto de classe.
const plain = value => {
  const proto = value && typeof value === 'object' && !Array.isArray(value) ? Object.getPrototypeOf(value) : undefined;
  return proto === Object.prototype || proto === null;
};
const container = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const fresh = () => ({ dropped: 0, deep: 0, unsafe: '' });
const drop = (state, deep) => { state.dropped++; if (deep) state.deep++; return DROP; };
const shown = value => { try { return String(value ?? ''); } catch { return ''; } };

// Nomes dos campos como aparecem para a pessoa nas mensagens de recusa (nunca são valores do arquivo).
const LABELS = {
  appearance: 'Aparência', rail: 'Barra lateral', focusColumn: 'Coluna do foco', performanceProfile: 'Perfil de desempenho',
  viewMode: 'Modo de visão', accountCount: 'Número de contas', alerts: 'Alertas', notify: 'Avisos', names: 'Nomes das contas',
  colors: 'Cores das contas', zoom: 'Zoom', muted: 'Contas sem som', browsers: 'Navegador dos links', lightMode: 'Modo leve',
  lightPinned: 'Contas fixadas no modo leve', economy: 'Modo econômico', memory: 'Recarga por memória', trayMode: 'Bandeja',
  startWithWindows: 'Iniciar com o Windows', objectives: 'Objetivos', order: 'Ordem das contas', autoHunt: 'Auto hunt',
  torreAuto: 'Torre automática', torreSwap: 'Troca da Torre', passeAuto: 'Passe automático', passeRemind: 'Lembrete do Passe',
  url: 'Endereço do jogo', schedules: 'Agendas', kick: 'Prioridade da Kick', periodSummary: 'Resumo por período',
  alertRules: 'Regras de alerta', updateChannel: 'Canal de atualização', shortcuts: 'Atalhos', autoRecover: 'Recuperação automática',
  enabled: 'Contas ligadas', zoomFull: 'Zoom ampliado', keepAwake: 'Manter acordado', accountAlerts: 'Avisos por conta',
  quietHours: 'Não incomodar', privateAlerts: 'Modo privacidade', miniReport: 'Relatório mini'
};
// Mesmas chaves e limites do carregamento das preferências (src/main.js).
const NOTIFY_KEYS = ['quedas', 'lenta', 'shiny', 'p5', 'drop', 'sniper', 'reminders', 'lives', 'liveEnded', 'estoque', 'kick', 'objetivos'];
const MEMORY_LIMITS = [400, 500, 600, 800, 1000], MEMORY_HOURS = [0, 0.5, 1, 2, 4, 6, 8, 12, 24];
const BOOLS = ['alerts', 'autoRecover', 'economy', 'trayMode', 'startWithWindows', 'lightMode', 'keepAwake', 'privateAlerts', 'miniReport'];
const BOOL4S = ['muted', 'lightPinned', 'enabled', 'passeAuto', 'passeRemind', 'autoHunt'];
const BAD_TYPE = 'está com um valor de tipo inválido.', BAD_RANGE = 'está com um valor fora do limite permitido.', BAD_KEY = 'traz uma chave desconhecida.', BAD_FORMAT = 'está em um formato inválido.';

// Confere o conteúdo cru das preferências de um backup com as mesmas regras de tipos, tamanhos, faixas e chaves
// conhecidas do carregamento do app. Devolve '' se está válido ou a mensagem de recusa em português, sem repetir
// nenhum valor do arquivo. Nunca lança.
function validatePreferences(preferencias) {
  try {
    if (!plain(preferencias)) return 'Backup recusado: a lista de preferências está em um formato inválido.';
    if (Object.keys(preferencias).some(key => !ALLOWED.includes(key))) return 'Backup recusado: o arquivo traz uma configuração que esta versão do app não conhece.';
    const label = key => LABELS[key] || 'Configuração';
    const bad = (key, what) => 'Backup recusado: a configuração "' + label(key) + '" ' + what;
    const object = value => plain(value);
    const only = (value, keys) => Object.keys(value).every(key => keys.includes(key));
    const bool = value => typeof value === 'boolean';
    const b4 = (key, value) => !Array.isArray(value) ? bad(key, BAD_TYPE) : value.length !== 4 ? bad(key, BAD_RANGE) : value.some(item => !bool(item)) ? bad(key, BAD_TYPE) : '';
    const app = require('./appearance'), layout = require('./ui-layout'), profiles = require('./performance-profiles'),
      objectives = require('./objectives'), schedule = require('./schedule'), kick = require('./kick-priority'),
      periods = require('./period-summary'), rules = require('./alert-rules'), channels = require('./update-channel'),
      shortcuts = require('./shortcuts'), quiet = require('./quiet-hours'), torre = require('./torre-auto'),
      browserIds = require('./browser-links').browserIds;
    for (const key of Object.keys(preferencias)) {
      const value = preferencias[key];
      switch (key) {
        case 'appearance':
          if (!object(value)) return bad(key, BAD_FORMAT);
          if (Object.keys(value).some(k => !['palette', 'density', 'text', 'motion'].includes(k))) return bad(key, BAD_KEY);
          for (const field of Object.keys(value)) {
            if (typeof value[field] !== 'string') return bad(key, BAD_TYPE);
            if (!app.validAppearance(field, value[field])) return bad(key, BAD_RANGE);
          }
          break;
        case 'rail': case 'focusColumn':
          if (!object(value)) return bad(key, BAD_FORMAT);
          if (!only(value, ['collapsed'])) return bad(key, BAD_KEY);
          if (Object.hasOwn(value, 'collapsed') && !bool(value.collapsed)) return bad(key, BAD_TYPE);
          break;
        case 'performanceProfile':
          if (value === null) break;
          if (typeof value !== 'string') return bad(key, BAD_TYPE);
          if (!profiles.valid(value)) return bad(key, BAD_RANGE);
          break;
        case 'viewMode':
          if (typeof value !== 'string') return bad(key, BAD_TYPE);
          if (!layout.VIEW_MODES.includes(value)) return bad(key, BAD_RANGE);
          break;
        case 'accountCount':
          if (typeof value !== 'number') return bad(key, BAD_TYPE);
          if (value !== 3 && value !== 4) return bad(key, BAD_RANGE);
          break;
        case 'notify':
          if (!object(value)) return bad(key, BAD_FORMAT);
          if (Object.keys(value).some(k => !NOTIFY_KEYS.includes(k))) return bad(key, BAD_KEY);
          if (Object.values(value).some(item => !bool(item))) return bad(key, BAD_TYPE);
          break;
        case 'names':
          if (!Array.isArray(value)) return bad(key, BAD_TYPE);
          if (value.length !== 4) return bad(key, BAD_RANGE);
          for (const name of value) {
            if (name === null) continue; // Nome barrado pelo filtro nas versões 1.0 a 1.3: a posição fica com o nome atual da conta.
            if (typeof name !== 'string') return bad(key, BAD_TYPE);
            const clean = name.trim();
            if (!clean || clean.length > 24) return bad(key, BAD_RANGE);
          }
          break;
        case 'colors':
          if (!Array.isArray(value)) return bad(key, BAD_TYPE);
          if (value.length !== 4) return bad(key, BAD_RANGE);
          for (const color of value) {
            if (typeof color !== 'string') return bad(key, BAD_TYPE);
            if (!/^#[0-9a-f]{6}$/i.test(color)) return bad(key, BAD_RANGE);
          }
          break;
        case 'zoom': case 'zoomFull':
          if (!Array.isArray(value)) return bad(key, BAD_TYPE);
          if (value.length !== 4) return bad(key, BAD_RANGE);
          for (const amount of value) {
            if (typeof amount !== 'number' || !Number.isFinite(amount)) return bad(key, BAD_TYPE);
            if (amount < 0.5 || amount > 2) return bad(key, BAD_RANGE);
          }
          break;
        case 'browsers':
          if (!Array.isArray(value)) return bad(key, BAD_TYPE);
          if (value.length !== 4) return bad(key, BAD_RANGE);
          for (const browser of value) {
            if (typeof browser !== 'string') return bad(key, BAD_TYPE);
            if (!browserIds.includes(browser)) return bad(key, BAD_RANGE);
          }
          break;
        case 'memory':
          if (!object(value)) return bad(key, BAD_FORMAT);
          if (!only(value, ['enabled', 'limitMb', 'hours'])) return bad(key, BAD_KEY);
          if (Object.hasOwn(value, 'enabled') && !bool(value.enabled)) return bad(key, BAD_TYPE);
          if (Object.hasOwn(value, 'limitMb')) {
            if (typeof value.limitMb !== 'number') return bad(key, BAD_TYPE);
            if (!MEMORY_LIMITS.includes(value.limitMb)) return bad(key, BAD_RANGE);
          }
          if (Object.hasOwn(value, 'hours')) {
            if (typeof value.hours !== 'number') return bad(key, BAD_TYPE);
            if (!MEMORY_HOURS.includes(value.hours)) return bad(key, BAD_RANGE);
          }
          break;
        case 'objectives':
          if (!object(value)) return bad(key, BAD_FORMAT);
          if (!only(value, ['tasks'])) return bad(key, BAD_KEY);
          if (!Array.isArray(value.tasks)) return bad(key, BAD_TYPE);
          if (value.tasks.length > objectives.MAX_TASKS) return bad(key, BAD_RANGE);
          {
            const ids = new Set();
            for (const task of value.tasks) {
              if (task === null) continue; // Tarefa omitida pelo filtro nas versões 1.0 a 1.3.
              if (!object(task)) return bad(key, BAD_FORMAT);
              if (!only(task, ['id', 'text', 'period', 'doneAt'])) return bad(key, BAD_KEY);
              if (typeof task.id !== 'string') return bad(key, BAD_TYPE);
              if (!/^[a-zA-Z0-9_-]{1,40}$/.test(task.id) || ids.has(task.id)) return bad(key, BAD_RANGE);
              ids.add(task.id);
              if (typeof task.period !== 'string') return bad(key, BAD_TYPE);
              if (!objectives.PERIODS.includes(task.period)) return bad(key, BAD_RANGE);
              if (typeof task.doneAt !== 'number' || !Number.isFinite(task.doneAt)) return bad(key, BAD_TYPE);
              if (task.doneAt < 0) return bad(key, BAD_RANGE);
              if (typeof task.text !== 'string') return bad(key, BAD_TYPE);
              const text = task.text.replace(/<[^>]*>/g, '').replace(/[\x00-\x1f\x7f-\x9f]/g, '').trim();
              if (!text || text.length > objectives.MAX_TEXT) return bad(key, BAD_RANGE);
            }
          }
          break;
        case 'order':
          if (!Array.isArray(value)) return bad(key, BAD_TYPE);
          if (value.length !== 4) return bad(key, BAD_RANGE);
          if (value.some(id => typeof id !== 'number')) return bad(key, BAD_TYPE);
          if (![0, 1, 2, 3].every(id => value.includes(id))) return bad(key, BAD_RANGE);
          break;
        case 'torreAuto':
          if (!object(value)) return bad(key, BAD_FORMAT);
          if (!only(value, ['enabled', 'alvo', 'done', 'hour', 'remind', 'remindHour'])) return bad(key, BAD_KEY);
          for (const [field, item] of Object.entries(value)) {
            if (field === 'enabled' || field === 'remind') {
              const problem = b4(key, item);
              if (problem) return problem;
            } else if (field === 'alvo') {
              if (!Array.isArray(item)) return bad(key, BAD_TYPE);
              if (item.length !== 4) return bad(key, BAD_RANGE);
              for (const target of item) {
                if (typeof target !== 'number') return bad(key, BAD_TYPE);
                if (!torre.TARGETS.includes(target)) return bad(key, BAD_RANGE);
              }
            } else if (field === 'done') {
              if (!Array.isArray(item)) return bad(key, BAD_TYPE);
              if (item.length !== 4) return bad(key, BAD_RANGE);
              for (const day of item) {
                if (typeof day !== 'string') return bad(key, BAD_TYPE);
                if (day !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(day)) return bad(key, BAD_RANGE);
              }
            } else {
              if (!Array.isArray(item)) return bad(key, BAD_TYPE);
              if (item.length !== 4) return bad(key, BAD_RANGE);
              for (const hour of item) {
                if (typeof hour !== 'number') return bad(key, BAD_TYPE);
                if (!torre.validHour(hour)) return bad(key, BAD_RANGE);
              }
            }
          }
          break;
        case 'torreSwap':
          if (!object(value)) return bad(key, BAD_FORMAT);
          if (!only(value, ['enabled'])) return bad(key, BAD_KEY);
          if (Object.hasOwn(value, 'enabled')) {
            const problem = b4(key, value.enabled);
            if (problem) return problem;
          }
          break;
        case 'url':
          if (typeof value !== 'string') return bad(key, BAD_TYPE);
          if (!gameURL(value)) return bad(key, BAD_RANGE);
          break;
        case 'schedules':
          if (!Array.isArray(value)) return bad(key, BAD_TYPE);
          if (value.length !== 4) return bad(key, BAD_RANGE);
          for (const item of value) if (!schedule.valid(item)) return bad(key, BAD_FORMAT);
          break;
        case 'kick':
          if (!object(value)) return bad(key, BAD_FORMAT);
          if (!only(value, ['priorityEnabled', 'priority'])) return bad(key, BAD_KEY);
          if (Object.hasOwn(value, 'priorityEnabled') && !bool(value.priorityEnabled)) return bad(key, BAD_TYPE);
          if (Object.hasOwn(value, 'priority')) {
            if (!Array.isArray(value.priority)) return bad(key, BAD_TYPE);
            if (!kick.validPriority(value.priority)) return bad(key, BAD_RANGE);
          }
          break;
        case 'periodSummary':
          if (!object(value)) return bad(key, BAD_FORMAT);
          if (!only(value, ['daily', 'weekly', 'hour'])) return bad(key, BAD_KEY);
          if (!periods.validPref(value)) return bad(key, BAD_FORMAT);
          break;
        case 'alertRules':
          if (!Array.isArray(value)) return bad(key, BAD_TYPE);
          if (!rules.valid(value)) return bad(key, BAD_FORMAT);
          break;
        case 'updateChannel':
          if (typeof value !== 'string') return bad(key, BAD_TYPE);
          if (!channels.valid(value)) return bad(key, BAD_RANGE);
          break;
        case 'shortcuts':
          if (!object(value)) return bad(key, BAD_FORMAT);
          if (!shortcuts.valid(value)) return bad(key, BAD_FORMAT);
          break;
        case 'quietHours':
          if (!object(value)) return bad(key, BAD_FORMAT);
          if (!only(value, ['enabled', 'start', 'end'])) return bad(key, BAD_KEY);
          if (!['enabled', 'start', 'end'].every(field => Object.hasOwn(value, field))) return bad(key, BAD_FORMAT);
          if (!bool(value.enabled)) return bad(key, BAD_TYPE);
          if (typeof value.start !== 'string' || typeof value.end !== 'string') return bad(key, BAD_TYPE);
          if (quiet.minutesOf(value.start) === null || quiet.minutesOf(value.end) === null) return bad(key, BAD_RANGE);
          if (value.start === value.end) return bad(key, BAD_RANGE);
          break;
        case 'accountAlerts':
          if (!object(value)) return bad(key, BAD_FORMAT);
          if (!only(value, ['windows', 'remote'])) return bad(key, BAD_KEY);
          for (const item of Object.values(value)) {
            const problem = b4(key, item);
            if (problem) return problem;
          }
          break;
        default:
          if (BOOLS.includes(key) || key === 'privateAlerts') {
            if (!bool(value)) return bad(key, BAD_TYPE);
          } else if (BOOL4S.includes(key)) {
            const problem = b4(key, value);
            if (problem) return problem;
          } else return 'Backup recusado: o arquivo traz uma configuração que esta versão do app não conhece.';
      }
    }
    return '';
  } catch {
    return 'Backup recusado: não foi possível conferir o conteúdo do backup.';
  }
}

// Cópia limpa de um valor: só dados de JSON. Texto que muda no sanitize, valor `enc:`, função e nível profundo demais
// são descartados. Em uma lista, o item que perdeu algo vira null, para as outras posições continuarem no lugar.
function from(value, depth, path, state) {
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : drop(state);
  if (typeof value === 'string') {
    // O Registro elimina até a barra final. Preserve no backup os caminhos curtos
    // do jogo (sem consulta/fragmento) sujeitos aos mesmos filtros de segredos.
    if (path === 'url' && gameURL(value) && /^https:\/\/[^/?#\\\s]+(?:\/[^/?#\\\s]{0,16}){0,2}$/i.test(value)
      && value.length <= 500 && sanitize(value.slice(8)) === value.slice(8)) return value;
    if (IDENTIFIERS.has(path) && validId(value)) return value;
    return !value.startsWith('enc:') && sanitize(value) === value ? value : drop(state);
  }
  if (depth > MAX_DEPTH) return drop(state, true);
  if (Array.isArray(value)) {
    return value.map(item => { const before = state.dropped, copy = from(item, depth + 1, path, state); return copy === DROP || state.dropped > before ? null : copy; });
  }
  if (!plain(value)) return drop(state);
  const out = {};
  for (const key of Object.keys(value)) {
    if (FORBIDDEN.has(key)) { state.unsafe ||= key; state.dropped++; continue; }
    const item = from(value[key], depth + 1, path + '.' + key, state);
    if (item !== DROP) out[key] = item;
  }
  return out;
}

// Copia da fonte só as chaves da lista, já limpas. Com countUnknown, as chaves de fora da lista também entram na conta.
function pick(source, state, countUnknown = false) {
  const out = {};
  if (!container(source)) return out;
  try {
    const keys = Object.keys(source);
    for (const key of ALLOWED) {
      if (!keys.includes(key)) continue;
      if (key === 'autoHunt') {
        if (require('./auto-hunt').validPrefs(source[key])) out.autoHunt = [false,false,false,false];
        else drop(state);
        continue;
      }
      if (key === 'shortcuts') {
        // Importar combinações não concede permissão para registrar teclas do sistema.
        if (!require('./shortcuts').valid(source[key])) { drop(state); continue; }
        out.shortcuts = { ...source[key], enabled: false };
        continue;
      }
      if (key === 'updateChannel' && !require('./update-channel').valid(source[key])) { drop(state); continue; }
      if (key === 'alertRules' && !require('./alert-rules').valid(source[key])) { drop(state); continue; }
      if (key === 'periodSummary' && !require('./period-summary').validPref(source[key])) { drop(state); continue; }
      if (key === 'kick') {
        const input = source.kick, kick = {};
        if (!plain(input)) { drop(state); continue; }
        for (const field of Object.keys(input)) {
          if (field === 'priorityEnabled' && typeof input[field] === 'boolean') kick[field] = input[field];
          else if (field === 'priority' && Array.isArray(input[field])) {
            kick.priority = [];
            for (const slug of input[field]) {
              if (require('./kick-priority').validPriority([...kick.priority, slug])) kick.priority.push(slug);
              else drop(state);
            }
          } else if (countUnknown || field === 'priority' || field === 'priorityEnabled') drop(state);
          if (FORBIDDEN.has(field)) state.unsafe ||= field;
        }
        if (Object.keys(kick).length) out.kick = kick;
        continue;
      }
      const deep = state.deep, item = from(source[key], 1, key, state);
      // O endereço do jogo tem regra própria: se não é do servidor do jogo, a chave fica fora e entra na conta.
      if (key === 'schedules' && !(Array.isArray(item) && item.length === 4 && item.every(require('./schedule').valid))) { drop(state); continue; }
      if (key === 'performanceProfile' && item !== null && !require('./performance-profiles').valid(item)) { drop(state); continue; }
      if (item !== DROP && key === 'url' && !gameURL(item)) { drop(state); continue; }
      if (item !== DROP && state.deep === deep) out[key] = item; // Estrutura funda demais: a chave inteira fica fora.
    }
    for (const key of keys) if (!ALLOWED.includes(key)) { if (FORBIDDEN.has(key)) state.unsafe ||= key; if (countUnknown) state.dropped++; }
  } catch { for (const key of Object.keys(out)) delete out[key]; state.dropped++; } // Objeto hostil: nada sai.
  return out;
}

// Data no formato ISO 8601 (UTC); relógio quebrado não derruba o backup.
function iso(now) {
  try { const date = new Date(typeof now === 'function' ? now() : now); return Number.isNaN(date.getTime()) ? 'data-inválida' : date.toISOString(); } catch { return 'data-inválida'; }
}

// Backup pronto para gravar: identificação, versão do app, data e as preferências permitidas. A quantidade de valores
// descartados pela rede de segurança fica em `descartadas`, fora do arquivo (propriedade não enumerável), para a
// integração poder avisar a pessoa.
function exportOf(saved, options) {
  const { version = '', now = Date.now } = options || {};
  const state = fresh();
  return Object.defineProperty({ app: APP, formato: FORMAT, versao: shown(version), criadoEm: iso(now), preferencias: pick(saved, state) }, 'descartadas', { value: state.dropped });
}

// Lê o texto do arquivo. Nunca repete o conteúdo do arquivo nas mensagens, que a interface mostra para a pessoa.
// Com options.strict, confere também o conteúdo das preferências (validatePreferences) e recusa o backup inteiro se
// alguma configuração estiver inválida.
function parseBackup(text, options) {
  const fail = erro => ({ ok: false, preferencias: {}, descartadas: 0, erro });
  if (typeof text !== 'string') return fail('O arquivo do backup não pôde ser lido.');
  const body = text.replace(/^\uFEFF/, ''); // Arquivo salvo com a marca de UTF-8 (BOM): o JSON não a aceita.
  if (!body.trim()) return fail('O arquivo do backup está vazio.');
  if (Buffer.byteLength(body, 'utf8') > MAX_BYTES) return fail('O arquivo é grande demais para ser um backup (o máximo é 256 KB).');
  let parsed;
  try { parsed = JSON.parse(body); } catch { return fail('O arquivo do backup está corrompido ou não é um backup.'); }
  if (!container(parsed) || parsed.app !== APP) return fail('Este arquivo não é um backup do PokeIdle Multi.');
  if (parsed.formato !== FORMAT) return fail('Este backup usa um formato que esta versão do app não conhece. Atualize o app e tente de novo.');
  if (Object.keys(parsed).some(key => !['app', 'formato', 'versao', 'criadoEm', 'preferencias'].includes(key))) return fail('Backup recusado: o arquivo traz um campo que esta versão do app não conhece.');
  if (!container(parsed.preferencias)) return fail('O backup não tem a lista de preferências no formato esperado.');
  const state = fresh();
  const preferencias = pick(parsed.preferencias, state, true);
  if (state.unsafe) return fail(`Backup recusado: ele traz a chave proibida "${state.unsafe}".`);
  if (state.deep) return fail('Backup recusado: a estrutura é profunda demais.');
  if (options && options.strict) {
    const erro = validatePreferences(parsed.preferencias);
    if (erro) return fail(erro);
  }
  return { ok: true, preferencias, descartadas: state.dropped, erro: '' };
}

// Cópia profunda de dados de JSON (listas e objetos simples); valor de outro tipo vai como veio.
function cloneOf(value) {
  if (Array.isArray(value)) return value.map(cloneOf);
  return plain(value) ? Object.fromEntries(Object.keys(value).map(key => [key, cloneOf(value[key])])) : value;
}

// Preferências atuais com as chaves da lista que vêm do backup por cima; o resto (inclusive os segredos) é copiado como está.
// O null de um nome barrado pelo filtro legado não desloca as contas: cada posição mantém o nome que já está aqui.
// Tarefa null (omitida pelo filtro legado) não volta como tarefa.
function mergeInto(saved, preferencias) {
  const current = cloneOf(container(saved) ? saved : {}), incoming = pick(preferencias, fresh());
  if (Array.isArray(incoming.names)) incoming.names = incoming.names.map((name, index) => {
    if (name !== null) return name;
    const kept = Array.isArray(current.names) ? current.names[index] : undefined;
    return typeof kept === 'string' && kept.trim() ? kept : null;
  });
  if (incoming.objectives && Array.isArray(incoming.objectives.tasks)) {
    incoming.objectives = { ...incoming.objectives, tasks: incoming.objectives.tasks.filter(task => task !== null) };
  }
  if (incoming.kick) incoming.kick = { ...current.kick, ...incoming.kick };
  return Object.assign(current, incoming);
}

module.exports = { exportOf, parseBackup, validatePreferences, mergeInto, gameURL, MAX_BYTES };
