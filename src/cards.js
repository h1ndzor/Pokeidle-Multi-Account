// Liga os cartões à ponte restrita de foco da conta.
const view = PokeCards.createCardView({
  document, format: PokeFormat,
  onFocus: id => window.poke.command('light-focus', id).catch(() => {})
});
window.poke.onState(({ cards }) => view.render(cards));
