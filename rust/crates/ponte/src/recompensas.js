// Roda na página da live, no mundo separado dela (ver live.rs), e só lê o saldo. As funções de nível zero são as do app atual,
// letra por letra (há teste). Nada aqui clica: pegar o baú e o Daily está indisponível, e o porquê está em montagem-plano.md.
(kick) => {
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

  return kick ? saldoDaKick() : saldoDaTwitch();
}
