(() => {
  const visible = sel => { const el = document.querySelector(sel); return Boolean(el && !el.classList.contains('hidden')); };
  let nick = null, session = null;
  try {
    nick = localStorage.getItem('nick');
    if (nick && nick.startsWith('"')) nick = JSON.parse(nick);
    if (nick) session = JSON.parse(localStorage.getItem('sessao-hunt:' + String(nick).toLowerCase()) || 'null');
  } catch {}
  const alertBox = visible('#alerta-conta') ? document.querySelector('#alerta-conta') : null;
  return {
    inGame: Boolean(document.querySelector('#app')) && !document.querySelector('#app').classList.contains('hidden'),
    taken: visible('#sessao-tomada'),
    alert: alertBox ? (alertBox.querySelector('h2, .modal-topo')?.textContent || 'aviso da conta').trim().slice(0, 80) : null,
    vote: Boolean(document.querySelector('#btn-votar.tem-voto')),
    nick: nick ? String(nick).slice(0, 24) : null,
    session,
    purchases: []
  };
})()
