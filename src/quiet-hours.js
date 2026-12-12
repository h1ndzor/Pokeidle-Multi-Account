// "Não incomodar" e modo privacidade dos avisos (Ajustes → Alertas): regras puras, sem Electron, sem disco e sem DOM.
// O relógio e as preferências entram por parâmetro, para dar para testar no Node.
//
// - Horários no formato "HH:MM" do relógio do próprio computador (o que o campo de horário da tela devolve).
// - A janela vai do início (incluído) até o fim (não incluído): das 23:00 às 07:00, silencia 23:00, 23:59, 00:00 … 06:59 e para
//   às 07:00. Se o início é depois do fim, a janela atravessa a meia-noite. Início igual ao fim não é janela: nunca silencia.
// - Exceção: shiny e lendário sempre passam. O app usa um tipo só de aviso para os dois ("shiny": "✨ Shiny capturado" e
//   "👑 Lendário capturado", em game-watch.js); é esse tipo que passa. Os outros tipos são silenciados na janela.
// - Modo privacidade: o aviso sai, mas sem detalhes da conta; o título e o texto viram "PokeIdle Multi" e "Aviso de uma conta".
//   O que fica dentro do app (a Atividade) não muda.
// - Nas preferências: quietHours = { enabled, start, end } e privateAlerts = booleano. Os dois começam desligados. Horário
//   inválido ou janela vazia no arquivo não derruba o carregamento: a opção fica desligada, com os horários padrão (sem saber a
//   janela que a pessoa quis, nada é silenciado).
// - Nada aqui lança: entrada estranha vale como desligado ou como opção recusada.
const ALWAYS_PASS = 'shiny'; // Tipo do aviso que passa sempre: shiny e lendário.
const DEFAULTS = Object.freeze({ enabled: false, start: '23:00', end: '07:00' });
const PRIVATE = Object.freeze({ title: 'PokeIdle Multi', text: 'Aviso de uma conta' });
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
const KEYS = { enabled: 'boolean', start: 'string', end: 'string', privacy: 'boolean' };

// Minutos depois da meia-noite local de um "HH:MM" válido (0 a 1439); null para qualquer outra coisa.
function minutesOf(value) {
  const match = TIME.exec(typeof value === 'string' ? value : '');
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

// O minuto (0 a 1439, contado da meia-noite local) está dentro da janela? Limites exatos: o início entra, o fim não.
function inWindow(start, end, minute) {
  const from = minutesOf(start), to = minutesOf(end);
  if (from === null || to === null || from === to || !Number.isInteger(minute) || minute < 0 || minute > 1439) return false;
  return from < to ? minute >= from && minute < to : minute >= from || minute < to;
}

// Minutos depois da meia-noite local neste instante; null se `date` não é uma data com hora válida.
function localMinute(date) {
  try { return date && Number.isFinite(date.getTime()) ? date.getHours() * 60 + date.getMinutes() : null; } catch { return null; }
}

// A janela está valendo neste instante? Valem as horas locais de `date` (as do computador).
function isQuiet(settings, date) {
  try { return settings?.enabled === true && inWindow(settings.start, settings.end, localMinute(date) ?? -1); } catch { return false; }
}

// O "Não incomodar" segura este aviso agora? `types` são os tipos dele (uma lista ou um só); com shiny ou lendário entre eles,
// passa. Fora da janela, ou com a opção desligada, nada é segurado.
function silences(settings, types, date) {
  if (!isQuiet(settings, date)) return false;
  return !(Array.isArray(types) ? types : [types]).includes(ALWAYS_PASS);
}

// O que sai do app: no modo privacidade, o texto genérico, sem número, nome ou espécie; senão o título e o texto como vieram.
function outing(privateAlerts, title, text) {
  return privateAlerts === true ? { ...PRIVATE } : { title, text };
}

// A preferência da janela como pode ser usada: só com os dois horários válidos e diferentes.
function quietOf(value) {
  try {
    if (!value || typeof value !== 'object') return { ...DEFAULTS };
    const start = minutesOf(value.start), end = minutesOf(value.end);
    if (start === null || end === null || start === end) return { ...DEFAULTS };
    return { enabled: value.enabled === true, start: value.start, end: value.end };
  } catch { return { ...DEFAULTS }; } // Objeto hostil: fica o padrão.
}
function privacyOf(value) { return value === true; }

// O que o comando quiet-options aceita: um objeto com uma ou mais das chaves conhecidas, cada uma com o valor certo. Devolve uma
// cópia simples do que veio, ou null.
function optionsOf(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  try {
    const out = {};
    for (const key of Object.keys(value)) {
      if (!Object.hasOwn(KEYS, key)) return null;
      const item = value[key];
      if (KEYS[key] === 'string' ? minutesOf(item) === null : typeof item !== 'boolean') return null;
      out[key] = item;
    }
    return Object.keys(out).length ? out : null;
  } catch { return null; } // Objeto hostil: recusado.
}
const validOptions = value => optionsOf(value) !== null;

// As preferências depois de um comando da tela: só o que veio muda, o resto fica como está. null se o valor não serve ou se a
// janela ficar vazia (início igual ao fim). `settings` é { quietHours, privateAlerts } e nunca é alterado.
function withOptions(settings, value) {
  const options = optionsOf(value);
  if (!options) return null;
  const quiet = quietOf(settings?.quietHours), privacy = privacyOf(settings?.privateAlerts);
  const start = options.start ?? quiet.start, end = options.end ?? quiet.end;
  if (minutesOf(start) === minutesOf(end)) return null;
  return { quietHours: { enabled: options.enabled ?? quiet.enabled, start, end }, privateAlerts: options.privacy ?? privacy };
}

module.exports = { ALWAYS_PASS, DEFAULTS, PRIVATE, minutesOf, inWindow, isQuiet, silences, outing, quietOf, privacyOf, optionsOf, validOptions, withOptions };
