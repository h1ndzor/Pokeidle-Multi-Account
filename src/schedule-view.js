// Os rascunhos ficam na tela até salvar; atualizações de métricas não refazem os campos.
(() => {
  const el = (tag,text) => { const node = document.createElement(tag); if (text) node.textContent = text; return node; };
  const days = ['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
  function field(text,input) {
    const label = el('label'); label.append(input,document.createTextNode(text)); return label;
  }
  function button(text,action) {
    const b = el('button',text); b.type = 'button'; b.onclick = action; return b;
  }
  function editor(id,send) {
    const details=el('details'), title=el('summary'), form=el('form'), toggle=el('input'), ranges=el('div');
    const note=el('small'); note.setAttribute('role','status');
    const save=el('button','Salvar agenda'); save.type='submit';
    toggle.type='checkbox';
    const add=button('Adicionar faixa',()=>append({days:[1,2,3,4,5],start:'08:00',end:'18:00'}));
    const actions=el('div'); actions.className='agenda-actions'; actions.append(add,save);
    form.append(field('Ativar agenda desta conta',toggle),ranges,actions,note); details.append(title,form);
    const read=new Map();
    function append(r) {
      const box=el('fieldset'), legend=el('legend','Faixa de atividade'), week=el('div'), times=el('div');
      week.className='agenda-week'; times.className='agenda-actions';
      const inputs=days.map((day,d)=>{
        const input=el('input'); input.type='checkbox'; input.checked=r.days.includes(d);
        week.append(field(day,input)); return input;
      });
      const clocks=['start','end'].map((key,i)=>{
        const input=el('input'); input.type='time'; input.required=true; input.value=r[key];
        const label=el('label',i?'Fim ':'Início ');label.append(input);times.append(label);return input;
      });
      times.append(button('Remover',()=>{read.delete(box);box.remove();add.disabled=false;}));
      box.append(legend,week,times); ranges.append(box);
      read.set(box,()=>({days:inputs.flatMap((v,i)=>v.checked?[i]:[]),start:clocks[0].value,end:clocks[1].value}));
      add.disabled=read.size>=8;
    }
    form.onsubmit=async e=>{
      e.preventDefault();const pref={enabled:toggle.checked,ranges:[...read.values()].map(fn=>fn())};
      if (pref.enabled && !pref.ranges.length) {note.textContent='Adicione uma faixa para ativar.';return;}
      if (pref.ranges.some(r=>!r.days.length || r.start===r.end)) {note.textContent='Escolha ao menos um dia e horários diferentes em cada faixa.';return;}
      save.disabled=true;
      try {note.textContent=await send('schedule-save',{id,pref})?'Agenda salva.':'Não foi possível salvar.';} finally {save.disabled=false;}
    };
    let signature='';
    return {details,render(account,pref,count){
      details.hidden=id>=count;
      title.textContent=account.name+' · '+(account.hibernated?'Hibernada por agenda':pref.enabled?'Agenda ativa':'Agenda desligada');
      const next=JSON.stringify(pref);
      if(next!==signature){signature=next;toggle.checked=pref.enabled;ranges.replaceChildren();read.clear();add.disabled=false;pref.ranges.forEach(append);}
    }};
  }
  const editors=[];
  window.renderSchedule=(state,send)=>{
    for(const a of state.accounts){
      if(!editors[a.id]){editors[a.id]=editor(a.id,send);document.querySelector('#schedule-list').append(editors[a.id].details);}
      editors[a.id].render(a,state.schedules?.[a.id] || {enabled:false,ranges:[]},state.accountCount);
    }
  };
})();
