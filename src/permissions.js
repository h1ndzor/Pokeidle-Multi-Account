const { gameURL } = require('./backup');

function allowsGameCopy(permission, url) {
  return permission === 'clipboard-sanitized-write' && gameURL(url);
}

function installAccountPermissions(account) {
  // A sessão também atende extensões e popups. Não usar getURL() da janela
  // como substituto da origem do frame: poderia autorizar um terceiro.
  account.session.setPermissionRequestHandler((wc, permission, reply, details) => {
    reply(wc === account && details?.isMainFrame === true && allowsGameCopy(permission, details.requestingUrl));
  });
  account.session.setPermissionCheckHandler((wc, permission, origin, details) =>
    wc === account && details?.isMainFrame === true && allowsGameCopy(permission, origin) &&
    (details.requestingUrl === undefined || gameURL(details.requestingUrl)));
}

const downloadGuards = new WeakSet();

// Sessões das contas (jogo, popups e extensões) não gravam arquivos em Downloads.
function blockAccountDownloads(session) {
  if (!session || downloadGuards.has(session)) return false;
  downloadGuards.add(session);
  session.on('will-download', event => event.preventDefault());
  return true;
}

module.exports = { allowsGameCopy, installAccountPermissions, blockAccountDownloads };
