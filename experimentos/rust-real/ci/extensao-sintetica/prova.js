'use strict';
// Página da extensão: tenta abrir janelas e abas por conta própria e pelo service worker. Só relata; não julga.
globalThis.provarAberturas = async nonce => {
  const pausa = ms => new Promise(ok => setTimeout(ok, ms));
  const mandar = async pedido => {
    try { return await Promise.race([chrome.runtime.sendMessage({ ...pedido, nonce }), pausa(4000).then(() => ({ erro: 'sem resposta do worker' }))]) ?? { erro: 'resposta vazia' }; }
    catch (e) { return { erro: 'sem comunicação: ' + (e?.message ?? e) }; }
  };
  const contar = async () => {
    if (typeof chrome.tabs?.query !== 'function') return null;
    try { const l = await Promise.race([chrome.tabs.query({}), pausa(1000)]); return Array.isArray(l) ? l.length : null; } catch { return null; }
  };
  const daPagina = (tipo, site) => tentarAbrir(tipo, `https://${site}/`).then(r => ({ ...r, nonce }));
  const doWorker = (tipo, site) => mandar({ prova: 'abrir', tipo, url: `https://${site}/` });
  const pelaJanela = async site => { window.open(`https://${site}/`); return { api: true, fim: 'aceitou', nonce }; };

  const worker = await mandar({ prova: 'ola' });
  const antes = await contar();
  const [a, b, c, d, e] = await Promise.all([
    pelaJanela('open-pagina.invalid'), daPagina('janela', 'janela-pagina.invalid'), daPagina('aba', 'aba-pagina.invalid'),
    doWorker('janela', 'janela-worker.invalid'), doWorker('aba', 'aba-worker.invalid')]);
  await pausa(3000); // Tempo para uma janela atrasada aparecer.
  return { nonce, worker, abas: { antes, depois: await contar() }, operacoes: {
    'open-pagina.invalid': a, 'janela-pagina.invalid': b, 'aba-pagina.invalid': c, 'janela-worker.invalid': d, 'aba-worker.invalid': e } };
};
