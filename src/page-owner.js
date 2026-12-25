// De quem é a resposta de uma página: a conta pode ser desativada ou trocar de página enquanto o Passe ou o ULTRA espera (segundos), e a
// resposta da página antiga não pode ser gravada na conta nova.
//
// - ticket(página) guarda o momento do pedido; mine(ticket) diz, na volta, se a conta ainda é a mesma.
// - Conta fora da lista de páginas sem forget (o app fechando, que ainda pode ser cancelado) continua dona da própria resposta.
// - createStates guarda o estado junto da página que o informou: ele não vale para outra página no mesmo número.
function createPageOwner(pages) {
  const turns = new Map(); // conta -> quantas vezes foi esquecida
  const turnOf = id => turns.get(id) ?? 0;
  const holds = (id, wc) => { const page = pages().find(p => p.id === id); return !page || page.wc === wc; };
  return {
    ticket: ({ id, wc }) => ({ id, wc, turn: turnOf(id) }),
    mine: ({ id, wc, turn }) => turn === turnOf(id) && holds(id, wc),
    holds,
    forget(id) { turns.set(id, turnOf(id) + 1); }
  };
}
function createStates(owner) {
  const states = new Map(); // conta -> { wc, value }
  const get = id => { const state = states.get(id); return state && owner.holds(id, state.wc) ? state.value : undefined; };
  return { get, has: id => get(id) !== undefined, set: ({ id, wc }, value) => states.set(id, { wc, value }), delete: id => states.delete(id), keys: () => [...states.keys()] };
}

module.exports = { createPageOwner, createStates };
