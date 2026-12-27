// As contas não carregam extensão nenhuma. O Electron não guarda extensões entre aberturas: quem as carregava era o próprio app,
// a cada abertura, e esse código saiu. Esta trava tira da sessão qualquer uma que apareça, já carregada ou carregada depois.
// Os arquivos que versões antigas copiaram para a pasta de dados ficam parados: nada os lê.
'use strict';

const guarded = new WeakSet();

function semExtensoes(session) {
  if (!session) return;
  const api = session.extensions ?? session;
  const remove = extension => { try { api.removeExtension(extension.id); } catch { /* Já saiu da sessão. */ } };
  try { for (const extension of api.getAllExtensions()) remove(extension); } catch { /* Sessão sem suporte a extensões. */ }
  if (guarded.has(session)) return;
  guarded.add(session);
  try { api.on('extension-loaded', (_event, extension) => remove(extension)); } catch { /* idem */ }
}

module.exports = { semExtensoes };
