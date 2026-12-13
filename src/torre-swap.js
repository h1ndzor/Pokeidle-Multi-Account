// Troca automática na Torre Eterna: a cada andar, coloca em campo o pokémon da equipe com vantagem real contra os
// pokémon daquele andar, e devolve o escolhido pela pessoa quando a vantagem acaba ou a Torre termina.
//
// Regras que ela segue (o jogo permite automação; aqui o cuidado é não abusar nem burlar nada):
// - Desligada por padrão; liga por conta. Só age com a conta dentro da Torre (fora do Centro Pokémon).
// - Troca pelo clique no pokémon da lista "Equipe" do próprio jogo, que faz as mesmas conferências de quando você
//   clica (nível do treinador, espera entre trocas). Nenhuma mensagem é enviada direto ao servidor.
// - Só troca com ganho real: a nota do escolhido precisa ser pelo menos 50% maior; no máximo uma troca por andar e
//   pelo menos 45 s entre duas trocas.
//
// Os dados vêm do próprio jogo: os andares e o boss do dia de shared/torre.mjs, a tabela de tipos e a ampliação da
// vantagem nas hunts do "welcome", os golpes e tipos das espécies do catálogo que o cliente usa. A conta roda dentro
// da página do jogo (executeJavaScript), com os módulos do próprio jogo.

const BONUS_AOE = 1.15;
const GAIN = 1.5; // quanto a nota precisa crescer para valer a troca
const MIN_GAP_MS = 45000; // entre duas trocas da mesma conta
const SETTLE_MS = 3000; // espera o andar novo começar antes de avaliar
const CONFIRM_MS = 12000; // tempo para o jogo confirmar a troca
const FAINT_LATE_MS = 5000; // a vida zerada pode chegar um pouco depois da troca feita pelo jogo
const RESTORE_RETRY_MS = 10000; // depois da Torre, tenta devolver o escolhido de novo a cada 10 s
const RESTORE_MS = 3 * 60000; // e desiste depois de 3 min (avisa)

// Escolha pura (testável): quem deve estar em campo neste andar.
// `notes`: [{ id, nota, ataque, defesa, usavel }], de quem está na equipe.
function choose({ notes, activeId, homeId }) {
  const byId = new Map(notes.map(n => [n.id, n]));
  const active = byId.get(activeId);
  const home = byId.get(homeId) ?? active;
  if (!active || !home) return null;
  const best = notes.filter(n => n.usavel).sort((a, b) => b.nota - a.nota)[0];
  let target = best && best.id !== home.id && best.nota >= GAIN * home.nota ? best : home;
  if (target.id === active.id) return null;
  if (!target.usavel) return null;
  // Sair do escolhido da pessoa só com ganho real também sobre quem está em campo agora.
  if (target.id !== home.id && target.nota < GAIN * active.nota) return null;
  return { target, from: active, backHome: target.id === home.id };
}

// Roda na página do jogo: monta (uma vez por página) o catálogo de espécies como o cliente faz, lê o andar e dá
// uma nota a cada pokémon da equipe contra as espécies daquele andar.
function scoreScript(data) {
  return `(async (dados) => {
  const w = window;
  if (!w.__pokeMultiCatalogo) {
    w.__pokeMultiCatalogo = (async () => {
      const get = (p) => fetch(p).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      const fontes = await Promise.all(['/assets/creatures.json', '/assets/creatures-novos.json', '/assets/creatures-outland-novos.json', '/assets/creatures-formas.json'].map(get));
      if (!fontes[0]) throw new Error('catálogo do jogo indisponível');
      const lista = fontes.flatMap((j) => j?.creatures ?? []);
      const passo = async (modulo, fn) => { try { fn(await import(modulo)); } catch {} };
      await passo('/shared/outland.mjs', (m) => m.aplicarRemapOutlandLista(lista));
      await passo('/shared/ajustes-especie-espelho.mjs', (m) => m.aplicarAjustesTipos?.((id) => lista.filter((c) => c.pokeId === id)));
      await passo('/shared/golpes-planilhas.mjs', (m) => m.aplicarGolpesDasPlanilhas((id) => lista.filter((c) => c.pokeId === id)));
      await passo('/shared/herdar-golpes-orre.mjs', (m) => m.herdarGolpesOrre(lista));
      await passo('/shared/golpes-especiais.mjs', (m) => { for (const c of lista) m.injetarGolpesEspeciais(c); });
      const mapa = new Map();
      for (const c of lista) {
        mapa.set(c.pokeId, {
          nome: String(c.name ?? ''),
          tipos: [c.type1, c.type2].filter(Boolean).map((t) => String(t).toUpperCase()),
          golpes: (c.attacks ?? []).map((a) => ({ tipo: String(a.type ?? '').toUpperCase(), poder: Number(a.power) || 0, nivel: Number(a.learnLevel) || 1 })),
        });
      }
      return mapa;
    })().catch((erro) => { w.__pokeMultiCatalogo = null; throw erro; });
  }
  const especies = await w.__pokeMultiCatalogo;
  const torre = await import('/shared/torre.mjs');
  const { efetividade } = await import('/shared/tipo-efetividade.mjs');
  let podeUsar = () => true;
  try { podeUsar = (await import('/shared/pokemon-nivel-treinador.mjs')).podeUsarPokemon; } catch {}
  const rotacao = torre.rotacaoTorreValida(dados.rotacao) ? dados.rotacao : torre.rotacaoDoDia(Date.now());
  const info = torre.infoDoAndar(rotacao, dados.andar);
  if (!info) return { erro: 'andar desconhecido' };
  const pares = info.tipo === 'comum' ? info.especies.map((id) => [id, 1]) : [...info.chefes.map((id) => [id, 3]), ...info.acompanhantes.map((id) => [id, 1])];
  const oponentes = pares.map(([id, peso]) => ({ peso, ...(especies.get(id) ?? {}) })).filter((o) => o.tipos?.length);
  if (!oponentes.length) return { erro: 'espécies do andar sem dados' };
  const fator = Number(dados.ampliacao) > 0 ? Number(dados.ampliacao) : 1.5;
  // A vantagem de tipo é ampliada nas hunts, como o servidor faz: 2 vira 2,5 e 0,5 vira 0,33.
  const ampliar = (v) => (v === 0 || v === 1 ? v : v > 1 ? 1 + (v - 1) * fator : v / fator);
  const ef = (atq, def) => ampliar(efetividade(atq, def[0], def[1] ?? null, dados.tabela));
  const total = oponentes.reduce((s, o) => s + o.peso, 0);
  const linhas = new Map([...document.querySelectorAll('#time .poke-linha[data-id]')].map((el) => [String(el.dataset.id), el]));
  const notas = dados.equipe.map((p) => {
    const esp = especies.get(p.speciesId);
    const tipos = p.tipos.length ? p.tipos : (esp?.tipos ?? []);
    const golpes = (esp?.golpes ?? []).filter((g) => g.tipo && g.nivel <= p.level);
    const maior = Math.max(56, ...golpes.map((g) => g.poder));
    if (p.tmElemental) golpes.push({ tipo: p.tmElemental, poder: maior });
    if (!golpes.length) for (const t of tipos) golpes.push({ tipo: t, poder: 56 });
    const stab = (g) => (tipos.includes(g.tipo) ? 1.5 : 1);
    const neutro = Math.max(...golpes.map((g) => g.poder * stab(g)));
    let ataque = 0, defesa = 0;
    for (const o of oponentes) {
      ataque += o.peso * Math.max(...golpes.map((g) => g.poder * stab(g) * ef(g.tipo, o.tipos))) / neutro;
      defesa += o.peso * Math.max(...o.tipos.map((t) => ef(t, tipos)));
    }
    ataque /= total; defesa /= total;
    const linha = linhas.get(String(p.id));
    return {
      id: p.id, nome: p.nome, ataque: Math.round(ataque * 100) / 100, defesa: Math.round(defesa * 100) / 100,
      nota: Math.round(p.poder * (oponentes.length >= 2 && linha?.querySelector('.trr-selo-aoe') ? ${BONUS_AOE} : 1) * ataque / Math.sqrt(Math.max(0.25, defesa))),
      usavel: p.hp > 0 && podeUsar(dados.nivelTreinador, p) && Boolean(linha) && !linha.classList.contains('pl-bloqueado'),
    };
  });
  return {
    rotacao, andar: dados.andar, tipoAndar: info.tipo, tema: info.temaTipos ?? null,
    oponentes: [...new Set(oponentes.map((o) => o.nome))].slice(0, 4), tipos: [...new Set(oponentes.flatMap((o) => o.tipos))],
    notas, linhas: linhas.size,
  };
})(${JSON.stringify(data)})`;
}

// O clique no pokémon da lista "Equipe" do jogo: o próprio jogo confere nível e espera e manda a troca.
const clickScript = id => `((id) => {
  if (document.querySelector?.('#recompensa.rc-torre-escolha[aria-hidden="false"]:not(.hidden)')) return 'bloqueado';
  const el = [...document.querySelectorAll('#time .poke-linha[data-id]')].find((x) => String(x.dataset.id) === id);
  if (!el) return 'sem-linha';
  if (el.classList.contains('pl-bloqueado')) return 'bloqueado';
  el.click();
  return 'ok';
})(${JSON.stringify(String(id))})`;

const typeNames = { NORMAL: 'Normal', FIRE: 'Fogo', WATER: 'Água', GRASS: 'Planta', ELECTRIC: 'Elétrico', ICE: 'Gelo', FIGHTING: 'Lutador',
  POISON: 'Veneno', GROUND: 'Terra', FLYING: 'Voador', PSYCHIC: 'Psíquico', BUG: 'Inseto', ROCK: 'Pedra', GHOST: 'Fantasma',
  DRAGON: 'Dragão', DARK: 'Sombrio', STEEL: 'Aço', FAIRY: 'Fada' };
const typesText = list => (list ?? []).map(t => typeNames[t] ?? t).join('/');
const times = v => `${Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}×`;

function createTorreSwap({ enabled, blocked = () => false, run, remember, changed, now = Date.now,
  later = (fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return t; } }) {
  const accounts = new Map(); // conta -> { home, floor, lastSwapAt, pending, busy, status, swapped }
  const get = i => { if (!accounts.has(i)) accounts.set(i, { home: null, floor: null, lastSwapAt: -Infinity, pending: null, busy: false, status: '', swapped: null, lastActive: null, pick: null }); return accounts.get(i); };
  const setStatus = (a, text) => { if (a.status !== text) { a.status = text; changed(); } };

  async function swap(i, a, target, why) {
    if (blocked(i) || !enabled(i)) return false;
    if (now() - a.lastSwapAt < MIN_GAP_MS) { setStatus(a, `Esperando o intervalo mínimo para trocar para ${target.nome}.`); return false; }
    let result;
    try { result = await run(i, clickScript(target.id)); } catch { result = 'erro'; }
    if (result !== 'ok') {
      setStatus(a, result === 'sem-linha' ? 'Não achei a lista "Equipe" do jogo (no modo ULTRA ela não aparece): troca não feita.'
        : result === 'bloqueado' ? `${target.nome} está bloqueado pelo nível do treinador.` : 'O jogo não aceitou a troca agora.');
      return false;
    }
    a.lastSwapAt = now();
    a.pending = { id: target.id, at: now() };
    remember(i, `🗼 ${why}`);
    setStatus(a, why);
    return true;
  }

  // Depois da Torre, devolve o pokémon que a pessoa tinha escolhido (respeitando o intervalo entre trocas). Se ele
  // desmaiou na Torre, espera a cura (Centro, revive) e tenta de novo por até 3 min; depois disso, avisa.
  function restoreHome(i, a, game, homeId) {
    const deadline = now() + RESTORE_MS;
    const token = a.restoring = Symbol();
    const current = () => accounts.get(i) === a && a.restoring === token;
    const finish = () => { if (current()) a.restoring = null; };
    const again = () => {
      if (!current()) return;
      if (now() < deadline) { later(() => { void attempt(); }, RESTORE_RETRY_MS); return; }
      finish();
      const home = game.team().find(p => p.id === homeId);
      const text = `Torre terminou: não deu para devolver ${home?.nome ?? 'o seu escolhido'} ao campo${home && home.hp <= 0 ? ' (desmaiado)' : ''}. Confira a conta.`;
      remember(i, `🗼 ${text}`); setStatus(a, text);
    };
    const attempt = async () => {
      if (!current()) return;
      if (!enabled(i) || game.tower() || game.activeId() === homeId) return finish();
      if (blocked(i)) return again();
      const home = game.team().find(p => p.id === homeId);
      if (!home) { if (!game.team().length) again(); else finish(); return; } // equipe ainda carregando (página recarregou) ou a pessoa mudou o time
      if (a.busy || home.hp <= 0 || now() - a.lastSwapAt < MIN_GAP_MS) { again(); return; }
      a.busy = true;
      let ok = false;
      try { ok = await swap(i, a, home, `Torre terminou: voltou para ${home.nome}.`); } finally { a.busy = false; }
      if (!ok) again(); else finish();
    };
    later(() => { void attempt(); }, Math.max(SETTLE_MS, MIN_GAP_MS - (now() - a.lastSwapAt)));
  }

  async function evaluate(i, game) {
    const a = get(i);
    const tower = game.tower();
    if (blocked(i) || a.busy || !tower || game.inCenter() || !enabled(i)) return;
    a.busy = true;
    try {
      const team = game.team();
      if (!team.length || !game.typeChart()) { setStatus(a, 'Aguardando os dados da equipe.'); return; }
      let result;
      try {
        result = await run(i, scoreScript({ andar: tower.andar, rotacao: tower.rotacao, tabela: game.typeChart(), ampliacao: game.amplification(),
          nivelTreinador: game.trainerLevel(), equipe: team }));
      } catch (error) { setStatus(a, `Não consegui avaliar o andar ${tower.andar} (${String(error?.message ?? error).slice(0, 60)}).`); return; }
      if (!result || result.erro) { setStatus(a, `Andar ${tower.andar}: ${result?.erro ?? 'sem resposta da página'}.`); return; }
      if (game.tower()?.andar !== tower.andar) return; // o andar mudou enquanto avaliava
      if (!result.linhas) { setStatus(a, 'A lista "Equipe" do jogo não está na tela (no modo ULTRA ela some): sem troca automática.'); return; }
      const activeId = game.activeId();
      const decision = choose({ notes: result.notas, activeId, homeId: a.home });
      const floorText = `Andar ${tower.andar} (${result.oponentes.join(', ')} · ${typesText(result.tipos)})`;
      if (!decision) {
        const active = result.notas.find(n => n.id === activeId);
        setStatus(a, `${floorText}: ${active?.nome ?? 'o pokémon em campo'} já é a melhor escolha.`);
        return;
      }
      const { target, backHome } = decision;
      const why = backHome
        ? `${floorText}: voltou para ${target.nome}, sua escolha.`
        : `${floorText}: trocou para ${target.nome} (ataque ${times(target.ataque)} · dano recebido ${times(target.defesa)}).`;
      if (await swap(i, a, target, why)) a.swapped = backHome ? null : target.id;
    } finally { a.busy = false; }
  }

  return {
    // Chamado a cada mensagem do jogo que pode mudar algo; só age quando o andar, a conta em campo ou o lugar mudam.
    observe(i, game) {
      const a = get(i);
      const tower = game.tower();
      const activeId = game.activeId();
      if (!enabled(i)) { a.floor = null; a.home = null; a.swapped = null; a.pending = null; a.lastActive = null; return; }
      if (!tower) {
        // Saiu da Torre: devolve o escolhido da pessoa se outro ficou em campo (troca nossa ou do jogo, por desmaio).
        if (a.home != null && activeId != null && activeId !== a.home) restoreHome(i, a, game, a.home);
        a.floor = null; a.home = null; a.swapped = null; a.pending = null; a.lastActive = null; a.pick = null;
        return;
      }
      const hpOf = id => game.team().find(p => p.id === id)?.hp;
      if (activeId !== a.lastActive) {
        if (a.pending?.id === activeId) a.pending = null;
        else if (activeId != null) {
          // Troca que não foi nossa. Se quem estava em campo desmaiou, foi o jogo: a escolha da pessoa continua a mesma
          // e volta no fim. Se não, foi a pessoa que clicou: vira a nova escolha.
          const previous = a.lastActive;
          if (previous != null && a.home != null && !(hpOf(previous) > 0)) a.swapped = activeId === a.home ? null : activeId;
          else { a.home = activeId; a.swapped = null; a.pick = previous != null ? { previous, at: now() } : null; }
        }
        a.lastActive = activeId;
      }
      // A vida zerada chegou depois da troca: era desmaio, não escolha da pessoa.
      if (a.pick) {
        if (now() - a.pick.at > FAINT_LATE_MS) a.pick = null;
        else if (hpOf(a.pick.previous) <= 0) { a.home = a.pick.previous; a.swapped = activeId === a.home ? null : activeId; a.pick = null; }
      }
      if (a.home == null) a.home = activeId;
      if (a.pending && now() - a.pending.at > CONFIRM_MS) { setStatus(a, 'O jogo não confirmou a troca.'); a.pending = null; }
      if (blocked(i) || game.inCenter() || a.floor === tower.andar) return;
      a.floor = tower.andar;
      later(() => { void evaluate(i, game); }, SETTLE_MS);
    },
    busy: i => Boolean(accounts.get(i)?.busy || accounts.get(i)?.restoring),
    restoring: i => Boolean(accounts.get(i)?.restoring),
    forget(i) { accounts.delete(i); },
    status: i => accounts.get(i)?.status ?? '',
    evaluate
  };
}

module.exports = { createTorreSwap, choose, scoreScript, clickScript, GAIN, MIN_GAP_MS, RESTORE_MS };
