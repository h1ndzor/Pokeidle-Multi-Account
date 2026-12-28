'use strict';

// Só constantes locais e contadores. Nunca encaminhar tipos de mensagem,
// exceções, nomes de canal ou textos de erro externos.
const count = n => Number.isSafeInteger(n) && n >= 0 ? n : '?';
const flag = b => b === true ? 'sim' : b === false ? 'não' : '?';
const frames = s => 'quadros: ' + count(s?.frames) + '; ignorados: ' + count(s?.ignored) +
  '; JSON inválido: ' + count(s?.invalidJson) + '; tipos desconhecidos: ' + count(s?.unknownTypes);

function createDiagnostics(log, now = Date.now) {
  const last = new Map();
  function due(id, group, period = 300000) {
    const key = id + ':' + group, at = now(), previous = last.get(key);
    if (at >= previous && at - previous < period) return false;
    last.set(key, at);
    return true;
  }
  return {
    frames(id, stats, expected) {
      // Chat/ping não devem esconder a primeira anomalia nem virar avisos.
      if (expected) {
        if (due(id, 'filtro', 3600000)) log.info('vigia', 'Conta ' + (id + 1) + ': filtro normal; ' + frames(stats));
      } else if (due(id, 'formato')) log.warn('vigia', 'Conta ' + (id + 1) + ': ' + frames(stats));
    }
  };
}

function type(x) {
  if (x === null) return 'nulo';
  if (Array.isArray(x)) return 'lista';
  return ({number:'número', boolean:'booleano', string:'texto', object:'objeto'})[typeof x] || 'ausente';
}
function shape(value) {
  const kind = type(value);
  if (kind !== 'objeto' && kind !== 'lista') return kind;
  const keys = Object.keys(value);
  const types = new Set();
  // Não percorrer estruturas profundas nem reproduzir chaves de mapas (podem ser IDs).
  for (const k of keys.slice(0, 128)) types.add(type(value[k]));
  const sample = keys.length > 128 ? ' (amostra)' : '';
  return kind + '{chaves:' + keys.length + ', valores:' + ([...types].join('/') || 'nenhum') + sample + '}';
}

// Vocabulário fechado, não uma regra de "identificador válido": até uma chave
// booleana pode ser um nick. Não usar esses nomes para decidir o estoque. Os
// sinônimos de lançar bolas entram só para o diagnóstico revelar o nome do
// interruptor (nome e tipo, nunca o valor).
const automationKey = /^(?:auto_?)?(?:use|usar|lancar|lançar|throw|enable)?_?(?:balls?|pokeballs?|bolas?|potions?|pocoes|pocao|poções|poção|revives?|reviver|capture|catch|captura|capturar|heal|cura|curar|lancar|lançar|throws?|launch|arremessar|arremesso|jogar|jogada|tirar|disparar)(?:_?(?:enabled|active|ativo|ativa|auto|on|ids|always|sempre|all|tudo|loop|continuo|contínuo|automatico|automático))?$/i;
function stockShape(stock) {
  if (!stock) return 'indisponível (sem estado recente)';
  const a = stock.automation, keys = [];
  if (type(a) === 'objeto') {
    for (const k of Object.keys(a)) {
      if (keys.length >= 24) break;
      if (k.length > 40 || !automationKey.test(k)) continue;
      if (typeof a[k] === 'boolean' || Array.isArray(a[k]) || /ids$/i.test(k)) keys.push(k + ': ' + shape(a[k]));
    }
  }
  return 'balls: ' + shape(stock.balls) + '; items: ' + shape(stock.items) +
    '; automation: ' + shape(a) + (keys.length ? ' [' + keys.join(', ') + ']' : '');
}

function supportLines({strict, hidden, windows, remote, lives, rows}) {
  const open = lives?.lives ?? [];
  const lines = [
    'Opções e leituras',
    'Modo estrito: ' + flag(strict) + '; ocultar jogos: ' + flag(hidden),
    'Lives no app: ligado: ' + flag(lives?.enabled) + '; limites Twitch/Kick: ' + count(lives?.maxTwitch) + '/' + count(lives?.maxKick) +
      '; vigia de memória: ' + flag(lives?.memoryGuard) + '; memoryWarning: ' + flag(lives?.memoryWarning) +
      '; abertas: ' + open.length + '; com erro: ' + open.filter(l => l?.erro).length + '; erro geral: ' + flag(!!lives?.error),
    'Avisos de estoque — Windows: ' + flag(windows) + '; remoto: ' + flag(remote)
  ];
  rows.forEach(({stats, groups}, i) => {
    const label = 'Conta ' + (i + 1) + ': ';
    lines.push(label + frames(stats));
    lines.push(label + 'estoque: ' + ['bolas','pocoes','revives'].map(k => {
      const g = groups?.[k];
      return k + ' ' + (g?.disponivel ? 'ativo: ' + flag(g.ativo) : 'indisponível');
    }).join('; '));
  });
  lines.push('', 'Formato do estoque (amostra)');
  rows.forEach(({stock}, i) => lines.push('Conta ' + (i + 1) + ': ' + stockShape(stock)));
  return [...lines, ''];
}

module.exports = { createDiagnostics, supportLines };
