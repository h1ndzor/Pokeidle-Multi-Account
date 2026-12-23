'use strict';
// Uma memória por conta, só no processo principal. O chamador substitui memory
// pelo resultado ANTES de qualquer efeito.
const GRACE = 300000, FRESH = 60000, HOUR = 3600000;
const validSlug = s => typeof s === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,39}$/.test(s);
const validPrefs = v => Array.isArray(v) && v.length === 4 && Array.from(v).every(x => typeof x === 'boolean');
const recent = (at, now) => Number.isFinite(at) && at <= now && now - at < FRESH;

// O arquivo local guarda somente os instantes, não destino nem autorização.
function history(rows, now = Date.now()) {
  return Array.from({length:4}, (_, i) => {
    if (rows === undefined) return [];
    const row = rows?.[i];
    if (!Array.isArray(row) || row.length > 3 || !row.every(t => Number.isSafeInteger(t) && t >= 0))
      return [now, now, now];
    return row.filter(t => now - t < HOUR);
  });
}

function decide(s, now, destination = null) {
  const switching = destination !== null;
  const prev = s.memory ?? {};
  const attempts = (prev.attempts ?? []).filter(t => now - t < HOUR);
  // Cancelar reinicia a carência, mas não libera outra ação na mesma visita.
  const memory = { attempts, used: !!prev.used, failed: !!(prev.failed || s.failed) };
  const result = (action, reason) => ({ action, reason, memory });
  const cancel = reason => result('cancelar', reason);
  const pause = reason => result('pausar', reason);
  if (s.enabled !== true) {
    memory.failed = false; // desligar e religar é o reconhecimento explícito
    return cancel('Desligado');
  }
  // Pausa temporária (celular) não é desligamento: preserva falha, tentativas e
  // bloqueio. Só o desligamento local acima reconhece a falha.
  if (s.suspended === true) return cancel('Pausado pelo celular');
  if (memory.failed) return pause('Falha no retorno. Confira a conta e religue a opção.');
  if (s.locked) return cancel('Aplicativo bloqueado');
  if (!s.active) return cancel('Conta desligada ou suspensa');
  if (!s.inSchedule) return cancel('Fora do horário');
  if (s.expanded) return cancel('Conta ampliada');
  if (!s.online || !recent(s.frameAt, now)) return cancel('Sem conexão recente');
  if (!recent(s.readAt, now)) return cancel('Sem leitura recente');
  if (s.place === 'hunt') memory.used = false;
  if (s.tower || s.towerPending || s.place === 'torre') return cancel('Torre em andamento ou pendente');
  if (s.arena || s.safari || s.mystic || s.home || s.place !== (switching ? 'hunt' : 'centro')) return cancel('Fora do Centro ou em outra atividade');
  if (s.busy || s.manual || s.modal || (s.problem && (switching || s.problem !== 'stuck'))) return cancel('Conta ocupada ou com aviso');
  if (!validSlug(s.slug)) return cancel('Ainda não vi uma hunt válida nesta conexão');
  if (memory.used) return cancel('Retorno já solicitado nesta visita');
  if (attempts.length >= 3) return pause('Limite de três retornos por hora');
  if (!Number.isSafeInteger(s.xp) || s.xp < 0) return cancel('Sem leitura de XP');
  // V2 só sai de uma hunt conhecida. A espera por XP parado no Centro
  // continua exclusiva do retorno; a troca exige o aval atual do motor.
  if (switching) {
    if (!s.switchEnabled || !s.connection || s.welcomed !== true || !s.document ||
        !validSlug(destination) || destination === s.slug || !s.shortcut)
      return cancel('Troca não autorizada');
    attempts.push(now);
    return { ...result('agir', 'Trocar de hunt'), slug: destination };
  }
  const grace = s.graceMs ?? GRACE;
  if (!Number.isSafeInteger(grace) || grace <= 0 || !Number.isFinite(s.placeFor) || s.placeFor < 0)
    return cancel('Tempo de espera inválido');
  // Conta só o intervalo entre leituras de XP. Um frame ou uma consulta da
  // interface não transforma o último valor conhecido em uma nova amostra.
  const entered = s.enteredAt ?? now - s.placeFor;
  const continuous = recent(prev.readAt, s.readAt) && recent(prev.frameAt, s.frameAt) &&
    prev.xp === s.xp && prev.slug === s.slug && prev.since >= entered;
  const since = continuous ? prev.since : now;
  Object.assign(memory, { since, readAt: s.readAt, frameAt: s.frameAt, xp: s.xp, slug: s.slug });
  if (s.placeFor < grace || s.readAt - since < grace) return result('esperar', 'Aguardando tempo no Centro sem ganhar XP');
  // O atalho autorizado é só a navegação da Torre. Não inferir prontidão para cliques.
  if (s.shortcut !== true && (s.ready !== true || s.supplies !== true || s.access !== true || s.clear !== true))
    return pause('XP parado. Confira equipe, itens, janelas e acesso à hunt.');
  memory.used = true;
  attempts.push(now);
  return { ...result('agir', 'Voltar à última hunt'), slug: s.slug };
}

module.exports = { decide, validSlug, validPrefs, FRESH, history };
