'use strict';

// Só constantes locais e contadores. Nunca encaminhar tipos de mensagem,
// exceções, destinos da hunt, nomes de canal ou textos de erro externos.
const count = n => Number.isSafeInteger(n) && n >= 0 ? n : '?';
const flag = b => b === true ? 'sim' : b === false ? 'não' : '?';
const frames = s => 'quadros: ' + count(s?.frames) + '; ignorados: ' + count(s?.ignored) +
  '; JSON inválido: ' + count(s?.invalidJson) + '; tipos desconhecidos: ' + count(s?.unknownTypes);

const reasons = new Set([
  'Limite de três retornos por hora', 'Limite de trocas', 'Carência entre trocas',
  'Aguardando leitura segura', 'Sem evento ou ranking confiável', 'Sem destino confiável',
  'Troca sem confirmação suficiente', 'Confirmando sinais da /hunt', 'Já está na hunt de destino',
  'Sem hunt liberada para XP', 'Sem Outland liberada no ranking', 'Confirmando retorno',
  'Endereço inesperado.', 'Limpeza não confirmada.', 'Falha na limpeza.', 'Falha ao navegar.',
  'Origem inesperada.', 'Documento substituído.', 'Recarga durante o retorno.', 'Recarga protegida.',
  'Falha no temporizador de confirmação.',
  'Troca interrompida.', 'Retorno interrompido.', 'XP não aumentou em cinco minutos.',
  'Retorno não confirmado em 60 s.', 'Hunt diferente da solicitada.', 'Saiu da hunt após o retorno.',
  'Conexão substituída.', 'Retorno cancelado após a reserva.', 'Falha ao salvar a troca.'
]);
function reason(text) {
  const short = typeof text === 'string' ? text.replace(/ Confira e desligue\/ligue a opção\.$/, '') : '';
  return reasons.has(short) ? short : 'Sem confirmação';
}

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
    },
    pause(id, text) {
      const message = reason(text);
      if (due(id, message)) log.warn('auto-hunt', 'Conta ' + (id + 1) + ': pausa: ' + message);
    },
    hunt(id, kind, total) {
      const message = {
        nula: 'leituras nulas da /hunt: ' + count(total),
        falha: 'falha no ciclo de leitura', limite: 'pausa: limite de trocas',
        temporizador: 'falha no temporizador'
      }[kind];
      if (message && due(id, kind)) log.warn('auto-hunt', 'Conta ' + (id + 1) + ': ' + message);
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

function huntLine(hunt, pause) {
  if (!hunt) return 'indisponível';
  const decision = hunt.melhorHunt;
  const mode = hunt.modo === 'trocar' ? 'trocar' : hunt.modo === 'sugerir' ? 'sugerir' : '?';
  const plan = hunt.plano === 'farm' ? 'farm' : hunt.plano === 'xp' ? 'xp' : '?';
  const enabled = hunt.sugerirHunt === true;
  const paused = enabled && (!!pause || decision?.motivo === 'Limite de trocas');
  const action = decision?.acao === 'sugerir' ? 'sugestão disponível' : decision?.acao === 'trocar' ? 'troca solicitada' : null;
  const why = !enabled ? 'desligado' : pause ? reason(pause) : action || reason(decision?.motivo);
  return 'ligado: ' + flag(enabled) + '; modo: ' + mode + '; plano: ' + plan + '; pausa: ' + flag(paused) +
    '; motivo: ' + why + '; leituras nulas da /hunt: ' + count(hunt.leiturasNulas);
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
  rows.forEach(({stats, groups, hunt, pause, choiceEnabled, choiceSummary}, i) => {
    const label = 'Conta ' + (i + 1) + ': ';
    lines.push(label + 'Escolha da Torre ligada: ' + flag(choiceEnabled) + '; motivos e sinais nesta sessão: ' + (choiceSummary ?? '?'));
    lines.push(label + frames(stats), label + 'Auto hunt v2: ' + huntLine(hunt, pause));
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
