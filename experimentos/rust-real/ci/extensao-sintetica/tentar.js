'use strict';
// Usado pela página e pelo service worker: uma tentativa, dizendo se a API existe e como terminou.
// Silêncio, recusa e API ausente são respostas diferentes; quem julga é nucleo/src/prova.rs.
async function tentarAbrir(tipo, url) {
  const api = tipo === 'janela' ? chrome.windows : chrome.tabs;
  if (typeof api?.create !== 'function') return { api: false, fim: 'indisponível' };
  let relogio;
  const prazo = new Promise(ok => { relogio = setTimeout(() => ok('sem resposta'), 2000); });
  try { return { api: true, fim: await Promise.race([Promise.resolve(api.create({ url })).then(() => 'aceitou'), prazo]) }; }
  catch (e) { return { api: true, fim: 'recusou', erro: String(e?.message ?? e) }; }
  finally { clearTimeout(relogio); }
}
