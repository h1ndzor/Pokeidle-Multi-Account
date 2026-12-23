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
  if (channel === 'ntfy') {
    if (!/^https:\/\/[a-z0-9.-]+(?::\d+)?\/[\w-]{1,64}$/i.test(secret)) return false;
    // O padrão aceita qualquer número de porta; parsing confirma host e porta antes de montar o pedido.
    try {
      const url = new URL(secret);
      return url.protocol === 'https:' && Boolean(url.hostname) && (!url.port || (Number(url.port) >= 1 && Number(url.port) <= 65535));
    } catch { return false; }
  }
  return false;
}
const validChat = chat => typeof chat === 'string' && /^(?:-?\d{3,}|@\w{4,})$/.test(chat);
const ready = s => { try { return Boolean(s && s.channel !== 'off' && validSecret(s.channel, s.secret) && (s.channel !== 'telegram' || validChat(s.chat))); } catch { return false; } };
// Quem recebe o resultado não pode travar a fila.
const confirmarSeguro = (confirmar, ok) => { try { if (typeof confirmar === 'function') confirmar(ok === true); } catch { /* segue a fila */ } };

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
    let s = null, request = null;
    try { s = settings(); } catch { return { ok: false, text: 'canal não configurado' }; }
    if (!ready(s)) return { ok: false, text: 'canal não configurado' };
    try { request = buildRequest(s, title, body); } catch { return { ok: false, text: 'endereço dos avisos inválido' }; }
    const { url, init } = request;
    const controller = new AbortController(); pending.add(controller);
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await fetch(url, { ...init, signal: controller.signal });
      return response.ok ? { ok: true, text: 'enviado' } : { ok: false, text: `o ${CHANNEL_NAMES[s.channel]} recusou (${response.status})` };
    } catch (error) {
      return { ok: false, text: error?.name === 'AbortError' ? 'sem resposta em 10 s' : 'sem conexão' };
    } finally { clearTimeout(timer); pending.delete(controller); }
  }
  function record(result) {
    let at = 0;
    try { at = now(); } catch { at = 0; }
    status = { at, ok: result.ok, text: result.text };
    // Falha ao atualizar a tela não vira falha de envio nem interrompe a fila.
    try { changed(); } catch { /* o resultado do envio já está guardado */ }
  }
  async function pump() {
    if (sending) return;
    sending = true;
    try {
      while (queue.length) {
        const item = queue.shift();
        const confirmar = typeof item.confirmar === 'function' ? item.confirmar : null;
        let pode = false;
        try { pode = podeEnviar(item); } catch { pode = false; }
        if (!pode) { if (confirmar) confirmarSeguro(confirmar, false); continue; }
        let result;
        try { result = await deliver(item.title, item.body); }
        catch { result = { ok: false, text: 'falha ao preparar o aviso' }; }
        record(result);
        if (confirmar) confirmarSeguro(confirmar, result.ok === true);
        if (queue.length) { try { await wait(GAP_MS); } catch { /* sem espera, segue a fila */ } }
      }
    } finally { sending = false; }
  }

  return {
    configured: () => ready(settings()),
    async summary(body) { const result=await deliver('Resumo no celular',body);record(result);return result; },
    pause() {
      const items = queue.splice(0, queue.length);
      for (const controller of pending) { try { controller.abort(); } catch { /* segue */ } }
      for (const item of items) if (typeof item.confirmar === 'function') confirmarSeguro(item.confirmar, false);
    },
    // Depois de salvar uma preferência: tira da fila os itens revogados (tipo desligado ou conta
    // sem permissão), confirmando false uma vez, e preserva os outros. Item já despachado não
    // volta atrás: o resultado dele chega pelo envio em andamento. Religar antes de drenar não
    // ressuscita o item que já saiu da fila.
    discardRevoked() {
      let s = null;
      try { s = settings(); } catch { s = null; }
      const ficam = [], saem = [];
      for (const item of queue) {
        let revogado = !s;
        if (s) {
          if (item.type !== undefined && s.types?.[item.type] !== true) revogado = true;
          else { try { revogado = permitido({ type: item.type, account: item.account }) === false; } catch { revogado = true; } }
        }
        (revogado ? saem : ficam).push(item);
      }
      queue.splice(0, queue.length, ...ficam);
      for (const item of saem) if (typeof item.confirmar === 'function') confirmarSeguro(item.confirmar, false);
    },
    // Um aviso de "Últimos avisos". Devolve se entrou na fila. Com `confirmar`, o destino
    // fica sabendo o resultado: false na recusa na hora, no descarte da fila cheia ou no
    // erro de envio; true quando o serviço confirma a entrega.
    forward({ type, title, text, confirmar, account }) {
      const avisa = umaVez(confirmar);
      let s = null, destino = '';
      try { s = settings(); destino = destinoDe(s); } catch { s = null; }
      let consentido = true;
      try { consentido = permitido({ type, account }) !== false; } catch { consentido = false; }
      if (!ready(s) || s.types?.[type] !== true || !consentido || typeof text !== 'string' || !text) { confirmarSeguro(avisa, false); return false; }
      if (queue.length >= MAX_QUEUE) {
        const velho = queue.shift();
        if (typeof velho?.confirmar === 'function') confirmarSeguro(velho.confirmar, false);
      }
      // A fila não guarda segredo: só tipo, conta, texto já filtrado e o identificador do destino.
      queue.push({ title: String(title || 'PokeIdle Multi'), body: text, type, account, destino,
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
