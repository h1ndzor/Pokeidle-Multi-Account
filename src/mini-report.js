// Modelo puro da faixa mini: não expõe nomes e nunca transforma ausência em zero ou NaN.
(() => {
  const node = typeof module !== 'undefined' && module.exports;
  const format = node ? require('./format') : window.PokeFormat;
  const MINI_HEIGHT = 28;
  const PULSE_LABELS = Object.freeze({ ok: 'Em caça', waiting: 'Aguardando dados', slow: 'Lenta', problem: 'Problema', busy: 'Ocupada', off: 'Desligada' });
  const valid = value => Number.isFinite(value) && value >= 0;
  const abbreviated = value => valid(value) ? format.compact(value) || '—' : '—';
  const full = value => valid(value) ? format.full(value) : '—';
  const memoryText = value => valid(value) ? 'RAM ' + abbreviated(Math.round(value)) + ' MB' : 'RAM —';
  function sumOf(accounts, key) {
    const values = accounts.map(account => account?.[key]).filter(valid);
    return values.length ? values.reduce((total, value) => total + value, 0) : null;
  }
  function miniReportOf({ accounts, totalMb, privacy } = {}) {
    const rows = (Array.isArray(accounts) ? accounts : []).filter(account => Number.isInteger(account?.id) && account.id >= 0 && account.id < 4);
    const privateMode = privacy === true;
    return {
      private: privateMode,
      accounts: privateMode ? [] : rows.map(account => {
        const pulse = Object.hasOwn(PULSE_LABELS, account.pulse) ? account.pulse : 'waiting';
        return {
          id: account.id,
          number: String(account.id + 1).padStart(2, '0'),
          pulse,
          state: PULSE_LABELS[pulse],
          problem: typeof account.problem === 'string' ? account.problem.slice(0, 120) : '',
          xpH: abbreviated(account.xpH), goldH: abbreviated(account.goldH),
          xpFull: full(account.xpH), goldFull: full(account.goldH)
        };
      }),
      totals: {
        xpH: abbreviated(sumOf(rows, 'xpH')),
        goldH: abbreviated(sumOf(rows, 'goldH')),
        ram: memoryText(totalMb)
      }
    };
  }
  // A largura acompanha 0–4 lugares da grade; normalizeBounds ainda limita ao monitor disponível.
  function miniWidth(count) {
    const places = Number.isInteger(count) ? Math.max(0, Math.min(4, count)) : 4;
    return Math.max(260, 126 + places * 140);
  }
  const api = { MINI_HEIGHT, PULSE_LABELS, abbreviated, memoryText, miniReportOf, miniWidth };
  if (node) module.exports = api;
  else window.PokeMiniReport = api;
})();
