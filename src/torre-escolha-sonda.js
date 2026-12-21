// Só lê a janela do jogo, no mundo isolado da conta. Nunca devolve texto livre,
// IDs ou o conteúdo do painel. A raiz é reutilizada pelo jogo; a arte é nova.
function nextPanel() {
  if (location.origin !== 'https://pokeidle.io') return null;
  const root = document.querySelector('#recompensa');
  if (!root) return null;
  const seen = globalThis.towerProbeSeen ??= new WeakSet();
  return new Promise(resolve => {
    const observer = new MutationObserver(inspect);
    globalThis.stopTowerProbe = () => { observer.disconnect(); resolve(null); };
    function inspect() {
      if (!root.matches('.rc-torre-escolha[aria-hidden="false"]:not(.hidden)')) return;
      const art = root.querySelector('#rc-arte .trr-esc');
      if (!art || seen.has(art)) return;
      seen.add(art);
      observer.disconnect();
      const prazo = root.querySelector('.trr-esc-prazo')?.textContent ?? '';
      // Nas três traduções do jogo o contador antecede " s;" (antes da opção/nome).
      const match = /^[^;:\d]*(\d{1,2})\s+s;/.exec(prazo);
      const floor = root.querySelector('#rc-lead')?.textContent?.match(/^(?:Chefe derrotado! |Boss defeated! |¡Jefe derrotado! )?(?:Andar (\d+) limpo|Floor (\d+) cleared|Piso (\d+) limpio)$/i);
      const ok = root.querySelector('#rc-ok'), rect = ok?.getBoundingClientRect?.();
      const selected = art.querySelectorAll('.trr-esc-op.sel');
      const targets = [...art.querySelectorAll('button.trr-esc-pk[data-pk]')];
      const keys = targets.map(el => el.closest('.trr-esc-op')?.dataset.op + ':' + el.dataset.pk);
      resolve({
        topo: !!rect && rect.width > 0 && rect.height > 0 && ok.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)),
        alvosUnicos: new Set(keys).size === keys.length,
        inicial: selected.length === 1 && selected[0].dataset.op === (art.classList.contains('trr-esc-chefe') ? 'cura' : 'dano') &&
          !art.querySelectorAll('.trr-esc-pk.sel').length,
        andar: floor ? Number(floor[1] || floor[2] || floor[3]) : null,
        tipo: art.classList.contains('trr-esc-chefe') ? 'chefe' : art.classList.contains('trr-esc-comum') ? 'comum' : null,
        cartoes: art.querySelectorAll('.trr-esc-op[data-op]').length,
        alvos: art.querySelectorAll('button.trr-esc-pk[data-pk]').length,
        segundos: match ? Number(match[1]) : null
      });
    }
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'aria-hidden'] });
    inspect();
  });
}

async function probePanels({ read, current, fields, log }) {
  while (current()) {
    let panel;
    try { panel = await read('(' + nextPanel.toString() + ')()'); } catch { return; }
    if (!current() || !panel) return;
    const tipo = ['chefe', 'comum'].includes(panel.tipo) ? panel.tipo : 'desconhecido';
    const count = n => Number.isSafeInteger(n) && n >= 0 && n <= 100 ? n : '?';
    const f = fields() ?? {};
    const presentes = ['andar', 'ate', 'equipe', 'aoe', 'relogio', 'calibrado'].map(k => k + '=' + (f[k] === true)).join(' ');
    const segundos = count(panel.segundos);
    log('torre-escolha', tipo + '; ' + presentes + '; cartões=' + count(panel.cartoes) + '; alvos=' + count(panel.alvos)
      + '; segundos=' + segundos + '; andarDOM=' + count(panel.andar) + '; andarEstado=' + count(f.andarEstado) + '; tipoEstado=' + (['chefe','comum'].includes(f.tipoEstado) ? f.tipoEstado : '?') + '; segundosEstado=' + count(f.segundosEstado) + '; topo=' + (panel.topo === true) + '; seleçãoInicial=' + (panel.inicial === true) + '; alvosÚnicos=' + (panel.alvosUnicos === true) + '; omissão=' + (segundos === '?' ? 'prazo ilegível' : 'sondagem somente leitura'));
  }
}

module.exports = { nextPanel, probePanels };
