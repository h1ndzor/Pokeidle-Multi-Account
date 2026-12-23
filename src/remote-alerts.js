// Avisos no celular: manda para o Discord, Telegram ou ntfy os mesmos avisos que aparecem em "Últimos avisos",
// filtrados por tipo. Um envio de cada vez, com intervalo, para não estourar o limite dos serviços.

const CHANNELS = ['off', 'discord', 'telegram', 'ntfy'];
const CHANNEL_NAMES = { discord: 'Discord', telegram: 'Telegram', ntfy: 'ntfy' };
const REMOTE_TYPES = {
  quedas: 'Conta caída ou parada', lenta: 'Ritmo de abates caiu', shiny: 'Shiny e lendário', p5: 'P5', drop: 'Drops raros',
  reminders: 'Lembretes (voto, Passe, Torre)', 'torre-dia': 'Torre diária (entrou e terminou)', sniper: 'Compras do Rotom Sniper', lives: 'Live oficial começou', liveEnded: 'Live oficial terminou', estoque: 'Estoque de bolas, poções e revives',
  objetivos: 'Objetivos vencendo', kick: 'Vigia da Kick (live parada, pontos parados)',
  estoqueResumo: 'Resumo do estoque (a cada 6 h)'
};
const DEFAULT_TYPES = { quedas: true, lenta: true, shiny: true, p5: true, drop: true, reminders: true, 'torre-dia': true, sniper: false, lives: false, liveEnded: false, estoque: false, kick: true, objetivos: true, estoqueResumo: false };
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

// settings(): { channel, secret, chat, types, destination? } com o segredo já aberto. changed(): atualiza a tela.
// `destination` é um identificador SEM segredo do canal+destino atual (o main troca de valor quando muda canal,
// link/token ou chat); `permitido({ type, account })` confere de novo o consentimento da conta no despacho.
function createRemoteAlerts({ settings, fetch = globalThis.fetch, now = Date.now, wait = ms => new Promise(resolve => setTimeout(resolve, ms)), changed = () => {}, permitido = () => true }) {
  const queue = [];
  const pending = new Set();
  let sending = false;
  let status = { at: 0, ok: null, text: '' };
  const destinoDe = s => s.destination ?? ((s.channel ?? '') + '|' + (s.chat ?? ''));
  // Cada item confirma o seu resultado uma vez só, mesmo com pausa, fila cheia e entrega correndo juntas.
  const umaVez = confirmar => { let feito = false; return ok => { if (feito) return; feito = true; if (typeof confirmar === 'function') confirmar(ok === true); }; };
  // Revalida no despacho: canal pronto, tipo ainda ligado, mesmo destino de quando entrou e conta ainda permitida.
  function podeEnviar(item) {
    const s = settings();
    if (!ready(s)) return false;
    if (item.type !== undefined && s.types?.[item.type] !== true) return false;
    if (item.destino !== undefined && item.destino !== destinoDe(s)) return false;
    try { if (permitido({ type: item.type, account: item.account }) === false) return false; } catch { return false; }
    return true;
  }

  async function deliver(title, body) {
    const s = settings();
    if (!ready(s)) return { ok: false, text: 'canal não configurado' };
    const { url, init } = buildRequest(s, title, body);
    const controller = new AbortController(); pending.add(controller);
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await fetch(url, { ...init, signal: controller.signal });
      return response.ok ? { ok: true, text: 'enviado' } : { ok: false, text: `o ${CHANNEL_NAMES[s.channel]} recusou (${response.status})` };
    } catch (error) {
      return { ok: false, text: error?.name === 'AbortError' ? 'sem resposta em 10 s' : 'sem conexão' };
    } finally { clearTimeout(timer); pending.delete(controller); }
  }
  function record(result) { status = { at: now(), ok: result.ok, text: result.text }; changed(); }
  async function pump() {
    if (sending) return;
    sending = true;
    try {
      while (queue.length) {
        const item = queue.shift();
        if (!podeEnviar(item)) { if (item.confirmar) item.confirmar(false); continue; }
        const result = await deliver(item.title, item.body);
        record(result);
        if (typeof item.confirmar === 'function') item.confirmar(result.ok === true);
        if (queue.length) await wait(GAP_MS);
      }
    } finally { sending = false; }
  }

  return {
    configured: () => ready(settings()),
    async summary(body) { const result=await deliver('Resumo no celular',body);record(result);return result; },
    pause() {
      for (const item of queue) if (typeof item.confirmar === 'function') item.confirmar(false);
      queue.length = 0;
      for (const controller of pending) controller.abort();
    },
    // Um aviso de "Últimos avisos". Devolve se entrou na fila. Com `confirmar`, o destino
    // fica sabendo o resultado: false na recusa na hora, no descarte da fila cheia ou no
    // erro de envio; true quando o serviço confirma a entrega.
    forward({ type, title, text, confirmar, account }) {
      const avisa = umaVez(confirmar);
      const s = settings();
      let consentido = true;
      try { consentido = permitido({ type, account }) !== false; } catch { consentido = false; }
      if (!ready(s) || s.types?.[type] !== true || !consentido || typeof text !== 'string' || !text) { avisa(false); return false; }
      if (queue.length >= MAX_QUEUE) {
        const velho = queue.shift();
        if (typeof velho?.confirmar === 'function') velho.confirmar(false);
      }
      // A fila não guarda segredo: só tipo, conta, texto já filtrado e o identificador do destino.
      queue.push({ title: String(title || 'PokeIdle Multi'), body: text, type, account, destino: destinoDe(s),
        confirmar: typeof confirmar === 'function' ? avisa : null });
      void pump();
      return true;
    },
    async test() { const result = await deliver('PokeIdle Multi', '✅ Teste: os avisos do app vão chegar aqui.'); record(result); return result; },
    // Telegram: acha o Id do chat nas mensagens que o bot recebeu (a pessoa manda um "oi" para o bot antes).
    async discoverChat() {
      const s = settings();
      if (s.channel !== 'telegram' || !validSecret('telegram', s.secret)) throw new Error('Cole o token do bot e clique em Salvar primeiro.');
      const controller = new AbortController(); pending.add(controller);
      const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
      let data;
      try {
        const response = await fetch(`https://api.telegram.org/bot${s.secret}/getUpdates?limit=100&timeout=0`, { method: 'GET', signal: controller.signal });
        if (!response.ok) throw new Error(response.status === 401 || response.status === 404 ? 'O Telegram recusou o token: confira e salve de novo.' : `O Telegram recusou (${response.status}).`);
        data = await response.json();
      } catch (error) {
        if (error?.name === 'AbortError') throw new Error('O Telegram não respondeu em 10 s.');
        throw error instanceof TypeError ? new Error('Sem conexão com o Telegram.') : error;
      } finally { clearTimeout(timer); pending.delete(controller); }
      const chats = (Array.isArray(data?.result) ? data.result : [])
        .map(u => (u?.message ?? u?.edited_message ?? u?.channel_post ?? u?.my_chat_member)?.chat)
        .filter(c => c && (typeof c.id === 'number' || typeof c.id === 'string'));
      if (!chats.length) throw new Error('Nenhuma mensagem nova para o bot: mande um "oi" para ele no Telegram e clique de novo.');
      const chat = chats.at(-1);
      return { id: String(chat.id), name: String(chat.title || [chat.first_name, chat.last_name].filter(Boolean).join(' ') || chat.username || '').slice(0, 40) };
    },
    status: () => ({ ...status })
  };
}

module.exports = { createRemoteAlerts, validSecret, validChat, buildRequest, CHANNELS, CHANNEL_NAMES, REMOTE_TYPES, DEFAULT_TYPES };
