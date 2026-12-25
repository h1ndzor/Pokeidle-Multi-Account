'use strict';
// Gera fixtures/hunt_executor.json rodando src/hunt-executor.js. Uso: node gerar-hunt-executor.cjs
const { INICIO, sorteio, rodar, gravar } = require('./gerar-comum.cjs');

const ALVO = 'https://pokeidle.io/?hunt=', BASE = 'https://pokeidle.io/';
const obs = (id = 0, x = {}) => ({ op: 'observar', id, ...x });
const tempo = (ms, x = {}) => ({ op: 'tempo', ms, ...x });
const conta = (campos, id = 0) => ({ op: 'conta', id, campos });
const pagina = (campos, wc = 'w0') => ({ op: 'pagina', wc, campos });
const doc = (documento = 'n0', id = 0) => ({ op: 'documento', id, documento });
const fim = (ok = true) => ({ op: 'navegou', ok });
const resp = (valor = true) => ({ op: 'responder', valor });
const quebra = { op: 'responder', falha: true };

// Partida: duas observações com 1 s de carência.
const partir = [obs(), tempo(1000), obs()];
const chegarDoc = (slug = 'rota-0') => [pagina({ url: ALVO + slug }), doc(), fim()];
const limpar = [resp('carimbo'), pagina({ url: BASE }), resp()];
const chegar = [tempo(10), conta({ connection: 'c9', place: 'hunt' }), obs()];
const caminho = [...partir, ...chegarDoc(), ...limpar, ...chegar];
const trocar = { place: 'hunt', switchEnabled: true };
const pede = (x = {}) => obs(0, { pedido: { slug: 'nova', ...x } });
const duas = { contas: [{}, {}] }, uma = { contas: [{}] };

const R = [];
const r = (nome, passos, def = uma) => R.push([nome, def, passos]);
r('retorno completo até o XP subir', [...caminho, conta({ xp: 11 }), obs(), tempo(10), obs(), obs()]);
r('duas contas não navegam juntas', [obs(1), ...partir, obs(1), ...chegarDoc(), ...limpar, ...chegar, tempo(1), obs(1), tempo(1000), obs(1)], duas);
const vetos = [{ towerPending: true }, { busy: true }, { locked: true }, { inSchedule: false }, { active: false }, { expanded: true },
  { enabled: false }, { suspended: true }, { online: false }, { modal: true }, { problem: 'x' }, { wc: 'w5' }, { wc: null },
  { document: 'outro' }, { connection: 'outra' }, { slug: 'outra' }, { base: 'https://fora.invalid/' }, { xp: null }, { readAt: 1 }];
for (const v of vetos) {
  const t = JSON.stringify(v);
  r('veto antes ' + t, [conta(v), ...partir]);
  r('veto na conferência ' + t, [obs(), tempo(1000), { op: 'sobrepor', em: [{ n: 2, campos: v }] }, obs(), tempo(5), obs()]);
  r('veto depois de gravar ' + t, [obs(), tempo(1000), { op: 'sobrepor', em: [{ n: 3, campos: v }] }, obs(), tempo(5), obs()]);
  r('veto durante a espera ' + t, [...partir, tempo(1), conta(v), obs(), ...chegarDoc(), ...limpar, obs()]);
  r('veto depois de confirmar ' + t, [...caminho, tempo(10), conta(v), obs(), tempo(10), obs()]);
  r('troca com veto ' + t, [conta({ ...trocar, ...v }), pede(), tempo(5), pede()]);
}
for (const n of [1, 2, 3]) r('leitura falha na ' + n + 'ª vez', [obs(), tempo(1000), { op: 'sobrepor', em: [{ n, falha: true }] }, obs(), obs(), tempo(60000), obs()]);
r('leitura falha no temporizador', [...partir, tempo(59999), { op: 'sobrepor', em: [{ n: 1, falha: true }] }, tempo(1), obs(), tempo(1), obs()]);
r('manual cancela', [...partir, obs(0, { manual: true }), obs()]);
r('manual impede partida', [obs(), tempo(1000), obs(0, { manual: true })]);
r('destino divergente até desligar e religar', [...partir, ...chegarDoc(), ...limpar, conta({ slug: 'outra' }), ...chegar,
  tempo(100), conta({ slug: 'rota-0' }), obs(), conta({ enabled: false }), obs(), conta({ enabled: true }), obs()]);
r('voltou ao Centro antes da limpeza', [...partir, ...chegar, tempo(1), conta({ place: 'centro' }), obs(), ...chegarDoc(), ...limpar, obs()]);
r('XP parado cinco minutos', [...caminho, tempo(299999), obs(), tempo(1), obs(), conta({ place: 'centro' }), tempo(1000), obs(), tempo(1000), obs()]);
for (const viva of ['frameAt', 'readAt'])
  r('XP subiu, mas só ' + viva + ' é recente', [...caminho, tempo(10), conta({ xp: 11 }), tempo(60000, { vivas: [] }), conta({ [viva]: INICIO + 61020 }), obs(), tempo(1), obs()]);
r('sessenta segundos sem chegar', [...partir, pagina({ url: ALVO + 'rota-0' }), doc(), tempo(60000), obs(), ...limpar, fim(), obs()]);
r('sessenta segundos sem documento', [...partir, tempo(60000), obs(), pagina({ url: ALVO + 'rota-0' }), doc(), { op: 'parou', wc: 'w0' }, ...limpar, obs()]);
r('timeout com página ainda carregando limpa ao parar', [...partir, pagina({ url: ALVO + 'rota-0', carregando: true }), doc(), tempo(60000),
  conta({ enabled: false }), obs(), pagina({ carregando: false }), { op: 'parou', wc: 'w0' }, ...limpar, conta({ enabled: true }), obs()]);
r('navegação recusada antes do documento', [...partir, fim(false), obs(), tempo(1), obs()]);
r('navegação falha depois do documento', [...partir, pagina({ url: ALVO + 'rota-0' }), doc(), fim(false), ...limpar, obs()]);
r('loadURL lança', [pagina({ navegarLanca: true }), ...partir, obs()]);
r('disco falha: não navega', [obs(), tempo(1000), { op: 'disco', ok: false }, obs(), { op: 'disco', ok: true }, obs()]);
r('marca falha', [...partir, ...chegarDoc(), quebra, obs()]);
r('limpeza falha', [...partir, ...chegarDoc(), resp(), quebra, obs()]);
r('limpeza responde falso', [...partir, ...chegarDoc(), resp(), resp(false), obs()]);
r('limpeza diz que sim, mas o endereço continua', [...partir, ...chegarDoc(), resp(), resp(), obs()]);
r('script lança ao pedir', [...partir, pagina({ scriptLanca: true }), ...chegarDoc(), obs()]);
r('documento troca durante a marca', [...partir, ...chegarDoc(), doc('n1'), resp(), obs(), { op: 'recarregar', id: 0, wc: 'w0' }]);
r('quadro troca durante a marca', [...partir, ...chegarDoc(), pagina({ quadro: 'q1' }), resp(), obs(), { op: 'parou', wc: 'w0' }, resp()]);
r('endereço muda durante a marca', [...partir, ...chegarDoc(), pagina({ url: BASE + '?hunt=outra' }), resp(), obs(), { op: 'parou', wc: 'w0' }, obs()]);
r('origem divergente nunca recebe script', [...partir, pagina({ url: 'https://fora.invalid/' }), doc(), fim(), obs()]);
r('subdomínio do jogo não é a mesma origem', [...partir, pagina({ url: 'https://x.pokeidle.io/?hunt=rota-0' }), doc(), fim(), obs()]);
r('página destruída não prende a reserva', [...partir, pagina({ destruida: true }), fim(false), obs(), obs(1)], duas);
r('chegou sem ?hunt=: não precisa de script', [...partir, doc(), fim(), ...chegar]);
r('conta trocada depois da partida', [...partir, conta({ wc: 'w7', document: 'd7', connection: 'c7' }), obs(), fim(), doc('n7'), obs(), tempo(60000), obs()]);
r('recarga protegida', [...partir, { op: 'recarregar', id: 0, wc: 'w0' }, obs(), pagina({ url: BASE }), doc(), { op: 'recarregar', id: 0, wc: 'w0' }, conta({ enabled: false }), obs(), conta({ enabled: true }), obs()]);
r('recarga protegida depois da limpeza recusada', [...partir, ...chegarDoc(), quebra, { op: 'recarregar', id: 0, wc: 'w0' }, doc('n2'), { op: 'recarregar', id: 0, wc: 'w0' }]);
r('recarga sem reserva é comum', [pagina({ url: BASE + '?hunt=torre' }), { op: 'recarregar', id: 0, wc: 'w0' }, ...partir]);
r('três retornos por hora', [conta({ attempts: [1, 2, 3].map(n => Date.parse('2026-12-05T12:30:00Z') + n) }), ...partir, tempo(1800000), obs(), tempo(1000), obs()]);
r('sem leitura nova não confirma', [...partir, ...chegarDoc(), ...limpar, conta({ connection: 'c9', place: 'hunt', readAt: null }), obs(), tempo(60000, { vivas: [] }), obs()]);
r('conexão muda depois de confirmar', [...caminho, tempo(5), conta({ connection: 'c10' }), obs(), obs()]);
r('relógio volta no meio', [...partir, tempo(-5000), obs(), tempo(5000), obs()]);
r('carregando sem ser a dona conta como ocupada', [obs(), tempo(1000), pagina({ carregando: true }), obs(), pagina({ carregando: false }), obs()]);
r('troca completa', [conta(trocar), pede(), obs(0), ...chegarDoc('nova'), ...limpar, tempo(10), conta({ connection: 'c9', slug: 'nova' }), obs(), tempo(10), conta({ xp: 11 }), obs()]);
r('troca impede a outra conta', [conta(trocar), conta(trocar, 1), pede(), obs(1, { pedido: { slug: 'nova' } })], duas);
r('troca revogada em voo', [conta(trocar), pede(), tempo(1), conta({ switchEnabled: false }), obs(), ...chegarDoc('nova'), ...limpar, obs()]);
r('Torre no meio da troca', [conta(trocar), pede(), tempo(1), conta({ tower: true }), obs()]);
r('aval cai na segunda conferência', [conta(trocar), pede({ valido: [true, false] }), pede()]);
r('aval cai depois de gravar', [conta(trocar), pede({ valido: [true, true, false] }), pede()]);
r('gravar o aceite falha', [conta(trocar), pede({ falha: true }), obs(), ...chegarDoc('nova'), ...limpar, obs()]);
r('loadURL lança na troca', [conta(trocar), pagina({ navegarLanca: true }), pede(), obs()]);
r('pedido sem destino ou com destino ruim', [conta(trocar), pede({ slug: '' }), pede({ slug: 'a b' }), pede({ slug: 'rota-0' }), pede({ slug: '../x' }), pede({ slug: '-x' })]);
for (const url of [BASE + '?hunt', BASE + '?a=1&hunt=x', BASE + '?%68unt=1', BASE + '?Hunt=1', BASE + '#?hunt=1', BASE + '?a=hunt', BASE + '?hunt%20=1', BASE + '?+hunt=1', BASE + '?a?hunt=1',
  'http://pokeidle.io/', 'https://pokeidle.io:8443/', 'https://u@pokeidle.io/', 'https://pokeidle.io.fora.invalid/', 'https://falsopokeidle.io/', 'about:blank', ''])
  r('endereço de partida ' + url, [pagina({ url }), ...partir]);
for (const base of ['https://pokeidle.io', 'https://pokeidle.io/jogar?x=1', 'https://POKEIDLE.io:443/'])
  r('base ' + base, [conta({ base }), ...partir, { op: 'recarregar', id: 0, wc: 'w0' }]);

// Sequências sorteadas: o caminho bom inteiro, repetido, com ruído no meio (falha, atraso, veto,
// conta trocada, resposta fora de ordem). Depois de cada volta a conta é arrumada e religada.
function acaso(s) {
  let n = 0, fila = [];
  const ruido = id => s.de([
    () => tempo(s.de([1, 1000, 5000, 20000, 60000, 300000, -3000]), s.chance(.2) ? { vivas: [] } : {}),
    () => obs(id, s.chance(.3) ? { manual: true } : {}), () => obs(id), () => obs(1 - id),
    () => obs(id, { pedido: { slug: s.de(['nova', 'rota-0', 'rota-1']), ...(s.chance(.3) ? { valido: [true, s.chance(.5), false] } : {}), ...(s.chance(.3) ? { falha: true } : {}) } }),
    () => pagina({ url: s.de([ALVO + 'rota-0', ALVO + 'nova', BASE, 'https://fora.invalid/']) }, 'w' + id),
    () => pagina(s.de([{ quadro: 'q' + ++n }, { navegarLanca: true }, { scriptLanca: true }, { carregando: true }]), 'w' + id),
    () => doc('n' + ++n, id), () => fim(s.chance(.5)), () => resp(s.chance(.5)), () => quebra,
    () => conta(s.de([{ locked: true }, { busy: true }, { enabled: false }, { place: s.de(['centro', 'hunt', 'torre']) }, { switchEnabled: false }, { expanded: true },
      { wc: 'w8', document: 'n' + ++n, connection: 'c' + ++n }, { connection: 'c' + ++n }, { slug: 'outra' }, { xp: 5 }]), id),
    () => ({ op: 'disco', ok: false }),
    () => ({ op: 'sobrepor', em: [{ n: 1 + s.ate(6), ...(s.chance(.5) ? { falha: true } : { campos: s.de([{ locked: true }, { document: 'zz' }, { wc: 'w9' }]) }) }] }),
    () => ({ op: 'parou', wc: 'w' + id }), () => ({ op: 'recarregar', id, wc: 'w' + id })
  ])();
  const volta = () => {
    const id = s.ate(2), wc = 'w' + id, troca = s.chance(.5), slug = troca ? 'nova' : 'rota-' + id, c = 'c' + ++n, x = 10 + ++n;
    const boa = { locked: false, busy: false, expanded: false, wc, slug: 'rota-' + id, place: troca ? 'hunt' : 'centro', switchEnabled: troca, xp: x };
    return [{ op: 'disco', ok: true }, pagina({ url: BASE, carregando: false, navegarLanca: false, scriptLanca: false }, wc), doc('n' + ++n, id),
      conta({ ...boa, enabled: false }, id), tempo(s.de([10, 1000, 1300000])), obs(id), conta({ enabled: true }, id),
      ...(troca ? [obs(id, { pedido: { slug } })] : [obs(id), tempo(1000), obs(id)]),
      pagina({ url: ALVO + slug }, wc), doc('n' + ++n, id), fim(), resp(), pagina({ url: BASE }, wc), resp(),
      tempo(10), conta({ connection: c, place: 'hunt', slug }, id), obs(id), tempo(10), conta({ xp: x + 1 }, id), obs(id)];
  };
  return (h, i) => {
    if (i >= 60) return null;
    if (!fila.length) fila = volta();
    return s.chance(.1) ? ruido(s.chance(.7) ? 0 : 1) : fila.shift();
  };
}
(async () => {
  const roteiros = [], sorteados = [];
  for (const [nome, def, passos] of R) roteiros.push(await rodar(nome, def, passos));
  for (let i = 0; i < 120; i++) sorteados.push(await rodar('sorteio ' + i, duas, acaso(sorteio(1000 + i))));
  gravar('hunt_executor.json', { roteiros, sorteados });
})();
