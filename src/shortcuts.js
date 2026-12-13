// Lista fechada: nenhuma sequência fornecida pela tela vira código ou nome de IPC.
(() => {
  const keys = Object.freeze({palette:'Ctrl+K', grid:'Ctrl+Alt+G', columns:'Ctrl+Alt+C', focus:'Ctrl+Alt+F',
    collapse:'Ctrl+Alt+J', painel:'Ctrl+Alt+H', contas:'Ctrl+Alt+N', atividade:'Ctrl+Alt+A',
    ajustes:'Ctrl+Alt+T', ultra:'Ctrl+Alt+U', global:'Ctrl+Alt+M'});
  const defaults = Object.freeze({...keys, enabled:false});
  function normalize(s) {
    if (typeof s !== 'string' || s.length > 22) return null;
    const parts = s.toUpperCase().split('+'), key = parts.pop();
    if (!/^[ACFGHJKMNTUVY]$/.test(key) || !parts.includes('CTRL') ||
        parts.some(p => !['CTRL','ALT','SHIFT'].includes(p)) || new Set(parts).size !== parts.length) return null;
    const chord = ['Ctrl', ...(parts.includes('ALT')?['Alt']:[]), ...(parts.includes('SHIFT')?['Shift']:[]), key].join('+');
    return chord === 'Ctrl+K' || parts.length > 1 && !['Ctrl+Shift+N','Ctrl+Shift+T','Ctrl+Shift+J','Ctrl+Shift+C','Ctrl+Shift+V'].includes(chord) ? chord : null;
  }
  function valid(p) {
    if (!p || typeof p !== 'object' || ![null,Object.prototype].includes(Object.getPrototypeOf(p)) ||
        Object.keys(p).length !== Object.keys(defaults).length || !Object.hasOwn(p,'enabled') || typeof p.enabled !== 'boolean') return false;
    const used = new Set();
    return Object.entries(keys).every(([id, def]) => {
      const c = p[id];
      if (!Object.hasOwn(p,id) || !c || c !== normalize(c) || used.has(c) || c !== def && Object.values(keys).includes(c)) return false;
      used.add(c); return true;
    });
  }
  function chord(key,ctrl,alt,shift,meta) {
    return meta ? null : normalize([...(ctrl?['Ctrl']:[]),...(alt?['Alt']:[]),...(shift?['Shift']:[]),key].join('+'));
  }
  function localAction(pref, combo) {
    return Object.keys(keys).find(id => id !== 'global' && pref[id] === combo);
  }
  const api = {keys,defaults,valid,normalize,chord,localAction, accelerator:s => normalize(s)?.replace('Ctrl','Control') || null};
  if(typeof module !== 'undefined') module.exports=api; else window.PokeShortcuts=api;
})();
