'use strict';
// Service worker MV3: grava a conta no chrome.storage.local da própria conta e responde ao content script.
chrome.runtime.onMessage.addListener((msg, _remetente, responder) => {
  if (!msg || msg.tipo !== 'ola') return false;
  const nonce = msg.nonce == null ? null : String(msg.nonce);
  chrome.storage.local.set({ conta: String(msg.conta), nonce, em: Date.now() }, () => {
    const erro = chrome.runtime.lastError;
    responder({ sw: true, conta: String(msg.conta), nonce, gravou: !erro, erro: erro ? erro.message : null });
  });
  return true;
});
