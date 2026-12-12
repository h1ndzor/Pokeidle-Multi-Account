// Liga a página isolada à ponte restrita do relatório.
const view = window.PokeReport.createReportView({
  document, format: window.PokeFormat, miniReport: window.PokeMiniReport,
  onFocus: id => window.poke.command('report-focus', id).catch(() => {}),
  onOpen: () => window.poke.command('report-open').catch(() => {}),
  onMode: mini => window.poke.command('report-mini', mini).catch(() => {})
});
window.poke.onState(report => view.render(report));
