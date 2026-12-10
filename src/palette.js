window.poke.onState(({ appearance }) => {
  if (!appearance) return;
  for (const key of ['palette', 'density', 'text', 'motion'])
    document.documentElement.dataset[key] = appearance[key];
});
