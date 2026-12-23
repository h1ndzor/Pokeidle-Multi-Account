// Gravação das sessões ao sair (robustez do fechamento): manda para o disco os cookies pendentes de cada conta,
// com tentativas limitadas e prazo por tentativa. Recebe, para cada conta, uma função que devolve a promessa de
// gravação; devolve quantas contas continuam sem gravar e quantas rodadas fez. Regras:
// - Nunca lança e nunca espera além do prazo: fechar o app não pode travar por uma gravação presa.
// - Uma conta que falha não impede as outras; só quem falha tenta de novo.
// - Uma tentativa sem resposta dentro do prazo conta como falha (o fim não fica esperando para sempre).
// - Sem contas não há tentativa nenhuma: tried 0 é "nada a fazer", não "tudo gravado".
function flushWithLimit({ stores = [], attempts = 2, timeoutMs = 10000, timeout = (fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return t; } } = {}) {
  const withDeadline = store => new Promise(resolve => {
    let done = false;
    const finish = ok => { if (!done) { done = true; resolve(ok); } };
    timeout(() => finish(false), timeoutMs);
    Promise.resolve().then(store).then(() => finish(true), () => finish(false));
  });
  return (async () => {
    let pending = stores.slice(), tried = 0;
    while (pending.length && tried < attempts) {
      tried++;
      const ok = await Promise.all(pending.map(withDeadline));
      pending = pending.filter((_, i) => !ok[i]);
    }
    return { failed: pending.length, tried };
  })();
}

module.exports = { flushWithLimit };
