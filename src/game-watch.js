// O que o app sabe do jogo em cada conta, sem tocar na página: as mensagens que o servidor manda pelo WebSocket
// (lidas pelo depurador do Chromium, só leitura) e uma consulta curta à página a cada poucos segundos.
//
// - "welcome" traz o estado inteiro da conta; "estado" traz só os campos que mudaram (o jogo junta com Object.assign).
//   Daqui saem o lugar (hunt, Centro, arena do boss, Torre…) e as lives oficiais da Twitch e da Kick.
// - "batalha" traz os eventos da luta: capturas (com shiny e potência) e abates (com os drops).
// - A consulta à página lê a sessão que o próprio jogo guarda ("sessao-hunt:<nick>"), a janela de "Conta aberta em
//   outro lugar", a tela de login, o selo de voto e as compras confirmadas pelo Rotom Sniper.
// Tudo aqui é lógica pura, testável sem Electron.

const { validSlug, FRESH } = require('./auto-hunt');
const RARE_DROPS = new Map([
  [70000, 'Boss Token'], [70011, 'Fragmento de Chave'], [70012, 'Fragmento de Shiny Stone'], [70013, 'Fragmento de Bicicleta'],
  [70014, 'Fragmento de Mega Stone'], [70015, 'Fragmento de Mega Stone Shiny'], [59194, 'Peça de TM'], [40530, 'Peça de TM AoE']
]);
// Itens raros cujo ID muda de módulo para módulo no jogo: reconhecidos pelo nome.
const RARE_NAME = /ticket|bone|osso|fragment|fragmento|token|tm disk|egg|ovo/i;
const SKIP_TYPES = /^\{"t":"(campo|campo\.init|pong|vivo|chat[\w.]*|ranking[\w.]*|praca\.salas|market|mercado[\w.]*|onlineUnicos|comunidade|amigos|comercio)"/;
const SESSION_DROPS = ['bossTokens', 'fragChave', 'fragShiny', 'fragBicicleta', 'ossoSacrificio', 'fragMega', 'fragMegaShiny', 'tmPeca', 'tmPecaAoe', 'ticketMistico', 'ticketSafari', 'fragOvoShiny'];

const text = (value, max = 40) => String(value ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
const count = value => Number.isFinite(Number(value)) ? Math.max(0, Math.floor(Number(value))) : 0;

function liveList(source, key) {
  if (!Array.isArray(source?.oficiais)) return null;
  return source.oficiais.filter(c => c && c.aoVivo && c.ativo !== false && typeof c[key] === 'string' && /^[\w.-]{1,40}$/.test(c[key]))
    .map(c => ({ name: c[key], viewers: count(c.espectadores) }))
    .sort((a, b) => b.viewers - a.viewers);
}

// Só o que a troca automática da Torre precisa de cada pokémon da equipe (a lista inteira tem o depot todo).
function teamMember(p) {
  if (!p || typeof p !== 'object' || p.slot == null || p.id == null) return null;
  return { id: p.id, slot: Number(p.slot), nome: text(p.nome, 30), speciesId: Number(p.speciesId) || 0, level: count(p.level),
    hp: Number(p.hp) || 0, maxHp: Number(p.maxHp) || 0, poder: Number(p.poder) || 0,
    tipos: Array.isArray(p.tipos) ? p.tipos.slice(0, 2).map(t => text(t, 12).toUpperCase()) : [],
    tmElemental: p.tmElemental ? text(p.tmElemental, 12).toUpperCase() : null };
}

// Fonte da política de escolha, independente dos defaults históricos de teamMember.
// Não publica a equipe. Valores ausentes/inválidos não viram HP zero.
const choiceNumber = n => Number.isFinite(n) ? n : null;
function choiceMember(p) {
  return { id: p.id, slot: choiceNumber(p.slot), speciesId: choiceNumber(p.speciesId), hp: choiceNumber(p.hp), hpMax: choiceNumber(p.maxHp),
    caido: Number.isFinite(p.hp) ? p.hp === 0 : null,
    nivel: choiceNumber(p.level), poder: choiceNumber(p.poder) };
}

const PACE_KEEP_MS = 80 * 60000;
const CLOCK_TTL = 30 * 60000;
const CLOCK_MARGIN = 250;

function createGameState({ discarded = () => {}, record = () => {}, now = Date.now } = {}) {
  let handshake = null, calibration = null, welcomed = false;
  let clockIssue = 'sem calibração';
  function invalidateClock(reason) {
    calibration = null;
    clockIssue = reason;
  }
  function checkClock(at) {
    if (!calibration) return;
    const age = at - calibration.confirmedAt;
    // A referência monotônica continua no welcome: renovações não escondem deriva acumulada.
    if (age > CLOCK_TTL) invalidateClock('calibração expirada (30 min)');
    else if (!Number.isFinite(age) || age < 0 ||
      Math.abs(performance.now() - calibration.mono - (at - calibration.at)) > CLOCK_MARGIN) {
      invalidateClock('salto no relógio');
    }
  }
  function confirmClock(server, at) {
    if (!calibration || !Number.isFinite(server)) return;
    const delta = server - at - calibration.offset;
    if (Math.abs(delta) > calibration.error + 1500) {
      invalidateClock('carimbo do servidor divergente');
      return;
    }
    // O estado não mede ida e volta. Só estender a validade, nunca mover o offset
    // nem encolher o erro. Admitir atraso pequeno, não avanço além do intervalo inicial.
    if (!Number.isSafeInteger(server) || server <= calibration.lastServer) return;
    calibration.lastServer = server;
    if (delta >= -calibration.error - CLOCK_MARGIN && delta <= calibration.error) calibration.confirmedAt = at;
  }
  function choiceClockIssue() {
    if (!socketOpen || !welcomed) return 'conexão sem welcome';
    checkClock(now());
    return calibration ? null : clockIssue;
  }
  function choiceClock() {
    if (choiceClockIssue()) return null;
    return { offset: calibration.offset, error: calibration.error + CLOCK_MARGIN };
  }
  let rewardFloor = null;
  let hasTeam = false;
  const choiceTeam = new Map();
  let fields = null; // os campos do estado que importam aqui, já juntados
  let team = new Map(); // equipe (pokémon com slot), atualizada como o jogo junta: lista inteira, pkMud e pkFora
  let typeChart = null, amplification = 1.5, towerRotation = null;
  let sessaoEstoque = null, estadoLidoEm = 0; // carimbo do último quadro de estado mesclado (painel móvel)
  // Confirmação recente por campo do estoque: cada um vale só se chegou num quadro
  // recente da sessão. Um delta que só muda outro campo (ex.: noCentro) não renova
  // bolas, itens nem automação antigos.
  const estoqueCamposEm = { balls: 0, items: 0, automation: 0 };
  let lastHunt = '', huntReadAt = null, connection = null;
  // Mesma origem de hunt() usada pela Torre. Nunca validar depois de cortar o texto.
  const hunt = () => typeof fields?.huntSlug === 'string' ? text(fields.huntSlug, 40) : '';
  function rememberHunt() {
    if (!socketOpen || !welcomed || place() !== 'hunt') return;
    lastHunt = validSlug(fields.huntSlug) ? hunt() : '';
  }
  function forgetHunt() { lastHunt = ''; huntReadAt = null; }
  let lastFrameAt = 0, socketOpen = false, socketClosedAt = 0;
  let probe = null, probeAt = 0;
  let placeSince = 0, lastPlace = null;
  // Abates da sessão de caça (o contador do próprio jogo), a cada leitura: mostra se a conta parou ou ficou lenta.
  let paceSamples = [];
  const stats = { frames: 0, ignored: 0, invalidJson: 0, unknownTypes: 0, captures: 0, kills: 0 }; // desde que o vigia ligou: mostra que as mensagens estão chegando

  // Há quanto tempo o contador de abates não sobe (só na hunt, com leituras suficientes).
  function idleFor() {
    if (paceSamples.length < 2) return 0;
    let since = paceSamples[0].at;
    for (let i = 1; i < paceSamples.length; i++) if (paceSamples[i].k > paceSamples[i - 1].k) since = paceSamples[i].at;
    return now() - since;
  }

  function merge(partial, full) {
    if (!partial || typeof partial !== 'object') return;
    const { pokemons, pkMud, pkParcial, pkFora, dexMud: _dm, dexFora: _df, pokedex: _px, cheio, ...rest } = partial;
    const restart = full || cheio || !fields;
    if (restart || Array.isArray(pokemons)) hasTeam = Array.isArray(pokemons);
    if (restart || Array.isArray(pokemons)) choiceTeam.clear();
    const updateChoice = p => {
      if (!p || !Number.isSafeInteger(p.id) || p.id <= 0 || !Object.hasOwn(p, 'slot')) { hasTeam = false; return; }
      if (p.slot === null) choiceTeam.delete(p.id);
      else choiceTeam.set(p.id, choiceMember(p));
    };
    if (Array.isArray(pokemons)) {
      const ids = new Set();
      for (const p of pokemons) {
        if (ids.has(p?.id)) hasTeam = false;
        ids.add(p?.id); updateChoice(p);
      }
    }
    if (Array.isArray(pkMud)) for (const p of pkMud) updateChoice(p);
    // Protocolo delta 2: pkMud substitui; pkParcial só corrige os campos enviados.
    // O cliente não aplica esses remendos no quadro cheio. Não inventar membros de um delta.
    if (!restart && pkParcial != null) {
      if (!Array.isArray(pkParcial)) hasTeam = false;
      else for (const p of pkParcial) {
        if (!Number.isSafeInteger(p?.id) || p.id <= 0) { hasTeam = false; continue; }
        const old = choiceTeam.get(p.id);
        if (p.slot === null) { choiceTeam.delete(p.id); continue; }
        if (!old) {
          if (p.slot != null) hasTeam = false;
          continue;
        }
        choiceTeam.set(p.id, choiceMember({ slot: old.slot, speciesId: old.speciesId, hp: old.hp, maxHp: old.hpMax, level: old.nivel, poder: old.poder, ...p }));
      }
    }
    if (Array.isArray(pkFora)) for (const id of pkFora) choiceTeam.delete(id);
    // Sessão nova (welcome/cheio) começa sem confirmação nenhuma; cada campo conta
    // como confirmado só quando chega de verdade neste quadro (ausência não é zero).
    if (!Array.isArray(partial)) estadoLidoEm = now();
    if (restart) { estoqueCamposEm.balls = 0; estoqueCamposEm.items = 0; estoqueCamposEm.automation = 0; }
    for (const campo of ['balls', 'items', 'automation']) if (rest[campo] != null) estoqueCamposEm[campo] = now();
    fields = restart ? rest : Object.assign(fields, rest);
    if (restart || Array.isArray(pokemons)) team = new Map((Array.isArray(pokemons) ? pokemons : []).map(teamMember).filter(Boolean).map(m => [m.id, m]));
    for (const p of Array.isArray(pkMud) ? pkMud : []) { const m = teamMember(p); if (m) team.set(m.id, m); else if (p?.id != null) team.delete(p.id); }
    for (const id of Array.isArray(pkFora) ? pkFora : []) team.delete(id);
    if (!fields.torre || fields.noCentro === true || fields.torre.andar > rewardFloor) rewardFloor = null;
    if (fields.torre?.escolha && Number.isSafeInteger(fields.torre.andar)) rewardFloor = fields.torre.andar;
    const current = place();
    if (current !== lastPlace) { lastPlace = current; placeSince = now(); }
  }

  function choicePolicyIssue(principalId) {
    const t = fields?.torre;
    if (!socketOpen || fields?.noCentro !== false) return 'Torre não confirmada';
    if (!Number.isSafeInteger(t?.andar) || t.andar < 1 || !Number.isSafeInteger(t.alvo)) return 'andar ou meta inválidos';
    if (t.andar >= t.alvo) return 'andar final ou além da meta';
    if (!Number.isSafeInteger(t.escolha?.ate) || t.escolha.ate <= 0) return 'prazo inválido';
    if (!hasTeam) return 'lista da equipe incompleta';
    if (!choiceTeam.has(principalId)) return 'principal fora da equipe';
    return null;
  }

  function place() {
    if (probe && !probe.inGame) return 'login';
    if (!fields) return null;
    if (fields.torre && !fields.noCentro) return 'torre';
    if (fields.boss?.arena) return 'arena';
    if (fields.mistico) return 'mistico';
    if (fields.safari?.dentro && !fields.noCentro) return 'safari';
    if (fields.casa?.dentro) return 'casa';
    if (fields.noCentro) return 'centro';
    if (fields.huntSlug) return 'hunt';
    return 'outro';
  }

  function discard(kind, expected = false) {
    stats.ignored++;
    if (kind) stats[kind]++;
    discarded(stats, expected);
    return [];
  }

  // Devolve os eventos que merecem aviso, já em texto.
  function onFrame(payload) {
    if (now() < lastFrameAt || now() - lastFrameAt >= FRESH) forgetHunt();
    lastFrameAt = now();
    checkClock(lastFrameAt);
    stats.frames++;
    if (typeof payload !== 'string' || payload.length > 4_000_000) return discard();
    if (SKIP_TYPES.test(payload)) return discard(null, true);
    let message;
    try { message = JSON.parse(payload); } catch { return discard('invalidJson'); }
    if (!message || typeof message !== 'object' || typeof message.t !== 'string' || !message.t) return discard();
    if (['estado', 'welcome'].includes(message.t) &&
        (!message.estado || typeof message.estado !== 'object' || Array.isArray(message.estado))) discard();
    const events = [];
    const nick = String(fields?.nick ?? '').toLowerCase();
    switch (message.t) {
      case 'welcome': {
        const at = now(), server = message.estado?.servidorAgora, span = at - handshake;
        forgetHunt();
        welcomed = true;
        clockIssue = handshake === null ? 'handshake não observado'
          : !Number.isSafeInteger(server) || server <= 0 ? 'welcome sem carimbo válido'
          : !Number.isFinite(span) || span < 0 ? 'intervalo de handshake inválido' : span > 2000 ? 'welcome demorou mais de 2 s' : null;
        calibration = clockIssue ? null : { at, mono: performance.now(), confirmedAt: at, lastServer: server,
          offset: server - (at - span / 2), error: Math.ceil(span / 2) };
        handshake = null;
      }
        if (message.tabelaTipos && typeof message.tabelaTipos === 'object') typeChart = message.tabelaTipos;
        if (Number(message.ampliacaoHunt) > 0) amplification = Number(message.ampliacaoHunt);
        sessaoEstoque = message.estado && typeof message.estado === 'object' && !Array.isArray(message.estado) ? Symbol() : null;
        merge(message.estado, true);
        break;
      case 'torre':
        if (Number.isSafeInteger(Number(message.info?.rotacao))) towerRotation = Number(message.info.rotacao);
        break;
      case 'estado':
        // Ler apenas o carimbo recebido neste delta, não o herdado do estado mesclado.
        confirmClock(message.estado?.servidorAgora, lastFrameAt);
        merge(message.estado, false);
        break;
      case 'batalha':
        for (const e of Array.isArray(message.ev) ? message.ev : []) {
          if (e?.k === 'torreLimpo' && !e.ultimo && e.escolha && Number.isSafeInteger(e.andar) &&
              fields?.torre?.andar === e.andar) rewardFloor = e.andar;
          if (e?.k === 'capturado' && e.pokemon) {
            stats.captures++;
            const p = e.pokemon, what = `${text(p.nome, 30)} Nv ${count(p.level)}`;
            if (p.shiny === true || p.shiny === 1) record(0);
            if (p.shiny) events.push({ type: 'shiny', text: `✨ Shiny capturado: ${what}` });
            if (count(p.potencia) >= 5) events.push({ type: 'p5', text: `💎 P5 capturado: ${what}` });
          } else if (e?.k === 'morte' && e.quem === 'selvagem') {
            stats.kills++; record(2);
            for (const d of Array.isArray(e.drops) ? e.drops : []) {
              const id = Number(d?.itemId);
              if (RARE_DROPS.has(id) || RARE_NAME.test(String(d?.nome ?? ''))) {
                events.push({ type: 'drop', text: `🎁 Drop raro: ${RARE_DROPS.get(id) ?? text(d.nome, 40)}${count(d.qtd) > 1 ? ` ×${count(d.qtd)}` : ''}` });
              }
            }
          }
        }
        break;
      case 'drop.raro':
        if (nick && String(message.nick ?? '').toLowerCase() === nick) {
          events.push({ type: 'drop', text: `🎁 ${message.tipo === 'casa' ? 'Casa' : 'Bicicleta'} ${text(message.raridade, 12)} no drop!` });
        }
        break;
      case 'lendario.captura':
        if (nick && String(message.nick ?? '').toLowerCase() === nick) {
          record(1);
          events.push({ type: 'shiny', text: `👑 Lendário capturado: ${text(message.pokemon?.nome, 30)}` });
        }
        break;
      default: discard('unknownTypes'); break;
    }
    rememberHunt();
    return events;
  }

  return {
    onFrame,
    safeToHibernate: () => socketOpen && welcomed && fields !== null && now() >= lastFrameAt &&
      now()-lastFrameAt < 60000 && ['centro','casa','hunt'].includes(place()),
    choiceHandshake(sent) { handshake = Number.isFinite(sent) ? sent : null; },
    choiceClock, choiceClockIssue, choicePolicyIssue,
    choiceBlocksSwap: () => rewardFloor !== null,
    choiceWindow() {
      const t = fields?.torre;
      return { online: socketOpen && welcomed, outside: welcomed && fields != null && !t,
        inside: !!t && fields.noCentro === false && Number.isSafeInteger(t.andar),
        andar: t?.andar, pending: !!t?.escolha, tipo: t?.escolha?.tipo, ate: t?.escolha?.ate };
    },
    socketOpened() { connection = Symbol(); forgetHunt(); welcomed = false; calibration = handshake = null; socketOpen = true; },
    socketClosed() { forgetHunt(); welcomed = false; calibration = handshake = null; socketOpen = false; socketClosedAt = now(); },
    reset() { forgetHunt(); rewardFloor = null; welcomed = false; calibration = handshake = null; choiceTeam.clear(); hasTeam = false; fields = null; team = new Map(); probe = null; socketOpen = false; socketClosedAt = 0; lastFrameAt = 0; lastPlace = null; placeSince = now(); paceSamples = []; },
    setProbe(result) {
      if (!result || typeof result !== 'object') return;
      probe = result; probeAt = now();
      huntReadAt = probeAt;
      if (!probe.inGame || probe.taken) forgetHunt();
      else rememberHunt();
      const current = place();
      if (current !== lastPlace) { lastPlace = current; placeSince = now(); paceSamples = []; }
      const s = result.session, kills = Number(s?.abates);
      if (current === 'hunt' && s && Number.isFinite(kills) && kills >= 0) {
        const last = paceSamples.at(-1), ms = count(s.ms);
        if (last && (kills < last.k || ms < last.ms)) paceSamples = []; // sessão nova (outra hunt ou zerou)
        paceSamples.push({ at: now(), k: kills, ms });
        const cut = now() - PACE_KEEP_MS;
        while (paceSamples.length > 2 && paceSamples[0].at < cut) paceSamples.shift();
      }
    },
    // Ritmo: abates nos últimos 15 min e a média de 15 min na hora anterior. Precisa de 75 min na mesma hunt.
    pace() {
      if (paceSamples.length < 3 || now() - paceSamples[0].at < 74 * 60000) return null;
      const at = t => { let v = null; for (const p of paceSamples) { if (p.at <= t) v = p.k; else break; } return v; };
      const last = paceSamples.at(-1).k, k15 = at(now() - 15 * 60000), k75 = at(now() - 75 * 60000) ?? paceSamples[0].k;
      if (k15 === null) return null;
      return { last: last - k15, prev: Math.round((k15 - k75) / 4) };
    },
    idleFor,
    place,
    placeFor: () => (lastPlace === place() ? now() - placeSince : 0),
    hunt,
    connectionId: () => connection,
    autoHuntSnapshot() {
      return {
        connection, welcomed, online: socketOpen && welcomed && probe?.inGame === true, frameAt: lastFrameAt, readAt: huntReadAt,
        place: place(), placeFor: this.placeFor(), enteredAt: placeSince, slug: lastHunt, xp: probe?.session?.xpTreinador,
        tower: !!fields?.torre || rewardFloor !== null, arena: !!fields?.boss?.arena,
        safari: !!fields?.safari?.dentro, mystic: !!fields?.mistico, home: !!fields?.casa?.dentro,
        problem: this.problem()?.kind
      };
    },
    nick: () => text(probe?.nick || fields?.nick || '', 24),
    // Só para o monitor local: nunca publicar o estado bruto na tela.
    // Confirmação recente POR CAMPO: bolas vencidas não derrubam poções; automação vencida
    // derruba todos (ela escolhe os IDs). O campo vencido vai ausente, nunca com valor velho.
    entradaEstoque() {
      const t = now();
      if (!socketOpen || !welcomed || !sessaoEstoque || !fields) return null;
      const fresco = campo => {
        const idade = t - estoqueCamposEm[campo];
        return idade >= 0 && idade <= 120000 ? fields[campo] : undefined;
      };
      const balls = fresco('balls'), items = fresco('items'), automation = fresco('automation');
      if (balls === undefined && items === undefined && automation === undefined) return null;
      return { sessao: sessaoEstoque, balls, items, automation };
    },
    // Mais restritivo que o monitor: a janela oculta exige os dois sinais explícitos.
    appLives: () => socketOpen && welcomed && now() - lastFrameAt <= 120000
      ? require('./lives-policy').officialRows(fields) : [],
    // Só sinais explícitos da conexão atual. Sumir da lista não significa sair do ar.
    liveSignals() {
      const age = now() - lastFrameAt;
      if (!socketOpen || !welcomed || age < 0 || age > 120000) return null;
      const { channel } = require('./lives-policy');
      const online = new Set(), offline = new Set();
      for (const platform of ['twitch', 'kick']) {
        const rows = fields?.[platform]?.oficiais;
        if (!Array.isArray(rows)) continue;
        for (const row of rows) {
          if (row?.ativo !== true || typeof row.aoVivo !== 'boolean') continue;
          const name = channel(platform, platform === 'twitch' ? row.login : row.slug);
          if (name) (row.aoVivo ? online : offline).add(platform + ':' + name);
        }
      }
      return { connection, online, offline };
    },
    lives: () => ({ twitch: liveList(fields?.twitch, 'login'), kick: liveList(fields?.kick, 'slug') }),
    // Vínculo e bônus da Kick do treinador: login vinculado e até quando vale cada bônus (resgatado com pontos do canal).
    kick() {
      const k = fields?.kick;
      if (!k || typeof k !== 'object') return null;
      const login = typeof k.login === 'string' && /^[\w.-]{1,40}$/.test(k.login) ? k.login.toLowerCase() : null;
      const until = key => (Number.isFinite(Number(k.bonus?.[key])) ? Number(k.bonus[key]) : 0);
      return { linked: Boolean(k.vinculado ?? login), login, pct: count(k.pct), bonus: { xp: until('xp'), captura: until('captura'), shiny: until('shiny') } };
    },
    // Recarregar agora não atrapalha nada que tenha entrada paga, tentativa única ou tempo contado.
    safeToReload() {
      const where = place();
      return ['hunt', 'centro', 'casa', 'outro', 'login'].includes(where) && !(probe && probe.taken);
    },
    // Problemas visíveis para a pessoa, do mais grave ao mais leve: { kind, text }. Null quando está tudo certo (ou
    // ainda sem dados). `kind` não muda enquanto o problema for o mesmo; o texto pode mudar (minutos parada, por exemplo).
    problem({ stuckMs = 180000, silentMs = 120000, idleMs = 8 * 60000 } = {}) {
      if (!probe) return null;
      if (probe.taken) return { kind: 'taken', text: 'Conta aberta em outro lugar: o jogo pausou esta sessão.' };
      if (probe.alert) return { kind: 'alert', text: `O jogo avisou: ${text(probe.alert, 80)}` };
      if (!probe.inGame) return { kind: 'login', text: 'Na tela de login: entre de novo nesta conta.' };
      if (!socketOpen && socketClosedAt && now() - socketClosedAt > 60000) return { kind: 'offline', text: 'Sem conexão com o servidor do jogo há mais de 1 minuto.' };
      if (lastFrameAt && now() - lastFrameAt > silentMs) return { kind: 'silent', text: 'O servidor do jogo parou de responder.' };
      if (place() === 'centro' && now() - placeSince > stuckMs) return { kind: 'stuck', text: `Parada no Centro Pokémon há ${Math.round((now() - placeSince) / 60000)} min (sem poção ou revive?).` };
      if (place() === 'hunt' && idleFor() > idleMs) return { kind: 'semAbates', text: `Sem abater nada na hunt há ${Math.round(idleFor() / 60000)} min (equipe sem força ou sem poção?).` };
      return null;
    },
    // Adaptador local, nunca serializar diretamente. A equipe de escolha já aplica
    // pkParcial sem inventar HP zero. Não devolver nomes, IDs de instância ou o probe.
    mobileReading() {
      if (!socketOpen || !welcomed || !sessaoEstoque || !fields) return null;
      const s = probe?.session;
      const session = s && typeof s === 'object' && !Array.isArray(s) ? {
        ms: s.ms, kills: s.abates, shinies: s.shinies, captures: s.capturas, seen: s.shiniesVistos,
        drops: Object.fromEntries(SESSION_DROPS.map(k => [k, s[k]]))
      } : null;
      const teamRows = hasTeam && choiceTeam.size <= 6
        ? [...choiceTeam.values()].map(m => ({
          slot: m.slot, speciesId: m.speciesId, level: m.nivel, hp: m.hp, maxHp: m.hpMax,
          active: m.id === fields.activeId
        })) : null;
      return { stateAt: estadoLidoEm, team: teamRows, session,
        floor: fields.torre?.andar, goal: fields.torre?.alvo };
    },
    summary() {
      const s = probe?.session;
      if (!s || typeof s !== 'object') return null;
      const valid = n => Number.isFinite(n) && n >= 0;
      const hours = valid(s.ms) ? Math.max(s.ms, 60000) / 3600000 : null;
      const rate = n => hours && valid(n) ? Math.round(n / hours) : null;
      return {
        minutes: Math.round(count(s.ms) / 60000),
        xpH: rate(s.xpTreinador), goldH: rate(s.gold),
        kills: count(s.abates), captures: count(s.capturas), shinies: count(s.shinies), seen: count(s.shiniesVistos),
        drops: SESSION_DROPS.reduce((sum, key) => sum + count(s[key]), 0)
      };
    },
    vote: () => Boolean(probe?.vote),
    stats: () => ({ ...stats }),
    choicePolicyInput(principalId) {
      const t = fields?.torre;
      if (choicePolicyIssue(principalId)) return null;
      const aoe = Array.isArray(t.aoe) && t.aoe.every(id => Number.isSafeInteger(id) && id > 0) ? t.aoe : null;
      return { andar: t.andar, ate: t.escolha.ate, tipoAndar: t.escolha.tipo, principalId,
        equipe: [...choiceTeam.values()].map(({ slot, speciesId, ...m }) => ({ ...m, temAoE: aoe ? aoe.includes(m.id) : null })) };
    },
    choiceFields() {
      const t = fields?.torre;
      const clock = choiceClock();
      return { andarEstado: t?.andar, tipoEstado: t?.escolha?.tipo,
        segundosEstado: clock && Number.isSafeInteger(t?.escolha?.ate) ? Math.ceil((t.escolha.ate - now() - clock.offset) / 1000) : null,
        andar: Number.isSafeInteger(t?.andar), ate: Number.isSafeInteger(t?.escolha?.ate),
        equipe: hasTeam, aoe: Array.isArray(t?.aoe), calibrado: !!clock, relogio: Number.isSafeInteger(fields?.servidorAgora) };
    },
    // Para a troca automática da Torre.
    tower: () => {
      const t = fields?.torre;
      return t && Number.isSafeInteger(Number(t.andar)) ? { andar: Number(t.andar), alvo: Number(t.alvo) || 0, rotacao: towerRotation } : null;
    },
    inCenter: () => Boolean(fields?.noCentro),
    activeId: () => fields?.activeId ?? null,
    trainerLevel: () => count(fields?.level),
    team: () => [...team.values()].sort((a, b) => a.slot - b.slot).map(m => ({ ...m, tipos: [...m.tipos] })),
    typeChart: () => typeChart,
    amplification: () => amplification,
    probeAge: () => (probeAt ? now() - probeAt : Infinity)
  };
}

// Roda dentro da página do jogo a cada consulta (executeJavaScript). Só lê; o ouvinte das compras do Rotom Sniper é
// instalado uma vez por página e guarda no máximo 20 compras até a próxima consulta.
const PROBE = `(() => {
  const visible = sel => { const el = document.querySelector(sel); return Boolean(el && !el.classList.contains('hidden')); };
  let nick = null, session = null;
  try {
    nick = localStorage.getItem('nick');
    if (nick && nick.startsWith('"')) nick = JSON.parse(nick);
    if (nick) session = JSON.parse(localStorage.getItem('sessao-hunt:' + String(nick).toLowerCase()) || 'null');
  } catch {}
  if (!window.__pokeMultiRotom) {
    window.__pokeMultiRotom = [];
    window.addEventListener('message', event => {
      const d = event.data;
      if (event.source !== window || !d || d.source !== 'ROTOM_SNIPER' || d.type !== 'SNIPER_LOG' || !d.log || d.log.status !== 'CONFIRMADO') return;
      if (window.__pokeMultiRotom.length < 20) window.__pokeMultiRotom.push({ item: String(d.log.targetName || '').slice(0, 40), qty: Number(d.log.qty) || 1, price: Number(d.log.price) || 0, currency: String(d.log.currency || '').slice(0, 12) });
    });
  }
  const purchases = window.__pokeMultiRotom.splice(0);
  const alertBox = visible('#alerta-conta') ? document.querySelector('#alerta-conta') : null;
  return {
    inGame: Boolean(document.querySelector('#app')) && !document.querySelector('#app').classList.contains('hidden'),
    taken: visible('#sessao-tomada'),
    alert: alertBox ? (alertBox.querySelector('h2, .modal-topo')?.textContent || 'aviso da conta').trim().slice(0, 80) : null,
    vote: Boolean(document.querySelector('#btn-votar.tem-voto')),
    nick: nick ? String(nick).slice(0, 24) : null,
    session,
    purchases
  };
})()`;

function purchaseText(p) {
  const currency = /^(orb|orbs|gema|gemas|gems)$/i.test(p.currency) ? 'Gemas' : /diamante/i.test(p.currency) ? 'Diamantes' : 'Coins';
  // O Sniper às vezes já põe a quantidade no nome ("1× Boss Token") e manda o preço zerado: não repete nem mostra "por 0".
  const item = text(p.item, 40).replace(/^\d+\s*[x×]\s*/i, '');
  const price = count(p.price);
  return `🎯 Sniper comprou ${count(p.qty)}× ${item}${price > 0 ? ` por ${price.toLocaleString('pt-BR')} ${currency}` : ''}`;
}

module.exports = { createGameState, PROBE, purchaseText, RARE_DROPS };
