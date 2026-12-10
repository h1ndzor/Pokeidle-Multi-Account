// Valida a origem e os valores dos cartões em foco.
const test = require("node:test"), assert = require("node:assert/strict"), { allowed } = require("../src/command-guard");
test('coluna de foco não aceita índices ou preferências coercíveis', () => {
  for (const v of [-1,4,'1',{},null]) assert.equal(allowed('focus-column','focus-switch',v),false);
  for (const v of ['false',{},0]) assert.equal(allowed('focus-column','focus-collapse',v),false);
  assert.equal(allowed('focus-column','focus-switch',3),true);
});
