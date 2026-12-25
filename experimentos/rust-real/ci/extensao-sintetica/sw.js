'use strict';
// Tenta abrir janela ou aba a partir do service worker. Toda resposta repete o código da rodada e diz se saiu
// mesmo de um service worker, para uma falha de comunicação nunca parecer uma recusa.
importScripts('tentar.js');
chrome.runtime.onMessage.addListener((pedido, _remetente, responder) => {
  const quem = { worker: typeof ServiceWorkerGlobalScope === 'function' && self instanceof ServiceWorkerGlobalScope, nonce: pedido?.nonce };
  if (pedido?.prova === 'ola') { responder(quem); return false; }
  if (pedido?.prova !== 'abrir') return false;
  tentarAbrir(pedido.tipo, pedido.url).then(r => responder({ ...r, ...quem }));
  return true;
});
