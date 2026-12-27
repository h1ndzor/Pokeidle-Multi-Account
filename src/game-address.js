// O ÚNICO lugar que decide se um endereço é do jogo e o que o app pode abrir.
// Regra fechada de 27/12/2026: se o destino é o jogo — por http, https ou sem esquema, com ou sem www, com porta,
// ponto final, maiúsculas, usuário na URL ou codificação — o app só abre https://pokeidle.io, limpo: sem consulta,
// fragmento, usuário, porta, www nem ponto final. Na dúvida, não abre (devolve null).
// Endereços de fora do jogo (login, voto, outros sites) que sejam http(s) sem usuário e senha seguem como vieram.
// Função pura: não lança e não toca na rede.

const GAME_HOST = 'pokeidle.io';
const GAME_HOME = 'https://pokeidle.io/'; // com barra; https://pokeidle.io é a mesma casa e é preservada como veio.
const SCHEME = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

const isGameHome = value => value === GAME_HOME || value === 'https://pokeidle.io';

// `new URL` já resolve maiúsculas, %-codificação e nomes internacionais. O ponto final (FQDN) sobra e sai aqui.
function gameHost(hostname) {
  const host = String(hostname ?? '').toLowerCase().replace(/\.+$/, '');
  return host === GAME_HOST || host.endsWith('.' + GAME_HOST);
}
// Host fora do jogo que carrega o nome dele (pokeidle.io.evil.com, evil-pokeidle.io) não é o jogo nem um site comum: dúvida.
const doubtfulHost = hostname => /pokeidle/i.test(String(hostname ?? ''));

function openAddress(value) {
  if (typeof value !== 'string') return null;
  const raw = value.trim();
  if (!raw) return null;
  let url;
  if (SCHEME.test(raw)) {
    try { url = new URL(raw); } catch { return null; }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  } else {
    // Sem esquema: só abre se o destino for o jogo; qualquer outra coisa é dúvida.
    try { url = new URL('https://' + raw.replace(/^\/+/, '')); } catch { return null; }
    return gameHost(url.hostname) ? GAME_HOME : null;
  }
  if (gameHost(url.hostname)) return isGameHome(raw) ? raw : GAME_HOME;
  if (doubtfulHost(url.hostname)) return null;
  // Nome internacional (punycode/IDN) fora do jogo: não dá para afirmar o destino pelo nome ASCII. Na dúvida, não abre.
  if (/[^\x00-\x7f]/.test(url.hostname) || url.hostname.toLowerCase().startsWith('xn--')) return null;
  if (url.username || url.password) return null;
  return raw;
}

module.exports = { GAME_HOME, isGameHome, openAddress };
