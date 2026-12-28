// Leitura do botão Seguir e da lista lateral da página logada. Só lê o que já está no DOM:
// nada de clique, credencial, armazenamento do navegador ou pedido de rede. Seletores NÃO CONFIRMADOS
// em página real; quando não acha, devolve "desconhecido" (nunca "não segue").
function followState() {
  const limpo = t => String(t || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  const texto = el => limpo((el.getAttribute && (el.getAttribute('aria-label') || el.getAttribute('title'))) || el.textContent);
  const ehSeguindo = t => /(^|\s)(seguindo|following|deixar de seguir|unfollow)(\s|$)/.test(t);
  const ehSeguir = t => /^(seguir|follow)(\s|$)/.test(t) && !ehSeguindo(t);
  let botao = 'desconhecido';
  const candidatos = [
    '[data-a-target="follow-button"]',
    'button[data-testid="follow-button"]',
    '#channel-header button[aria-label]',
    'header button[aria-label]'
  ];
  for (const sel of candidatos) {
    const el = document.querySelector(sel);
    if (!el) continue;
    const t = texto(el).toLowerCase();
    if (ehSeguindo(t)) { botao = 'seguindo'; break; }
    if (ehSeguir(t)) { botao = 'nao'; break; }
  }
  const lista = [];
  const caixas = [
    '[data-a-target="side-nav"]',
    'nav[aria-label="Canais seguidos"]',
    'nav[aria-label="Followed Channels"]',
    '#sidebar'
  ];
  for (const sel of caixas) {
    for (const a of document.querySelectorAll(sel + ' a[href]')) {
      const m = /^\/([A-Za-z0-9_]{2,25})\/?$/.exec(a.getAttribute('href') || '');
      if (m && !lista.includes(m[1])) lista.push(m[1]);
      if (lista.length >= 200) break;
    }
    if (lista.length) break;
  }
  return { button: botao, lista };
}
