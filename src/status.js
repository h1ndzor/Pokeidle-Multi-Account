// Exibe somente os totais publicados pelo processo principal, sem relógio próprio.
const report = document.querySelector('#report');
report.addEventListener('click', () => window.poke.command('report-toggle'));
window.poke.onState(state => {
  for (const [id, label] of Object.entries(window.PokeChrome.statusLabels(state, window.PokeFormat))) {
    document.getElementById(id).textContent = label;
  }
  report.setAttribute('aria-pressed', String(state.reportOpen));
});
