'use strict';
const { validPage } = require('./hunt-executor');
const { CAMPOS, normalizarRanking } = require('./hunt-ranking');
const { parseEvento } = require('./hunt-evento');

// Executada integralmente em mundo isolado. Seletores e campos são hipóteses.
// Não há ponte para MAIN: se o global for privado da extensão, só o DOM
// compartilhado poderá fornecer linhas. Não chamar a engine nem abrir o painel.
function coletar(campos) {
  const simples = (v, max) => typeof v === 'string' && v.length <= max && !/[<>]/.test(v) ? v.trim() : null;
  const proprio = (obj, k) => obj && Object.getOwnPropertyDescriptor(obj, k)?.value;
  let evento = null, ranking = null;
  try {
    const faixa = document.querySelector('#evento-faixa');
    if (faixa && !faixa.hidden && faixa.checkVisibility?.({visibilityProperty:true,opacityProperty:true}) !== false) {
      const texto = simples(faixa.querySelector('#evento-texto')?.textContent, 500);
      const tempo = simples(faixa.querySelector('#evento-tempo')?.textContent, 32);
      if (texto) evento = {texto, tempo};
    }
  } catch { /* sem sinal */ }
  try {
    const fonte = proprio(window, '__pokeidleHunt');
    const dados = proprio(fonte, 'ranking') ?? fonte;
    const lista = Array.isArray(dados) ? dados : proprio(dados,'linhas') ?? proprio(dados,'itens');
    const dom = !Array.isArray(lista);
    const rows = dom ? document.querySelector('[data-hunt-ranking]')?.children : lista;
    if (rows && rows.length > 0 && rows.length <= 500) {
      const saida = [];
      for (let i = 0; i < rows.length; i++) {
        const row = dom ? rows[i].dataset : proprio(rows, i);
        const linha = {};
        for (const nomes of Object.values(campos)) {
          for (const k of nomes) {
            const v = proprio(row,k);
            if (v == null) continue;
            if (typeof v === 'boolean') linha[k] = Number(v);
            else if (Number.isFinite(v)) linha[k] = v;
            else if (simples(v, 64) !== null) linha[k] = v;
            else throw Error();
          }
        }
        saida.push(linha);
      }
      ranking = saida;
    }
  } catch { /* sem ranking */ }
  return evento || ranking ? {evento,ranking} : null;
}
const code = '(' + coletar.toString() + ')(' + JSON.stringify(CAMPOS) + ')';

// A API não cancela scripts já enviados. Expirar a espera sem empilhar
// novas chamadas no mesmo documento se o renderer deixar de responder.
const pendentes = new WeakMap();
async function ler({wc,base,document}) {
  try {
    if (!validPage(wc,base)) return null;
    const frame = wc.mainFrame, href = wc.getURL();
    const ok = () => validPage(wc,base) && wc.mainFrame === frame && wc.getURL() === href &&
      !wc.isLoadingMainFrame() && !new URL(href).searchParams.has('hunt');
    if (!ok() || (pendentes.has(wc) && pendentes.get(wc) === document)) return null;
    const leitura = wc.executeJavaScriptInIsolatedWorld(1,[{code}]);
    pendentes.set(wc,document);
    const liberar = () => { if (pendentes.get(wc) === document) pendentes.delete(wc); };
    let timer;
    const limite = new Promise(resolve => { timer = setTimeout(resolve,10000,null); });
    const raw = await Promise.race([Promise.resolve(leitura).finally(liberar),limite])
      .finally(()=>clearTimeout(timer));
    if (!ok() || !raw) return null;
    const evento = parseEvento(raw.evento);
    const ranking = normalizarRanking(raw.ranking);
    // Ausência não significa fim do evento. Evitar interpretar banner
    // incompleto, bônus truncados ou um relógio ilegível como ordem de farm.
    const semEvento = /^sem evento(?: ativo)?$/i.test(raw.evento?.texto);
    const legivel = semEvento || (evento.ativo && evento.restaSegundos > 0 &&
      evento.restaSegundos < 604800 && Math.max(evento.bonusXp,evento.bonusFarm,evento.bonusShiny) > 0 &&
      !/[-−]\s*\d/.test(raw.evento.texto) && !/\d{6,}/.test(raw.evento.texto) &&
      [...raw.evento.texto.matchAll(/(\d+(?:[.,]\d+)?)\s*%/g)].every(m=>Number(m[1].replace(',','.')) <= 10000));
    // "id" pode ser de área, não de hunt. Para navegar só aceitamos slug
    // explícito e unívoco, com viabilidade também explícita.
    const slugs = new Set();
    let confiavel = semEvento || (legivel &&
      (raw.evento.texto.match(/xp/gi) ?? []).length === Number(evento.bonusXp > 0) &&
      (raw.evento.texto.match(/%/g) ?? []).length ===
        [evento.bonusXp,evento.bonusFarm,evento.bonusShiny].filter(n=>n>0).length);
    for (const row of raw.ranking ?? []) {
      const unico = key => CAMPOS[key].filter(k=>Object.hasOwn(row,k)).length === 1;
      if (!unico('liberada')) confiavel = false;
      if (CAMPOS.liberada.some(k=>[0,'0','false'].includes(row[k]))) continue;
      if (!unico('inviavel')) confiavel = false;
      if (CAMPOS.inviavel.some(k=>[1,'1','true'].includes(row[k]))) continue;
      if (!CAMPOS.inviavel.some(k=>[0,'0','false'].includes(row[k])) ||
          !unico('slug') || !row.slug || slugs.has(row.slug) ||
          !unico('regiao') || !unico('nivel') || !unico('xpH') || !unico('abatesH')) confiavel = false;
      const numeros = CAMPOS.outland.filter(k=>Object.hasOwn(row,k));
      const regiao = String(row[CAMPOS.regiao.find(k=>Object.hasOwn(row,k))]);
      const sufixo = /^outland[-\s]+(\d+)$/i.exec(regiao.trim());
      if (numeros.length && (numeros.length !== 1 || !/^[1-9]\d{0,3}$/.test(row[numeros[0]]) ||
          (sufixo && Number(sufixo[1]) !== Number(row[numeros[0]])))) confiavel = false;
      slugs.add(row.slug);
    }
    confiavel = confiavel && slugs.size === ranking.length &&
      ranking.every(r => slugs.has(r.slug) && r.xpH < 1e9 && r.abatesH < 1e9);
    return {evento, ranking, legivel, confiavel};
  } catch { return null; }
}
module.exports = { ler };
