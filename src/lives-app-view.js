// Prepara a tela de Lives no app sem interpretar marcação nem abrir janelas.
(() => {
  const PLATFORMS = { twitch: 'Twitch', kick: 'Kick' };
  const STATUS = { tocando: 'tocando', pausado: 'pausado', 'mudo-no-player': 'sem som no player', desconhecido: 'verificando' };
  const LOGOUT = { clearing: 'Saindo…', done: 'Pronto: logins apagados.', failed: 'Não foi possível sair. Tente de novo.' };
  const logoutStatusOf = value => value === 'clearing' || value === 'done' || value === 'failed' ? value : 'idle';
  const limit = (value, cap) => Number.isInteger(value) && value >= 0 && value <= cap ? value : 1;
  const platformName = platform => PLATFORMS[platform] ?? '';
  const statusText = status => STATUS[status] ?? STATUS.desconhecido;
  const points = value => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
  const iso = value => typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : null;
  function configFrom(value = {}) {
    const { acceptedRisk, enabled, maxTwitch, maxKick, quality160, saveData, hideChat, memoryGuard,
      autoBau, mostrarPontos, dailyKick } = value && typeof value === 'object' ? value : {};
    const risk = acceptedRisk === true;
    const on = risk && enabled === true;
    return {
      acceptedRisk: risk, enabled: on,
      maxTwitch: limit(maxTwitch, 2), maxKick: limit(maxKick, 4),
      quality160: quality160 === true, saveData: saveData === true, hideChat: hideChat === true,
      memoryGuard: memoryGuard === true,
      autoBau: on && autoBau === true, mostrarPontos: on && mostrarPontos === true,
      dailyKick: on && dailyKick === true
    };
  }
  function viewOf(state = {}) {
    const config = configFrom(state);
    const lives = Array.isArray(state.lives)
      ? state.lives.filter(live => live && (live.platform === 'twitch' || live.platform === 'kick') && typeof live.channel === 'string')
        .map(live => ({
          platform: live.platform, channel: live.channel, status: live.status,
          pontos: points(live.pontos), bauPronto: live.bauPronto === true,
          ultimoResgate: iso(live.ultimoResgate),
          erro: typeof live.erro === 'string' ? live.erro : '',
          seletorNaoEncontrado: live.seletorNaoEncontrado === true
        }))
      : [];
    return { ...config, canUse: config.enabled, lives,
      logoutStatus: logoutStatusOf(state.logoutStatus),
      memoryWarning: state.memoryWarning === true,
      error: typeof state.error === 'string' ? state.error : '' };
  }
  // Lista das lives abertas. A lista só é recriada quando o conjunto/ordem muda;
  // o foco do teclado num botão Fechar/Recarregar volta ao botão equivalente.
  function createLivesListView({ document, command }) {
    const cells = new Map();
    let rowKey = '';
    const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
    const liveKeyOf = live => live.platform + ':' + live.channel;
    const channelText = live => platformName(live.platform) + ' · ' + live.channel;
    function actionButton(label, action, live) {
      const button = document.createElement('button');
      button.type = 'button'; button.textContent = label;
      button.setAttribute('aria-label', label + ' live: ' + channelText(live));
      button.onclick = () => command(action, { platform: live.platform, channel: live.channel });
      return button;
    }
    function render(list, lives) {
      const key = lives.map(liveKeyOf).join('|');
      if (key !== rowKey) {
        const active = document.activeElement;
        let focused = null;
        for (const [liveKey, cell] of cells) {
          if (active === cell.close) focused = { liveKey, action: 'close' };
          else if (active === cell.reload) focused = { liveKey, action: 'reload' };
        }
        rowKey = key;
        cells.clear();
        const rows = lives.map(live => {
          const row = document.createElement('div'); row.className = 'lives-app-row';
          const info = document.createElement('div'); info.className = 'lives-app-info';
          const channel = document.createElement('strong'); channel.className = 'lives-app-channel';
          channel.textContent = channelText(live);
          const status = document.createElement('span'); status.className = 'lives-app-status';
          status.textContent = statusText(live.status);
          const details = document.createElement('div'); details.className = 'lives-app-details';
          const points = document.createElement('span'); points.className = 'lives-app-points';
          const bau = document.createElement('span'); bau.className = 'lives-app-bau';
          const resgate = document.createElement('span'); resgate.className = 'lives-app-resgate';
          const missing = document.createElement('span'); missing.className = 'lives-app-missing';
          missing.textContent = 'recompensa não encontrada';
          missing.title = 'O app não achou o botão da recompensa nas últimas buscas.';
          missing.hidden = !live.seletorNaoEncontrado;
          details.append(points, bau, resgate, missing);
          const error = document.createElement('span'); error.className = 'lives-app-live-error';
          error.setAttribute('role', 'status');
          info.append(channel, status, details, error);
          const actions = document.createElement('div'); actions.className = 'lives-app-actions';
          const close = actionButton('Fechar', 'lives-app-close', live);
          const reload = actionButton('Recarregar', 'lives-app-reload', live);
          actions.append(close, reload);
          row.append(info, actions);
          cells.set(liveKeyOf(live), { status, points, bau, resgate, missing, error, close, reload });
          return row;
        });
        list.replaceChildren(...rows);
        if (focused) {
          const cell = cells.get(focused.liveKey);
          const target = cell ? cell[focused.action] : null;
          if (target) target.focus();
          else if (typeof list.focus === 'function') list.focus();
        }
      }
      for (const live of lives) {
        const cell = cells.get(liveKeyOf(live));
        if (!cell) continue;
        setText(cell.status, statusText(live.status));
        setText(cell.points, pointsText(live.pontos));
        setText(cell.bau, live.bauPronto ? 'baú pronto' : '');
        cell.bau.hidden = !live.bauPronto;
        const time = timeText(live.ultimoResgate);
        setText(cell.resgate, time ? 'último resgate: ' + time : '');
        cell.resgate.hidden = !time;
        cell.missing.hidden = !live.seletorNaoEncontrado;
        setText(cell.error, live.erro);
        cell.error.hidden = !live.erro;
      }
    }
    return { render };
  }

  function pointsText(value) {
    const n = points(value);
    return n === null ? '—' : String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' pontos';
  }
  function timeText(value) {
    const text = iso(value);
    if (!text) return '';
    const date = new Date(text);
    return String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0');
  }
  const api = { configFrom, viewOf, createLivesListView, pointsText, timeText,
    logoutText: status => LOGOUT[status] ?? '',
    platformName, statusText };
  if (typeof module !== 'undefined') module.exports = api;
  else window.PokeLivesApp = api;
})();
