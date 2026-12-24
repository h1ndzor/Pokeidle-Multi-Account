// Gera tests/fixtures/estoque_monitor.json rodando o JS original. Entradas sintéticas.
process.env.TZ = 'UTC';
const m = require('../../../../src/estoque-monitor');
const { sorteio, gravar } = require('./gerar-comum.cjs');

const r = sorteio(4242);
const T0 = Date.UTC(2026, 11, 23, 12);
const MIN = 60000, H = 3600000;

function quadro(q, chaves) {
  return {
    sessao: chaves.sessao,
    balls: { 1: q.bola },
    items: Object.fromEntries([['10', q.pocao], ['12', q.pocao2], ['20', q.revive], ['99', 9999]].filter(([, v]) => v !== null)),
    automation: { ballIds: [1], potionIds: chaves.potionIds, autoPotion: chaves.autoPotion, reviveIds: chaves.reviveIds, autoRevive: chaves.autoRevive }
  };
}

// Quadros estragados: dado velho (campo some), formato desconhecido, sem sessão.
function estragar(entrada) {
  const e = JSON.parse(JSON.stringify(entrada));
  r.um([
    () => delete e.items, () => delete e.automation, () => delete e.balls, () => { e.items = null; }, () => { e.automation = []; },
    () => { e.items = []; }, () => { e.automation.potionIds = ['10']; }, () => { e.automation.potionIds = []; },
    () => { e.automation.autoPotion = 'true'; }, () => { delete e.automation.autoRevive; }, () => { e.items['10'] = '5'; },
    () => { e.items['10'] = -1; }, () => { e.items['10'] = 1.5; }, () => { e.items['10'] = 1e12 + 1; },
    () => { e.items['10'] = 6e11; e.items['12'] = 6e11; }, () => { e.automation.potionIds = [10, 10, 12]; },
    () => { e.automation.reviveIds = [20, 77]; }, () => { e.automation.potionIds = [1e12 + 1]; }, () => { delete e.sessao; },
    () => { e.sessao = null; }, () => { e.sessao = '1'; }, () => { e.automation = { ...e.automation, novo: true }; }
  ])();
  return e;
}

function contrato(agora, registro) {
  const quando = () => r.um([null, null, agora, agora - 1000, agora - 10 * MIN, agora - 10 * MIN + 1, agora - 6 * H, agora - 6 * H + 1,
    agora - 7 * H, agora + 30 * MIN, agora + H, agora + H + 1, 0, -5, 1.5, 'x']);
  const dados = {
    ligado: r.um([true, true, true, true, false, 1]),
    ultimo: quando(), pendenteEm: r.chance(0.7) ? null : quando(), emVoo: r.chance(0.12),
    destinoOk: r.um([true, true, true, false, 'erro', 0]),
    silenciado: r.um([false, false, false, true, 'erro', 1]),
    token: r.chance(0.9) ? registro.proximo++ : null
  };
  const consulta = (nome, valor) => () => { registro.chamadas.push(nome); if (valor === 'erro') throw Error(nome); return valor; };
  return [dados, {
    ...dados,
    destinoOk: consulta('destinoOk', dados.destinoOk),
    silenciado: consulta('silenciado', dados.silenciado),
    marcarTentativa: ts => { registro.chamadas.push('marcar:' + ts); return dados.token; },
    confirmar: (token, ok, agora) => registro.confirmados.push([token, ok, agora])
  }];
}

// Bolas com leitor próprio (ainda não confirmado no app): a série devolve o que o quadro trouxer.
const leitorBolas = lista => ({ ativo: true, itens: [{ id: '2', qtd: lista['1'] }, { id: '1', qtd: 3 }] });

function roteiro(n) {
  const comBolas = n % 5 === 4;
  const instancia = comBolas
    ? m.criarEstoque({ bolas: leitorBolas, pocoes: (l, a) => ({ ativo: a.autoPotion === true, itens: [{ id: '10', qtd: l['10'] }] }) })
    : m.criarEstoque();
  const registro = { proximo: 1, chamadas: [], confirmados: [] };
  let agora = T0;
  const q = { bola: r.inteiro(0, 90), pocao: r.inteiro(0, 60), pocao2: r.um([0, 3, null]), revive: r.inteiro(0, 8) };
  const chaves = { sessao: r.um([1, 's1']), potionIds: [10, 12], reviveIds: [20], autoPotion: true, autoRevive: true };
  let ultima = quadro(q, chaves);
  const passos = [];
  for (let i = 0; i < 30; i++) {
    agora += r.um([1000, MIN, MIN, 4 * MIN, 5 * MIN, 9 * MIN, 0, -2 * MIN, 61 * MIN, 6 * H]);
    const sorte = r.proximo();
    const op = i === 0 || sorte < 0.55 ? 'ler' : sorte < 0.85 ? 'painel' : 'resultado';
    registro.chamadas = []; registro.confirmados = [];
    const passo = { op, agora: r.chance(0.02) ? null : agora };
    const t = passo.agora ?? NaN;
    if (op === 'resultado') {
      passo.ok = r.um([true, false, 1]) === true;
      instancia.resultadoResumo(passo.ok, t);
      passo.confirmados = registro.confirmados;
    } else {
      const muda = r.chance(op === 'ler' ? 0.8 : 0.35);
      if (muda) {
        for (const k of Object.keys(q)) {
          if (q[k] === null) continue;
          if (r.chance(0.5)) q[k] = r.um([Math.max(0, q[k] - 1), Math.max(0, q[k] - r.inteiro(2, 9)), 0, q[k] + 40, q[k]]);
        }
        if (r.chance(0.08)) chaves.autoPotion = !chaves.autoPotion;
        if (r.chance(0.08)) chaves.autoRevive = !chaves.autoRevive;
        if (r.chance(0.04)) chaves.potionIds = r.um([[10], [12, 10], [10, 12]]);
        if (r.chance(0.04)) chaves.sessao = r.um([1, 's1', 2]);
      }
      ultima = quadro(q, chaves);
      let entrada = r.chance(0.18) ? estragar(ultima) : ultima;
      if (r.chance(0.04)) entrada = r.um([null, 0, '']);
      passo.entrada = entrada;
      if (op === 'painel') {
        passo.painel = instancia.painel(entrada, t);
      } else {
        passo.ligado = r.chance(0.75);
        const [dados, resumo] = r.chance(0.75) ? contrato(passo.agora ?? T0, registro) : [null, null];
        passo.resumo = dados;
        passo.mensagens = instancia.ler(entrada, t, passo.ligado, resumo);
        passo.token = instancia.tentativaResumo();
        passo.chamadas = registro.chamadas;
        passo.painel = instancia.painel(entrada, t);
      }
    }
    passos.push(passo);
  }
  return { comBolas, passos };
}

// Cenário fixo: zero x ausência x dado velho, na ordem em que acontecem.
function fixo() {
  const e = m.criarEstoque();
  const base = { sessao: 1, items: { 10: 0, 20: 2 }, automation: { autoPotion: true, potionIds: [10], autoRevive: true, reviveIds: [20] } };
  const sequencia = [
    ['ler', base, T0], ['painel', base, T0], ['painel', { ...base, items: undefined }, T0 + 1000],
    ['painel', { ...base, items: { 10: 50, 20: 2 } }, T0 + 122000], ['painel', base, T0 + 60000],
    ['ler', { ...base, items: { 20: 2 } }, T0 + 130000], ['ler', base, T0 + 140000], ['ler', null, T0 + 150000],
    ['painel', base, T0 + 151000], ['ler', base, T0 + 160000]
  ];
  return { comBolas: false, passos: sequencia.map(([op, entrada, agora]) => {
    const limpa = entrada === null ? null : JSON.parse(JSON.stringify(entrada));
    if (op === 'painel') return { op, entrada: limpa, agora, painel: e.painel(limpa, agora) };
    const mensagens = e.ler(limpa, agora, true, null);
    return { op, entrada: limpa, agora, ligado: true, resumo: null, mensagens, token: e.tentativaResumo(), chamadas: [], painel: e.painel(limpa, agora) };
  }) };
}

gravar('estoque_monitor', { roteiros: [fixo(), ...Array.from({ length: 45 }, (_, n) => roteiro(n))] });
