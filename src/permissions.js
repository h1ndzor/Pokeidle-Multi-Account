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

module.exports = { allowsGameCopy, installAccountPermissions };
