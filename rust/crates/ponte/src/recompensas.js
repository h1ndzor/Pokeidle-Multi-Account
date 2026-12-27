// Roda na página da live, no mundo separado dela (ver live.rs). As funções de nível zero são as do app atual, letra por letra
// (há teste). O que é só daqui: a recusa de botão com preço ou assinatura por perto, e a conferência do clique.
(modo, kick, follow, marca) => {
function clickable(button) {
  if (button.matches(':disabled') || button.closest('[aria-disabled="true" i]')) return false;
  if (!button.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
  const rect = button.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}
function safeButton(button, clickable) {
  if (!clickable(button) || button.form || button.closest('a, [inert], [aria-hidden="true" i]')) return false;
  const { left, top, width, height } = button.getBoundingClientRect();
  const hit = document.elementFromPoint(left + width / 2, top + height / 2);
  return !!hit && button.contains(hit);
}
function chest(isKick, safe, clickable) {
  const root = document.querySelector(isKick
    ? '[data-testid="channel-points"], [data-testid="channel-points-summary"], [class~="channel-points"]'
    : '[data-test-selector="community-points-summary"]');
  if (!root) return 'missing';
  let found = false;
  const bonus = /^(claim (bonus|channel points|bonus points)|resgatar (b[oô]nus|pontos do canal|pontos de b[oô]nus))$/i;
  for (const button of root.querySelectorAll('button[aria-label]')) {
    const label = (button.getAttribute('aria-label') || '').trim();
    if (!bonus.test(label) || button.closest('[role="dialog"], [role="menu"]')) continue;
    const text = button.textContent.trim();
    if (text && !bonus.test(text)) continue;
    found = true;
    if (!safe(button, clickable)) continue;
    button.click();
    return 'clicked';
  }
  return found ? 'idle' : 'missing';
}
function daily(follow, safe, clickable, pick) {
  const dailyName = /^(daily rewards?|recompensas? di[aá]rias?)$/i;
  const items = [];
  let found = false;
  for (const el of document.querySelectorAll('button')) {
    const text = el.textContent.trim();
    const label = (el.getAttribute('aria-label') || el.getAttribute('title') || '').trim();
    const tracker = dailyName.test(label || text) && (!text || dailyName.test(text));
    // Um "Claim" genérico em outra parte da página não é o prêmio diário.
    if (!tracker && !/^(claim reward|resgatar recompensa|coletar recompensa|reivindicar recompensa)$/i.test(text)) continue;
    if (!tracker && label && label.toLowerCase() !== text.toLowerCase()) continue;
    const panel = el.closest('[role="dialog"], [aria-modal="true"], [data-testid="daily-reward"], section');
    const title = panel?.getAttribute('aria-label') || panel?.querySelector('h1,h2,h3,h4,[role="heading"]')?.textContent;
    const context = dailyName.test(title?.trim()) ? title : '';
    if (!tracker && context) found = true;
    if ((tracker || context) && safe(el, clickable)) items.push({ el, text, label, context });
  }
  const { claim, tracker } = pick(items);
  if (claim >= 0) {
    items[claim].el.click();
    return 'clicked';
  }
  if (!follow && tracker >= 0) {
    items[tracker].el.click();
    return 'tracker';
  }
  return found ? 'idle' : 'missing';
}
function dailyPick(items) {
  const claimText = /^(claim reward|claim|resgatar recompensa|resgatar|coletar recompensa|coletar|reivindicar recompensa|reivindicar|pegar recompensa|pegar)$/i;
  const daily = /daily reward|recompensas? di[aá]rias?/i;
  let claim = -1, tracker = -1;
  for (let i = 0; i < items.length; i++) {
    const it = items[i] || {}, text = String(it.text || '').replace(/\s+/g, ' ').trim();
    if (claim < 0 && !it.disabled && claimText.test(text) && /daily|di[aá]ri/i.test(String(it.context || ''))) claim = i;
    if (tracker < 0 && !claimText.test(text) && (daily.test(String(it.label || '')) || (text.length <= 40 && daily.test(text)))) tracker = i;
  }
  return { claim, tracker };
}
  const saldoDaTwitch = () => {
function parsePoints(text) {
  if (typeof text !== 'string' || text.length > 64) return null;
  const m = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d+))?\s*(mil|mi|k|m)?$/i.exec(text.trim());
  if (!m) return null;
  const unit = (m[3] || '').toLowerCase();
  const places = !unit ? 0 : unit === 'k' || unit === 'mil' ? 3 : 6;
  const fraction = m[2] || '';
  if (/[^0]/.test(fraction.slice(places))) return null;
  const points = Number(m[1].replace(/\./g, '') + fraction.slice(0, places).padEnd(places, '0'));
  return Number.isSafeInteger(points) ? points : null;
}
    return parsePoints(document.querySelector('[data-test-selector="community-points-summary"]')?.textContent);
  };
  const saldoDaKick = () => {
function parsePoints(text) {
  const m = String(text || '').replace(/\s+/g, '').match(/(\d[\d.,]*)([kKmM])?/);
  if (!m) return null;
  if (m[2]) {
    const n = parseFloat(m[1].replace(',', '.'));
    if (!isFinite(n)) return null;
    return { value: Math.round(n * (/k/i.test(m[2]) ? 1e3 : 1e6)), approx: true };
  }
  const digits = m[1].replace(/[.,]/g, '');
  if (!/^\d{1,12}$/.test(digits)) return null;
  return { value: parseInt(digits, 10), approx: false };
}
function screenPoints() {
  var nodes = document.querySelectorAll('[data-testid*="point" i], [aria-label*="point" i], [title*="point" i], [aria-label*="ponto" i], [class*="channel-point" i], [class*="ChannelPoint"]');
  for (var i = 0; i < nodes.length; i++) {
    var el = nodes[i], text = (el.textContent || '').trim() || el.getAttribute('aria-label') || el.getAttribute('title') || '';
    if (text.length > 40) continue;
    var p = parsePoints(text);
    if (p) return { value: p.value, approx: p.approx, src: 'tela' };
  }
  return null;
}
    return screenPoints()?.value ?? null;
  };

  const RAIZ_DO_BAU = kick
    ? '[data-testid="channel-points"], [data-testid="channel-points-summary"], [class~="channel-points"]'
    : '[data-test-selector="community-points-summary"]';
  const PAINEL = RAIZ_DO_BAU + ', [role="dialog"], [aria-modal="true"], [data-testid="daily-reward"], section';
  const GASTA = /(^|[^a-zà-ú])(buy|purchase|subscribe|subscription|subs?|gifts?|spend|costs?|price|kicks|bits|comprar?|compre|assin[a-zà-ú]*|present[a-zà-ú]*|gast[a-zà-ú]*|cust[a-zà-ú]*|pre[cç]os?)(?![a-zà-ú])|[$€£]/i;
  const DIARIA = /^(daily rewards?|recompensas? di[aá]rias?)$/i;
  const JA_FOI = /^(claimed|collected|resgatad[oa]|coletad[oa]|reivindicad[oa])!?$/i;
  const nomes = el => [el.textContent, el.getAttribute('aria-label'), el.getAttribute('title')].map(t => (t || '').trim());
  const diaria = el => nomes(el).some(t => DIARIA.test(t));

  // O cartão do botão: ele e o que o cerca, até o painel ou até aparecer outro botão.
  let clicado = null;
  function seguro(botao, clicavel) {
    if (!safeButton(botao, clicavel)) return false;
    for (let el = botao; el && el !== document.body && !el.matches(PAINEL) && el.querySelectorAll('button').length < 2; el = el.parentElement) {
      if (GASTA.test(nomes(el).join(' '))) return false;
    }
    if (!diaria(botao)) clicado ??= botao;
    return true;
  }
  function anotar(resultado) {
    if (resultado === 'clicked') globalThis.pokeClique = { marca, botao: clicado };
    return resultado;
  }

  // Sem clicar: 'confirmado' só se o botão clicado saiu (ou diz que já foi), não há outro igual e o lugar dele continua ali.
  function conferir(sobrou, lugar) {
    const c = globalThis.pokeClique;
    if (c?.marca !== marca || !c.botao || !lugar) return 'sem prova';
    const saiu = !c.botao.isConnected || !c.botao.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      || JA_FOI.test(c.botao.textContent.trim());
    return saiu && sobrou === 'missing' ? 'confirmado' : 'ficou';
  }
  const nunca = () => false;

  switch (modo) {
    case 'saldo': return kick ? saldoDaKick() : saldoDaTwitch();
    case 'bau': return anotar(chest(kick, seguro, clickable));
    case 'daily': return anotar(daily(follow, seguro, clickable, dailyPick));
    case 'conferir bau': return conferir(chest(kick, nunca, clickable), document.querySelector(RAIZ_DO_BAU));
    case 'conferir daily': return conferir(daily(true, nunca, clickable, dailyPick),
      [...document.querySelectorAll('button, h1, h2, h3, h4, [role="heading"], [role="dialog"], [data-testid="daily-reward"]')].some(diaria));
    default: throw Error('modo');
  }
}
