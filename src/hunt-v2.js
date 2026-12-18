'use strict';
const { ler } = require('./hunt-leitor');
const { decidir, PADROES, CARENCIA_MIN, CARENCIA_MAX } = require('./hunt-decisao');
const { MAX_BONUS, MAX_RESTA, parseEvento } = require('./hunt-evento');
const { melhorOutland, melhorPor, ehOutland } = require('./hunt-ranking');
const { FRESH, validSlug } = require('./auto-hunt');
const intervalo = require('./hunt-intervalo');
const cotas = require('./hunt-cotas');

const {carenciaMinima, ...base} = PADROES;
const defaults = Object.freeze({sugerirHunt:false,...base,carencia:carenciaMinima});
const inteiro = (n,min,max) => Number.isInteger(n) && n >= min && n <= max;
function valida(p) {
  const keys = Object.keys(defaults);
  return !!p && typeof p === 'object' && !Array.isArray(p) &&
    Object.keys(p).length === keys.length && keys.every(k=>Object.hasOwn(p,k)) &&
    typeof p.sugerirHunt === 'boolean' && ['trocar','sugerir'].includes(p.modo) &&
    ['xp','farm'].includes(p.plano) && inteiro(p.limiarXpEvento,0,MAX_BONUS) &&
    inteiro(p.restanteMinimoEvento,0,MAX_RESTA) && inteiro(p.carencia,CARENCIA_MIN,CARENCIA_MAX);
}
function comando(value) {
  if (!value || Array.isArray(value) || !Object.hasOwn(value,'id')) return false;
  const {id,...pref} = value;
  return inteiro(id,0,3) && valida(pref);
}
function carregar(saved) {
  return Array.from({length:4},(_,id)=>{
    const row = saved?.[id];
    const pref = valida(row?.pref) ? row.pref : defaults;
    return {
      pref:{...pref,modo:'sugerir'}, // consentimento nunca vem do disco
      intervalo:intervalo.sanear(row?.intervalo),
      cotas:{...cotas.sanear(row?.cotas),ultimaAmostra:null,ultimoObjetivo:null}
    };
  });
}
const esperar = (motivo,objetivo=null) => ({acao:'esperar',objetivo,destino:null,motivo});
function pronta(x,agora) {
  const recente = t => Number.isFinite(t) && t <= agora && agora-t < FRESH;
  return x.active && !x.locked && x.inSchedule && x.online && x.welcomed && x.document &&
    x.connection && recente(x.frameAt) && recente(x.readAt) && x.place === 'hunt' &&
    validSlug(x.slug) && Number.isSafeInteger(x.xp) && x.xp >= 0 &&
    !x.tower && !x.towerPending && !x.arena && !x.mystic && !x.safari && !x.home &&
    !x.busy && !x.expanded && !x.problem && !x.modal;
}
function analisar(row,sinal,x,agora) {
  if (!sinal?.legivel || !sinal.ranking.length) return esperar('Sem evento ou ranking confiável');
  const {evento,ranking} = sinal, p = row.pref;
  const objetivo = p.plano === 'xp' || (evento.ativo && evento.bonusXp >= p.limiarXpEvento &&
    evento.restaSegundos >= p.restanteMinimoEvento) ? 'xp' : 'farm';
  const alvo = objetivo === 'xp' ? melhorPor(ranking,'xp') : melhorOutland(ranking);
  if (!alvo || !validSlug(alvo.slug) || !(objetivo === 'xp' ? alvo.xpH : alvo.abatesH))
    return esperar('Sem destino confiável',objetivo);
  if (p.modo === 'trocar') {
    if (!x.switchEnabled || !sinal.confiavel || (objetivo === 'farm' &&
        ranking.some(r=>ehOutland(r) && !r.outland))) return esperar('Troca sem confirmação suficiente',objetivo);
    const limite = intervalo.pode(row.intervalo,agora,{intervaloMinimo:p.carencia});
    if (!limite.permitido) return esperar(limite.motivo === 'intervalo' ? 'Carência entre trocas' : 'Limite de trocas',objetivo);
  }
  const d = decidir({config:{...p,carenciaMinima:p.carencia},evento,ranking,agora,atual:x.slug,estado:{}});
  return {...d,objetivo};
}

function criar({rows,read,executor,save,alert,diagnose=()=>{},now=Date.now,leitor=ler}) {
  const slots = rows.map(()=>({avisos:new Set(),rev:0,nulas:0}));
  function interromper(id) {
    const s = slots[id];
    s.rev++;
    s.resultado = s.anterior = null;
    rows[id].cotas.ultimaAmostra = null;
  }
  function configurar(id,pref) {
    if (!valida(pref)) throw Error('Conta ou preferência inválida');
    const row = rows[id], antiga = row.pref;
    row.pref = {...pref};
    try { save(); } catch (err) { row.pref = antiga; throw err; }
    interromper(id);
  }
  function estado(id) {
    const row = rows[id], s = slots[id], agora = now();
    const r = s.resultado;
    const atual = r && agora >= r.at && agora-r.at < 45000 ? r : null;
    const hoje = cotas.registrar(row.cotas,{agora,objetivo:null}).acumulado;
    const minutosHoje = Object.fromEntries(Object.entries(hoje).map(([k,v])=>[k,Math.floor(v/60000)]));
    return {...row.pref,leiturasNulas:s.nulas,evento:atual?.evento ?? parseEvento(null),minutosHoje,
      melhorHunt:atual?.decisao ?? esperar(row.pref.sugerirHunt ? 'Aguardando leitura segura' : 'Desligado')};
  }
  async function tick(id) {
    const row = rows[id], s = slots[id], p = row.pref;
    if (!p.sugerirHunt || s.pendente) return;
    const inicio = now(), x = read(id), rev = s.rev;
    if (!pronta(x,inicio) || !executor.available(id)) return interromper(id);
    const mesmo = (y,t) => rev === s.rev && row.pref === p && t >= inicio && t-inicio < 10000 &&
      y.wc === x.wc && y.document === x.document && y.base === x.base &&
      y.connection === x.connection && y.slug === x.slug && pronta(y,t);
    s.pendente = true;
    try {
      const sinal = await leitor(x);
      if (sinal == null) diagnose(id,'nula',++s.nulas);
      const y = read(id), agora = now();
      if (!mesmo(y,agora) || !executor.available(id)) return interromper(id);
      let decisao = analisar(row,sinal,y,agora);
      if (decisao.motivo === 'Limite de trocas') diagnose(id,'limite');
      const evento = sinal?.evento ?? parseEvento(null);
      // Não creditar o destino apenas sugerido. Só entre observações da
      // mesma hunt, na mesma conexão e com objetivo correspondente.
      const alvo = decisao.objetivo === 'xp' ? melhorPor(sinal.ranking,'xp') :
        decisao.objetivo === 'farm' ? melhorOutland(sinal.ranking) : null;
      const anterior = s.anterior;
      const continua = anterior?.connection === x.connection && anterior.slug === x.slug;
      const objetivo = alvo?.slug === x.slug ? decisao.objetivo : null;
      row.cotas = cotas.registrar(row.cotas,{agora,objetivo:continua && anterior.objetivo === objetivo ? objetivo : null});
      s.anterior = {connection:x.connection,slug:x.slug,objetivo,evento,destino:decisao.destino,at:agora};
      if (decisao.acao === 'sugerir' && !s.avisos.has(decisao.destino) && s.avisos.size < 500) {
        s.avisos.add(decisao.destino);
        alert(id,'Melhor hunt agora: '+decisao.destino+' · '+decisao.motivo);
      } else if (decisao.acao === 'trocar') {
        // Exigir duas leituras coerentes e relógio em movimento antes de sair.
        const tempo = agora - (anterior?.at ?? 0);
        if (!continua || anterior.destino !== decisao.destino || tempo < 15000 || tempo > 45000 ||
            anterior.evento.ativo !== evento.ativo || anterior.evento.bonusXp !== evento.bonusXp ||
            (evento.ativo && Math.abs(anterior.evento.restaSegundos-evento.restaSegundos-tempo/1000) > 5)) {
          decisao = esperar('Confirmando sinais da /hunt',decisao.objetivo);
        } else {
          let aceito = false;
          const status = executor.observe(id,false,{
            slug:decisao.destino,
            valid(sample,t) {
              if (!mesmo(sample,t)) return false;
              const restante = evento.restaSegundos - Math.floor((t-inicio)/1000);
              if (evento.ativo && restante <= 0) return false;
              const atualizado = evento.ativo ? {...sinal,evento:{...evento,restaSegundos:restante}} : sinal;
              const nova = analisar(row,atualizado,sample,t);
              return nova.acao === 'trocar' && nova.objetivo === decisao.objetivo && nova.destino === decisao.destino;
            },
            accepted(t) {
              aceito = true;
              row.intervalo = intervalo.registrarAceite(row.intervalo,t);
              save();
            }
          });
          if (!aceito || status.paused) decisao = esperar(status.reason,decisao.objetivo);
        }
      }
      if (rev === s.rev) s.resultado = {at:agora,evento,decisao};
    } catch { interromper(id); diagnose(id,'falha'); }
    finally { s.pendente = false; }
  }
  return {tick,estado,configurar,interromper};
}
module.exports = {defaults,comando,carregar,criar};
