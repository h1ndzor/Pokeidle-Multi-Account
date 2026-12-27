// A lista é de páginas principais, não de CDNs nem de recursos embutidos.
const { gameURL } = require('./backup');
const { webURL, isTwitchURL } = require('./browser-links');
const providers = new Set(['accounts.google.com', 'discord.com', 'kick.com',
  'www.twitch.tv', 'twitch.tv', 'passport.twitch.tv', 'id.twitch.tv']);

function loginURL(value) {
  try {
    const url = webURL(value);
    return url.protocol === 'https:' && !url.port && providers.has(url.hostname);
  } catch { return false; }
}
const accountURL = url => gameURL(url) || loginURL(url);
// O jogo troca de hunt sozinho quando o endereço traz ?hunt=: um endereço salvo assim repetiria a ordem a cada abertura ou recarga.
// A ordem se disfarça: nome do parâmetro em maiúsculas (?HUNT=), codificado (?%68unt=), repetido, ou escondida dentro
// de um valor (?para=%2F%3FHunt%3D…) ou do fragmento (#/?hunt=), que o jogo lê do mesmo jeito. Toda forma é ordem.
const decodes = value => { try { return decodeURIComponent(value ?? ''); } catch { return String(value ?? ''); } };
const orderText = value => /(?:^|[?&#;])hunt(?:=|&|$|#)/i.test(decodes(value));
const huntOrder = url => [...url.searchParams.keys()].some(name => /hunt/i.test(decodes(name))) || orderText(url.search) || orderText(url.hash);
const carriesHunt = value => { try { const url = new URL(value); return gameURL(url.href) && huntOrder(url); } catch { return false; } };
function gameStart(config) {
  if (config.estritoSites && !gameURL(config.url)) return 'https://pokeidle.io';
  let url; try { url = new URL(config.url); } catch { return config.url; }
  if (!gameURL(url.href) || !huntOrder(url)) return config.url;
  for (const name of [...url.searchParams.keys()]) if (/hunt/i.test(decodes(name))) url.searchParams.delete(name);
  // Na dúvida (a ordem sobreviveu escondida num valor), abre só o endereço limpo do jogo.
  url.hash = '';
  return huntOrder(url) ? url.origin + url.pathname : url.href;
}
// Endereço que o app repassa (popup, link, nova janela): se é do jogo, vai limpo — só servidor e caminho. Nenhuma
// consulta nem fragmento sobrevive, então nenhuma ordem sai do app por dentro. Login, voto e sites de fora ficam como estão.
function openAddress(value) {
  let url; try { url = new URL(value); } catch { return value; }
  if (!gameURL(url.href)) return value;
  return url.origin + url.pathname;
}

function guardAccount(wc, { locked, strict, external, vote, openVote, openLink, voteResponse }) {
  function check(event, target, redirect) {
    const url = event.url ?? target;
    try { webURL(url); } catch { event.preventDefault(); return; }
    if (redirect && event.isMainFrame === false) return;
    if (locked() && (!redirect || strict())) { event.preventDefault(); return; }
    if (!redirect && vote(url)) {
      event.preventDefault();
      openVote(url);
    } else if ((strict() && !accountURL(url)) || (!redirect && external() && isTwitchURL(url))) {
      event.preventDefault();
      openLink(openAddress(url));
    }
  }
  wc.on('will-navigate', (e, url) => check(e, url, false));
  wc.on('will-redirect', (e, url) => check(e, url, true));
  wc.setWindowOpenHandler(({ url }) => {
    if (!locked()) {
      if (vote(url)) return voteResponse();
      openLink(openAddress(url));
    }
    return { action: 'deny' };
  });
}
module.exports = { loginURL, accountURL, carriesHunt, gameStart, guardAccount, openAddress };
