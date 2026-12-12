// Dias civis locais; o envio sempre descreve dias já fechados.
const defaults = { daily:false, weekly:false, hour:22 };
function validPref(p) {
  try { return !!p && Object.keys(p).length === 3 && Object.keys(defaults).every(k => Object.hasOwn(p,k)) &&
    typeof p.daily === 'boolean' && typeof p.weekly === 'boolean' && Number.isInteger(p.hour) && p.hour >= 0 && p.hour < 24; } catch { return false; }
}
const day = d => [d.getFullYear(),d.getMonth()+1,d.getDate()].map(n=>String(n).padStart(2,'0')).join('-');
const move = (d,n) => new Date(d.getFullYear(),d.getMonth(),d.getDate()+n);
function period(now,weekly,hour) {
  let end = move(now, now.getHours()<hour ? -1 : 0);
  if (weekly) end = move(end,-end.getDay());
  return Array.from({length:weekly?7:1},(_,i)=>day(move(end,i-(weekly?7:1))));
}
const max = Math.floor(Number.MAX_SAFE_INTEGER/64);
const number = n => Number.isSafeInteger(n) && n>=0 && n<=max;
const blank = ()=>Array.from({length:4},()=>[null,null,0,0,0]); // XP, gold, abates, shinies, milissegundos
const dateKey = k => typeof k==='string' && /^\d{4}-\d\d-\d\d$/.test(k) && day(new Date(k+'T12:00:00'))===k;
function valid(s) {
  return s && Object.keys(s).sort().join(',')==='daily,days,weekly' && [s.daily,s.weekly].every(x=>x===null||dateKey(x)) &&
    s.days && typeof s.days==='object' && !Array.isArray(s.days) && Object.keys(s.days).length<=16 &&
    Object.entries(s.days).every(([k,rows])=>dateKey(k)&&Array.isArray(rows)&&rows.length===4&&rows.every(r=>Array.isArray(r)&&r.length===5&&r.every((v,i)=>number(v)||i<2&&v===null)));
}
function format(days, keys, privacy,count) {
  const rows=blank(), total=[null,null,null,null,null];
  for(const k of keys) if(days[k]) days[k].forEach((r,i)=>r.forEach((v,j)=>{if(v!==null) rows[i][j]=(rows[i][j]??0)+v;}));
  const observed=keys.some(k=>days[k]);
  const show=r=>r.map((v,i)=>[ 'XP','gold','abates','shinies','ligado'][i]+': '+(v===null||!observed?'indisponível':i===4?Math.floor(v/60000)+' min':v.toLocaleString('pt-BR'))).join(' · ');
  const used=rows.slice(0,count);
  for(let j=0;j<5;j++) if(used.every(r=>r[j]!==null)) total[j]=used.reduce((n,r)=>n+r[j],0);
  return [keys.length===1?keys[0]:keys[0]+' a '+keys.at(-1),...(privacy?[]:used.map((r,i)=>'Conta '+(i+1)+' — '+show(r))),'Total — '+show(total)].join('\n');
}
function open(file,fs) {
  let s={days:{},daily:null,weekly:null},dirty=false,blocked=false;
  try { if(fs.statSync(file).size>32768) throw Error(); const v=JSON.parse(fs.readFileSync(file,'utf8')); if(!valid(v)) throw Error(); s=v; }
  catch(e){blocked=e.code!=='ENOENT';}
  const prev=[];
  function row(t,id){const k=day(new Date(t)); s.days[k]??=blank(); for(const old of Object.keys(s.days).sort().slice(0,-16)) delete s.days[old]; dirty=true;return s.days[k][id];}
  function flush(){if(blocked||!dirty)return;fs.writeFileSync(file+'.tmp',JSON.stringify(s),{mode:0o600});fs.renameSync(file+'.tmp',file);dirty=false;}
  return {flush, record(id,key,t){if(!blocked&&Number.isInteger(id)&&id>=0&&id<4&&[0,2].includes(key)){const r=row(t,id),j=key===2?2:3;r[j]=Math.min(max,r[j]+1);}},
    sample(id,result,active,t,source){if(blocked||!Number.isInteger(id)||id<0||id>3)return;
      const p=prev[id],v=result?.session;
      prev[id]=result?.inGame?{t,source,nick:result.nick,active,ms:v?.ms,values:[v?.xpTreinador,v?.gold]}:null;
      const q=prev[id];if(!p||!q||p.source!==source||p.nick!==q.nick||t<=p.t||t-p.t>45000)return;
      const midnight=+move(new Date(t),0), r=row(t,id);
      if(p.active&&active){r[4]+=t-Math.max(p.t,midnight);if(midnight>p.t)row(p.t,id)[4]+=midnight-p.t;}
      if(p.t<midnight||!number(q.ms)||!number(p.ms)||q.ms<p.ms)return;
      q.values.forEach((n,i)=>{if(number(n)&&number(p.values[i])&&n>=p.values[i])r[i]=Math.min(max,(r[i]??0)+n-p.values[i]);});
    },
    due(kind,now,hour){
      const weekly=kind==='weekly',latest=period(now,weekly,hour).at(-1);
      const last=Object.keys(s.days).sort().reverse().find(k=>k<=latest && (!s[kind] || k>s[kind]));
      if(!last)return null;
      const d=new Date(last+'T12:00:00');
      return weekly?period(move(d,7-d.getDay()),true,0):[last];
    },
    message(keys,privacy,count){if(blocked)throw Error('Arquivo de resumo inválido.');return format(s.days,keys,privacy,count);},
    claim(kind,keys){const k=keys.at(-1);if(blocked||s[kind]>=k||!keys.some(x=>s.days[x]))return false;
      const old=s[kind];s[kind]=k;dirty=true;try{flush();return true;}catch(e){s[kind]=old;throw e;}}
  };
}
function dispatcher({store, config, paused, send, clock=()=>new Date()}) {
  const {isQuiet}=require('./quiet-hours');
  let busy=false;
  return async function run(test=false) {
    if(busy || paused()) return;
    busy=true;
    try {
      for(const kind of test?['test']:['daily','weekly']) {
        const now=clock(), c=config(), p=c.periodSummary;
        if(paused() || (!test && (!p[kind] || isQuiet(c.quietHours,now)))) continue;
        const keys=test?[day(now)]:store.due(kind,now,p.hour);
        if(keys && (test || store.claim(kind,keys))) await send(store.message(keys,c.privateAlerts,c.accountCount));
      }
    } finally { busy=false; }
  };
}
module.exports={dispatcher,defaults,validPref,period,format,open,day};
