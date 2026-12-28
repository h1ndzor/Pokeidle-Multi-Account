// A lista é de páginas principais, não de CDNs nem de recursos embutidos.
const { openAddress, GAME_HOME, isGameHome } = require('./game-address');
const { webURL, isTwitchURL } = require('./browser-links');
const providers = new Set(['accounts.google.com', 'discord.com', 'kick.com',
  'www.twitch.tv', 'twitch.tv', 'passport.twitch.tv', 'id.twitch.tv']);

function loginURL(value) {
  try {
    const url = webURL(value);
    return url.protocol === 'https:' && !url.port && providers.has(url.hostname);
  } catch { return false; }
}
// Página de conta permitida no modo estrito: o endereço limpo do jogo (por qualquer forma) ou um provedor de login.
const accountURL = url => isGameHome(openAddress(url)) || loginURL(url);

// TODOS os caminhos que abrem endereço passam por openAddress (game-address.js): carregar a conta, abrir link,
// nova janela, menu, navegador externo, recarga, endereço salvo e backup. Aqui ficam os invólucros do jogo.
// Endereço com que a conta é carregada: jogo (por qualquer forma) vira o endereço limpo; fora do jogo, só https no modo estrito.
function gameStart(config) {
  const target = openAddress(config.url);
  if (!target || (config.estritoSites && !isGameHome(target))) return GAME_HOME;
  return target;
}
// Endereço lido do preferences.json: passa pela mesma função; para fora do jogo só https; dúvida fica de fora.
function savedAddress(value) {
  const target = openAddress(value);
  if (!target) return null;
  try { return new URL(target).protocol === 'https:' ? target : null; } catch { return null; }
}
// Endereço digitado em Ajustes ("Abrir nas contas ativas"): mesma regra; segue só https.
function configAddress(value, strict) {
  const target = openAddress(value);
  if (!target) throw new Error('Informe um endereço HTTPS válido.');
  if (new URL(target).protocol !== 'https:') throw new Error('Informe um endereço HTTPS válido.');
  if (strict && !isGameHome(target)) throw Error('O modo estrito exige o site do jogo.');
  return target;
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
      const address = openAddress(url);
      if (address) openLink(address); // na dúvida (null), não abre
    }
  }
  wc.on('will-navigate', (e, url) => check(e, url, false));
  wc.on('will-redirect', (e, url) => check(e, url, true));
  wc.setWindowOpenHandler(({ url }) => {
    if (!locked()) {
      if (vote(url)) return voteResponse();
      const address = openAddress(url);
      if (address) openLink(address); // do jogo sai o endereço limpo; na dúvida, não abre
    }
    return { action: 'deny' };
  });
}
module.exports = { loginURL, accountURL, gameStart, savedAddress, configAddress, guardAccount, openAddress, GAME_HOME };
