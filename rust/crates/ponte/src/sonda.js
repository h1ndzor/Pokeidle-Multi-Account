(() => {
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
})()
