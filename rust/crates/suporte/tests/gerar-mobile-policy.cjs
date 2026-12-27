// Gera fixtures/mobile_policy.json rodando src/mobile-policy.js.
'use strict';
const path = require('node:path');
const { sorteio, gravar } = require('./gerar-comum.cjs');
const { validOrigin, validCommand, preferences } = require('../../../../src/mobile-policy');
const r = sorteio(267), O = 'https://pc.rede.ts.net';
const origens = [O, O + ':8443', O + ':443', O + ':0', O + ':1', O + ':65535', O + ':65536', O + ':080', O + ':', O + '/', O + '?', O + '#', O + '\n', ' ' + O, O + '.', 'http://pc.rede.ts.net', 'HTTPS://pc.rede.ts.net', 'https://PC.rede.ts.net', 'https://a@pc.rede.ts.net', 'https://pc.ts.net', 'https://a.b.c.ts.net',
  'https://127.0.0.1', 'https://[::1]', 'https://localhost.rede.ts.net', 'https://pc.localhost.ts.net', 'https://-a.t.ts.net', 'https://a-.t.ts.net', 'https://a.-t.ts.net', 'https://a--b.t.ts.net', 'https://ab--c.t.ts.net', 'https://xn--a.t.ts.net', 'https://pc.xn--bcher-kva.ts.net', 'https://bücher.rede.ts.net', 'https://1.2.ts.net', 'https://0x1.t.ts.net',
  'https://' + 'a'.repeat(63) + '.t.ts.net', 'https://' + 'a'.repeat(64) + '.t.ts.net', 'https://pc.t.ts.net.evil', 'https://a_b.t.ts.net', 'https://a%2e.t.ts.net', '', 'null', null, {}, [O], 5, true];
for (let i = 0; i < 300; i++) origens.push('https://' + Array.from({ length: r.inteiro(1, 6) }, () => r.um(['a', '-', '.', 'x', '9', 'xn--', ':', '@', 'Z'])).join('') + r.um(['.t.ts.net', '.ts.net', '.a.ts.net:9']));
const nomes = ['mobile-status', 'mobile-serve-check', 'mobile-start', 'mobile-stop', 'mobile-pair-open', 'mobile-revoke-all', 'mobile-set-origin', 'mobile-actions-opt-in', 'mobile-revoke', 'mobile-pair-approve', 'mobile-outro', '', 'constructor'];
const P = { id: 'Ab_0-3456789', fingerprint: 'ABCD-1234-5678-ABCD', approve: true };
const valores = [undefined, null, true, false, 0, '', 'x', O, P.id, P.id + 'x', P.id.slice(1), 'Ab 023456789', 'Çb_023456789', P, { ...P, extra: 1 }, { ...P, approve: 1 }, { ...P, id: 'curto' }, { ...P, fingerprint: 'abcd-1234-5678-abcd' }, { ...P, fingerprint: P.fingerprint + '\n' }, { ...P, fingerprint: 'ABCD-1234-5678' }, { ...P, fingerprint: null }, { id: P.id, approve: true }, { id: P.id, approve: true, impressao: 'x' }, [], [P], {}];
const comandos = nomes.flatMap(nome => valores.map(v => ({ nome, ...(v === undefined ? {} : { v }), sai: validCommand(nome, v) })));
gravar(path.join(__dirname, 'fixtures'), 'mobile_policy', { origens: origens.map(v => ({ v, sai: validOrigin(v), salva: preferences({ origin: v, enabled: true }).origin })), comandos });
