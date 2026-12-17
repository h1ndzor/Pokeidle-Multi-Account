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
const gameStart = config => config.estritoSites && !gameURL(config.url) ? 'https://pokeidle.io' : config.url;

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
      openLink(url);
    }
  }
  wc.on('will-navigate', (e, url) => check(e, url, false));
  wc.on('will-redirect', (e, url) => check(e, url, true));
  wc.setWindowOpenHandler(({ url }) => {
    if (!locked()) {
      if (vote(url)) return voteResponse();
      openLink(url);
    }
    return { action: 'deny' };
  });
}
module.exports = { loginURL, accountURL, gameStart, guardAccount };
