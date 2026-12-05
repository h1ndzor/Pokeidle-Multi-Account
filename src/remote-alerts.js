// Avisos no celular: manda para o Discord, Telegram ou ntfy os mesmos avisos que aparecem em "Últimos avisos",
// filtrados por tipo. Um envio de cada vez, com intervalo, para não estourar o limite dos serviços.

const CHANNELS = ['off', 'discord', 'telegram', 'ntfy'];
const CHANNEL_NAMES = { discord: 'Discord', telegram: 'Telegram', ntfy: 'ntfy' };
const REMOTE_TYPES = {
  quedas: 'Conta caída ou parada', lenta: 'Ritmo de abates caiu', shiny: 'Shiny e lendário', p5: 'P5', drop: 'Drops raros',
  reminders: 'Lembretes (voto, Passe, Torre)', 'torre-dia': 'Torre diária (entrou e terminou)', sniper: 'Compras do Rotom Sniper', lives: 'Live oficial começou'
};
const DEFAULT_TYPES = { quedas: true, lenta: true, shiny: true, p5: true, drop: true, reminders: true, 'torre-dia': true, sniper: false, lives: false };
const MAX_QUEUE = 20;
const GAP_MS = 1500;
const TIMEOUT_MS = 10000;

// O que a pessoa cola em cada canal: link do webhook (Discord), token do bot (Telegram) ou link do tópico (ntfy).
function validSecret(channel, secret) {
  if (typeof secret !== 'string') return false;
  if (channel === 'discord') return /^https:\/\/(?:ptb\.|canary\.)?(?:discord|discordapp)\.com\/api\/webhooks\/\d+\/[\w-]+$/.test(secret);
  if (channel === 'telegram') return /^\d{5,}:[\w-]{20,}$/.test(secret);
  if (channel === 'ntfy') return /^https:\/\/[a-z0-9.-]+(?::\d+)?\/[\w-]{1,64}$/i.test(secret);
  return false;
}
const validChat = chat => typeof chat === 'string' && /^(?:-?\d{3,}|@\w{4,})$/.test(chat);
const ready = s => Boolean(s && s.channel !== 'off' && validSecret(s.channel, s.secret) && (s.channel !== 'telegram' || validChat(s.chat)));

function buildRequest({ channel, secret, chat }, title, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (channel === 'discord') {
    return { url: secret, init: { method: 'POST', headers, body: JSON.stringify({ username: 'PokeIdle Multi', content: `**${title}**\n${body}`.slice(0, 1900), allowed_mentions: { parse: [] } }) } };
  }
  if (channel === 'telegram') {
    return { url: `https://api.telegram.org/bot${secret}/sendMessage`, init: { method: 'POST', headers, body: JSON.stringify({ chat_id: chat, text: `${title}\n${body}`.slice(0, 1900), disable_web_page_preview: true }) } };
  }
  const topic = new URL(secret);
  return { url: `${topic.origin}/`, init: { method: 'POST', headers, body: JSON.stringify({ topic: topic.pathname.slice(1), title: title.slice(0, 120), message: body.slice(0, 1900) }) } };
}

// settings(): { channel, secret, chat, types } com o segredo já aberto. changed(): atualiza a tela.
function createRemoteAlerts({ settings, fetch = globalThis.fetch, now = Date.now, wait = ms => new Promise(resolve => setTimeout(resolve, ms)), changed = () => {} }) {
  const queue = [];
  let sending = false;
  let status = { at: 0, ok: null, text: '' };

  async function deliver(title, body) {
    const s = settings();
    if (!ready(s)) return { ok: false, text: 'canal não configurado' };
    const { url, init } = buildRequest(s, title, body);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await fetch(url, { ...init, signal: controller.signal });
      return response.ok ? { ok: true, text: 'enviado' } : { ok: false, text: `o ${CHANNEL_NAMES[s.channel]} recusou (${response.status})` };
    } catch (error) {
      return { ok: false, text: error?.name === 'AbortError' ? 'sem resposta em 10 s' : 'sem conexão' };
    } finally { clearTimeout(timer); }
  }
  function record(result) { status = { at: now(), ok: result.ok, text: result.text }; changed(); }
  async function pump() {
    if (sending) return;
    sending = true;
    try {
      while (queue.length) {
        const item = queue.shift();
        record(await deliver(item.title, item.body));
        if (queue.length) await wait(GAP_MS);
      }
    } finally { sending = false; }
  }

  return {
    // Um aviso de "Últimos avisos". Devolve se entrou na fila.
    forward({ type, title, text }) {
      const s = settings();
      if (!ready(s) || s.types?.[type] !== true || typeof text !== 'string' || !text) return false;
      if (queue.length >= MAX_QUEUE) queue.shift();
      queue.push({ title: String(title || 'PokeIdle Multi'), body: text });
      void pump();
      return true;
    },
    async test() { const result = await deliver('PokeIdle Multi', '✅ Teste: os avisos do app vão chegar aqui.'); record(result); return result; },
    status: () => ({ ...status })
  };
}

module.exports = { createRemoteAlerts, validSecret, validChat, buildRequest, CHANNELS, CHANNEL_NAMES, REMOTE_TYPES, DEFAULT_TYPES };
