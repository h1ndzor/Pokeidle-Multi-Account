// Prepara a tela de Lives no app sem interpretar marcação nem abrir janelas.
(() => {
  const PLATFORMS = { twitch: 'Twitch', kick: 'Kick' };
  const STATUS = { tocando: 'tocando', pausado: 'pausado', 'mudo-no-player': 'sem som no player', desconhecido: 'verificando' };
  function configFrom({ acceptedRisk, enabled, max, quality160 } = {}) {
    const risk = acceptedRisk === true;
    return { acceptedRisk: risk, enabled: risk && enabled === true,
      max: max === 2 ? 2 : 1, quality160: quality160 === true };
  }
  function viewOf(state = {}) {
    const config = configFrom(state);
    const lives = Array.isArray(state.lives)
      ? state.lives.filter(live => live && (live.platform === 'twitch' || live.platform === 'kick') && typeof live.channel === 'string')
        .map(live => ({ platform: live.platform, channel: live.channel, status: live.status }))
      : [];
    return { ...config, canUse: config.enabled, lives,
      error: typeof state.error === 'string' ? state.error : '' };
  }
  const api = { configFrom, viewOf,
    platformName: platform => PLATFORMS[platform] ?? '',
    statusText: status => STATUS[status] ?? STATUS.desconhecido };
  if (typeof module !== 'undefined') module.exports = api;
  else window.PokeLivesApp = api;
})();
