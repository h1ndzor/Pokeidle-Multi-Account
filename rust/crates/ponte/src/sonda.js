(() => {
  const visible = sel => { const el = document.querySelector(sel); return Boolean(el && !el.classList.contains('hidden')); };
  let nick = null, session = null;
  try {
    nick = localStorage.getItem('nick');
    if (nick && nick.startsWith('"')) nick = JSON.parse(nick);
    if (nick) session = JSON.parse(localStorage.getItem('sessao-hunt:' + String(nick).toLowerCase()) || 'null');
  } catch {}
  const alertBox = visible('#alerta-conta') ? document.querySelector('#alerta-conta') : null;
  const appBox = document.querySelector('#app');
  const inGame = Boolean(appBox) && !appBox.classList.contains('hidden');
  const passeBtn = document.querySelector('.menu-topo button[data-modal="passe"]') || document.querySelector('#btn-passe');
  const passe = !passeBtn || !inGame ? 'fora' : passeBtn.classList.contains('tem-premio') ? 'pronto' : 'nada';
  return {
    inGame,
    taken: visible('#sessao-tomada'),
    alert: alertBox ? (alertBox.querySelector('h2, .modal-topo')?.textContent || 'aviso da conta').trim().slice(0, 80) : null,
    vote: Boolean(document.querySelector('#btn-votar.tem-voto')),
    passe,
    nick: nick ? String(nick).slice(0, 24) : null,
    session
  };
})()
