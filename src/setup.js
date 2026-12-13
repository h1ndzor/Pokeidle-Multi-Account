(() => {
// Arquivo antigo sem marca: não interromper quem já usa o aplicativo.
function completed(exists, saved) {
  return exists && saved?.setupDone !== false;
}

function draft(state) {
  const active = state.accounts.filter(a => a.id < state.accountCount && a.manualEnabled);
  const rest = state.accounts.filter(a => !active.includes(a));
  return {
    count: active.length || 1,
    order: [...active, ...rest].map(a => a.id),
    names: state.accounts.map(a => a.name),
    alerts: state.alerts,
    profile: state.profile
  };
}

// Reusar os comandos normais, sem criar uma segunda via de gravação em lote.
function changes(state, data) {
  const ids = data.order.slice(0, data.count);
  const result = [];
  const count = ids.includes(3) ? 4 : data.count === 3 && state.accounts[3].manualEnabled ? 3 : state.accountCount;
  if (count !== state.accountCount) result.push(['account-count', count]);
  for (const enabled of [true, false]) {
    for (const a of state.accounts) {
      if (a.id >= count || ids.includes(a.id) !== enabled) continue;
      if (a.manualEnabled !== enabled && !(a.id === 3 && count !== state.accountCount))
        result.push(['enabled', {id:a.id, enabled}]);
      const name = data.names[a.id].trim();
      if (enabled && name !== a.name) result.push(['identity', {id:a.id, name, color:a.color}]);
    }
  }
  if (data.alerts !== state.alerts)
    result.push(['health-options', {alerts:data.alerts, autoRecover:state.autoRecover}]);
  if (data.profile && data.profile !== state.profile) result.push(['profile-apply', data.profile]);
  return result;
}
const setupApi = { completed, draft, changes };
if (typeof module !== 'undefined') module.exports = setupApi;
else window.PokeSetup = setupApi;
})();
