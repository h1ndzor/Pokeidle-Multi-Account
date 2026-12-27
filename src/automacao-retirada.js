// O que saiu do app em 27/12/2026, quando os Termos do jogo (seção 5) passaram a proibir qualquer automação de fora.
//
// Preferências e backups antigos ainda podem trazer essas opções ligadas. semAutomacao tira todas elas antes de a memória ser
// montada e antes de cada gravação: nenhuma opção antiga, nem um backup restaurado, religa nada.
//
// Versões anteriores do app usam a mesma pasta de dados, e nelas uma opção AUSENTE vale o padrão de fábrica, que é ligado para a
// recarga por memória, as extensões e a conferência da Torre pelo lembrete. Por isso paraGravar escreve essas quatro como
// desligadas: abrir por engano uma versão antiga não as religa. Funções puras: nunca alteram o objeto recebido.
'use strict';

// Chaves inteiras do preferences.json que deixaram de existir.
const RETIRED = Object.freeze(['autoHunt', 'huntAttempts', 'huntV2', 'hunt', 'sniper', 'torreEscolha', 'torreSwap', 'passeAuto',
  'torreAuto', 'autoRecover', 'memory', 'schedules', 'mobileActionsEnabled']);
// Da Torre (torreAuto) fica só o lembrete, que passou para a chave torreDia.
const TORRE_KEPT = Object.freeze(['done', 'remind', 'remindHour']);

const off = () => [false, false, false, false];
const DESLIGADO = Object.freeze({ memory: { enabled: false, limitMb: 500, hours: 0 }, sniper: { enabled: off(), autoUpdate: false },
  hunt: { enabled: off(), autoUpdate: false }, torreAuto: { enabled: off(), remind: off() } });

const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const plain = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const without = (value, key) => { const { [key]: _gone, ...rest } = value; return rest; };

// ?hunt= no endereço salvo manda o jogo trocar de hunt a cada abertura ou recarga. A ordem se disfarça: nome do
// parâmetro em maiúsculas (?HUNT=), codificado (?%68unt=), repetido, ou escondida num valor ou no fragmento
// (#/?hunt=). Nada disso sai do app: na dúvida, o endereço vai limpo (só servidor e caminho).
const decodes = value => { try { return decodeURIComponent(value ?? ''); } catch { return String(value ?? ''); } };
const orderText = value => /(?:^|[?&#;])hunt(?:=|&|$|#)/i.test(decodes(value));
const huntOrder = url => [...url.searchParams.keys()].some(name => /hunt/i.test(decodes(name))) || orderText(url.search) || orderText(url.hash);
function semHunt(value) {
  let url; try { url = new URL(value); } catch { return value; }
  if (!huntOrder(url)) return value;
  for (const name of [...url.searchParams.keys()]) if (/hunt/i.test(decodes(name))) url.searchParams.delete(name);
  url.hash = '';
  return huntOrder(url) ? url.origin + url.pathname : url.href;
}

function semAutomacao(saved) {
  if (!plain(saved)) return saved;
  const out = { ...saved }, torre = out.torreAuto;
  for (const key of RETIRED) delete out[key];
  // A marca de desligado que paraGravar escreve não é escolha da pessoa: não vira lembrete desligado.
  if (!Object.hasOwn(out, 'torreDia') && plain(torre) && !igual(torre, DESLIGADO.torreAuto)) {
    const kept = Object.fromEntries(TORRE_KEPT.filter(key => Object.hasOwn(torre, key)).map(key => [key, torre[key]]));
    if (Object.keys(kept).length) out.torreDia = kept;
  }
  if (plain(out.notify)) out.notify = without(out.notify, 'sniper');
  if (plain(out.remote) && plain(out.remote.types)) out.remote = { ...out.remote, types: without(out.remote.types, 'sniper') };
  if (plain(out.shortcuts)) out.shortcuts = without(out.shortcuts, 'ultra');
  if (typeof out.url === 'string') out.url = semHunt(out.url);
  // O perfil "Máximo" só se diferenciava do "Equilibrado" por desligar a recarga por memória, que não existe mais.
  if (out.performanceProfile === 'Máximo') out.performanceProfile = 'Equilibrado';
  return out;
}

const paraGravar = prefs => plain(prefs) ? { ...semAutomacao(prefs), ...structuredClone(DESLIGADO) } : prefs;
// O arquivo já diz às versões antigas que está tudo desligado?
const jaDesligado = saved => Object.entries(DESLIGADO).every(([key, value]) => igual(saved?.[key], value));

module.exports = { RETIRED, TORRE_KEPT, DESLIGADO, semAutomacao, paraGravar, jaDesligado };
