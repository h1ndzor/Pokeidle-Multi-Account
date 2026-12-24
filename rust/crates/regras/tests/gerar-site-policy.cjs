// Gera tests/fixtures/site_policy.json rodando o JS original. Entradas sinteticas.
const fs = require('node:fs');
const path = require('node:path');
const { loginURL, accountURL, gameStart, guardAccount } = require('../../../../src/site-policy');
const NULO = '__undefined__';
const urls = [
  'https://pokeidle.io/', 'https://pokeidle.io:443/', 'https://pokeidle.io:80/', 'http://pokeidle.io/',
  'https://beta.pokeidle.io/', 'https://user@pokeidle.io/', 'https://pokeidle.io.evil.com/',
  'https://kick.com/', 'https://kick.com:443/', 'https://kick.com:8443/', 'http://kick.com/',
  'https://accounts.google.com/', 'https://discord.com/', 'https://discord.gg/x', 'https://id.twitch.tv/',
  'https://passport.twitch.tv/', 'https://www.twitch.tv/', 'https://twitch.tv/', 'https://twitch.tv./',
  'https://evil.twitch.tv.evil.com/', 'https://twitch.tv:443/', 'https://twitch.tv.evil.com/',
  'https://google.com/', 'https://sup pilho.com/', 'https://[::1]/', 'https://pokeidle.io.',
  '', 'x', 'http://x/', 'javascript:alert(1)', 'https://pokeidle%2Eio/', null, 42, {}, undefined,
  ' https://twitch.tv ', 'https://twitch.tv/e', 'https://www.twitch.tv./',
  // Percentual malformado/residual e controles decodificados (o JS lança; regressão de 24/12).
  'https://%.pokeidle.io/', 'https://%01.pokeidle.io/', 'https://pokeidle.io%2F',
  'https://\u0001.pokeidle.io/', 'https://%7F.pokeidle.io/', 'https://%FFpokeidle.io/',
  'https://pokeid\u0000le.io/', 'https://%25pokeidle.io/',
  // Percent-decode legítimo e IDNA (hostname igual nos dois lados).
  'https://%2E.pokeidle.io/', 'https://%C3%BC.pokeidle.io/', 'https://bücher.pokeidle.io/',
  'https://pokeidle。io/', 'https://xn--bcher-kva.pokeidle.io/', 'https://0x7f.1/',
  'https://dis\uFF43ord.com/', 'https://discord。com/', 'https://twit\uFF43h.tv/'
];
const loginCases = urls.map(url => ({ url: url === undefined ? NULO : url, saida: loginURL(url) }));
const accountCases = urls.map(url => ({ url: url === undefined ? NULO : url, saida: accountURL(url) }));
const configs = [
  { estritoSites: true, url: 'https://beta.pokeidle.io' }, { estritoSites: true, url: 'https://evil.com' },
  { estritoSites: true, url: 'https://pokeidle.io' }, { estritoSites: true, url: null },
  { estritoSites: false, url: 'https://evil.com' }, { estritoSites: 1, url: 'https://evil.com' },
  { estritoSites: true, url: 'x' }, { estritoSites: true }, {}, { estritoSites: 's', url: 'https://pokeidle.io' },
  { estritoSites: true, url: 'https://www.pokeidle.io/a' }
];
const startCases = configs.map(config => ({ config, saida: gameStart(config) }));

// guardAccount: eventos falsos gravando as ações.
function rodarCheck({ urlEvento, alvo, redirect, mainFrame, locked, strict, external, ehVoto }) {
  const registro = { prevented: false, openVote: null, openLink: null };
  const wc = {
    handlers: {},
    on(ev, fn) { this.handlers[ev] = fn; },
    setWindowOpenHandler(fn) { this.openHandler = fn; }
  };
  const hooks = {
    locked: () => locked, strict: () => strict, external: () => external,
    vote: (u) => (ehVoto || []).includes(u),
    openVote: (u) => { registro.openVote = u; },
    openLink: (u) => { registro.openLink = u; },
    voteResponse: () => ({ action: 'allow', overrideBrowserWindowOptions: {} })
  };
  guardAccount(wc, hooks);
  const evento = {
    url: urlEvento,
    isMainFrame: mainFrame,
    prevented: false,
    preventDefault() { this.prevented = true; }
  };
  wc.handlers['will-navigate'](evento, alvo);
  const navegacao = evento.prevented ? (registro.openVote ? 'voto:' + registro.openVote : registro.openLink ? 'link:' + registro.openLink : 'bloqueia') : 'segue';
  registro.openVote = null; registro.openLink = null;
  const evento2 = { url: urlEvento, isMainFrame: mainFrame, prevented: false, preventDefault() { this.prevented = true; } };
  wc.handlers['will-redirect'](evento2, alvo);
  const redirect_saida = evento2.prevented ? (registro.openVote ? 'voto:' + registro.openVote : registro.openLink ? 'link:' + registro.openLink : 'bloqueia') : 'segue';
  registro.openVote = null; registro.openLink = null;
  const resp = wc.openHandler({ url: alvo });
  // voteResponse devolve {action:'allow'} (voto); deny sem efeito é nega; com openLink é link.
  const janela = registro.openVote ? 'voto' : registro.openLink ? 'link:' + registro.openLink : (resp && resp.action !== 'deny' ? 'voto' : 'nega');
  return { navegacao, redirect_saida, janela };
}
const votos = ['https://idlehub.com/vote'];
const checkCases = [];
const combinacoes = [
  { locked: false, strict: false, external: false }, { locked: true, strict: false, external: false },
  { locked: true, strict: true, external: true }, { locked: false, strict: true, external: false },
  { locked: false, strict: false, external: true }, { locked: false, strict: true, external: true },
  { locked: true, strict: false, external: true }
];
const alvos = ['https://pokeidle.io/x', 'https://evil.com/x', 'https://twitch.tv/x', 'https://idlehub.com/vote', 'https://user@pokeidle.io/', 'x', 'https://pokeidle.io:443/x',
  // Percentual malformado/residual, controles decodificados e IDNA nas decisões de navegação.
  'https://%.pokeidle.io/x', 'https://%01.pokeidle.io/x', 'https://bücher.pokeidle.io/x',
  'https://pokeidle。io/x', 'https://%2E.pokeidle.io/x', 'https://%7F.pokeidle.io/x',
  'https://twit\uFF43h.tv/x', 'https://dis\uFF43ord.com/x'];
const frames = [true, false, undefined];
for (const comb of combinacoes) for (const alvo of alvos) for (const mf of frames) {
  const urlEvento = mf === undefined ? undefined : alvo;
  checkCases.push({ ...comb, alvo, mainFrame: mf === undefined ? NULO : mf, urlEvento: urlEvento === undefined ? NULO : urlEvento,
    saida: rodarCheck({ urlEvento, alvo, redirect: false, mainFrame: mf, ...comb, ehVoto: votos }) });
}
for (const comb of combinacoes) for (const alvo of alvos) {
  checkCases.push({ ...comb, alvo, mainFrame: true, urlEvento: alvo,
    saida: rodarCheck({ urlEvento: alvo, alvo, redirect: true, mainFrame: true, ...comb, ehVoto: votos }) });
  checkCases.push({ ...comb, alvo, mainFrame: false, urlEvento: alvo,
    saida: rodarCheck({ urlEvento: alvo, alvo, redirect: true, mainFrame: false, ...comb, ehVoto: votos }) });
}
fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'fixtures/site_policy.json'), JSON.stringify({ login: loginCases, account: accountCases, start: startCases, checks: checkCases, votos }) + '\n');
console.log(loginCases.length + accountCases.length + startCases.length + checkCases.length + ' casos');
