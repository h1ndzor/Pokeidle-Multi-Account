'use strict';
// Tenta abrir janela ou aba a partir do service worker, onde não há página nenhuma por perto.
chrome.runtime.onMessage.addListener((pedido, _remetente, responder) => {
  const { abrir, url } = pedido || {};
  (async () => {
    if (abrir === 'janela') await chrome.windows.create({ url });
    else if (abrir === 'aba') await chrome.tabs.create({ url });
    else throw new Error('pedido desconhecido');
  })().then(() => responder('aceitou'), e => responder('recusou: ' + e.message));
  return true;
});
