// Processo de interface: desenha os botões e envia comandos ao main.js.
window.PokeIcons.fillIcons({ document, root: document });
const reportToggle = document.querySelector('#report-toggle');
reportToggle.onclick = () => command('report-toggle');
const container = document.querySelector('#accounts');
const message = document.querySelector('#message');
const toolRows = [];
const browserOptions = document.querySelector('#browser-options');
let browserChoices = ['default', 'default', 'default', 'default'];
let savingBrowsers = false;
let sniperError = null; // { text, until }: erro do Rotom Sniper mostrado no próprio painel
// O Electron prefixa erros do processo principal com "Error invoking remote method…"; o usuário só precisa do motivo.
const errorText = error => String(error?.message ?? error).replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, '');
async function command(name, value) {
  try { message.textContent = ''; render(await window.poke.command(name, value)); return true; }
  catch (error) { message.textContent = errorText(error); try { render(await window.poke.command('state')); } catch {} return false; }
}
async function sniperCommand(name, value) {
  const ok = await command(name, value);
  sniperError = ok ? null : { text: message.textContent, until: Date.now() + 20000 };
  if (!ok) document.querySelector('#sniper-status').textContent = sniperError.text;
  return ok;
}
async function saveBrowsers(choices) {
  if (savingBrowsers) return;
  savingBrowsers = true;
  document.querySelectorAll('#browser-options select, #apply-all').forEach(el => { el.disabled = true; });
  const saved = await command('browsers', choices);
  document.querySelector('#save-status').textContent = saved ? 'Preferências salvas' : 'Não foi possível salvar';
  if (!saved) {
    try { render(await window.poke.command('state')); } catch { /* Mantém a mensagem original. */ }
  }
  savingBrowsers = false;
  document.querySelectorAll('#browser-options select, #apply-all').forEach(el => { el.disabled = false; });
}
for (let id = 0; id < 4; id++) {
  const card = document.createElement('section');
  card.className = 'account';
  card.innerHTML = `<div class="controls"><button class="select">Conta ${id + 1}</button><button class="minus" aria-label="Diminuir zoom da conta ${id + 1}"><span class="icon-slot" data-icon="menos"></span></button><button class="zoom" title="Restaurar zoom para 100%">100%</button><button class="plus" aria-label="Aumentar zoom da conta ${id + 1}"><span class="icon-slot" data-icon="mais"></span></button><button class="refresh" aria-label="Recarregar conta ${id + 1}"><span class="icon-slot" data-icon="recarregar"></span></button></div><small class="status">Carregando…</small>`;
  window.PokeIcons.fillIcons({ document, root: card });
  const ring = document.createElement('span');
  ring.className = 'pulse-ring';
  ring.setAttribute('aria-hidden', 'true');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 14 14');
  const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  for (const [key, value] of Object.entries({ cx: '7', cy: '7', r: '5', fill: 'none', stroke: 'currentColor', 'stroke-width': '2' })) circle.setAttribute(key, value);
  svg.appendChild(circle); ring.appendChild(svg);
  const nameButton = card.querySelector('.select');
  const caption = document.createElement('span'); caption.className = 'capsule-name';
  const xph = document.createElement('span'); xph.className = 'xph';
  const gold = document.createElement('span'); gold.className = 'goldh';
  nameButton.replaceChildren(ring, caption, xph, gold);
  card.querySelector('.select').onclick = () => command('focus', { id });
  const sniperButton = document.createElement('button');
  sniperButton.className = 'sniper';
  sniperButton.appendChild(window.PokeIcons.createIcon({ document, name: 'mira', size: 14 }));
  sniperButton.onclick = () => command('sniper-cockpit', { id });
  card.querySelector('.controls').append(sniperButton);
  const mute = document.createElement('button');
  mute.className = 'mute';
  mute.onclick = () => command('mute', { id });
  card.querySelector('.controls').append(mute);
  card.querySelector('.refresh').title = 'Recarregar (F5). Shift+clique: buscar versão nova sem cache (Ctrl+F5).';
  card.querySelector('.refresh').onclick = event => command('refresh', { id, ignoreCache: event.shiftKey });
  for (const [selector, step] of [['.minus', -1], ['.plus', 1], ['.zoom', 0]]) {
    card.querySelector(selector).onclick = () => command('zoom', { id, step });
  }
  const tools = document.createElement('div'); tools.hidden = true; tools.className = 'menu-tools';
  tools.append(...card.querySelectorAll('.minus,.zoom,.plus,.refresh,.sniper,.mute'));
  toolRows.push(tools); card.append(tools);
  const more = document.createElement('button'); more.className = 'more';
  more.append(window.PokeIcons.createIcon({ document, name: 'engrenagem', size: 14 }));
  more.onclick = () => command('account-menu', id);
  card.querySelector('.controls').append(more);
  container.append(card);
  const label = document.createElement('label');
  label.textContent = `Conta ${id + 1}`;
  const select = document.createElement('select');
  select.setAttribute('aria-label', `Navegador da Conta ${id + 1}`);
  select.onchange = () => {
    const choices = [...browserChoices]; choices[id] = select.value; void saveBrowsers(choices);
  };
  label.append(select); browserOptions.append(label);
}
for (let id = 0; id < 4; id++) {
  const label = document.createElement('label');
  const input = document.createElement('input'); input.type = 'checkbox';
  input.onchange = async () => { input.disabled = true; await command('enabled', { id, enabled: input.checked }); input.disabled = false; };
  label.append(input, document.createTextNode('Conta ' + (id + 1)));
  document.querySelector('#account-power').append(label);
}
document.querySelector('#profile-undo').onclick = () => command('profile-undo');
function renderProfiles(state) {
  const list = document.querySelector('#profile-list');
  document.querySelector('#profile-current').textContent = 'Perfil ativo: ' + (state.profile || 'Personalizado');
  document.querySelector('#profile-undo').disabled = !state.canUndoProfile;
  for (const {id, changes} of state.performanceProfiles || []) {
    let row = [...list.children].find(el => el.dataset.profile === id);
    if (!row) {
      row = document.createElement('div'); row.dataset.profile = id;
      const button = document.createElement('button'), detail = document.createElement('span');
      detail.id = 'preview-' + id; button.setAttribute('aria-describedby', detail.id);
      button.textContent = id; button.onclick = () => command('profile-apply', id);
      row.append(button, detail); list.append(row);
    }
    row.firstChild.disabled = state.profile === id;
    row.lastChild.textContent = changes.join(' · ') || 'Nenhuma opção muda.';
  }
}
document.querySelector('#light-mode').onchange = event => command('light-mode', event.target.checked);
document.querySelector('#start-with-windows').onchange = event => command('start-with-windows', event.target.checked);
document.querySelector('#tray-mode').onchange = event => command('tray-mode', event.target.checked);
document.querySelector('#economy').onchange = event => command('economy', event.target.checked);
const hiddenEconomy = document.querySelector('#hidden-economy');
bind(hiddenEconomy, () => command('hidden-economy', hiddenEconomy.checked));
const estritoSites = document.querySelector('#estrito-sites');
bind(estritoSites, () => command('estrito-sites', estritoSites.checked));
document.querySelector('#keep-awake').onchange = event => command('keep-awake', event.target.checked);
for (let id = 0; id < 4; id++) {
  const row = document.createElement('div'); row.className = 'sniper-account';
  const label = document.createElement('label');
  const input = document.createElement('input'); input.type = 'checkbox';
  input.onchange = async () => { input.disabled = true; await sniperCommand('sniper-enabled', { id, enabled: input.checked }); input.disabled = false; };
  label.append(input, document.createElement('span'));
  const open = document.createElement('button'); open.textContent = 'Cockpit';
  open.onclick = () => sniperCommand('sniper-cockpit', { id });
  const status = document.createElement('small');
  row.append(label, open, status);
  document.querySelector('#sniper-accounts').append(row);
  const option = document.createElement('option'); option.value = String(id);
  document.querySelector('#sniper-copy-from').append(option);
}
async function sniperAction(button, name, value) {
  button.disabled = true;
  try { await sniperCommand(name, value); } finally { button.disabled = false; }
}
document.querySelector('#sniper-import').onclick = event => sniperAction(event.currentTarget, 'sniper-import');
document.querySelector('#sniper-folder').onclick = event => sniperAction(event.currentTarget, 'sniper-folder');
document.querySelector('#sniper-remove').onclick = event => sniperAction(event.currentTarget, 'sniper-remove');
document.querySelector('#sniper-copy').onclick = event => sniperAction(event.currentTarget, 'sniper-copy', { from: Number(document.querySelector('#sniper-copy-from').value) });
document.querySelector('#sniper-auto').onchange = event => sniperCommand('sniper-auto-update', event.target.checked);
document.querySelector('#close-popups').onclick = () => command('close-popups');
// /hunt for PokeIdle: mesmos controles do Rotom Sniper, sem cockpit.
let huntError = null;
async function huntCommand(name, value) {
  const ok = await command(name, value);
  huntError = ok ? null : { text: message.textContent, until: Date.now() + 20000 };
  if (!ok) document.querySelector('#hunt-status').textContent = huntError.text;
  return ok;
}
for (let id = 0; id < 4; id++) {
  const row = document.createElement('div'); row.className = 'sniper-account';
  const label = document.createElement('label');
  const input = document.createElement('input'); input.type = 'checkbox';
  input.onchange = async () => { input.disabled = true; await huntCommand('hunt-enabled', { id, enabled: input.checked }); input.disabled = false; };
  label.append(input, document.createElement('span'));
  row.append(label, document.createElement('small'));
  document.querySelector('#hunt-accounts').append(row);
}
const autoHuntRows = Array.from({ length: 4 }, (_, id) => {
  const row = document.createElement('div'); row.className = 'sniper-account';
  const label = document.createElement('label'), name = document.createElement('span');
  const input = document.createElement('input'), reason = document.createElement('small');
  input.type = 'checkbox';
  reason.id = 'auto-hunt-reason-' + id;
  input.setAttribute('aria-describedby', reason.id);
  bind(input, async () => {
    const enabled = input.checked;
    if (!await command('auto-hunt', { id, enabled })) input.checked = !enabled;
  });
  label.append(input, name);
  row.append(label, reason);
  document.querySelector('#auto-hunt-accounts').append(row);
  return { row, input, name, reason };
});
for (const action of ['import', 'folder', 'remove']) {
  document.querySelector(`#hunt-${action}`).onclick = async event => {
    const button = event.currentTarget; button.disabled = true;
    try { await huntCommand(`hunt-${action}`); } finally { button.disabled = false; }
  };
}
document.querySelector('#hunt-auto').onchange = event => huntCommand('hunt-auto-update', event.target.checked);
for (let id = 0; id < 4; id++) {
  const row = document.createElement('div'); row.className = 'torre-account';
  const label = document.createElement('label');
  const input = document.createElement('input'); input.type = 'checkbox';
  input.onchange = async () => { input.disabled = true; await command('torre-swap', { id, enabled: input.checked }); input.disabled = false; };
  label.append(input, document.createElement('span'));
  row.append(label, document.createElement('small'));
  document.querySelector('#torre-accounts').append(row);
}
for (let id = 0; id < 4; id++) {
  const row = document.createElement('div'); row.className = 'torre-account torre-escolha-account';
  const label = document.createElement('label');
  const input = document.createElement('input'); input.type = 'checkbox';
  bind(input, () => toggleChoice(id, input));
  label.append(input, document.createElement('span'));
  row.append(label, document.createElement('small'));
  document.querySelector('#torre-escolha-accounts').append(row);
}
const TORRE_TARGETS = [10, 20, 30, 40, 50, 60, 100];
// Horários da Torre na ordem do dia dela (renova às 18h): a entrada pode começar logo depois; o lembrete, a partir das 19h.
const ENTRY_HOURS = [18, 19, 20, 21, 22, 23, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
const REMIND_HOURS = ENTRY_HOURS.slice(1);
const hourText = (hour, entry = false, short = false) => (entry && hour === 18 ? (short ? '18h05' : '18h05 (logo que renova)') : `${hour}h`);
function fillTargets(select) {
  for (const alvo of TORRE_TARGETS) { const option = document.createElement('option'); option.value = String(alvo); option.textContent = alvo === 100 ? 'Torre inteira' : `Andar ${alvo}`; select.append(option); }
}
function fillHours(select, hours, entry, short = false) {
  for (const hour of hours) { const option = document.createElement('option'); option.value = String(hour); option.textContent = hourText(hour, entry, short); select.append(option); }
}
async function toggleChoice(id, input) {
  const wanted = input.checked;
  if (!await command('torre-escolha', { id, enabled: wanted })) input.checked = !wanted;
}
// Liga um controle a um comando: desativa enquanto salva.
function bind(element, send) {
  element.onchange = async () => { element.disabled = true; try { await send(); } finally { element.disabled = false; } };
}
for (let id = 0; id < 4; id++) {
  const row = document.createElement('div'); row.className = 'torre-account torre-auto-account';
  const label = document.createElement('label');
  const input = document.createElement('input'); input.type = 'checkbox';
  bind(input, () => command('torre-auto', { id, enabled: input.checked }));
  label.append(input, document.createElement('span'));
  const select = document.createElement('select'); select.title = 'Até qual andar subir';
  fillTargets(select);
  bind(select, () => command('torre-auto', { id, alvo: Number(select.value) }));
  const hour = document.createElement('select'); hour.className = 'torre-hour'; hour.title = 'Entrar a partir de que horas (a Torre renova às 18h)';
  fillHours(hour, ENTRY_HOURS, true, true);
  bind(hour, () => command('torre-auto', { id, hour: Number(hour.value) }));
  const selects = document.createElement('div'); selects.className = 'torre-selects'; selects.append(select, hour);
  row.append(label, selects, document.createElement('small'));
  document.querySelector('#torre-auto-accounts').append(row);
}
for (let id = 0; id < 4; id++) {
  const row = document.createElement('div'); row.className = 'torre-account torre-remind-account';
  const label = document.createElement('label');
  const input = document.createElement('input'); input.type = 'checkbox';
  bind(input, () => command('torre-auto', { id, remind: input.checked }));
  label.append(input, document.createElement('span'));
  const hour = document.createElement('select'); hour.title = 'Horário do lembrete';
  fillHours(hour, REMIND_HOURS, false);
  bind(hour, () => command('torre-auto', { id, remindHour: Number(hour.value) }));
  row.append(label, hour, document.createElement('small'));
  document.querySelector('#torre-remind-accounts').append(row);
}
for (let id = 0; id < 4; id++) {
  const row = document.createElement('div'); row.className = 'torre-account passe-account';
  const label = document.createElement('label');
  const input = document.createElement('input'); input.type = 'checkbox';
  input.onchange = async () => { input.disabled = true; await command('passe-auto', { id, enabled: input.checked }); input.disabled = false; };
  label.append(input, document.createElement('span'));
  row.append(label, document.createElement('small'));
  document.querySelector('#passe-accounts').append(row);
}
const NOTIFY_LABELS = { quedas: 'Conta caída ou parada', lenta: 'Ritmo de abates caiu', shiny: 'Shiny e lendário', p5: 'P5', drop: 'Drops raros', sniper: 'Compras do Rotom Sniper', reminders: 'Lembretes (18h, voto, Passe e Torre)', lives: 'Live oficial começou', liveEnded: 'Live oficial terminou', estoque: 'Estoque de bolas, poções e revives', kick: 'Vigia da Kick', objetivos: 'Objetivos vencendo' };
for (const [key, text] of Object.entries(NOTIFY_LABELS)) {
  const label = document.createElement('label');
  const input = document.createElement('input'); input.type = 'checkbox'; input.dataset.key = key;
  input.onchange = () => command('notify-options', { [key]: input.checked });
  label.append(input, document.createTextNode(' ' + text));
  document.querySelector('#notify-options').append(label);
}
// Avisos no celular.
const REMOTE_LABELS = { quedas: 'Conta caída ou parada', lenta: 'Ritmo caiu', shiny: 'Shiny e lendário', p5: 'P5', drop: 'Drops raros', reminders: 'Lembretes', 'torre-dia': 'Torre diária', sniper: 'Rotom Sniper', lives: 'Live oficial', liveEnded: 'Live oficial terminou', estoque: 'Estoque de bolas, poções e revives', kick: 'Vigia da Kick', objetivos: 'Objetivos vencendo' };
const REMOTE_HELP = {
  off: '',
  discord: 'No Discord: Editar canal → Integrações → Webhooks → Novo webhook → Copiar URL do webhook. Cole aqui e clique em Salvar.',
  telegram: 'No Telegram: fale com @BotFather, mande /newbot e copie o token. Cole aqui, mande um "oi" para o seu bot e clique em "Descobrir meu chat".',
  ntfy: 'Instale o app ntfy no celular e assine um tópico com nome difícil de adivinhar (ex.: pokeidle-seunome-4821). Cole aqui o link: https://ntfy.sh/seu-topico.'
};
const REMOTE_PLACEHOLDER = { discord: 'https://discord.com/api/webhooks/…', telegram: 'Token do bot (123456:ABC…)', ntfy: 'https://ntfy.sh/seu-topico' };
for (const [key, text] of Object.entries(REMOTE_LABELS)) {
  const label = document.createElement('label');
  const input = document.createElement('input'); input.type = 'checkbox'; input.dataset.key = key;
  input.onchange = () => command('remote-options', { types: { [key]: input.checked } });
  label.append(input, document.createTextNode(' ' + text));
  document.querySelector('#remote-types').append(label);
}
document.querySelector('#remote-channel').onchange = event => command('remote-options', { channel: event.target.value });
document.querySelector('#remote-form').onsubmit = async event => {
  event.preventDefault();
  const secret = document.querySelector('#remote-secret'), chat = document.querySelector('#remote-chat');
  const value = {};
  if (secret.value.trim()) value.secret = secret.value.trim();
  if (!chat.hidden) value.chat = chat.value.trim();
  if (await command('remote-options', value)) secret.value = '';
};
document.querySelector('#notify-test').onclick = () => command('notify-test');
document.querySelector('#remote-test').onclick = async event => { const button = event.currentTarget; button.disabled = true; await command('remote-test'); button.disabled = false; };
// Telegram: salva o token colado (se tiver) e acha o Id do chat nas mensagens que o bot recebeu.
document.querySelector('#remote-discover').onclick = async event => {
  const button = event.currentTarget, secret = document.querySelector('#remote-secret');
  button.disabled = true;
  try {
    if (secret.value.trim()) { if (!await command('remote-options', { secret: secret.value.trim() })) return; secret.value = ''; }
    if (await command('remote-discover')) message.textContent = '✅ Chat encontrado e salvo. Mandei um teste para o Telegram.';
  } finally { button.disabled = false; }
};
const periodField=k=>document.querySelector('#period-'+k);
for(let h=0;h<24;h++)periodField('hour').add(new Option(String(h).padStart(2,'0')+':00',h));
for(const k of ['daily','weekly','hour'])periodField(k).onchange=()=>command('period-options',{
  daily:periodField('daily').checked,weekly:periodField('weekly').checked,hour:Number(periodField('hour').value)});
periodField('test').onclick=()=>command('period-test');
const ruleInput = key => document.querySelector('#rule-'+key);
const blankRule = () => ({enabled:false,type:'xpH',limit:1000,minutes:5,account:-1});
let savedRules = null;
for(let i=0;i<5;i++) ruleInput('slot').add(new Option('Regra '+(i+1),i));
for(let i=-1;i<4;i++) ruleInput('account').add(new Option(i<0?'Todas':'Conta '+(i+1),i));
for(const n of [5,10,15,30,60]) ruleInput('minutes').add(new Option(n+' min',n));
function ruleFields() {
  const type = ruleInput('type').value;
  ruleInput('limit').parentElement.hidden = ruleInput('limit').disabled = !['xpH','goldH'].includes(type);
  ruleInput('minutes').parentElement.hidden = type === 'drop';
}
function showRule() {
  const r = savedRules?.[Number(ruleInput('slot').value)] ?? blankRule();
  for(const key of ['type','limit','minutes','account']) ruleInput(key).value=r[key];
  ruleInput('enabled').checked=r.enabled; ruleInput('status').textContent=''; ruleFields();
}
ruleInput('slot').onchange=showRule;
ruleInput('type').onchange=ruleFields;
document.querySelector('#rules-form').onsubmit=async event=>{
  event.preventDefault();
  const rows=[...(savedRules ?? [])], i=Number(ruleInput('slot').value);
  while(rows.length<=i) rows.push(blankRule());
  rows[i]={type:ruleInput('type').value,enabled:ruleInput('enabled').checked,
    account:Number(ruleInput('account').value),limit:ruleInput('limit').disabled?1:ruleInput('limit').valueAsNumber,
    minutes:Number(ruleInput('minutes').value)};
  if(await command('alert-rules',rows)) ruleInput('status').textContent='Regra salva.';
};
function renderRemote(state) {
  const next=state.alertRules ?? [];
  if(JSON.stringify(next)!==JSON.stringify(savedRules)) { savedRules=next; showRule(); }
  const pref=state.periodSummary??{daily:false,weekly:false,hour:22};
  for(const k of ['daily','weekly'])periodField(k).checked=pref[k];
  periodField('hour').value=pref.hour;
  periodField('test').disabled=!state.remote.hasSecret||state.remote.channel==='off';
  const r = state.remote;
  const select = document.querySelector('#remote-channel');
  if (document.activeElement !== select) select.value = r.channel;
  const off = r.channel === 'off';
  document.querySelector('#remote-form').hidden = off;
  const secret = document.querySelector('#remote-secret'), chat = document.querySelector('#remote-chat');
  secret.placeholder = r.hasSecret ? '🔒 Salvo. Cole outro para trocar.' : (REMOTE_PLACEHOLDER[r.channel] ?? '');
  secret.setAttribute('aria-label', REMOTE_PLACEHOLDER[r.channel] ?? 'Link ou token');
  chat.hidden = r.channel !== 'telegram';
  if (document.activeElement !== chat) chat.value = r.chat;
  document.querySelector('#remote-test').disabled = off || !r.hasSecret;
  document.querySelector('#remote-discover').hidden = r.channel !== 'telegram';
  document.querySelector('#remote-help').textContent = REMOTE_HELP[r.channel] ?? '';
  const status = document.querySelector('#remote-status');
  const when = r.status.at ? new Date(r.status.at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
  status.textContent = off ? '' : !r.hasSecret ? 'Falta colar o link ou o token.' : r.status.ok === null ? '🔒 Salvo. Clique em Testar para conferir.' : `Último envio (${when}): ${r.status.ok ? '✅ chegou' : '❌ ' + r.status.text}`;
  status.classList.toggle('ok', r.status.ok === true && !off);
  status.classList.toggle('bad', r.status.ok === false && !off);
  document.querySelectorAll('#remote-types input').forEach(input => { input.checked = r.types[input.dataset.key] === true; input.disabled = off; });
}
// "Não incomodar" e modo privacidade. Cada controle manda só o que mudou; o processo principal valida e grava. O campo de horário em
// que a pessoa está digitando não é sobrescrito enquanto o app responde (como o chat do Telegram acima).
const quiet = { enabled: document.querySelector('#quiet-enabled'), start: document.querySelector('#quiet-start'), end: document.querySelector('#quiet-end'),
  privacy: document.querySelector('#private-alerts'), status: document.querySelector('#quiet-status') };
quiet.enabled.onchange = () => command('quiet-options', { enabled: quiet.enabled.checked });
quiet.privacy.onchange = () => command('quiet-options', { privacy: quiet.privacy.checked });
quiet.start.onchange = () => command('quiet-options', { start: quiet.start.value });
quiet.end.onchange = () => command('quiet-options', { end: quiet.end.value });
function renderQuiet(state) {
  const q = state.quietHours;
  quiet.enabled.checked = q.enabled === true;
  quiet.privacy.checked = state.privateAlerts === true;
  if (document.activeElement !== quiet.start) quiet.start.value = q.start;
  if (document.activeElement !== quiet.end) quiet.end.value = q.end;
  // O estado chega a cada poucos segundos: a linha diz se a janela está valendo agora, sem precisar esperar um aviso.
  quiet.status.textContent = !q.enabled ? '' : q.active ? `Silenciando agora, até ${q.end}. Só shiny e lendário avisam.` : `Fora da janela: silencia das ${q.start} às ${q.end} (horário deste computador).`;
}
// Diárias.
const DAILY = {
  vote: { pendente: ['⬜', 'disponível', 'Abrir'], feito: ['✅', 'votado'], desconhecido: ['·', '—'] },
  passe: { pendente: ['⬜', 'prêmio para pegar', 'Pegar'], feito: ['✅', 'pego'], fora: ['·', 'fora do jogo'], desconhecido: ['·', 'conferindo…'] },
  torre: { feita: ['✅', 'feita'], andamento: ['⏳', 'em andamento'], livre: ['⬜', 'entrada livre', 'Entrar'], 'sem-tokens': ['·', 'sem Boss Tokens'], fechada: ['·', 'fechada'], desconhecida: ['?', 'não conferida', 'Conferir'] }
};
const pendingDaily = daily => (daily.vote === 'pendente') + (daily.passe === 'pendente') + (daily.torre === 'livre');
const dailyRows = [];
for (let id = 0; id < 4; id++) {
  const row = document.createElement('tr'); row.className = 'daily-row'; dailyRows.push(row);
  const name = document.createElement('th'); name.scope = 'row'; row.append(name);
  for (const item of ['vote', 'passe', 'torre']) {
    const cell = document.createElement('td'); cell.dataset.item = item;
    const box = document.createElement('span'); box.className = 'daily';
    const icon = document.createElement('span'), text = document.createElement('span');
    const button = document.createElement('button'); button.type = 'button'; button.hidden = true;
    button.onclick = async () => { button.disabled = true; await command('daily', { id, item }); button.disabled = false; };
    box.append(icon, text, button); cell.append(box); row.append(cell);
  }
  document.querySelector('#dailies-table tbody').append(row);
}
function renderDailies(state) {
  let pending = 0;
  const body = document.querySelector('#dailies-table tbody');
  const ordered = [...state.order, ...[0, 1, 2, 3].filter(id => !state.order.includes(id))].map(id => dailyRows[id]);
  if (ordered.some((row, i) => body.children[i] !== row)) body.append(...ordered);
  state.accounts.forEach(account => {
    const row = dailyRows[account.id];
    row.hidden = account.id >= state.accountCount || !account.enabled;
    if (row.hidden) return;
    row.querySelector('th').textContent = account.name;
    pending += pendingDaily(account.daily);
    for (const cell of row.querySelectorAll('td')) {
      const item = cell.dataset.item, value = account.daily[item];
      const [icon, text, action] = DAILY[item][value] ?? ['·', '—'];
      const [iconEl, textEl, button] = cell.querySelector('.daily').children;
      iconEl.textContent = icon; textEl.textContent = text;
      button.hidden = !action;
      if (action) button.textContent = item === 'torre' && value === 'livre' ? `Entrar (andar ${account.torreAuto.alvo})` : action;
      cell.classList.toggle('pending', icon === '⬜');
    }
  });
  const header = document.querySelector('#dailies');
  const label = document.createElement('span'); label.className = 'dailies-label'; label.textContent = ' Diárias';
  header.querySelector('.label').replaceChildren(label, pending ? ` ${pending}` : '');
  header.classList.toggle('on', pending > 0);
  header.title = pending ? `${pending} diária${pending === 1 ? '' : 's'} para fazer (voto, Passe ou Torre). Clique para ver.` : 'Diárias de cada conta: voto, Passe e Torre.';
  return pending;
}
document.querySelector('#dailies').onclick = () => command('open-section', 'dailies');
const memoryOptions = () => command('memory-options', { enabled: document.querySelector('#memory-enabled').checked,
  limitMb: Number(document.querySelector('#memory-limit').value), hours: Number(document.querySelector('#memory-hours').value) });
for (const id of ['memory-enabled', 'memory-limit', 'memory-hours']) document.getElementById(id).onchange = memoryOptions;
// Configurações: menu à esquerda e uma seção por vez, num painel que desce por cima das telas.
const settingsPanel = document.querySelector('#settings-panel');
// Intercepta só o primeiro clique; o segundo chega ao manipulador original.
const confirmAction = window.PokeSettings.confirmation();
settingsPanel.addEventListener('focusout', () => confirmAction.reset());
settingsPanel.addEventListener('click', event => {
  const button = event.target.closest('.action-danger, .objectives-remove');
  if (!button) return;
  if (!confirmAction.press(button, () => {
    const children = [...button.childNodes];
    const label = button.getAttribute('aria-label');
    const action = label || button.textContent;
    const notice = document.getElementById('confirmation-status');
    notice.textContent = action + ': pressione Confirmar em até cinco segundos.';
    button.textContent = 'Confirmar';
    button.setAttribute('aria-label', 'Confirmar: ' + action);
    return () => {
      notice.textContent = '';
      button.replaceChildren(...children);
      if (label) button.setAttribute('aria-label', label);
      else button.removeAttribute('aria-label');
    };
  })) event.stopImmediatePropagation();
}, true);
const settingsTabs = [...document.querySelectorAll('#settings-tabs [role=tab]')];
const hasSection = id => settingsTabs.some(tab => tab.dataset.panel === id);
const storedSection = () => { try { return localStorage.getItem('settings-section'); } catch { return null; } };
let settingsOpen = false;
let handledSection = 0, lastIndicators = '';
function publishIndicators(unseen) {
  const signature = String(unseen);
  if (lastIndicators === signature) return;
  lastIndicators = signature;
  void window.poke.command('rail-indicators', { activity: unseen }).catch(() => { lastIndicators = ''; });
}
const pages = window.PokePages;
let currentSection = hasSection(storedSection()) ? storedSection() : 'summary-panel';
// O histórico usa os avisos existentes, sem comandos ou persistência dos textos.
const rareButton = document.querySelector('#rare-reset');
let rareTimer;
function cancelRare() { clearTimeout(rareTimer); rareTimer = null; rareButton.textContent = 'Zerar contadores'; }
rareButton.onclick = () => {
  if (rareTimer) { cancelRare(); void command('rare-reset'); }
  else { rareButton.textContent = 'Confirmar zeragem de todas as contas?'; rareTimer = setTimeout(cancelRare, 5000); }
};
rareButton.onblur = cancelRare;
// Histórico sob demanda: descarta respostas atrasadas ao fechar, bloquear ou trocar privacidade.
const historySection = document.querySelector('#history-section');
const historyPeriod = document.querySelector('#history-period');
const historyAccount = document.querySelector('#history-account');
const historyChart = document.querySelector('#history-chart');
const historyExport = document.querySelector('#history-export');
const historyStatus = document.querySelector('#history-status');
let historyData, historyContext, historyRequest = 0;
function clearHistoryView() {
  historyRequest++;
  historyData = null;
  historyChart.replaceChildren();
  historyAccount.replaceChildren();
  historyStatus.textContent = '';
}
function drawHistory() {
  if (!historyData) return;
  const rows = historyData[historyPeriod.value].slice().reverse();
  const metrics = ['xpH', 'goldH', 'kills'];
  const values = rows.map(row => historyData.privacy || historyAccount.value === 'total'
    ? row.total : row.accounts[Number(historyAccount.value)]);
  const maxima = metrics.map(key => Math.max(1, ...values.map(row => row[key] ?? 0)));
  const short = date => date.slice(8) + '/' + date.slice(5, 7);
  const table = document.createElement('table');
  table.setAttribute('aria-label', 'Histórico de sessões');
  function cell(row, tag, text) {
    const el = document.createElement(tag);
    el.textContent = text;
    row.append(el);
    return el;
  }
  const head = table.createTHead().insertRow();
  for (const label of ['Período', 'XP/h', 'Ouro/h', 'Abates']) cell(head, 'th', label);
  const body = table.createTBody();
  rows.forEach((period, i) => {
    const tr = body.insertRow();
    const date = short(period.start) + (period.days === 7 ? ' – ' + short(period.end) : '');
    cell(tr, 'th', date + (period.partial ? ' *' : '')).scope = 'row';
    metrics.forEach((key, j) => {
      const value = values[i][key];
      const td = cell(tr, 'td', value === null ? '—' : value.toLocaleString('pt-BR', {maximumFractionDigits:2}));
      if (value === null) return;
      const bar = document.createElement('progress');
      bar.setAttribute('aria-hidden', 'true');
      bar.max = maxima[j];
      bar.value = value;
      td.append(bar);
    });
  });
  historyChart.replaceChildren(table);
}
async function loadHistory() {
  const account = historyAccount.value;
  clearHistoryView();
  if (!historySection.open) return;
  const request = historyRequest;
  try {
    const data = await window.poke.command('history-read');
    if (request !== historyRequest) return;
    historyData = data;
    historyAccount.add(new Option(data.privacy ? 'Total · privado' : 'Total', 'total'));
    historyAccount.disabled = data.privacy;
    if (!data.privacy) data.daily[0].accounts.forEach((_, i) => historyAccount.add(new Option('Conta ' + (i+1), String(i))));
    if (account && !data.privacy && Number(account) < data.daily[0].accounts.length) historyAccount.value = account;
    drawHistory();
  } catch {
    if (request === historyRequest) historyStatus.textContent = 'Não foi possível carregar o histórico.';
  }
}
historyPeriod.onchange = historyAccount.onchange = drawHistory;
historySection.ontoggle = loadHistory;
document.querySelector('#history-refresh').onclick = loadHistory;
window.poke.onClearPasswords?.(() => { historySection.open = false; clearHistoryView(); });
historyExport.onclick = async () => {
  historyExport.disabled = true;
  try {
    const saved = await window.poke.command('history-export');
    historyStatus.textContent = saved ? 'CSV salvo.' : 'Exportação cancelada.';
  } catch {
    historyStatus.textContent = 'Não foi possível salvar. Confira o bloqueio e a extensão .csv.';
  } finally { historyExport.disabled = false; }
};

const activity = window.PokeActivity;
const activityView = activity.createActivityView({ document, icons: window.PokeIcons });
let activityState = null;
let activityFilter = 'todos';
let activitySignature = null;
let lastSeenAt = 0;
try { lastSeenAt = Number(localStorage.getItem('activity-last-seen')) || 0; } catch { /* Memória local indisponível. */ }
const activityButtons = Object.entries(activity.FILTERS).map(([id, entry]) => {
  const button = document.createElement('button'); button.type = 'button';
  button.onclick = () => { activityFilter = id; renderActivity(activityState); };
  document.querySelector('#activity-filters').append(button);
  return { id, entry, button };
});
let activityWasVisible = false;
document.querySelector('#activity-read').onclick = () => renderActivity(activityState, true);
function renderActivity(state, markRead = false) {
  if (!state) return;
  activityState = state;
  const items = activity.merge(state.game?.recent, state.game?.recentKick);
  const visible = settingsOpen && currentSection === 'activity-panel';
  if (visible && (!activityWasVisible || markRead) && items[0]?.at > lastSeenAt) {
    lastSeenAt = items[0].at;
    try { localStorage.setItem('activity-last-seen', String(lastSeenAt)); } catch { /* Vale até fechar o app. */ }
  }
  activityWasVisible = visible;
  const unseen = activity.newCount(items, lastSeenAt);
  document.querySelector('#badge-activity').textContent = unseen ? String(unseen) : '';
  document.querySelector('#activity-read').disabled = !unseen;
  publishIndicators(unseen);
  const totals = activity.counts(items);
  for (const { id, entry, button } of activityButtons) {
    button.textContent = `${entry.label} (${totals[id]})`;
    button.setAttribute('aria-pressed', String(id === activityFilter));
  }
  const names = state.accounts.map(account => account.name);
  const signature = JSON.stringify([items, activityFilter, names, new Date().toDateString()]);
  if ((visible || activitySignature === null) && signature !== activitySignature) {
    activityView.render({ root: document.querySelector('#activity-list'), items, names, filter: activityFilter });
    activitySignature = signature;
  }
}
// Controles locais da Twitch; não interrompa a digitação ao receber um estado.
const twitchControl = name => document.querySelector('#twitch-' + name);
const twitchChannel = twitchControl('channel'), twitchClaim = twitchControl('claim');
const twitchAccept = twitchControl('accept'), twitchEnable = twitchControl('enable');
let twitchAction = 'start';
function renderTwitch(state) {
  const view = window.PokeTwitch.viewOf(state);
  twitchAccept.checked = view.acceptedRisk;
  twitchEnable.checked = view.enabled;
  twitchClaim.checked = view.autoClaim;
  twitchClaim.disabled = !view.enabled;
  twitchEnable.disabled = !view.acceptedRisk;
  if (document.activeElement !== twitchChannel) twitchChannel.value = view.channel;
  twitchControl('login').disabled = !view.canLogin;
  twitchControl('logout').disabled = !view.canLogout;
  twitchControl('watch').disabled = !view.canWatch;
  twitchControl('watch').textContent = view.watchLabel;
  twitchAction = view.watchAction;
  document.querySelectorAll('#twitch-status dd').forEach((el, i) => { el.textContent = view.status[i]; });
  twitchControl('error').textContent = view.error;
}
for (const input of [twitchAccept, twitchEnable, twitchChannel, twitchClaim]) {
  input.addEventListener('change', () => {
    if (input === twitchChannel && !twitchChannel.reportValidity()) return;
    command('twitch-config', window.PokeTwitch.configFrom({ acceptedRisk: twitchAccept.checked,
      enabled: twitchEnable.checked, autoClaim: twitchClaim.checked, channel: twitchChannel.value }));
  });
}
twitchControl('login').onclick = () => command('twitch-login');
twitchControl('logout').onclick = () => command('twitch-logout');
twitchControl('watch').onclick = () => command('twitch-watch', twitchAction);

// Lives no app: cada mudança envia a configuração inteira; a lista só é recriada se as lives mudarem.
const livesAppControl = id => document.querySelector('#' + id);
const livesAppRisk = livesAppControl('livesAppRisk'), livesAppEnabled = livesAppControl('livesAppEnabled');
const livesAppMaxTwitch = livesAppControl('livesAppMaxTwitch'), livesAppMaxKick = livesAppControl('livesAppMaxKick');
const livesAppQuality160 = livesAppControl('livesAppQuality160');
const livesAppSaveData = livesAppControl('livesAppSaveData'), livesAppHideChat = livesAppControl('livesAppHideChat');
const livesAppMemoryGuard = livesAppControl('livesAppMemoryGuard');
const livesAppAutoBau = livesAppControl('livesAppAutoBau'), livesAppMostrarPontos = livesAppControl('livesAppMostrarPontos');
const livesAppDailyKick = livesAppControl('livesAppDailyKick');
const livesAppSettings = [livesAppMaxTwitch, livesAppMaxKick, livesAppQuality160, livesAppSaveData, livesAppHideChat,
  livesAppMemoryGuard, livesAppAutoBau, livesAppMostrarPontos, livesAppDailyKick];
let livesAppState = window.PokeLivesApp.configFrom();
let livesAppRowKey = '';
const livesAppCells = new Map();
function livesAppConfig(patch) {
  command('lives-app-config', window.PokeLivesApp.configFrom({ ...livesAppState, ...patch }));
}
livesAppRisk.onchange = () => livesAppConfig({ acceptedRisk: livesAppRisk.checked,
  enabled: livesAppRisk.checked ? livesAppState.enabled : false });
livesAppEnabled.onchange = () => livesAppConfig({ enabled: livesAppEnabled.checked });
livesAppMaxTwitch.onchange = () => livesAppConfig({ maxTwitch: Number(livesAppMaxTwitch.value) });
livesAppMaxKick.onchange = () => livesAppConfig({ maxKick: Number(livesAppMaxKick.value) });
for (const [input, field] of [[livesAppQuality160, 'quality160'], [livesAppSaveData, 'saveData'],
  [livesAppHideChat, 'hideChat'], [livesAppMemoryGuard, 'memoryGuard'], [livesAppAutoBau, 'autoBau'],
  [livesAppMostrarPontos, 'mostrarPontos'], [livesAppDailyKick, 'dailyKick']]) {
  input.onchange = () => livesAppConfig({ [field]: input.checked });
}
livesAppControl('livesAppLoginTwitch').onclick = () => command('lives-app-login', 'twitch');
livesAppControl('livesAppLoginKick').onclick = () => command('lives-app-login', 'kick');
livesAppControl('livesAppOpen').onclick = () => command('lives-app-open');
livesAppControl('livesAppLogout').onclick = () => command('lives-app-logout');
const livesAppSetText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
function renderLivesApp(state) {
  const view = window.PokeLivesApp.viewOf(state.livesApp);
  livesAppState = view;
  if (livesAppRisk.checked !== view.acceptedRisk) livesAppRisk.checked = view.acceptedRisk;
  if (livesAppEnabled.checked !== view.enabled) livesAppEnabled.checked = view.enabled;
  livesAppEnabled.disabled = !view.acceptedRisk;
  for (const el of livesAppSettings) el.disabled = !view.enabled;
  const selectValue = (el, value) => { if (el.value !== String(value)) el.value = String(value); };
  selectValue(livesAppMaxTwitch, view.maxTwitch);
  selectValue(livesAppMaxKick, view.maxKick);
  const check = (el, value) => { if (el.checked !== value) el.checked = value; };
  check(livesAppQuality160, view.quality160); check(livesAppSaveData, view.saveData);
  check(livesAppHideChat, view.hideChat); check(livesAppMemoryGuard, view.memoryGuard);
  check(livesAppAutoBau, view.autoBau); check(livesAppMostrarPontos, view.mostrarPontos);
  check(livesAppDailyKick, view.dailyKick);
  livesAppControl('livesAppLoginTwitch').disabled = !view.enabled;
  livesAppControl('livesAppLoginKick').disabled = !view.enabled;
  livesAppControl('livesAppOpen').disabled = !view.enabled;
  livesAppControl('livesAppLogout').disabled = view.logoutStatus === 'clearing';
  livesAppSetText(livesAppControl('livesAppLogoutStatus'), window.PokeLivesApp.logoutText(view.logoutStatus));
  livesAppSetText(livesAppControl('livesAppError'), view.error);
  livesAppControl('livesAppMemoryWarning').hidden = !view.memoryWarning;
  const key = view.lives.map(live => live.platform + ':' + live.channel).join('|');
  if (key !== livesAppRowKey) {
    livesAppRowKey = key;
    livesAppCells.clear();
    const rows = view.lives.map(live => {
      const row = document.createElement('div'); row.className = 'lives-app-row';
      const info = document.createElement('div'); info.className = 'lives-app-info';
      const channel = document.createElement('strong'); channel.className = 'lives-app-channel';
      channel.textContent = `${window.PokeLivesApp.platformName(live.platform)} · ${live.channel}`;
      const status = document.createElement('span'); status.className = 'lives-app-status';
      status.textContent = window.PokeLivesApp.statusText(live.status);
      const details = document.createElement('div'); details.className = 'lives-app-details';
      const points = document.createElement('span'); points.className = 'lives-app-points';
      const bau = document.createElement('span'); bau.className = 'lives-app-bau';
      const resgate = document.createElement('span'); resgate.className = 'lives-app-resgate';
      details.append(points, bau, resgate);
      const error = document.createElement('span'); error.className = 'lives-app-live-error';
      error.setAttribute('role', 'status');
      info.append(channel, status, details, error);
      const actions = document.createElement('div'); actions.className = 'lives-app-actions';
      const close = document.createElement('button'); close.type = 'button'; close.textContent = 'Fechar';
      close.setAttribute('aria-label', 'Fechar live: ' + channel.textContent);
      close.onclick = () => command('lives-app-close', { platform: live.platform, channel: live.channel });
      const reload = document.createElement('button'); reload.type = 'button'; reload.textContent = 'Recarregar';
      reload.setAttribute('aria-label', 'Recarregar live: ' + channel.textContent);
      reload.onclick = () => command('lives-app-reload', { platform: live.platform, channel: live.channel });
      actions.append(close, reload);
      row.append(info, actions);
      livesAppCells.set(live.platform + ':' + live.channel, { status, points, bau, resgate, error });
      return row;
    });
    livesAppControl('livesAppList').replaceChildren(...rows);
  }
  for (const live of view.lives) {
    const cells = livesAppCells.get(live.platform + ':' + live.channel);
    if (!cells) continue;
    livesAppSetText(cells.status, window.PokeLivesApp.statusText(live.status));
    livesAppSetText(cells.points, window.PokeLivesApp.pointsText(live.pontos));
    livesAppSetText(cells.bau, live.bauPronto ? 'baú pronto' : '');
    cells.bau.hidden = !live.bauPronto;
    const time = window.PokeLivesApp.timeText(live.ultimoResgate);
    livesAppSetText(cells.resgate, time ? 'último resgate: ' + time : '');
    cells.resgate.hidden = !time;
    livesAppSetText(cells.error, live.erro);
    cells.error.hidden = !live.erro;
  }
}

// Objetivos usam os comandos existentes; o relógio só desenha na seção visível.
let objectivesState = null;
let objectivesPeriod = 'diaria';
let objectivesSignature = null;
const objectivesView = window.PokeObjectives.createObjectivesView({
  document, icons: window.PokeIcons,
  onToggle: (id, done) => command('objective-toggle', { id, done }),
  onRemove: id => command('objective-remove', { id }),
  onAdd: (text, period) => command('objective-add', { text, period })
});
const objectivesVisible = () => settingsOpen && currentSection === 'objectives-panel' && document.visibilityState === 'visible';
const objectivesButtons = ['diaria', 'semanal'].map((period, index) => {
  const button = document.createElement('button'); button.type = 'button';
  button.onclick = () => { objectivesPeriod = period; renderObjectives(objectivesState); };
  document.querySelector('#objectives-periods').append(button);
  return { period, label: index ? 'Semanais' : 'Diárias', button };
});
function renderObjectiveResets() {
  if (!objectivesVisible() || !objectivesState?.objectives) return;
  objectivesView.renderResets({ root: document.querySelector('#objectives-resets'), resets: objectivesState.objectives.resets, now: Date.now() });
}
function renderObjectives(state) {
  if (!state?.objectives) return;
  objectivesState = state;
  const view = state.objectives;
  const pending = Math.max(0, view.diaria.total - view.diaria.done);
  document.querySelector('#badge-objectives').textContent = pending ? String(pending) : '';
  for (const { period, label, button } of objectivesButtons) {
    button.textContent = `${label} (${view[period].done}/${view[period].total})`;
    button.setAttribute('aria-pressed', String(period === objectivesPeriod));
  }
  const signature = JSON.stringify([view.diaria, view.semanal, objectivesPeriod]);
  if ((objectivesVisible() || objectivesSignature === null) && signature !== objectivesSignature) {
    objectivesView.render({ root: document.querySelector('#objectives-list'), view: view[objectivesPeriod], period: objectivesPeriod, now: Date.now() });
    objectivesSignature = signature;
  }
  renderObjectiveResets();
}
setInterval(renderObjectiveResets, 30000);
const searchBox = document.querySelector('#settings-search-box');
const query = document.querySelector('#settings-query'), results = document.querySelector('#settings-results');
function searchRows(id) {
  const panel = document.getElementById(id);
  const section = settingsTabs.find(tab => tab.dataset.panel === id).title;
  return [{label: section, target: panel}, ...Array.from(panel.querySelectorAll('legend,h3,label,button,summary'), target => ({
    label: (target.querySelector('strong') || target).textContent.trim(), target
  })).filter(row => row.label)];
}
function search() {
  results.replaceChildren();
  if (!query.value.trim()) return;
  const matches = pages.searchSettings(query.value, searchRows);
  if (!matches.length) results.textContent = 'Nada encontrado. Tente outra palavra.';
  for (const {id,label,target} of matches) {
    const button = document.createElement('button');
    button.textContent = settingsTabs.find(tab => tab.dataset.panel === id).title + ' · ' + label;
    button.onclick = () => {
      query.value = ''; search(); showSection(id);
      const details = target.closest('details'); if (details) details.open = true;
      if (!target.matches('button,input,select,textarea,summary,[tabindex]')) target.tabIndex = -1; target.focus(); target.scrollIntoView({block:'nearest'});
      target.classList.add('search-hit'); target.addEventListener('blur', () => target.classList.remove('search-hit'), {once:true});
    };
    results.append(button);
  }
}
query.oninput = search;
// Registro de erros: as linhas vêm do processo principal quando a seção abre ou em "Atualizar"; o estado da interface não as carrega.
const logView = document.querySelector('#log-view'), logStatus = document.querySelector('#log-status');
let logLines = '';
function showLog(value) {
  logLines = window.PokeSettings.logText(value);
  logView.textContent = logLines || window.PokeSettings.LOG_EMPTY;
  logView.classList.toggle('is-empty', !logLines);
  for (const id of ['log-copy', 'log-clear']) document.getElementById(id).disabled = !logLines;
}
// Estes comandos devolvem texto, não o estado da interface: por isso não passam por command().
async function logCommand(name) {
  try { return { ok: true, value: await window.poke.command(name) }; }
  catch (error) { logStatus.textContent = errorText(error); return { ok: false }; }
}
async function refreshLog() {
  const result = await logCommand('log-read');
  if (result.ok) { showLog(result.value); logStatus.textContent = ''; }
}
document.querySelector('#log-refresh').onclick = refreshLog;
document.querySelector('#log-copy').onclick = async () => {
  if (!logLines) return;
  try { await navigator.clipboard.writeText(logLines); logStatus.textContent = 'Copiado. Cole as linhas onde for pedir ajuda.'; }
  catch { logStatus.textContent = 'Não foi possível copiar. Selecione as linhas e use Ctrl+C.'; }
};
document.querySelector('#log-open').onclick = async () => { if ((await logCommand('log-open-folder')).ok) logStatus.textContent = 'Abri a pasta do registro.'; };
// "Limpar" é destrutivo: o primeiro clique arma a confirmação de cinco segundos, como nas outras ações com .action-danger.
document.querySelector('#log-clear').onclick = async () => { const result = await logCommand('log-clear'); if (result.ok) { showLog(result.value); logStatus.textContent = 'Registro limpo.'; } };
// Relatório de problema: o processo principal monta o texto e o copia para a área de transferência; nada dele passa por aqui. O botão fica
// desativado enquanto o comando responde e o resultado vai para a região de status (mensagem nova a cada clique).
const problemButton = document.querySelector('#problem-report-copy'), problemStatus = document.querySelector('#problem-report-status');
problemButton.onclick = async () => {
  const focused = document.activeElement === problemButton;
  problemButton.disabled = true; // Um segundo clique (ou Enter preso) não repete o comando enquanto ele responde.
  try { await window.poke.command('problem-report-copy'); problemStatus.textContent = 'Copiado. Cole o relatório onde for pedir ajuda.'; }
  catch (error) { problemStatus.textContent = errorText(error); }
  finally { problemButton.disabled = false; if (focused && document.activeElement === document.body) problemButton.focus(); } // Botão desativado perde o foco: ele volta para quem usou o teclado.
};
// Backup das configurações: como no registro, os comandos devolvem texto ou objeto (não o estado da interface) e por isso não
// passam por command(). O que mostrar vem de PokeSettings.createBackupPanel; aqui só se chama o comando e se desenha.
// Quando a pergunta vence sozinha (temporizador), a lógica pura chama drawBackup para tirá-la da tela na hora.
const backupPanel = window.PokeSettings.createBackupPanel({ onExpire: drawBackup });
const backupStatus = document.querySelector('#backup-status'), backupText = document.querySelector('#backup-confirm-text');
const backupConfirm = document.querySelector('#backup-confirm-buttons'), backupImport = document.querySelector('#backup-import');
const backupRestart = document.querySelector('#backup-restart-row');
const backupButtons = [...document.querySelectorAll('#backup-panel button')];
let backupBusy = false;
async function backupCommand(name) {
  try { return { ok: true, value: await window.poke.command(name) }; }
  catch (error) { return { ok: false, error: errorText(error) }; }
}
// O texto só muda quando é outro, para a leitura de tela não repetir a mesma mensagem.
const putText = (element, text) => { if (element.textContent !== text) element.textContent = text; };
function drawBackup() {
  const { status, question, applied } = backupPanel.check();
  putText(backupStatus, status.text);
  backupStatus.classList.toggle('error', status.error);
  putText(backupText, question ?? '');
  backupRestart.hidden = !applied;
  if (question) backupConfirm.hidden = false;
  // A pergunta sumindo leva o foco junto, se ele estava em Confirmar ou Cancelar: ele volta para Importar configurações.
  else if (!backupConfirm.hidden) { const inside = backupConfirm.contains(document.activeElement); backupConfirm.hidden = true; if (inside) backupImport.focus(); }
}
// Uma etapa: os botões ficam desativados enquanto o comando responde, para um segundo clique não repetir a ação.
async function backupStep(step) {
  if (backupBusy) return;
  backupBusy = true;
  for (const button of backupButtons) button.disabled = true;
  try { backupPanel.receive(step, await backupCommand('backup-' + step)); }
  finally { backupBusy = false; for (const button of backupButtons) button.disabled = false; }
  drawBackup();
}
document.querySelector('#backup-export').onclick = () => { void backupStep('export'); };
document.querySelector('#backup-import').onclick = () => { void backupStep('preview'); };
// "Confirmar" só aplica com a pergunta ainda valendo: drawBackup tira da tela a que venceu.
document.querySelector('#backup-apply').onclick = () => { drawBackup(); if (backupPanel.view().question) void backupStep('apply'); };
document.querySelector('#backup-cancel').onclick = () => { backupPanel.cancel(); drawBackup(); };
// "Reiniciar agora" é destrutivo: o primeiro clique arma a confirmação de cinco segundos, como nas outras .action-danger.
document.querySelector('#backup-restart').onclick = () => { void backupStep('restart'); };
// Novidades da versão: depois de uma atualização, a seção da versão atual do ATUALIZACOES.md aparece uma vez em Sobre, com um
// botão para dispensar. O texto vem pronto do processo principal; PokeSettings.createReleaseNotesView só o transforma em texto.
const newsBox = document.querySelector('#about-news');
let newsShown = null; // As novidades na tela no momento ({ version, lines }), ou nada: é o que acende o indicador da aba Sobre.
const newsView = window.PokeSettings.createReleaseNotesView({ document, onDismiss: async focused => {
  // O foco estava no cartão (no botão de dispensar) e o cartão vai sumir: depois de dispensar, ele volta para a aba Sobre.
  if (await command('release-notes-dismiss') && focused) document.querySelector('#tab-about').focus();
} });
function showSection(id, focusTab = false) {
  if (!hasSection(id)) id = 'summary-panel';
  if (id !== currentSection) document.querySelector('#settings-scroll').scrollTop = 0;
  currentSection = id;
  const group = pages.pageOf(id);
  searchBox.hidden = group !== 'ajustes';
  if (searchBox.hidden) { query.value = ''; search(); }
  document.querySelector('.settings-brand').textContent = pages.labels[group];
  document.querySelector('.sheet').setAttribute('aria-label', pages.labels[group]);
  renderActivity(activityState);
  renderObjectives(objectivesState);
  try { localStorage.setItem('settings-section', id); } catch { /* Sem armazenamento, a escolha vale até fechar o app. */ }
  for (const tab of settingsTabs) {
    tab.hidden = !pages.groups[group].includes(tab.dataset.panel);
    const active = tab.dataset.panel === id;
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    document.getElementById(tab.dataset.panel).hidden = !active;
    if (active && focusTab) tab.focus();
  }
  if (id === 'log-panel') void refreshLog(); // A tela pede as linhas ao abrir a seção.
  if (id === 'backup-panel') drawBackup(); // Confere na hora se a pergunta da importação já venceu.
}
settingsTabs.forEach(tab => {
  tab.onclick = () => showSection(tab.dataset.panel);
  tab.onkeydown = event => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    const visible = settingsTabs.filter(t => !t.hidden), index = visible.indexOf(tab);
    const target = event.key === 'Home' ? 0 : event.key === 'End' ? visible.length - 1
      : step ? (index + step + visible.length) % visible.length : null;
    if (target === null) return;
    event.preventDefault(); showSection(visible[target].dataset.panel, true);
  };
});
showSection(currentSection);
const closeSettings = () => { if (settingsOpen) void command('address', false); };
document.querySelector('#settings-close').onclick = closeSettings;
document.querySelector('#settings-backdrop').onclick = closeSettings;
document.addEventListener('keydown', event => {
  if (settingsOpen && !searchBox.hidden) {
    if ((event.ctrlKey && event.key.toLowerCase() === 'f') || (event.key === '/' && !event.target.closest('input, textarea, select'))) {
      event.preventDefault(); query.focus(); query.select(); return;
    }
    if (event.key === 'Escape' && query.value) { event.preventDefault(); query.value = ''; search(); query.focus(); return; }
  }
  if (event.key === 'Escape' && settingsOpen && !event.defaultPrevented) { event.preventDefault(); closeSettings(); }
});
document.querySelector('#lives').onclick = () => command('open-section', 'lives');
for (let id = 0; id < 4; id++) {
  const form = document.createElement('form'); form.className = 'identity';
  const name = document.createElement('input'); name.maxLength = 24; name.required = true; name.setAttribute('aria-label', 'Nome da conta ' + (id + 1));
  const color = document.createElement('input'); color.type = 'hidden'; color.setAttribute('aria-label', 'Cor da conta ' + (id + 1));
  const button = document.createElement('button'); button.textContent = 'Salvar';
  form.append(name, color, button); form.onsubmit = async event => { event.preventDefault(); button.disabled = true; await command('identity', { id, name: name.value, color: color.value }); button.disabled = false; };
  document.querySelector('#identities').append(form);
}
for (const id of ['health-alerts', 'health-recover']) document.getElementById(id).onchange = () => command('health-options', { alerts: document.querySelector('#health-alerts').checked, autoRecover: document.querySelector('#health-recover').checked });
document.querySelector('#account-count').onchange = async event => {
  const select = event.target; select.disabled = true;
  try { await command('account-count', Number(select.value)); }
  finally { select.disabled = false; }
};
// Por conta: todas as opções de uma conta num lugar só (como as configurações por conta do Rotom Sniper).
const pa = selector => document.querySelector(selector);
let lastState = null;
const storedAccount = () => { try { return Number(localStorage.getItem('per-account')); } catch { return NaN; } };
let paId = [0, 1, 2, 3].includes(storedAccount()) ? storedAccount() : null; // sem escolha salva: a 1ª da grade
for (let id = 0; id < 4; id++) {
  const button = document.createElement('button'); button.type = 'button'; button.className = 'pa-pick';
  button.onclick = () => { paId = id; try { localStorage.setItem('per-account', String(id)); } catch { /* Vale até fechar. */ } if (lastState) renderAccountPage(lastState); };
  pa('#pa-picker').append(button);
}
fillTargets(pa('#pa-torre-alvo'));
fillHours(pa('#pa-torre-hour'), ENTRY_HOURS, true);
fillHours(pa('#pa-torre-remind-hour'), REMIND_HOURS, false);
pa('#pa-identity').onsubmit = async event => {
  event.preventDefault();
  const button = event.currentTarget.querySelector('button'); button.disabled = true;
  try { await command('identity', { id: paId, name: pa('#pa-name').value, color: pa('#pa-color').value }); } finally { button.disabled = false; }
};
bind(pa('#pa-position'), () => command('order', { id: paId, position: Number(pa('#pa-position').value) }));
bind(pa('#pa-enabled'), () => command('enabled', { id: paId, enabled: pa('#pa-enabled').checked }));
bind(pa('#pa-sound'), async () => { if (lastState?.accounts[paId]?.muted === pa('#pa-sound').checked) await command('mute', { id: paId }); });
bind(pa('#pa-light-pin'), () => command('light-pin', { id: paId, pinned: pa('#pa-light-pin').checked }));
bind(pa('#pa-torre-escolha'), () => toggleChoice(paId, pa('#pa-torre-escolha')));
bind(pa('#pa-torre-swap'), () => command('torre-swap', { id: paId, enabled: pa('#pa-torre-swap').checked }));
bind(pa('#pa-torre-auto'), () => command('torre-auto', { id: paId, enabled: pa('#pa-torre-auto').checked }));
bind(pa('#pa-torre-alvo'), () => command('torre-auto', { id: paId, alvo: Number(pa('#pa-torre-alvo').value) }));
bind(pa('#pa-torre-hour'), () => command('torre-auto', { id: paId, hour: Number(pa('#pa-torre-hour').value) }));
bind(pa('#pa-torre-remind'), () => command('torre-auto', { id: paId, remind: pa('#pa-torre-remind').checked }));
bind(pa('#pa-torre-remind-hour'), () => command('torre-auto', { id: paId, remindHour: Number(pa('#pa-torre-remind-hour').value) }));
bind(pa('#pa-passe-auto'), () => command('passe-auto', { id: paId, enabled: pa('#pa-passe-auto').checked }));
bind(pa('#pa-passe-remind'), () => command('passe-auto', { id: paId, remind: pa('#pa-passe-remind').checked }));
bind(pa('#pa-alert-windows'), () => command('account-alerts', { id: paId, windows: pa('#pa-alert-windows').checked }));
bind(pa('#pa-alert-remote'), () => command('account-alerts', { id: paId, remote: pa('#pa-alert-remote').checked }));
bind(pa('#pa-sniper'), () => sniperCommand('sniper-enabled', { id: paId, enabled: pa('#pa-sniper').checked }));
bind(pa('#pa-hunt'), () => huntCommand('hunt-enabled', { id: paId, enabled: pa('#pa-hunt').checked }));
bind(pa('#pa-browser'), async () => { const choices = [...browserChoices]; choices[paId] = pa('#pa-browser').value; await saveBrowsers(choices); });
function huntV2Config() {
  const account = lastState?.accounts?.[paId];
  const base = account?.autoHuntV2 && typeof account.autoHuntV2 === 'object' ? account.autoHuntV2 : window.AutohuntV2View.DEFAULTS;
  const returnOn = account?.autoHunt?.enabled === true;
  return window.AutohuntV2View.configFrom(paId, base, {
    sugerirHunt: pa('#pa-hunt2-sugerir').checked,
    modo: returnOn ? pa('#pa-hunt2-modo').value : 'sugerir',
    plano: pa('#pa-hunt2-plano').value,
    limiarXpEvento: pa('#pa-hunt2-limiar').value,
    restanteMinutos: pa('#pa-hunt2-restante').value,
    carenciaMinutos: pa('#pa-hunt2-carencia').value
  });
}
for (const selector of ['#pa-hunt2-sugerir', '#pa-hunt2-modo', '#pa-hunt2-plano', '#pa-hunt2-limiar', '#pa-hunt2-restante', '#pa-hunt2-carencia']) {
  bind(pa(selector), () => command('auto-hunt-v2-config', huntV2Config()));
}
// Estoque (bolas, poções e revives): texto do contrato, sem números inventados.
function renderEstoqueResumo(root, estoque) {
  const view = window.PokeEstoqueView.viewOf(estoque);
  root.classList.toggle('estoque-alerta', view.alerta);
  root.classList.toggle('estoque-indisponivel', !view.disponivel);
  const nodes = [];
  if (!view.disponivel) {
    const small = document.createElement('small');
    small.textContent = window.PokeEstoqueView.INDISPONIVEL;
    nodes.push(small);
  } else {
    const title = document.createElement('span'); title.className = 'estoque-titulo'; title.textContent = 'Estoque';
    nodes.push(title);
    for (const part of window.PokeEstoqueView.partes(view)) {
      const sep = document.createElement('span'); sep.className = 'estoque-sep'; sep.setAttribute('aria-hidden', 'true'); sep.textContent = '·';
      const item = document.createElement('span'); item.className = 'estoque-item';
      if (part.aviso) {
        item.className += ' estoque-aviso estoque-aviso-' + part.aviso;
        item.title = window.PokeEstoqueView.avisoTexto(part.aviso);
      }
      item.textContent = part.texto;
      nodes.push(sep, item);
    }
  }
  root.replaceChildren(...nodes);
}
function renderAccountPage(state) {
  lastState = state;
  if (!state.order.includes(paId)) paId = state.order[0] ?? 0;
  const a = state.accounts[paId];
  [...pa('#pa-picker').children].forEach((button, id) => {
    const account = state.accounts[id];
    button.hidden = !state.order.includes(id);
    button.style.order = String(Math.max(0, state.order.indexOf(id)));
    button.textContent = account.name;
    button.classList.toggle('on', id === paId);
    button.setAttribute('aria-pressed', String(id === paId));
  });
  // Não sobrescreve o controle que a pessoa está mexendo.
  const check = (selector, value, disabled = false) => { const el = pa(selector); if (document.activeElement !== el) el.checked = value; el.disabled = disabled; };
  const choose = (selector, value, disabled = false) => { const el = pa(selector); if (document.activeElement !== el) el.value = String(value); el.disabled = disabled; };
  const number = (selector, value, disabled = false) => { const el = pa(selector); if (document.activeElement !== el) el.value = String(value); el.disabled = disabled; };
  if (!pa('#pa-identity').contains(document.activeElement)) { pa('#pa-name').value = a.name; pa('#pa-color').value = a.color; }
  const position = pa('#pa-position');
  if (position.options.length !== state.order.length) {
    position.replaceChildren(...state.order.map((_, i) => { const option = document.createElement('option'); option.value = String(i); option.textContent = `${i + 1}º lugar`; return option; }));
  }
  choose('#pa-position', state.order.indexOf(paId));
  renderEstoqueResumo(pa('#pa-estoque'), a.game?.estoque);
  check('#pa-enabled', a.manualEnabled ?? a.enabled);
  const off = !a.enabled;
  check('#pa-sound', !a.muted, off);
  check('#pa-light-pin', state.lightPinned[paId], off);
  check('#pa-torre-escolha', a.torreEscolha.enabled, off);
  check('#pa-torre-swap', a.torre.enabled, off);
  check('#pa-torre-auto', a.torreAuto.enabled, off);
  choose('#pa-torre-alvo', a.torreAuto.alvo, off);
  choose('#pa-torre-hour', a.torreAuto.hour, off);
  check('#pa-torre-remind', a.torreAuto.remind, off);
  choose('#pa-torre-remind-hour', a.torreAuto.remindHour, off || !a.torreAuto.remind);
  pa('#pa-torre-status').textContent = off ? 'Conta desativada.' : [
    a.torreEscolha.enabled ? (a.torreEscolha.status || 'Escolha: aguardando nova subida.') : '',
    a.torre.enabled ? `Troca: ${a.torre.status || (a.game?.place === 'torre' ? 'avaliando o andar…' : 'ligada, age quando a conta entrar na Torre')}` : '',
    `Entrada: ${a.torreAuto.status || (a.torreAuto.enabled ? `ligada, entra a partir das ${hourText(a.torreAuto.hour, true)}` : 'desligada')}`
  ].filter(Boolean).join('\n');
  check('#pa-passe-auto', a.passeAuto, off);
  check('#pa-passe-remind', a.passeRemind, off);
  check('#pa-alert-windows', a.alerts.windows, !state.alerts);
  check('#pa-alert-remote', a.alerts.remote, state.remote.channel === 'off');
  for (const key of ['sniper', 'hunt']) {
    const ext = state[key];
    check(`#pa-${key}`, a[key].enabled, !ext.installed || ext.busy);
    pa(`#pa-${key}-note`).textContent = !ext.installed ? `Não importad${key === 'sniper' ? 'o' : 'a'}: veja a seção ${key === 'sniper' ? 'Rotom Sniper' : '/hunt'}.` : !a[key].enabled ? 'desligad' + (key === 'sniper' ? 'o' : 'a') : a[key].loaded ? 'carregad' + (key === 'sniper' ? 'o' : 'a') : 'aguardando';
  }
  const browser = pa('#pa-browser');
  if (!browser.options.length) {
    [{ id: 'default', name: 'Padrão do Windows', available: true }, ...state.browsers, { id: 'internal', name: 'No aplicativo (substitui o jogo)', available: true }].forEach(b => {
      const option = document.createElement('option'); option.value = b.id; option.textContent = b.name + (b.available ? '' : ' — não encontrado'); option.disabled = !b.available; browser.append(option);
    });
  }
  choose('#pa-browser', a.browser);
  // Auto hunt v2 (experimental): os seis campos do contrato + leitura do estado.
  const view2 = window.AutohuntV2View;
  const hv = a.autoHuntV2 && typeof a.autoHuntV2 === 'object' ? a.autoHuntV2 : view2.DEFAULTS;
  const returnOn = a.autoHunt?.enabled === true;
  check('#pa-hunt2-sugerir', hv.sugerirHunt === true, off);
  const modoAtual = hv.modo === 'trocar' && returnOn ? 'trocar' : 'sugerir';
  choose('#pa-hunt2-modo', modoAtual, off);
  pa('#pa-hunt2-modo').querySelector('option[value="trocar"]').disabled = !returnOn;
  choose('#pa-hunt2-plano', hv.plano === 'xp' ? 'xp' : 'farm', off);
  const limiar = Number.isFinite(Number(hv.limiarXpEvento))
    ? Math.min(view2.LIMIAR_MAX, Math.max(0, Math.round(Number(hv.limiarXpEvento)))) : view2.DEFAULTS.limiarXpEvento;
  number('#pa-hunt2-limiar', limiar, off);
  number('#pa-hunt2-restante', view2.minutosDeSegundos(hv.restanteMinimoEvento, view2.DEFAULTS.restanteMinimoEvento, 0, view2.RESTANTE_MAX / 60), off);
  number('#pa-hunt2-carencia', view2.minutosDeSegundos(hv.carencia, view2.DEFAULTS.carencia, view2.CARENCIA_MIN / 60, view2.CARENCIA_MAX / 60), off);
  pa('#pa-hunt2-retorno-nota').hidden = returnOn;
  pa('#pa-hunt2-evento').textContent = view2.eventoText(hv.evento);
  pa('#pa-hunt2-melhor').textContent = view2.melhorText(hv.melhorHunt);
  const minutosHoje = view2.minutosText(hv.minutosHoje);
  pa('#pa-hunt2-minutos').textContent = minutosHoje;
  pa('#pa-hunt2-minutos').hidden = !minutosHoje;
}
// Vigia da Kick.
const fmtNumber = n => Number(n).toLocaleString('pt-BR');
function ago(ms) {
  const sec = Math.max(0, Math.round(ms / 1000));
  if (sec < 60) return `${sec} s`;
  if (sec < 3600) return `${Math.round(sec / 60)} min`;
  return `${Math.floor(sec / 3600)}h${String(Math.round((sec % 3600) / 60)).padStart(2, '0')}`;
}
bind(pa('#kick-enabled'), () => command('kick-options', { enabled: pa('#kick-enabled').checked }));
bind(pa('#kick-account'), () => command('kick-options', { account: Number(pa('#kick-account').value) }));
bind(pa('#kick-switch'), () => command('kick-options', { autoSwitch: pa('#kick-switch').checked }));
bind(pa('#kick-priority-on'), () => command('kick-options', { priorityEnabled: pa('#kick-priority-on').checked }));
const priorityInput = pa('#kick-priority-list');
bind(priorityInput, () => command('kick-options', { priority: priorityInput.value.trim() ? priorityInput.value.split(',').map(s => s.trim()) : [] }));
bind(pa('#kick-reload'), () => command('kick-options', { autoReload: pa('#kick-reload').checked }));
bind(pa('#kick-daily'), () => command('kick-options', { dailyReward: pa('#kick-daily').checked }));
for (const [selector, name, done] of [['#kick-vm', 'kick-violentmonkey', 'Abri a página do Violentmonkey no Firefox.'], ['#kick-install', 'kick-install', 'Abri o script no Firefox: confirme a instalação no Violentmonkey.'], ['#kick-copy', 'kick-copy', 'Link do script copiado: cole na barra de endereço do Firefox.']]) {
  pa(selector).onclick = async event => {
    const button = event.currentTarget; button.disabled = true;
    try { if (await command(name)) message.textContent = done; } finally { button.disabled = false; }
  };
}
const KICK_BONUS = { xp: 'XP', captura: 'Captura', shiny: 'Shiny' };
function renderKick(state) {
  const k = state.kick, w = k.watch, t = Date.now();
  const check = (selector, value, disabled = false) => { const el = pa(selector); if (document.activeElement !== el) el.checked = value; el.disabled = disabled; };
  check('#kick-enabled', k.enabled);
  check('#kick-switch', k.autoSwitch, !k.enabled);
  check('#kick-priority-on', k.priorityEnabled, !k.enabled || !k.autoSwitch);
  if (document.activeElement !== priorityInput) priorityInput.value = (k.priority || []).join(', ');
  check('#kick-reload', k.autoReload, !k.enabled);
  check('#kick-daily', k.dailyReward, !k.enabled);
  const select = pa('#kick-account');
  const options = state.order.map(id => [String(id), state.accounts[id].name]);
  if ([...select.options].map(o => [o.value, o.textContent]).join('|') !== options.join('|')) {
    select.replaceChildren(...options.map(([value, text]) => { const option = document.createElement('option'); option.value = value; option.textContent = text; return option; }));
  }
  if (document.activeElement !== select) select.value = String(k.account);
  select.disabled = !k.enabled;
  pa('#kick-bridge-note').textContent = !k.enabled ? 'O app escuta o script só neste PC (127.0.0.1).' : k.bridge.listening ? `Escutando o script em 127.0.0.1:${k.bridge.port}.` : (k.bridge.error || 'Abrindo a porta…');
  for (const id of ['#kick-install', '#kick-copy']) pa(id).disabled = !k.enabled || !k.bridge.listening;
  const problem = pa('#kick-problem');
  const problems = k.enabled ? w.problems : [];
  problem.hidden = !problems.length && !(k.enabled && w.outdated);
  problem.textContent = [...(w.outdated ? [`Script da Kick desatualizado (v${w.version}): clique em "Instalar o script" e confirme no Violentmonkey.`] : []), ...problems.map(p => p.text)].join('\n');
  const bonus = k.bonus ? Object.entries(KICK_BONUS).filter(([key]) => k.bonus[key] > t).map(([key, label]) => `${label} +${k.bonus.pct}% (${ago(k.bonus[key] - t)})`) : null;
  const connectedTabs = w.tabs.filter(tab => tab.connected).length;
  const tabRow = tab => {
    const where = tab.slug ? `${tab.slug}${tab.official ? ' ✓' : ' (não é oficial)'}` : 'fora de live';
    const state = !tab.connected ? `sem notícia há ${ago(t - tab.lastAt)}`
      : `${tab.live === false ? 'live acabou' : tab.playing ? 'tocando' : 'parado'}${tab.muted ? ' sem som' : ''}`;
    const points = tab.points === null ? 'saldo não encontrado'
      : `${tab.approx ? '~' : ''}${fmtNumber(tab.points)} pontos${tab.perHour !== null ? ` (+${fmtNumber(tab.perHour)}/h)` : ''}${tab.lastGainAt ? ` · último há ${ago(t - tab.lastGainAt)}` : ''}`;
    return [`Aba ${tab.index} · ${where}`, `${state} · ${points}`, tab.pointsSource ? `Fonte dos pontos: ${tab.pointsSource}` : ''];
  };
  const rows = [
    ['Script', !k.enabled ? 'vigia desligado' : !w.lastAt ? 'ainda não conectou: instale o script e abra uma live'
      : connectedTabs ? `${connectedTabs} aba${connectedTabs === 1 ? '' : 's'} conectada${connectedTabs === 1 ? '' : 's'} (a Kick dá pontos em até ${w.maxLives} lives)${w.version ? ` · v${w.version}` : ''}` : `sem notícia há ${ago(t - w.lastAt)}`],
    ...w.tabs.map(tabRow),
    ['Kick logada', w.login ? `${w.login}${w.linked ? (w.login === w.linked ? ' · vinculada ao treinador ✓' : ` · ⚠ o treinador está vinculado a ${w.linked}`) : ''}`
      : w.loggedIn === true ? `sim${w.linked ? ` (o treinador está vinculado a ${w.linked})` : ''}` : w.loggedIn === false ? 'não' : '—'],
    ['Bônus valendo', bonus === null ? '—' : bonus.length ? bonus.join(' · ') : 'nenhum'],
    ['Daily Reward', !k.dailyReward ? 'desligado' : w.daily?.claimedAt ? `pego há ${ago(t - w.daily.claimedAt)}${w.daily.status === 'waiting' ? ' · o próximo ainda não liberou' : ''}`
      : w.daily?.status === 'waiting' ? 'ainda não liberou (precisa de 1 h assistindo no dia)' : w.daily?.status === 'missing' ? 'não achei na página da Kick' : w.daily?.checkedAt ? 'conferindo' : 'a primeira aba confere a cada 10 min'],
    ['Lives oficiais no ar', w.lives.length ? w.lives.join(', ') : 'nenhuma agora']
  ];
  pa('#kick-status').replaceChildren(...rows.map(([label, value, title]) => {
    const row = document.createElement('div'); const dt = document.createElement('dt'); const dd = document.createElement('dd');
    dt.textContent = label; dd.textContent = value;
    if (title) dd.title = title;
    row.append(dt, dd); return row;
  }));
}
const preferenceButtons = [...document.querySelectorAll('[data-pref]')];
for (const button of preferenceButtons) button.onclick = () => command('set-' + button.dataset.pref, button.value);
const passwordForm = document.querySelector('#password-settings');
const pw = id => document.getElementById(id);
let passwordSnapshot;
function clearPasswords() {
  if (document.activeElement?.dataset.binding) document.activeElement.blur();
  for (const id of ['pw-current','pw-new','pw-confirm']) pw(id).value = '';
  pw('pw-result').textContent = '';
}
window.poke.onClearPasswords?.(clearPasswords);
async function passwordAction(name) {
  const current = pw('pw-current').value;
  const value = name === 'password-now' ? undefined : name === 'password-remove' ? {current} :
    { current, password:pw('pw-new').value, confirmation:pw('pw-confirm').value, minutes:Number(pw('pw-idle').value) };
  clearPasswords();
  try { await window.poke.command(name,value); pw('pw-result').textContent = name === 'password-now' ? '' : 'Proteção atualizada.'; }
  catch (error) { pw('pw-result').textContent = errorText(error); }
}
passwordForm.onsubmit = e => { e.preventDefault(); void passwordAction('password-save'); };
pw('pw-lock').onclick = () => passwordAction('password-now');
pw('pw-remove').onclick = () => passwordAction('password-remove');
const sc = window.PokeShortcuts;
let bindings = sc.defaults, previousWarning = '';
const bindingLabels = {palette:'Abrir paleta',grid:'Grid',columns:'Colunas',focus:'Foco',collapse:'Recolher coluna do Foco',painel:'Painel',contas:'Contas',atividade:'Atividade',ajustes:'Ajustes',ultra:'Alternar ULTRA',global:'Mostrar/ocultar o app (global)'};
const feedback = document.querySelector('#shortcut-feedback');
async function saveBindings(pref) {
  if (!sc.valid(pref)) { feedback.textContent = 'Combinação inválida, duplicada ou reservada.'; return; }
  const ok = await command('shortcuts-save',pref);
  feedback.textContent = ok ? 'Atalhos salvos.' : message.textContent;
}
for (const [id,label] of Object.entries(bindingLabels)) {
  const field = document.createElement('input'), row = document.createElement('label');
  field.readOnly = true; field.dataset.binding = id; row.textContent = label;
  const capture = active => window.poke.command('shortcut-capture', active).catch(() => {});
  field.onfocus = () => capture(true);
  field.onblur = () => capture(false);
  row.append(field); document.querySelector('#shortcut-list').append(row);
}
document.querySelector('#shortcut-reset').onclick = () => saveBindings({...sc.defaults});
document.querySelector('#shortcut-global').onchange = e => saveBindings({...bindings,enabled:e.target.checked});
const renderSetup = window.createSetup(command);
function render(state) {
  renderSetup(state);
  if (!state || state.locked) return;
  bindings = sc.valid(state.shortcuts) ? state.shortcuts : sc.defaults;
  document.querySelector("#commands-open").title = "Buscar comandos (" + bindings.palette + ")";
  for (const field of document.querySelectorAll("[data-binding]")) field.value = bindings[field.dataset.binding];
  document.querySelector("#shortcut-global").checked = bindings.enabled;
  document.querySelector('#ultra-binding').textContent = bindings.ultra;
  if (state.shortcutWarning && state.shortcutWarning !== previousWarning) feedback.textContent = state.shortcutWarning;
  previousWarning = state.shortcutWarning;
  const privacy = state.passwordLock || {enabled:false, minutes:0};
  if (JSON.stringify(privacy) !== passwordSnapshot) {
    passwordSnapshot = JSON.stringify(privacy);
    pw('current-label').hidden = pw('pw-lock').hidden = pw('pw-remove').hidden = !privacy.enabled;
    pw('pw-idle').value = String(privacy.minutes);
  }
  for (const button of preferenceButtons) button.setAttribute('aria-pressed', String(state.appearance?.[button.dataset.pref] === button.value));
  for (const key of ['appVersion', 'electron', 'chrome', 'node'])
    document.getElementById('about-' + key).textContent = state.about?.[key] || 'indisponível';
  newsShown = newsView.render({ root: newsBox, notes: state.releaseNotes });
  const lines = state.rareLines || [];
  document.querySelector('#rare-lines').replaceChildren(...lines.map((line,i) => {
    const p = document.createElement('p');
    p.textContent = (lines.length >= 5 && i < 5 ? (i === 4 ? 'Total' : 'Conta ' + (i+1)) + ': ' : '') + line;
    return p;
  }));
  const context = JSON.stringify([state.privateAlerts, state.accountCount]);
  if (historyContext !== context) {
    historyContext = context;
    void loadHistory();
  }
  renderActivity(state);
  renderTwitch(state.twitch);
  renderLivesApp(state);
  renderObjectives(state);
  renderKick(state);
  document.querySelector('#account-count').value = String(state.accountCount);
  document.documentElement.style.setProperty('--account-count', state.accountCount);
  document.querySelector('#health-alerts').checked = state.alerts;
  document.querySelector('#health-recover').checked = state.autoRecover;
  document.querySelector('#health-status').textContent = state.accounts.map(a => a.name + ': ' + (a.health ? a.health.message + (a.health.nextRetry ? ' · próxima tentativa às ' + new Date(a.health.nextRetry).toLocaleTimeString() : '') + (a.health.attempts ? ' · tentativas: ' + a.health.attempts + '/3' : '') : 'Desativada')).join('\n');
  state.accounts.forEach(account => {
    const auto = autoHuntRows[account.id], status = account.autoHunt;
    auto.row.hidden = account.id >= state.accountCount;
    auto.name.textContent = auto.name.title = account.name;
    auto.input.checked = status?.enabled === true;
    auto.reason.textContent = status?.enabled ? (status.paused ? 'Pausado · ' : '') + status.reason : 'Desligado';
  });
  window.renderSchedule(state, command);
  renderProfiles(state);
  document.querySelector('#light-mode').checked = state.lightMode;
  const startWithWindows = document.querySelector('#start-with-windows');
  startWithWindows.checked = state.startWithWindows;
  startWithWindows.disabled = !state.startWithWindowsSupported;
  startWithWindows.closest('label').title = startWithWindows.disabled ? 'Disponível só no app instalado no Windows' : '';
  document.querySelector('#tray-mode').checked = state.trayMode;
  document.querySelector('#economy').checked = state.economy;
  hiddenEconomy.checked = state.hiddenEconomy === true;
  estritoSites.checked = state.estritoSites === true;
  document.querySelector('#keep-awake').checked = state.keepAwake;
  renderSniper(state);
  renderHunt(state);
  state.accounts.forEach(account => {
    const row = document.querySelectorAll('#torre-accounts .torre-account')[account.id];
    row.hidden = account.id >= state.accountCount;
    const input = row.querySelector('input');
    if (document.activeElement !== input) input.checked = account.torre.enabled;
    input.disabled = !account.enabled;
    row.querySelector('span').textContent = account.name;
    const small = row.querySelector('small');
    small.textContent = !account.enabled ? 'conta desativada' : !account.torre.enabled ? 'desligada'
      : account.torre.status || (account.game?.place === 'torre' ? 'avaliando o andar…' : 'ligada: age quando a conta entrar na Torre');
    small.title = small.textContent;
  });
  state.accounts.forEach(account => {
    const row = document.querySelectorAll('.torre-escolha-account')[account.id];
    row.hidden = account.id >= state.accountCount;
    const input = row.querySelector('input');
    if (document.activeElement !== input) input.checked = account.torreEscolha.enabled;
    input.disabled = !account.enabled;
    row.querySelector('span').textContent = account.name;
    const small = row.querySelector('small');
    small.textContent = !account.enabled ? 'conta desativada' : !account.torreEscolha.enabled ? 'desligada'
      : account.torreEscolha.status || 'aguardando nova subida';
    small.title = small.textContent;
  });
  state.accounts.forEach(account => {
    const row = document.querySelectorAll('.torre-auto-account')[account.id];
    row.hidden = account.id >= state.accountCount;
    const input = row.querySelector('input'), select = row.querySelector('select'), hour = row.querySelector('.torre-hour');
    if (document.activeElement !== input) input.checked = account.torreAuto.enabled;
    if (document.activeElement !== select) select.value = String(account.torreAuto.alvo);
    if (document.activeElement !== hour) hour.value = String(account.torreAuto.hour);
    input.disabled = !account.enabled;
    row.querySelector('span').textContent = account.name;
    const small = row.querySelector('small');
    small.textContent = !account.enabled ? 'conta desativada' : account.torreAuto.status || (account.torreAuto.enabled ? `ligada: entra a partir das ${hourText(account.torreAuto.hour, true)}` : 'desligada');
    small.title = small.textContent;
    const remindRow = document.querySelectorAll('.torre-remind-account')[account.id];
    remindRow.hidden = account.id >= state.accountCount;
    const remindInput = remindRow.querySelector('input'), remindHour = remindRow.querySelector('select');
    if (document.activeElement !== remindInput) remindInput.checked = account.torreAuto.remind;
    if (document.activeElement !== remindHour) remindHour.value = String(account.torreAuto.remindHour);
    remindInput.disabled = !account.enabled; remindHour.disabled = !account.enabled || !account.torreAuto.remind;
    remindRow.querySelector('span').textContent = account.name;
    remindRow.querySelector('small').textContent = !account.enabled ? 'conta desativada' : !account.torreAuto.remind ? 'desligado'
      : `avisa às ${account.torreAuto.remindHour}h${account.torreAuto.enabled ? ' (ou 15 min depois da entrada automática)' : ''}`;
    const passeRow = document.querySelectorAll('.passe-account')[account.id];
    passeRow.hidden = account.id >= state.accountCount;
    const passeInput = passeRow.querySelector('input');
    if (document.activeElement !== passeInput) passeInput.checked = account.passeAuto;
    passeInput.disabled = !account.enabled;
    passeRow.querySelector('span').textContent = account.name;
    const passeSmall = passeRow.querySelector('small');
    const passeState = { pronto: 'prêmio de hoje para pegar', nada: 'nada para pegar agora', fora: 'conta fora do jogo' }[account.passe] ?? 'conferindo…';
    passeSmall.textContent = !account.enabled ? 'conta desativada' : `${account.passeAuto ? 'pega sozinho' : 'só pelo botão'} · ${passeState}`;
    passeSmall.title = passeSmall.textContent;
  });
  renderUltra(state);
  renderPasse(state);
  renderRemote(state);
  renderQuiet(state);
  renderDailies(state);
  renderGame(state);
  document.querySelectorAll('#notify-options input').forEach(input => { input.checked = state.notify[input.dataset.key] === true; input.disabled = !state.alerts; });
  document.querySelector('#memory-enabled').checked = state.memory.enabled;
  document.querySelector('#memory-limit').value = String(state.memory.limitMb);
  document.querySelector('#memory-hours').value = String(state.memory.hours);
  const format = value => value ? value.cpu.toFixed(1) + '% CPU · ' + (Number.isFinite(value.memory) ? value.memory.toFixed(0) + ' MB RAM' : 'RAM indisponível') : 'Sem processo ativo';
  document.querySelector('#usage').textContent = state.usage ? 'Total do app: ' + format(state.usage.total) + '\n' + state.usage.accounts.map((a, i) => state.accounts[i].name + ': ' + format(a)).join('\n') : 'Aguardando medição…';
  if (state.update) {
    const update = state.update;
    document.querySelector('#app-version').textContent = `v${update.version}`;
    const channel = document.querySelector('#update-channel');
    channel.value = update.channel;
    channel.disabled = ['checking','downloading','installing'].includes(update.phase);
    document.querySelector('#update-download').hidden = update.phase !== 'available';
    const waiting = update.waiting && update.phase === 'ready';
    document.querySelector('#update-status').textContent = waiting
      ? `Versão ${update.nextVersion} pronta. Reinicia sozinho assim que nenhuma conta estiver na arena do Boss, na Torre, no Místico ou no Safari.`
      : update.message + (update.phase === 'downloading' && update.percent ? ` ${update.percent}%` : '');
    document.querySelector('#update-check').hidden = ['ready','available'].includes(update.phase);
    document.querySelector('#update-check').disabled = !['idle', 'current', 'error'].includes(update.phase);
    document.querySelector('#update-install').hidden = update.phase !== 'ready' || waiting;
    document.querySelector('#update-cancel').hidden = !waiting;
    const ready = document.querySelector('#update-ready');
    ready.hidden = update.phase !== 'ready' && update.phase !== 'installing';
    ready.disabled = update.phase === 'installing' || waiting;
    ready.querySelector('.update-label').textContent = update.phase === 'installing' ? ' Reiniciando…' : waiting ? ' Aguardando' : ' Atualizar';
    ready.title = waiting ? 'Reinicia sozinho quando nenhuma conta estiver na arena do Boss, na Torre, no Místico ou no Safari. Cancele em Configurações.'
      : `Versão ${update.nextVersion} pronta. Clique para reiniciar agora (uns 30 segundos).`;
  }
  document.querySelector('header').hidden = state.headerHidden;
  const opening = state.addressOpen && !settingsOpen;
  settingsOpen = state.addressOpen;
  if (!settingsOpen) confirmAction.reset();
  settingsPanel.hidden = !settingsOpen;
  if (settingsOpen && state.sectionRequest?.serial > handledSection) {
    handledSection = state.sectionRequest.serial;
    const section = state.sectionRequest.section;
    showSection(pages.panelOf(section), true);
  } else if (opening) { showSection(pages.groups[state.page]?.[0] ?? 'identity-panel', true); }
  renderBadges(state);
  if (document.activeElement !== document.querySelector('#url')) document.querySelector('#url').value = state.url;
  const activeMode = PokeBar.activeMode(state);
  for (const id of ['ultra','passe','dailies','lives','update-ready','grid','columns','focus-mode']) { const b = document.getElementById(id); b.setAttribute('aria-label', b.title || b.textContent.trim()); }
  const canFocus = state.accounts.some(account => account.enabled && account.id < state.accountCount);
  document.querySelectorAll('#view-modes [data-mode]').forEach(button => {
    const active = button.dataset.mode === activeMode;
    button.setAttribute('aria-pressed', String(active));
    button.classList.toggle('on', active);
    if (button.dataset.mode === 'foco') button.disabled = !canFocus;
  });
  document.querySelector('#mode').textContent = PokeBar.modeLabel({ ...state, name: state.accounts[state.selected]?.name });
  state.accounts.forEach(account => {
    const card = container.children[account.id];
    const outsideMode = account.id >= state.accountCount;
    card.hidden = outsideMode;
    browserOptions.children[account.id].hidden = outsideMode;
    document.querySelectorAll('#identities .identity')[account.id].hidden = outsideMode;
    document.querySelectorAll('#account-power label')[account.id].hidden = outsideMode;
    card.querySelector('.capsule-name').textContent = String(account.id + 1).padStart(2, '0') + ' · ' + (account.hibernated ? 'Hibernada' : account.name);
    card.style.order = String(Math.max(0, state.order.indexOf(account.id)));
    const capsule = window.PokeBar.capsuleOf(account);
    for (const pulse of ['off', 'ok', 'slow', 'problem', 'busy', 'waiting']) card.classList.toggle('pulse-' + pulse, capsule.pulse === pulse);
    card.classList.toggle('attention', capsule.attention);
    const warning = { problem: '⚠ Sem sinal', waiting: '◌ Sem sinal', slow: '◷ Lento' }[capsule.pulse];
    card.querySelector('.xph').textContent = capsule.xpText + ' XP/h';
    card.querySelector('.more').title = 'Mais opções: ' + account.name;
    card.querySelector('.more').setAttribute('aria-label', card.querySelector('.more').title);
    card.querySelector('.goldh').textContent = capsule.goldText + ' Gold/h';
    card.querySelector('.select').title = [account.name, warning, capsule.title].filter(Boolean).join(' · ');
    document.querySelectorAll('#account-power label')[account.id].lastChild.textContent = account.name;
    browserOptions.children[account.id].firstChild.textContent = account.name;
    const identity = document.querySelectorAll('.identity')[account.id];
    if (!identity.contains(document.activeElement)) { identity.children[0].value = account.name; identity.children[1].value = account.color; }
    card.classList.toggle('off', !account.enabled);
    card.classList.toggle('hibernated', account.hibernated === true);
    card.querySelectorAll('button').forEach(button => { button.disabled = !account.enabled; });
    document.querySelectorAll('#account-power input')[account.id].checked = account.manualEnabled ?? account.enabled;
    card.classList.toggle('active', state.selected === account.id);
    card.querySelector('.select').setAttribute('aria-pressed', String(state.selected === account.id));
    toolRows[account.id].querySelector('.zoom').textContent = `${Math.round(account.zoom * 100)}%`;
    toolRows[account.id].querySelector('.zoom').title = `Zoom no modo ${account.zoomMode}. Clique para restaurar 100% somente neste modo.`;
    const sniperButton = toolRows[account.id].querySelector('.sniper');
    sniperButton.hidden = !state.sniper.installed || !account.sniper.enabled;
    sniperButton.classList.toggle('on', account.sniper.loaded);
    sniperButton.title = account.sniper.loaded ? `Abrir o cockpit do Rotom Sniper da ${account.name} (Ctrl+Alt+S)` : `Rotom Sniper ainda não carregou na ${account.name}`;
    sniperButton.setAttribute('aria-label', sniperButton.title);
    const mute = toolRows[account.id].querySelector('.mute');
    window.PokeIcons.setIcon({ document, slot: mute, name: account.muted ? 'mudo' : 'som' });
    mute.title = `${account.muted ? 'Ativar' : 'Silenciar'} som da Conta ${account.id + 1}`;
    mute.setAttribute('aria-label', mute.title);
    mute.setAttribute('aria-pressed', String(account.muted));
    const status = account.hibernated ? 'Hibernada por agenda' : account.health?.problem ? account.health.message : account.game?.problem || account.linkStatus || account.status;
    card.querySelector('.select').setAttribute('aria-label', [account.name, warning, capsule.xpTitle].filter(Boolean).join(' · '));
    card.querySelector('.select').title = `${account.name}: ${status}${gameLine(account.game)}`;
    card.querySelector('.status').textContent = status;
    card.querySelector('.status').title = status;
    const select = browserOptions.children[account.id].querySelector('select');
    if (!select.options.length) {
      const options = [{ id: 'default', name: 'Padrão do Windows', available: true }, ...state.browsers,
        { id: 'internal', name: 'No aplicativo (substitui o jogo)', available: true }];
      options.forEach(browser => {
        const option = document.createElement('option');
        option.value = browser.id;
        option.textContent = browser.name + (browser.available ? '' : ' — não encontrado');
        option.disabled = !browser.available;
        select.append(option);
      });
    }
    select.value = account.browser;
  });
  browserChoices = state.accounts.map(a => a.browser);
  // Cada cartão por conta leva a cor da conta, como na barra de cima.
  for (const selector of ['#sniper-accounts', '#hunt-accounts', '#auto-hunt-accounts', '#torre-accounts', '#torre-auto-accounts', '#torre-remind-accounts', '#passe-accounts', '#account-power', '#identities', '#browser-options']) {
    [...document.querySelector(selector).children].forEach((item, i) => {
      if (!state.accounts[i]) return;
      item.style.order = String(Math.max(0, state.order.indexOf(i))); // mesma ordem da grade
    });
  }
  renderAccountPage(state);
  renderMenu(state);
}
// Números ao lado de cada item do menu: o que precisa de atenção sem abrir a seção.
function renderBadges(state) {
  const active = state.accounts.filter(a => a.id < state.accountCount && a.enabled);
  const badge = (id, text, kind, title = '') => {
    const element = document.querySelector(`#badge-${id}`);
    element.textContent = text; element.className = `tab-badge${text && kind ? ` badge-${kind}` : ''}`; element.title = text ? title : '';
  };
  const problems = active.filter(a => a.health?.problem || a.game?.problem).length;
  badge('summary', problems ? String(problems) : '', 'alert', `${problems} conta${problems === 1 ? '' : 's'} precisando de atenção`);
  const lives = state.game.lives.length;
  badge('lives', lives ? String(lives) : '', 'live', lives === 1 ? '1 live oficial no ar' : `${lives} lives oficiais no ar`);
  for (const key of ['sniper', 'hunt']) {
    const wanted = active.filter(a => a[key].enabled).length, loaded = active.filter(a => a[key].enabled && a[key].loaded).length;
    const name = key === 'sniper' ? 'Rotom Sniper' : '/hunt';
    badge(key, state[key].installed && wanted ? `${loaded}/${wanted}` : '', loaded === wanted ? 'ok' : 'warn', `${name} carregado em ${loaded} de ${wanted} conta${wanted === 1 ? '' : 's'}`);
  }
  const torre = active.filter(a => a.torre.enabled || a.torreEscolha.enabled || a.torreAuto.enabled).length;
  badge('torre', torre ? String(torre) : '', 'ok', `Troca ou entrada automática ligada em ${torre} conta${torre === 1 ? '' : 's'}`);
  const dailiesPending = active.reduce((sum, a) => sum + pendingDaily(a.daily), 0);
  badge('dailies', dailiesPending ? String(dailiesPending) : '', 'warn', `${dailiesPending} diária${dailiesPending === 1 ? '' : 's'} para fazer`);
  const passeReady = active.filter(a => a.passe === 'pronto').length;
  const kw = state.kick.watch;
  const kickConnected = kw.tabs.filter(tab => tab.connected).length;
  badge('kick', !state.kick.enabled ? '' : kw.problem ? '!' : kickConnected ? String(kickConnected) : '', kw.problem ? 'alert' : 'ok', kw.problem ? kw.problem.text : `${kickConnected} aba${kickConnected === 1 ? '' : 's'} da Kick conectada${kickConnected === 1 ? '' : 's'}`);
  badge('passe', passeReady ? String(passeReady) : '', 'warn', `Prêmio do Passe para pegar em ${passeReady} conta${passeReady === 1 ? '' : 's'}`);
  const phase = state.update?.phase;
  badge('updates', ['available', 'downloading', 'ready', 'installing'].includes(phase) ? 'nova' : '', 'ok', state.update?.nextVersion ? `Versão ${state.update.nextVersion}` : 'Versão nova');
  badge('about', newsShown ? 'nova' : '', 'ok', newsShown ? 'Novidades da versão ' + newsShown.version : '');
}
function renderSniper(state) {
  const sniper = state.sniper;
  document.querySelector('#sniper-version').textContent = sniper.installed ? `v${sniper.version}` : 'não importado';
  document.querySelector('#sniper-import').textContent = sniper.installed ? 'Atualizar do navegador' : 'Importar do navegador';
  document.querySelector('#sniper-auto').checked = sniper.autoUpdate;
  document.querySelector('#sniper-remove').hidden = !sniper.installed;
  document.querySelectorAll('#sniper-panel button, #sniper-panel select').forEach(el => { if (sniper.busy) el.disabled = true; else if (!el.matches('#sniper-accounts *')) el.disabled = false; });
  const account = state.accounts[state.activeAccount];
  const open = document.querySelector('#sniper-open');
  const panelOpen = document.querySelector('#sniper-panel-open');
  open.hidden = panelOpen.hidden = !sniper.installed;
  open.disabled = panelOpen.disabled = sniper.busy || !account;
  open.classList.toggle('on', Boolean(account?.sniper.loaded));
  open.title = panelOpen.title = `Abrir o Rotom Sniper da ${account?.name ?? 'conta ativa'} (Ctrl+Alt+S)`;
  open.setAttribute('aria-label', open.title);
  open.onclick = panelOpen.onclick = () => command('sniper-cockpit', { id: account.id });
  const recentError = sniperError && Date.now() < sniperError.until ? sniperError.text : '';
  document.querySelector('#sniper-status').textContent = sniper.busy ? 'Trabalhando…' : recentError || sniper.message;
  document.querySelector('#sniper-status').classList.toggle('error', !sniper.busy && Boolean(recentError));
  const copyFrom = document.querySelector('#sniper-copy-from');
  state.accounts.forEach(account => {
    const row = document.querySelectorAll('#sniper-accounts .sniper-account')[account.id];
    const outsideMode = account.id >= state.accountCount;
    row.hidden = outsideMode || !sniper.installed;
    const input = row.querySelector('input');
    input.checked = account.sniper.enabled; input.disabled = sniper.busy;
    row.querySelector('span').textContent = account.name;
    row.querySelector('button').disabled = sniper.busy || !account.sniper.loaded;
    row.querySelector('small').textContent = !account.enabled ? 'conta desativada' : !account.sniper.enabled ? 'desligado' : account.sniper.loaded ? 'carregado' : 'aguardando';
    const option = copyFrom.options[account.id];
    option.textContent = account.name; option.hidden = outsideMode; option.disabled = !account.sniper.loaded;
  });
  document.querySelector('#sniper-accounts').closest('.card').hidden = !sniper.installed;
  document.querySelector('#sniper-copy-card').hidden = !sniper.installed || !sniper.cockpit;
}
function renderHunt(state) {
  const hunt = state.hunt;
  document.querySelector('#hunt-version').textContent = hunt.installed ? `v${hunt.version}` : 'não importada';
  document.querySelector('#hunt-import').textContent = hunt.installed ? 'Atualizar do navegador' : 'Importar do navegador';
  document.querySelector('#hunt-auto').checked = hunt.autoUpdate;
  document.querySelector('#hunt-remove').hidden = !hunt.installed;
  document.querySelectorAll('#hunt-panel button').forEach(el => { el.disabled = hunt.busy; });
  const recentError = huntError && Date.now() < huntError.until ? huntError.text : '';
  const status = document.querySelector('#hunt-status');
  status.textContent = hunt.busy ? 'Trabalhando…' : recentError || hunt.message;
  status.classList.toggle('error', !hunt.busy && Boolean(recentError));
  state.accounts.forEach(account => {
    const row = document.querySelectorAll('#hunt-accounts .sniper-account')[account.id];
    row.hidden = account.id >= state.accountCount || !hunt.installed;
    const input = row.querySelector('input');
    input.checked = account.hunt.enabled; input.disabled = hunt.busy;
    row.querySelector('span').textContent = account.name;
    row.querySelector('small').textContent = !account.enabled ? 'conta desativada' : !account.hunt.enabled ? 'desligada' : account.hunt.loaded ? 'carregada' : 'aguardando';
  });
  document.querySelector('#hunt-accounts').closest('.card').hidden = !hunt.installed;
}
// Números curtos: 12,3 mil · 1,2 mi.
const compact = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 });
const short = value => value == null ? '—' : compact.format(value);
function where(game) {
  if (!game?.place) return game?.watching === false ? 'sem vigia' : 'aguardando';
  return game.place === 'hunt' && game.hunt ? `${game.placeName}: ${game.hunt}` : game.placeName;
}
function gameLine(game) {
  if (!game) return '';
  const s = game.summary;
  return `\n${game.nick || 'Sem nick'} · ${where(game)}${s ? ` · ${short(s.xpH)} XP/h · ${short(s.goldH)} Gold/h` : ''}${game.vote ? ' · 🗳 voto disponível' : ''}`;
}
// As listas só são refeitas quando algo muda (o painel recebe estado a cada 3 s).
const drawn = {};
const changedPart = (name, value) => { const key = JSON.stringify(value); if (drawn[name] === key) return false; drawn[name] = key; return true; };
const drawHome = window.PokeHome.createView(document, (action, id) => {
  if (action === 'accounts' || (action === 'focus' && id === lastState?.selected)) return closeSettings();
  if (action === 'settings' || action === 'objectives') return command('open-section', action);
  return command(action, { id });
});
document.querySelector('#home-objectives').onclick = () => command('open-section', 'objectives');
document.querySelector('#home-all').onclick = () => command('open-section', 'activity');
function renderGame(state) {
  drawHome(state);
  reportToggle.setAttribute('aria-pressed', String(state.reportOpen));
  const reset = state.game.nextDaily;
  const today = new Date().toDateString() === new Date(reset).toDateString();
  document.querySelector('#next-reset').textContent = `Torre e prêmio do Boss renovam às 18h (${today ? 'hoje' : 'amanhã'})`;
  renderLives(state);
}
function renderLives(state) {
  const lives = state.game.lives;
  const button = document.querySelector('#lives');
  button.hidden = !lives.length;
  button.querySelector('.label').textContent = ` ${lives.length}`;
  button.title = lives.length ? `Lives oficiais no ar: ${lives.map(l => l.name).join(', ')}` : '';
  document.querySelector('#lives-count').textContent = lives.length ? `${lives.length} no ar` : 'nenhuma no ar agora';
  const active = state.accounts.filter(a => a.enabled && a.id < state.accountCount);
  if (changedPart('lives', [lives, active.map(a => [a.id, a.name, a.color])])) {
  const list = lives.map(live => {
    const row = document.createElement('div'); row.className = 'live';
    const name = document.createElement('span');
    name.textContent = `${live.platform === 'kick' ? 'Kick' : 'Twitch'} · ${live.name}${live.viewers ? ` · ${live.viewers.toLocaleString('pt-BR')} assistindo` : ''}`;
    row.append(name);
    for (const account of active) {
      const open = document.createElement('button');
      open.textContent = account.name;
      open.title = `Abrir ${live.name} no navegador da ${account.name}`;
      open.onclick = () => command('open-live', { platform: live.platform, name: live.name, id: account.id });
      row.append(open);
    }
    return row;
  });
  document.querySelector('#lives-list').replaceChildren(...list);
  }
}
document.querySelectorAll('#view-modes [data-mode]').forEach(button => {
  button.onclick = () => command('view-mode', button.dataset.mode);
});
const menu = document.querySelector('#account-menu');
const menuId = () => lastState?.accountMenu;
function renderMenu(state) {
  const id = state.accountMenu, a = state.accounts[id];
  toolRows.forEach((row, i) => {
    if (i !== id && row.parentNode !== container.children[i]) { row.hidden = true; container.children[i].append(row); }
  });
  if (!a) { if (menu.open) menu.close(); return; }
  pa('#menu-heading').textContent = 'Opções · ' + a.name;
  if (document.activeElement !== pa('#menu-name')) pa('#menu-name').value = a.name;
  if (toolRows[id].parentNode !== pa('#menu-tools')) pa('#menu-tools').append(toolRows[id]); toolRows[id].hidden = false;
  pa('#menu-left').disabled = state.order.indexOf(id) <= 0;
  pa('#menu-right').disabled = state.order.indexOf(id) >= state.order.length - 1;
  pa('#menu-light').checked = state.lightMode; pa('#menu-pin').checked = state.lightPinned[id];
  const select = pa('#menu-browser');
  if (!select.options.length) select.replaceChildren(...Array.from(browserOptions.children[id].querySelector('select').options, o => o.cloneNode(true)));
  select.value = a.browser; pa('#menu-error').textContent = message.textContent;
  if (!menu.open) menu.showModal();
}
menu.oncancel = e => { e.preventDefault(); command('account-menu', null); };
pa('#menu-close').onclick = () => command('account-menu', null);
pa('#menu-name').onchange = e => command('identity', { id: menuId(), name: e.target.value, color: lastState.accounts[menuId()].color });
for (const [side, step] of [['left', -1], ['right', 1]]) pa('#menu-' + side).onclick = () => command('order', { id: menuId(), position: lastState.order.indexOf(menuId()) + step });
pa('#menu-light').onchange = e => command('light-mode', e.target.checked);
pa('#menu-pin').onchange = e => command('light-pin', { id: menuId(), pinned: e.target.checked });
pa('#menu-browser').onchange = e => { const choices = [...browserChoices]; choices[menuId()] = e.target.value; saveBrowsers(choices); };
pa('#refresh-active').onclick = e => command('refresh-active', e.shiftKey);
pa('#mute-all').onclick = async event => {
  const button = event.currentTarget; button.disabled = true;
  try { for (const a of lastState.accounts.filter(a => a.enabled && !a.muted)) if (!await command('mute', { id: a.id })) break; }
  finally { button.disabled = false; }
};
document.querySelector('#ultra').onclick = event => { const button = event.currentTarget; button.disabled = true; command('ultra').finally(() => { button.disabled = false; }); };
function renderUltra(state) {
  const { total, on, saved, busy } = state.ultra;
  const button = document.querySelector('#ultra');
  const all = total > 0 && on + saved === total;
  // Em janelas estreitas a palavra ULTRA some (CSS) para não apertar os nomes das contas.
  const label = document.createElement('span'); label.className = 'ultra-label'; label.textContent = ' ULTRA';
  button.querySelector('.label').replaceChildren(label, busy ? ' …' : ` ${on}/${total}`);
  button.classList.toggle('on', all);
  button.setAttribute('aria-pressed', String(all));
  button.disabled = busy || total === 0;
  const pending = saved ? ` (${saved} entra${saved > 1 ? 'm' : ''} ao chegar no jogo)` : '';
  button.title = `Modo ULTRA Economia do jogo: ${on} de ${total} conta${total === 1 ? '' : 's'}${pending}. Clique para ${all ? 'desligar' : 'ligar'} em todas (${bindings.ultra}).`;
}
document.querySelector('#passe').onclick = event => { const button = event.currentTarget; button.disabled = true; command('passe').finally(() => { button.disabled = false; }); };
function renderPasse(state) {
  const { total, ready, busy } = state.passe;
  const button = document.querySelector('#passe');
  // Como no ULTRA, em janelas estreitas a palavra some e fica só o ícone com a contagem.
  const label = document.createElement('span'); label.className = 'passe-label'; label.textContent = ' Passe';
  button.querySelector('.label').replaceChildren(label, busy ? ' …' : ready ? ` ${ready}` : '');
  button.classList.toggle('on', ready > 0 && !busy);
  button.disabled = busy || total === 0;
  const names = state.accounts.filter(a => a.passe === 'pronto').map(a => a.name);
  button.title = busy ? 'Pegando o Passe nas contas…'
    : ready ? `Prêmio do Passe de Batalha para pegar: ${names.join(', ')}. Clique para pegar em todas as contas (Ctrl+Alt+P).`
      : 'Passe de Batalha: nenhum prêmio pendente agora. Clique para conferir em todas as contas (Ctrl+Alt+P).';
}
document.querySelector('#apply-all').onclick = () => saveBrowsers(Array(4).fill(browserChoices[0]));
document.querySelector('#address').onsubmit = event => {
  event.preventDefault(); command('url', document.querySelector('#url').value.trim());
};
window.poke.onState(render);
document.querySelector('#update-channel').onchange = e => command('update-channel', e.target.value);
document.querySelector('#update-download').onclick = () => command('update', 'download');
document.querySelector('#update-check').onclick = () => command('update', 'check');
document.querySelector('#update-install').onclick = () => command('update', 'install');
document.querySelector('#update-ready').onclick = () => command('update', 'install');
document.querySelector('#update-cancel').onclick = () => command('update', 'cancel-wait');
command('state');

const cmdDialog = pa('#commands-dialog'), cmdInput = pa('#commands-input'), cmdList = pa('#commands-list');
let cmdItems = [], cmdMatches = [], cmdIndex = 0, cmdBusy = false;
function drawCommands() {
  cmdMatches = window.PokeCommands.filter(cmdItems, cmdInput.value);
  cmdList.replaceChildren(...cmdMatches.map((row,i) => {
    const item = document.createElement('div');
    item.id = 'cmd-option-'+i; item.setAttribute('role','option');
    item.setAttribute('aria-selected', String(i===cmdIndex)); item.textContent = row.label;
    item.onclick = () => runCommand(row); return item;
  }));
  if (!cmdMatches.length) { cmdList.textContent = 'Nenhum comando encontrado.'; cmdInput.removeAttribute('aria-activedescendant'); }
  else { cmdInput.setAttribute('aria-activedescendant','cmd-option-'+cmdIndex); cmdList.children[cmdIndex].scrollIntoView({block:'nearest'}); }
}
async function toggleCommands() {
  if (cmdBusy || !lastState) return false;
  cmdBusy = true;
  try {
    if (!await command('command-overlay',!cmdDialog.open)) return false;
    if (cmdDialog.open) cmdDialog.close();
    else {
      cmdItems = window.PokeCommands.catalog(pages,searchRows,lastState);
      cmdInput.value=''; cmdIndex=0; cmdDialog.showModal(); drawCommands(); cmdInput.focus();
    }
    return true;
  } finally { cmdBusy=false; }
}
async function runCommand(row) {
  if (!row || !await toggleCommands()) return;
  if (row.action==='page') return row.value==='contas'?command('address',false):command('open-section',pages.rail[row.value]);
  if (row.action==='profile-preview') {
    if (await command('open-section','settings')) {
      showSection('performance',true);
      const item = [...document.querySelector('#profile-list').children].find(el => el.dataset.profile === row.value);
      if (item) { item.scrollIntoView({block:'nearest'}); item.firstChild.focus(); }
    }
    return;
  }
  if (row.action==='settings') { if(await command('open-section','settings')) showSection(row.value,true); return; }
  if (row.action==='button') return document.getElementById(row.value).click();
  return command(row.action,row.value);
}
pa('#commands-open').onclick = toggleCommands;
function performShortcut(id) {
  if (!lastState || lastState.locked || (lastState.headerHidden && id !== 'ultra')) return;
  if (id === 'palette') return toggleCommands();
  if (document.querySelector('dialog[open]')) return;
  if (id === 'collapse') {
    if (lastState.page === 'contas' && lastState.selected != null) return command('focus-collapse',!lastState.focusColumn?.collapsed);
  } else if (['grid','columns','focus','ultra'].includes(id)) document.getElementById(id === 'focus' ? 'focus-mode' : id).click();
  else if (id === 'contas') return command('address',false);
  else if (['ajustes','painel','atividade'].includes(id)) return command('open-section',pages.rail[id]);
}
window.poke.onCommandShortcut?.(performShortcut);
cmdDialog.oncancel = e => { e.preventDefault(); void toggleCommands(); };
cmdInput.oninput = () => { cmdIndex=0; drawCommands(); };
document.addEventListener('keydown',e=>{
  if (document.getElementById('setup').open) return;
  const combo = sc.chord(e.key,e.ctrlKey,e.altKey,e.shiftKey,e.metaKey);
  if (e.target.dataset?.binding) {
    if (['Tab','Control','Alt','Shift'].includes(e.key)) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); e.target.blur(); return; }
    e.preventDefault(); e.stopImmediatePropagation();
    if (!e.repeat) void saveBindings({...bindings,[e.target.dataset.binding]:combo});
    return;
  }
  const id = sc.localAction(bindings, combo);
  if(id && (!e.target.closest('input,textarea,select,[contenteditable=true]') || cmdDialog.open && id === 'palette')) {
    e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) void performShortcut(id); return;
  }
  if(!cmdDialog.open) return;
  if(!['Escape','Tab','Enter','ArrowUp','ArrowDown'].includes(e.key)) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if(e.key==='Escape') void toggleCommands();
  else if(e.key==='Enter') void runCommand(cmdMatches[cmdIndex]);
  else if(e.key==='Tab') cmdInput.focus();
  else if(cmdMatches.length) { cmdIndex=(cmdIndex+(e.key==='ArrowUp'?-1:1)+cmdMatches.length)%cmdMatches.length; drawCommands(); }
},true);
