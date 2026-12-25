// Gera fixtures/mobile_serve.json rodando src/mobile-serve.js com saídas do Tailscale inventadas.
'use strict';
const path = require('node:path');
const { sorteio, gravar } = require('./gerar-comum.cjs');
const { checkServe } = require('../../../../src/mobile-serve');
const r = sorteio(443), nome = 'pc.rede.ts.net', O = 'https://' + nome;
const bom = () => ({ BackendState: 'Running', Self: { DNSName: 'PC.rede.ts.net.', Online: true }, CurrentTailnet: { MagicDNSEnabled: true }, CertDomains: [nome], Peer: { x: 'SECRETO' } });
const entradas = []; // { status, rotas, origem, porta, win }
const caso = (status, rotas, extra = {}) => entradas.push({ status, rotas, origem: O, porta: 52123, win: true, ...extra });
const J = JSON.stringify, B = J(bom());
const com = delta => J({ ...bom(), ...delta }), no = delta => com({ Self: { ...bom().Self, ...delta } });
caso(B, '{}'); caso(B, '{}', { win: false }); caso({ erro: 'ENOENT' }, '{}'); caso({ erro: 'EACCES' }, '{}'); caso(B, { erro: 'ENOENT' }); caso(B, { erro: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' });
for (const porta of [null, 0, 1, 443, 65535]) for (const origem of [O, O + ':8443', '', 'https://outro.rede.ts.net']) caso(B, '{}', { porta, origem });
for (const s of ['{', '', 'null', '[]', '5', '"x"', '{}', '\ufeff' + B, B + ' ', B + 'x', '{"a":1e999}', '{"BackendState":"\\ud800"}', '['.repeat(5000), '{"BackendState":"NeedsLogin",' + B.slice(1), B.slice(0, -1) + ',"BackendState":"Stopped"}', B.slice(0, -1) + ',"__proto__":{"a":1}}',
  com({ BackendState: 'NeedsLogin' }), com({ BackendState: 'Running\u0000' }), com({ BackendState: 1 }), com({ BackendState: null }), com({ CurrentTailnet: null }), com({ CurrentTailnet: [] }), com({ CurrentTailnet: {} }), com({ CurrentTailnet: { MagicDNSEnabled: false } }), com({ CurrentTailnet: { MagicDNSEnabled: 'true' } }), com({ Self: null }), com({ Self: [] }),
  no({ Online: false }), no({ Online: 1 }), no({ Expired: false }), no({ Expired: true }), no({ Expired: 0 }), no({ Expired: null }),
  ...[nome, nome + '..', nome + ':8443', nome + '/x', 'a.evil.com', nome + ';evil', nome + '\n', ' ' + nome, 'pç.rede.ts.net', 'pc.rede.ts.net\u2028', 'xn--a.rede.ts.net', '', '.', 1, null, {}, 'SECRETO&calc.rede.ts.net'].map(DNSName => no({ DNSName })),
  ...[[], null, 0, '', nome, {}, ['outra.rede.ts.net'], [null, nome], [nome, 5], ['PC.REDE.ts.net.'], ['x', nome]].map(CertDomains => com({ CertDomains })), J({ ...bom(), CertDomains: undefined })]) caso(s, '{}');
const mapas = [{ AllowFunnel: { 'a:8443': true } }, { AllowFunnel: { 'a:8443': false } }, { AllowFunnel: { 'pc:443': 'true' } }, { AllowFunnel: null }, { TCP: { 443: { HTTPS: true } } }, { TCP: { 8443: { HTTPS: true } } }, { TCP: { 8443: null } }, { TCP: [] }, { TCP: { '0443': {} } }, { TCP: { 0: {} } }, { TCP: { 65535: {} } }, { TCP: { 65536: {} } }, { TCP: { '443 ': {} } }, { TCP: { '٤٤٣': {} } }, { TCP: { '': {} } },
  { Web: { 'b:443': { Handlers: {} } } }, { Web: { 'b:8443': {} } }, { Web: { ':8443': {} } }, { Web: { 443: {} } }, { Web: { 'b:': {} } }, { Web: { 'é:443': {} } }, { Web: { 'pc:8443': [] } }, { Web: { '[::1]:443': {} } }, { Unknown: {} }, { ETag: 'x' }, { SECRETO: { a: 1 } }, {}];
for (const m of mapas) for (const rota of [m, { Foreground: { abc: m } }, { Services: { 'svc:x': m } }, { Foreground: { a: { Services: { b: m } } } }]) caso(B, J(rota));
for (const s of ['null', '[]', '{', '', '{"Foreground":{"id":null}}', '{"Services":[]}', '{"TCP":{"8443":{}},"TCP":{"443":{}}}', '{"TCP":{"443":{}},"TCP":{"8443":{}}}', '{"__proto__":{"TCP":{"443":{}}}}', '{"T\\u0043P":{"443":{}}}']) caso(B, s);
for (let i = 0; i < 200; i++) {
  const s = bom();
  if (r.chance(0.2)) s.BackendState = r.um(['Stopped', 'Running', null]);
  if (r.chance(0.2)) s.CertDomains = r.um([null, [], [nome], ['a'], {}]);
  if (r.chance(0.2)) s.CurrentTailnet = r.um([null, {}, { MagicDNSEnabled: r.chance(0.5) }]);
  if (r.chance(0.2)) s.Self.DNSName = r.um(['x', 'novo.rede.ts.net.', 5]);
  if (r.chance(0.1)) s.Self.Expired = r.chance(0.5);
  caso(J(s), J(r.chance(0.6) ? {} : { ...r.um(mapas), ...r.um(mapas) }), { porta: r.um([null, 0, 8080, 52123]), origem: r.um([O, O, 'https://novo.rede.ts.net', '']) });
}
(async () => {
  const casos = [];
  for (const e of entradas) {
    const chamadas = [];
    const sai = await checkServe({ origin: e.origem, port: e.porta }, { platform: e.win ? 'win32' : 'linux', now: () => 123, run(arquivo, args, opcoes, cb) {
      chamadas.push([arquivo, ...args]);
      const v = args[0] === 'status' ? e.status : e.rotas;
      if (v.erro) cb(Object.assign(Error('SECRETO'), { code: v.erro }), '', 'SECRETO'); else cb(null, v, 'SECRETO');
    } });
    casos.push({ ...e, chamadas, sai });
  }
  gravar(path.join(__dirname, 'fixtures'), 'mobile_serve', { casos });
})();
