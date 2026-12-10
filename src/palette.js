// Atualiza o tema desta superfície sem consultar outras views.
window.poke.onState(state => { document.documentElement.dataset.palette = state.appearance?.palette ?? 'gelo'; });
