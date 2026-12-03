// Processo de interface: desenha os botões e envia comandos ao main.js.
const container = document.querySelector('#accounts');
const message = document.querySelector('#message');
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
  card.innerHTML = `<div class="controls"><button class="select">Conta ${id + 1}</button><button class="minus" aria-label="Diminuir zoom da conta ${id + 1}">−</button><button class="zoom" title="Restaurar zoom para 100%">100%</button><button class="plus" aria-label="Aumentar zoom da conta ${id + 1}">+</button><button class="refresh" aria-label="Recarregar conta ${id + 1}">↻</button></div><small class="status">Carregando…</small>`;
  card.querySelector('.select').onclick = () => command('focus', { id });
  const sniperButton = document.createElement('button');
  sniperButton.className = 'sniper';
  sniperButton.textContent = '🎯';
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
document.querySelector('#economy').onchange = event => command('economy', event.target.checked);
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
for (let id = 0; id < 4; id++) {
  const form = document.createElement('form'); form.className = 'identity';
  const name = document.createElement('input'); name.maxLength = 24; name.required = true; name.setAttribute('aria-label', 'Nome da conta ' + (id + 1));
  const color = document.createElement('input'); color.type = 'color'; color.setAttribute('aria-label', 'Cor da conta ' + (id + 1));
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
function render(state) {
  document.querySelector('#account-count').value = String(state.accountCount);
  document.documentElement.style.setProperty('--account-count', state.accountCount);
  document.querySelector('#health-alerts').checked = state.alerts;
  document.querySelector('#health-recover').checked = state.autoRecover;
  document.querySelector('#health-status').textContent = state.accounts.map(a => a.name + ': ' + (a.health ? a.health.message + (a.health.nextRetry ? ' · próxima tentativa às ' + new Date(a.health.nextRetry).toLocaleTimeString() : '') + (a.health.attempts ? ' · tentativas: ' + a.health.attempts + '/3' : '') : 'Desativada')).join('\n');
  document.querySelector('#economy').checked = state.economy;
  document.querySelector('#keep-awake').checked = state.keepAwake;
  renderSniper(state);
  renderUltra(state);
  const format = value => value ? value.cpu.toFixed(1) + '% CPU · ' + value.memory.toFixed(0) + ' MB RAM' : 'Sem processo ativo';
  document.querySelector('#usage').textContent = state.usage ? 'Total do app: ' + format(state.usage.total) + '\n' + state.usage.accounts.map((a, i) => state.accounts[i].name + ': ' + format(a)).join('\n') : 'Aguardando medição…';
  if (state.update) {
    const update = state.update;
    document.querySelector('#app-version').textContent = `v${update.version}`;
    document.querySelector('#update-status').textContent = update.message + (update.phase === 'downloading' ? ` ${update.percent}%` : '');
    document.querySelector('#update-check').disabled = !['idle', 'current', 'available', 'error'].includes(update.phase);
    document.querySelector('#update-download').hidden = update.phase !== 'available';
    document.querySelector('#update-install').hidden = update.phase !== 'ready';
    document.querySelector('#settings').textContent = ['available', 'ready'].includes(update.phase) ? 'Configurações •' : 'Configurações';
  }
  document.querySelector('header').hidden = state.headerHidden;
  document.querySelector('header').classList.toggle('expanded', state.addressOpen);
  document.querySelector('#settings-panel').hidden = !state.addressOpen;
  document.querySelector('#settings').setAttribute('aria-expanded', String(state.addressOpen));
  if (document.activeElement !== document.querySelector('#url')) document.querySelector('#url').value = state.url;
  const gridLabel = state.accountCount === 3 ? '3 contas · três colunas' : '4 contas · grid 2 × 2';
  document.querySelector('#mode').textContent = state.selected === null ? gridLabel : `${state.accounts[state.selected].name} ampliada`;
  state.accounts.forEach(account => {
    const card = container.children[account.id];
    const outsideMode = account.id >= state.accountCount;
    card.hidden = outsideMode;
    browserOptions.children[account.id].hidden = outsideMode;
    document.querySelectorAll('#identities .identity')[account.id].hidden = outsideMode;
    document.querySelectorAll('#account-power label')[account.id].hidden = outsideMode;
    card.querySelector('.select').textContent = account.name;
    card.style.setProperty('--account-color', account.color);
    card.classList.toggle('attention', account.health?.problem === true);
    document.querySelectorAll('#account-power label')[account.id].lastChild.textContent = account.name;
    browserOptions.children[account.id].firstChild.textContent = account.name;
    const identity = document.querySelectorAll('.identity')[account.id];
    if (!identity.contains(document.activeElement)) { identity.children[0].value = account.name; identity.children[1].value = account.color; }
    card.classList.toggle('off', !account.enabled);
    card.querySelectorAll('button').forEach(button => { button.disabled = !account.enabled; });
    document.querySelectorAll('#account-power input')[account.id].checked = account.enabled;
    card.classList.toggle('active', state.selected === account.id);
    card.querySelector('.select').setAttribute('aria-pressed', String(state.selected === account.id));
    card.querySelector('.zoom').textContent = `${Math.round(account.zoom * 100)}%`;
    card.querySelector('.zoom').title = `Zoom no modo ${account.zoomMode}. Clique para restaurar 100% somente neste modo.`;
    const sniperButton = card.querySelector('.sniper');
    sniperButton.hidden = !state.sniper.installed || !account.sniper.enabled;
    sniperButton.classList.toggle('on', account.sniper.loaded);
    sniperButton.title = account.sniper.loaded ? `Abrir o cockpit do Rotom Sniper da ${account.name} (Ctrl+Alt+S)` : `Rotom Sniper ainda não carregou na ${account.name}`;
    sniperButton.setAttribute('aria-label', sniperButton.title);
    const mute = card.querySelector('.mute');
    mute.textContent = account.muted ? '🔇' : '🔊';
    mute.title = `${account.muted ? 'Ativar' : 'Silenciar'} som da Conta ${account.id + 1}`;
    mute.setAttribute('aria-label', mute.title);
    mute.setAttribute('aria-pressed', String(account.muted));
    const status = account.health?.problem ? account.health.message : account.linkStatus || account.status;
    card.querySelector('.select').title = `${account.name}: ${status}`;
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
}
function renderSniper(state) {
  const sniper = state.sniper;
  document.querySelector('#sniper-version').textContent = sniper.installed ? `v${sniper.version}` : 'não importado';
  document.querySelector('#sniper-import').textContent = sniper.installed ? 'Atualizar do navegador' : 'Importar do navegador';
  document.querySelector('#sniper-auto').checked = sniper.autoUpdate;
  document.querySelector('#sniper-remove').hidden = !sniper.installed;
  document.querySelectorAll('#sniper-panel button, #sniper-panel select').forEach(el => { if (sniper.busy) el.disabled = true; else if (!el.matches('#sniper-accounts *')) el.disabled = false; });
  const recentError = sniperError && Date.now() < sniperError.until ? sniperError.text : '';
  document.querySelector('#sniper-status').textContent = sniper.busy ? 'Trabalhando…' : recentError || sniper.message;
  document.querySelector('#sniper-status').classList.toggle('error', !sniper.busy && Boolean(recentError));
  const copyFrom = document.querySelector('#sniper-copy-from');
  state.accounts.forEach(account => {
    const row = document.querySelectorAll('.sniper-account')[account.id];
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
  copyFrom.closest('.sniper-actions').hidden = !sniper.installed || !sniper.cockpit;
}
document.querySelector('#grid').onclick = () => command('grid');
document.querySelector('#ultra').onclick = event => { const button = event.currentTarget; button.disabled = true; command('ultra').finally(() => { button.disabled = false; }); };
function renderUltra(state) {
  const { total, on, saved, busy } = state.ultra;
  const button = document.querySelector('#ultra');
  const all = total > 0 && on + saved === total;
  // Em janelas estreitas a palavra ULTRA some (CSS) para não apertar os nomes das contas.
  const label = document.createElement('span'); label.className = 'ultra-label'; label.textContent = ' ULTRA';
  if (busy) button.replaceChildren('⚡', label, ' …'); else button.replaceChildren('⚡', label, ` ${on}/${total}`);
  button.classList.toggle('on', all);
  button.setAttribute('aria-pressed', String(all));
  button.disabled = busy || total === 0;
  const pending = saved ? ` (${saved} entra${saved > 1 ? 'm' : ''} ao chegar no jogo)` : '';
  button.title = `Modo ULTRA Economia do jogo: ${on} de ${total} conta${total === 1 ? '' : 's'}${pending}. Clique para ${all ? 'desligar' : 'ligar'} em todas (Ctrl+Alt+U).`;
}
document.querySelector('#settings').onclick = () => command('address');
document.querySelector('#apply-all').onclick = () => saveBrowsers(Array(4).fill(browserChoices[0]));
document.querySelector('#address').onsubmit = event => {
  event.preventDefault(); command('url', document.querySelector('#url').value.trim());
};
window.poke.onState(render);
document.querySelector('#update-check').onclick = () => command('update', 'check');
document.querySelector('#update-download').onclick = () => command('update', 'download');
document.querySelector('#update-install').onclick = () => command('update', 'install');
command('state');
