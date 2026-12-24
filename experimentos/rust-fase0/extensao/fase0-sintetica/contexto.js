'use strict';
// Content script (mundo isolado): marca o DOM para a página e o host verem, e fala com o service worker.
(() => {
  const raiz = document.documentElement;
  const marcar = (k, v) => { raiz.dataset[k] = typeof v === 'string' ? v : JSON.stringify(v); };
  const busca = new URLSearchParams(location.search);
  const conta = busca.get('c') || '?';
  const nonce = busca.get('n') || null; // nonce da rodada: prova que o valor no storage é desta execução
  marcar('fase0Ext', chrome.runtime.id);
  marcar('fase0ExtMv', String(chrome.runtime.getManifest().manifest_version));
  try {
    chrome.runtime.sendMessage({ tipo: 'ola', conta, nonce }, resposta => {
      const erro = chrome.runtime.lastError;
      marcar('fase0ExtSw', erro ? { erro: erro.message } : (resposta || { erro: 'sem resposta' }));
    });
  } catch (e) { marcar('fase0ExtSw', { erro: String(e && e.message || e) }); }
})();
