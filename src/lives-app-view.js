// Prepara a tela de Lives no app sem interpretar marcação nem abrir janelas.
(() => {
  const PLATFORMS = { twitch: 'Twitch', kick: 'Kick' };
  const STATUS = { tocando: 'tocando', pausado: 'pausado', 'mudo-no-player': 'sem som no player', desconhecido: 'verificando' };
  const LOGOUT = { clearing: 'Saindo…', done: 'Pronto: logins apagados.', failed: 'Não foi possível sair. Tente de novo.' };
  const logoutStatusOf = value => value === 'clearing' || value === 'done' || value === 'failed' ? value : 'idle';
  const limit = (value, cap) => Number.isInteger(value) && value >= 0 && value <= cap ? value : 1;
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
          erro: typeof live.erro === 'string' ? live.erro : ''
        }))
      : [];
    return { ...config, canUse: config.enabled, lives,
      logoutStatus: logoutStatusOf(state.logoutStatus),
      memoryWarning: state.memoryWarning === true,
      error: typeof state.error === 'string' ? state.error : '' };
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
  const api = { configFrom, viewOf, pointsText, timeText,
    logoutText: status => LOGOUT[status] ?? '',
    platformName: platform => PLATFORMS[platform] ?? '',
    statusText: status => STATUS[status] ?? STATUS.desconhecido };
  if (typeof module !== 'undefined') module.exports = api;
  else window.PokeLivesApp = api;
})();
