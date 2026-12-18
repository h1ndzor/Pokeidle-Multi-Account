// Relatório de problema: um texto em português, sem dados pessoais, para quem testa a beta pedir ajuda (Ajustes → Registro de
// erros → "Copiar relatório de problema"). O processo principal só reúne os dados e entrega aqui; o texto e a limpeza nascem deste módulo.
//
// - De cada conta entram só o número e o estado: pulso, há quanto tempo foi a última leitura do jogo, se há métricas (XP/h ou Gold/h
//   medido) e se o jogo está visível ou oculto. Nome escolhido e nick nunca são lidos dos dados da conta.
// - O texto final passa pelo filtro do registro (sanitize de app-log.js), linha a linha, sempre no fim; é o filtro que esconde e-mail,
//   token, senha, cookie e a consulta dos endereços. Antes dele, cada linha do registro perde o que só o processo principal sabe: a
//   pasta do usuário do Windows vira %USERPROFILE% (a pasta real informada em home, ou qualquer C:\Users\<nome>\, e também o <usuario>
//   que o registro já tinha gravado) e os nomes escolhidos e os nicks da lista private viram <conta>.
// - Nunca lança e nunca fica sem saída: dado faltando, de outro tipo ou hostil aparece como "desconhecido".
// - Sem Electron: tudo entra por parâmetro, para dar para testar no Node.
const { sanitize, localStamp } = require('./app-log');
const { pulseOf } = require('./pulse');

const MAX_EVENTS = 50; // Últimos eventos do registro que vão no relatório.
const LINE_LIMIT = 2200; // Cada linha do registro chega com até 2001 caracteres (MAX_KEPT de app-log.js); o filtro só corta acima disto.
const UNKNOWN = 'desconhecido';
const PROFILE = '%USERPROFILE%';
const TITLE = 'Relatório de problema do PokeIdle Multi';

const VERSION = /^\d+(?:\.\d+){2,3}(?:[-+][a-zA-Z0-9.-]+)?$/; // O mesmo formato de versão que Ajustes → Sobre aceita.
const RELEASE = /^[0-9A-Za-z._-]{1,40}$/;
const ARCHS = new Set(['arm64', 'arm', 'ia32', 'loong64', 'mips64', 'ppc64', 'riscv64', 's390x', 'x64']);
const SYSTEMS = { win32: 'Windows', darwin: 'macOS', linux: 'Linux', freebsd: 'FreeBSD', openbsd: 'OpenBSD', aix: 'AIX', sunos: 'SunOS' };
const VIEWS = { grid: 'Grid', colunas: 'Colunas', foco: 'Foco' };
const PULSES = { off: 'desativada', ok: 'caçando', slow: 'ritmo caindo', problem: 'problema', busy: 'ocupada', waiting: 'aguardando dados' };
const DEFAULT_NAME = /^conta\s*\d{1,2}$/i;
// Mesma pasta do usuário que app-log.js esconde no registro (lá vira <usuario>). O nome pode ter espaço, acento e ponto; a barra final fica.
const USER_FOLDER = /[a-z]:[\\/]users[\\/][^\\/<>"|?*\u0000-\u001f]+[\\/]?/gi;
const HIDDEN_USER = /<usuario>/g;
// Pasta absoluta com pelo menos um nome no fim e sem barra sobrando: é o que home precisa parecer para valer.
const FOLDER = /^(?:[a-z]:[\\/]|\\\\|\/)(?:[^\\/<>"|?*\u0000-\u001f]+[\\/])*[^\\/<>"|?*\u0000-\u001f]+$/i;
const WELL_FORMED = /^(?:[\u0000-\uD7FF\uE000-\uFFFF]|[\uD800-\uDBFF][\uDC00-\uDFFF])*$/; // Sem metade de par substituto, que quebraria a expressão.

// Leitura que nunca lança: objeto hostil (acessador que quebra, Proxy) vale como dado ausente.
const safe = read => { try { return read(); } catch { return undefined; } };
const text = value => typeof value === 'string' ? value.trim() : '';
const clean = (pattern, value) => { const raw = text(value); return raw.length <= 48 && pattern.test(raw) ? raw : UNKNOWN; };
const whole = value => Number.isSafeInteger(value) && value > 0 ? value : null;
const escapeRE = value => value.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
const key = (object, name) => safe(() => object?.[name]);

// Expressão que acha a pasta do perfil informada (home), com qualquer uma das duas barras em cada separador e só inteira (para não
// cortar o começo de outra pasta parecida). null se o texto não parece uma pasta com nome.
function profilePattern(home) {
  const folder = text(home);
  if (!FOLDER.test(folder)) return null;
  return safe(() => new RegExp(folder.split(/[\\/]/).map(escapeRE).join('[\\\\/]') + '(?![^\\\\/<>"|?*\\u0000-\\u001f])', 'gi'));
}
// Troca a pasta do usuário por %USERPROFILE% em uma linha do registro: a de qualquer usuário do Windows, a pasta real do perfil e o
// <usuario> que o registro já gravou. O relatório fica com uma notação só, a mesma que o app usa nas telas (%APPDATA%\...).
function maskFolders(line, profile) {
  const out = line.replace(USER_FOLDER, match => PROFILE + (/[\\/]$/.test(match) ? match.slice(-1) : '')).replace(HIDDEN_USER, PROFILE);
  return profile ? out.replace(profile, PROFILE) : out;
}
// Função que apaga das linhas do registro os nomes escolhidos e os nicks (lista private), só palavra inteira. Ficam de fora o nome padrão
// ("Conta 2": não diz nada de pessoal, e o número é como o registro identifica a conta) e textos de uma letra só (trocam artigos de
// frase). Sem o que apagar, devolve a própria linha.
function hider(list) {
  const words = [...new Set(Array.isArray(list) ? list.filter(item => typeof item === 'string') : [])].map(text)
    .filter(word => word.length >= 2 && !DEFAULT_NAME.test(word) && WELL_FORMED.test(word)).sort((a, b) => b.length - a.length);
  const pattern = words.length ? safe(() => new RegExp('(?<![\\p{L}\\p{N}_])(?:' + words.map(escapeRE).join('|') + ')(?![\\p{L}\\p{N}_])', 'giu')) : null;
  return pattern ? line => safe(() => line.replace(pattern, '<conta>')) ?? '' : line => line;
}
// Linha do registro como vai no relatório. A última operação é sempre o filtro; se a limpeza falhar, a linha sai (nunca sai sem limpar).
const eventLine = (line, profile, hide) => sanitize(hide(sanitize(maskFolders(line, profile), LINE_LIMIT)), LINE_LIMIT);
function eventLines(log, profile, hide) {
  const kept = safe(() => log.filter(item => typeof item === 'string' && !/\[bloqueio\]/i.test(item)).slice(-MAX_EVENTS)); // Primeiro sai o que não é linha; depois ficam os últimos.
  return (Array.isArray(kept) ? kept : []).flatMap(item => { const line = safe(() => eventLine(item, profile, hide)); return line ? [line] : []; });
}

// Em GB com uma casa decimal, no formato do Brasil: "15,9 GB".
const memoryGB = total => Number.isFinite(total) && total > 0 && total <= 2 ** 50 ? (total / 2 ** 30).toFixed(1).replace('.', ',') + ' GB' : UNKNOWN;
function systemLine(system) {
  const platform = text(key(system, 'platform')), release = text(key(system, 'release'));
  // Só os sistemas conhecidos (os do Node) entram com nome; a versão só se vier em formato de versão.
  if (!Object.hasOwn(SYSTEMS, platform)) return 'Sistema operacional: ' + UNKNOWN;
  return 'Sistema operacional: ' + SYSTEMS[platform] + (RELEASE.test(release) ? ' ' + release : '');
}
function environment(app, system, memory) {
  const arch = key(system, 'arch');
  return ['Versão do app: ' + clean(VERSION, key(app, 'version')), 'Electron: ' + clean(VERSION, key(app, 'electron')), systemLine(system),
    'Arquitetura: ' + (ARCHS.has(arch) ? arch : UNKNOWN), 'RAM total: ' + memoryGB(key(memory, 'total'))];
}
// "última leitura há 5 s", "há 2 min", "há 1 h 05 min". Idade sem número (nunca houve leitura, ou relógio sem valor) fica explícita.
function reading(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return 'nenhuma leitura até agora';
  const seconds = Math.floor(Math.max(0, ms) / 1000), minutes = Math.floor(seconds / 60);
  if (seconds < 60) return 'última leitura há ' + seconds + ' s';
  if (minutes < 60) return 'última leitura há ' + minutes + ' min';
  return 'última leitura há ' + Math.floor(minutes / 60) + ' h' + (minutes % 60 ? ' ' + String(minutes % 60).padStart(2, '0') + ' min' : '');
}
// De uma conta, só o que o relatório pode usar. Nome, nick e preferências nem são procurados.
function pick(row, index) {
  const game = key(row, 'game');
  return { number: whole(key(row, 'number')) ?? index + 1, inMode: key(row, 'inMode') !== false, on: key(row, 'on') === true, pageProblem: key(row, 'pageProblem') === true,
    game: game == null ? null : { problem: key(game, 'problem'), slow: key(game, 'slow'), place: key(game, 'place') }, readMs: key(row, 'readMs'), rates: key(row, 'rates'),
    visible: key(row, 'visible') };
}
// Pulso como na barra (bar.js): conta desligada; problema da página ou do jogo vence o resto; depois o pulso do jogo.
function pulseKey(account) {
  if (!account.on) return 'off';
  if (account.pageProblem || Boolean(account.game?.problem)) return 'problem';
  return safe(() => pulseOf(account.game)) ?? 'waiting';
}
// Com métricas quando o app mediu ao menos uma das duas taxas da conta (XP/h ou Gold/h); zero conta como medido.
const hasRates = rates => Array.isArray(rates) && rates.slice(0, 2).some(rate => typeof rate === 'number' && Number.isFinite(rate) && rate >= 0);
function accountLine(account) {
  const pulse = pulseKey(account), head = 'Conta ' + account.number + ': ';
  if (pulse === 'off') return head + PULSES.off;
  return head + 'pulso ' + (Object.hasOwn(PULSES, pulse) ? PULSES[pulse] : PULSES.waiting) + '; ' + reading(account.readMs) + '; ' +
    (hasRates(account.rates) ? 'com' : 'sem') + ' métricas; ' + (account.visible === true ? 'visível' : account.visible === false ? 'oculta' : 'visibilidade desconhecida');
}
// A contagem e uma linha por conta do modo. Conta fora do modo (a quarta no modo de 3) não aparece.
function accountSection(count, rows) {
  const accounts = (safe(() => rows.map(pick)) ?? []).filter(account => account.inMode), on = accounts.filter(account => account.on).length;
  return { summary: 'Contas configuradas: ' + (whole(count) ?? accounts.length) + ' (' + on + (on === 1 ? ' ligada)' : ' ligadas)'), lines: accounts.map(accountLine) };
}
function performanceLine(options) {
  const state = (value, on, off, unknown) => value === true ? on : value === false ? off : unknown;
  const view = key(options, 'view');
  return 'Desempenho: modo leve ' + state(key(options, 'light'), 'ligado', 'desligado', UNKNOWN) + '; economia ' + state(key(options, 'economy'), 'ligada', 'desligada', 'desconhecida') +
    '; vista ' + (Object.hasOwn(VIEWS, view) ? VIEWS[view] : UNKNOWN);
}
function windowLine(bounds) {
  const width = whole(key(bounds, 'width')), height = whole(key(bounds, 'height'));
  return 'Janela: ' + (width && height ? width + ' × ' + height : UNKNOWN) + (key(bounds, 'maximized') === true ? ' (maximizada)' : '');
}

// Monta o relatório. Dados: app { version, electron }, os { platform, release, arch }, memory { total } em bytes, accountCount,
// accounts [{ number, inMode, on, pageProblem, game { problem, slow, place }, readMs, rates [xpH, goldH], visible }], performance
// { light, economy, view }, window { width, height, maximized }, log (linhas do registro, a mais antiga primeiro), private (o que
// apagar das linhas), home (pasta do perfil) e now (relógio). Devolve o texto pronto para a área de transferência.
function buildProblemReport(data) {
  const when = safe(() => localStamp(safe(() => (key(data, 'now') ?? Date.now)())));
  try {
    const profile = profilePattern(key(data, 'home')), hide = hider(key(data, 'private'));
    const accounts = accountSection(key(data, 'accountCount'), key(data, 'accounts'));
    const events = eventLines(key(data, 'log'), profile, hide);
    const heading = events.length ? 'Últimos eventos do Registro de erros (' + events.length + ')' : 'Últimos eventos do Registro de erros: nenhum evento registrado ainda.';
    // Toda linha, as do relatório e as do registro, sai pelo filtro; por isso o formato não tem recuo nem espaço duplo (o filtro junta).
    return [
      TITLE, 'Gerado em: ' + when, '',
      ...environment(key(data, 'app'), key(data, 'os'), key(data, 'memory')), accounts.summary,
      performanceLine(key(data, 'performance')), windowLine(key(data, 'window')), '',
      'Estado das contas', ...accounts.lines, '',
      ...(key(data, 'diagnostics') ?? []),
      heading, ...events, '',
      'Fim do relatório.'
    ].map(line => line ? sanitize(line, LINE_LIMIT) : '').join('\n');
  } catch {
    return [TITLE, 'Gerado em: ' + when, '', 'O app não conseguiu montar o diagnóstico deste relatório.'].join('\n');
  }
}

const pulseLabel = account => PULSES[pulseKey(account)];
module.exports = { buildProblemReport, MAX_EVENTS, pulseLabel };
