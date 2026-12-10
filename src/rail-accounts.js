// Só os quatro campos de apresentação atravessam a ponte do trilho.
const { capsuleOf } = require('./bar');
function railAccounts({ accounts, order, accountCount }) {
  return order.filter(id => id < accountCount && accounts[id]?.enabled).map(id => {
    const a = accounts[id], { pulse, xpText } = capsuleOf(a);
    return { id, name: a.name.slice(0, 24), pulse, xpText };
  });
}
module.exports = { railAccounts };
