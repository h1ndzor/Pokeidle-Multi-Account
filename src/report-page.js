// Liga a página isolada à ponte restrita do relatório.
const view = window.PokeReport.createReportView({
  document, format: window.PokeFormat, icons: window.PokeIcons,
  onFocus: id => window.poke.command('report-focus', id).catch(() => {})
});
window.poke.onState(report => view.render(report));
