// Prepara os controles e os sinais da vigia sem interpretar conteúdo da página.
(() => {
  const format = typeof module !== 'undefined' ? require('./format') : window.PokeFormat;
  const errors = new Map([
    ['', ''], ['nao-conectado', 'Entre na Twitch para assistir.'],
    ['canal-invalido', 'Use de 3 a 25 letras, números ou _ no canal.'],
    ['risco-nao-aceito', 'Aceite o risco e ligue a Twitch para assistir.'],
    ['leitura-falhou', 'Não foi possível ler os sinais da live.']
  ]);
  const messageOf = error => errors.get(error) ?? 'Erro desconhecido na Twitch.';
  function configFrom({ acceptedRisk, enabled, channel, autoClaim } = {}) {
    return { acceptedRisk: acceptedRisk === true, enabled: acceptedRisk === true && enabled === true,
      autoClaim: acceptedRisk === true && enabled === true && autoClaim === true,
      channel: typeof channel === 'string' && /^[a-zA-Z0-9_]{3,25}$/.test(channel) ? channel.toLowerCase() : '' };
  }
  function viewOf(state = {}) {
    const config = configFrom(state);
    const yes = value => value === true ? 'Sim' : 'Não';
    return { ...config, canLogin: config.enabled, canLogout: state.connected === true,
      canWatch: state.watching === true || Boolean(config.enabled && state.connected && config.channel),
      watchAction: state.watching ? 'stop' : 'start', watchLabel: state.watching ? 'Parar' : 'Assistir',
      status: [yes(state.connected), yes(state.watching), yes(state.playing),
        Number.isFinite(state.points) ? format.full(state.points) : '—', yes(state.claimable),
        Number.isFinite(state.lastReadAt) ? new Date(state.lastReadAt).toLocaleTimeString('pt-BR') : '—',
        format.full(state.claims ?? 0), Number.isFinite(state.lastClaimAt) ? new Date(state.lastClaimAt).toLocaleTimeString('pt-BR') : '—'],
      error: messageOf(state.error ?? '') };
  }
  const api = { messageOf, viewOf, configFrom };
  if (typeof module !== 'undefined') module.exports = api;
  else window.PokeTwitch = api;
})();
