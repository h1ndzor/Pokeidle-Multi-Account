// Catálogo local: nenhum texto digitado vira nome ou argumento IPC.
(() => {
  const fold = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
  function catalog(pages, describe, state) {
    const rows = [], add = (label, action, value, keywords='') => rows.push({label,action,value,keywords});
    for (const [page,label] of Object.entries(pages.labels)) add(label,'page',page);
    for (const id of pages.groups.ajustes) {
      const labels = describe(id).map(row => row.label);
      add('Ajustes · '+labels[0],'settings',id,labels.join(' '));
    }
    for (const mode of ['grid','colunas','foco']) add('Visão · '+mode,'view-mode',mode);
    for (const a of state.accounts.filter(a=>a.enabled)) add('Ampliar conta '+String(a.id+1).padStart(2,'0'),'report-focus',a.id);
    for (const [id,label] of [['ultra','ULTRA'],['passe','Passe'],['mute-all','Silenciar todas']]) add(label,'button',id);
    if (state.sniper?.installed) add('Rotom Sniper: abrir painel','button','sniper-open','mira');
    add('Relatório flutuante','report-toggle');
    add(state.miniReport?'Relatório · modo normal':'Relatório · modo mini','report-mini',!state.miniReport,'faixa flutuante');
    for (const [name,key,action] of [['trilho','rail','rail-collapse'],['coluna do Foco','focusColumn','focus-collapse']])
      add((state[key]?.collapsed?'Expandir ':'Recolher ')+name,action,!state[key]?.collapsed);
    for (const [key,label] of [['gelo','Gelo'],['brasa','Brasa'],['nevoa','Névoa']]) add('Paleta · '+label,'set-palette',key);
    for (const {id} of state.performanceProfiles || []) add('Perfil · '+id,'profile-preview',id,'desempenho');
    return rows;
  }
  function filter(rows, query) {
    const q=fold(query), score=r=>fold(r.label)===q?0:fold(r.label).startsWith(q)?1:fold(r.label).includes(q)?2:fold(r.keywords).includes(q)?3:4;
    return rows.filter(r=>score(r)<4).sort((a,b)=>score(a)-score(b));
  }
  const api={catalog,filter};
  if(typeof module!=='undefined') module.exports=api; else window.PokeCommands=api;
})();
