// Gera tests/fixtures/mobile_auth.json rodando o JS original (src/mobile-auth.js e o `parse` de
// src/mobile-server.js). Tudo sintético: chaves P-256 de escalares inventados, relógio e sorteio
// falsos, origem de exemplo. As chamadas reais de `node:crypto` ficam gravadas em tabelas para o
// teste Rust repetir (a cripto do Rust entra por trait).
//
// ECDSA do Node sorteia `k`: as assinaturas ficam congeladas em fixtures/mobile_auth_assinaturas.json.
// Se faltar alguma, o gerador assina, acrescenta ao arquivo e avisa; rodar de novo não muda nada.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const FIX = path.join(__dirname, 'fixtures');
const SIGS = path.join(FIX, 'mobile_auth_assinaturas.json');
const signatures = fs.existsSync(SIGS) ? JSON.parse(fs.readFileSync(SIGS, 'utf8')) : {};
let newSignatures = 0;

// ---- chaves sintéticas ----
const SCALARS = ['01'.repeat(32), '02'.repeat(32), '0a'.repeat(32), '1f'.repeat(32), '3c'.repeat(32)];
const keys = SCALARS.map(d => {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.setPrivateKey(Buffer.from(d, 'hex'));
  const pub = ecdh.getPublicKey();
  const b = x => x.toString('base64url');
  const priv = crypto.createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', d: b(Buffer.from(d, 'hex')), x: b(pub.subarray(1, 33)), y: b(pub.subarray(33)) } });
  const der = crypto.createPublicKey(priv).export({ format: 'der', type: 'spki' });
  return { priv, der, b64: der.toString('base64url') };
});
const PREFIX = keys[0].der.subarray(0, 27);
const offCurve = Buffer.concat([PREFIX, Buffer.alloc(64, 1)]).toString('base64url');
const k1 = (() => { // outra curva no OID: cai no prefixo antes da cripto
  const der = Buffer.from(keys[0].der); der[22] = 0x08; return der.toString('base64url');
})();
const residual = keys[0].b64.slice(0, -1) + String.fromCharCode(keys[0].b64.charCodeAt(121) + 1);

// ---- gravação das chamadas de cripto ----
const pubTable = {}, hashTable = {}, verifyTable = {};
const derOf = new WeakMap();
const realCreatePublicKey = crypto.createPublicKey, realCreateHash = crypto.createHash, realVerify = crypto.verify;
crypto.createPublicKey = function (opts) {
  const der = Buffer.from(opts.key).toString('hex');
  try {
    const key = realCreatePublicKey.call(this, opts);
    pubTable[der] = { ok: true, type: key.asymmetricKeyType, curve: key.asymmetricKeyDetails?.namedCurve ?? null };
    derOf.set(key, der);
    return key;
  } catch (e) { pubTable[der] = { ok: false }; throw e; }
};
crypto.createHash = function (alg) {
  const h = realCreateHash.call(this, alg);
  const chunks = [];
  return { update(d) { chunks.push(Buffer.from(d)); h.update(d); return this; },
    digest(enc) { const out = h.digest(); hashTable[Buffer.concat(chunks).toString('hex')] = out.toString('hex'); return enc ? out.toString(enc) : out; } };
};
crypto.verify = function (alg, data, key, sig) {
  const id = [derOf.get(key.key), Buffer.from(data).toString('hex'), Buffer.from(sig).toString('hex')].join('|');
  try { const r = realVerify.call(this, alg, data, key, sig); verifyTable[id] = r; return r; }
  catch (e) { verifyTable[id] = 'throw'; throw e; }
};

const { createMobileAuth } = require('../../../../src/mobile-auth');

// ---- `parse` do servidor, tirado do arquivo original (não é exportado) ----
const serverSrc = fs.readFileSync(path.join(__dirname, '../../../../src/mobile-server.js'), 'utf8');
const start = serverSrc.indexOf('function parse(buffer) {');
const end = serverSrc.indexOf('\n}\n', start);
if (start < 0 || end < 0) throw new Error('parse() mudou em mobile-server.js');
const parse = new Function('TextDecoder', serverSrc.slice(start, end + 2) + '\nreturn parse;')(TextDecoder);
const units = t => Array.from({ length: t.length }, (_, i) => t.charCodeAt(i));
const bodyTexts = [
  '{"code":"12345678","publicKey":"abc"}', '{"a":"b"}', '{}', '', ' ', '[]', '"x"', 'null', '{"a":1}', '{"a":null}', '{"a":"b","a":"c"}', '{"a":"b","\\u0061":"c"}',
  '{"a":"b:c"}', '{"a:b":"c"}', '{"a" : "b"}', ' \t\n\r{"a":"b"}\n', '{"a":"b"} x', '{"a":"b",}', '{"a":"\\ud800"}', '{"\\udc00":"x"}', '{"a":"\\u0000"}',
  '{"a":"\t"}', '{"a":"ação"}', '\ufeff{"a":"b"}', '{"__proto__":"x"}', '{"constructor":"x","toString":"y"}', '{"1":"a","0":"b"}', '{"a":"b","c":{"d":"e"}}',
  '{"a":"b","x":1e400}', '{"a":"b","x":' + '['.repeat(3000) + ']'.repeat(3000) + '}', '{"a":"\\/\\b\\f\\n\\r\\t\\"\\\\"}', '{"a":"\\x"}', "{'a':'b'}", '{"a":"b"', '{"a" "b"}',
  '{"deviceId":"AAAAAAAAAAAAAAAAAAAAAA","op":"snapshot"}', '{"a":"\\uD83D\\uDE00"}', '{"a":"😀"}', '{"a":"b","b":"c","c":"d","d":"e"}'];
const bodies = bodyTexts.map(t => Buffer.from(t).toString('hex'));
bodies.push('7b2261223a22ff227d', '7b2261223a22eda080227d', '7b2261223a22c0af227d', '7b2261223a22f4908080227d', 'efbbbf7b2261223a2262227d');
const parsed = bodies.map(hex => {
  let r;
  try { r = parse(Buffer.from(hex, 'hex')); } catch { r = null; }
  return { hex, body: r && Object.keys(r).map(k => [units(k), units(r[k])]) };
});

// ---- origens ----
const origins = ['https://pc.tail1234.ts.net', 'https://pc.tail1234.ts.net:8443', 'https://pc.tail1234.ts.net:443', 'https://pc.tail1234.ts.net:08443', 'https://pc.tail1234.ts.net:0',
  'https://pc.tail1234.ts.net:65535', 'https://pc.tail1234.ts.net:65536', 'https://PC.tail1234.ts.net', 'https://pc.tail1234.ts.net/', 'https://pc.tail1234.ts.net/x',
  'https://pc.tail1234.ts.net.', 'http://pc.tail1234.ts.net', 'https://user@pc.tail1234.ts.net', 'https://[::1]:8443', 'https://192.168.0.5:8443', 'https://192.168.000.5',
  'https://0x7f.0.0.1', 'https://xn--nxasmq6b.ts.net', 'https://a..b', 'https://', 'https://pc.tail1234.ts.net?x', 'https://pc.tail1234.ts.net#x', 'https://a_b.ts.net',
  'https://pc.tail1234.ts.net:', ' https://pc.tail1234.ts.net', 'https://pc.tail1234.ts.net ', 'HTTPS://pc.tail1234.ts.net', 'https://localhost', 'https://-a.ts.net',
  'https://pc.tail1234.ts.net:+1', 'https://pc.tail1234.ts.net\\', 'https://á.ts.net'];
const originCases = origins.map(origin => {
  try { createMobileAuth({ origin, audit: null }); return { origin, ok: true }; } catch { return { origin, ok: false }; }
});

// ---- roteiros ----
const ORIGIN = 'https://pc.tail1234.ts.net:8443';
const message = (deviceId, op, nonce) => ['pokeidle-mobile-v1', ORIGIN, deviceId, op, nonce].join('\n');
function sign(keyIndex, msg) {
  const id = keyIndex + '|' + msg;
  if (!signatures[id]) {
    signatures[id] = crypto.sign('sha256', Buffer.from(msg), { key: keys[keyIndex].priv, dsaEncoding: 'ieee-p1363' }).toString('base64url');
    newSignatures++;
  }
  return signatures[id];
}

function run(index, script) {
  const log = [];
  let wall = 1_000_000, mono = 500, nowThrow = false, monoThrow = false;
  const rints = [], bytes = [];
  let rintQueue = [], bytesQueue = [], counter = 0;
  const auth = createMobileAuth({
    origin: ORIGIN,
    audit: { record: (event, id) => log.push(id === undefined ? ['audit', event] : ['audit', event, id]) },
    now: () => { if (nowThrow) throw new Error('relógio'); return wall; },
    monotonic: () => { if (monoThrow) throw new Error('monotônico'); return mono; },
    randomInt: max => { const v = rintQueue.length ? rintQueue.shift() : 10_000_000 + 7919 * ++counter % 89_999_999; rints.push([max, v]); return v; },
    randomBytes: n => {
      const forced = bytesQueue.shift();
      const b = forced ? Buffer.from(forced, 'hex') : realCreateHash('sha256').update('s' + index + ':' + ++counter).digest().subarray(0, n);
      bytes.push([n, b.toString('hex')]);
      return b;
    },
    onDeviceLost: id => log.push(['lost', id])
  });
  const devices = [], nonces = [], grants = [];
  let lastCode = null;
  const dev = ref => typeof ref === 'number' ? devices[ref] : ref;
  for (const step of script) {
    let result, body;
    switch (step.op) {
      case 'clock': wall = step.wall ?? wall; mono = step.mono ?? mono; break;
      case 'advance': wall += step.wall ?? 0; mono += step.mono ?? 0; break;
      case 'nowThrow': nowThrow = true; break;
      case 'monoThrow': monoThrow = true; break;
      case 'rint': rintQueue = step.values.slice(); break;
      case 'bytes': bytesQueue = step.values.slice(); break;
      case 'open': result = auth.openPair(); if (result) lastCode = result.code; break;
      case 'pair': {
        body = step.body ?? { code: step.code ?? lastCode, publicKey: step.key === undefined ? keys[0].b64 : typeof step.key === 'number' ? keys[step.key].b64 : step.key };
        try { result = auth.pair(step.from ?? ORIGIN, body); } catch { result = 'throw'; }
        if (result?.status === 202) devices.push(result.body.deviceId);
        break;
      }
      case 'local': result = auth.localPair(); break;
      case 'approval': result = auth.approval(); break;
      case 'decide': body = { id: step.id ?? auth.approval()?.deviceId ?? 'x', approve: step.approve ?? true }; result = auth.decide(body.id, body.approve); break;
      case 'challenge': {
        body = step.body ?? { deviceId: dev(step.device ?? 0), op: step.opName ?? 'snapshot' };
        result = auth.challenge(step.from ?? ORIGIN, body);
        if (result.status === 200) nonces.push({ nonce: result.body.nonce, deviceId: body.deviceId, op: body.op });
        break;
      }
      case 'verify': {
        if (step.body) body = step.body;
        else {
          const n = nonces[step.nonce ?? nonces.length - 1];
          const deviceId = step.device === undefined ? n.deviceId : dev(step.device);
          const signature = step.signature ?? sign(step.key ?? 0, message(deviceId, step.signOp ?? n.op, n.nonce));
          body = { deviceId, nonce: n.nonce, signature };
        }
        let g;
        try { g = auth.verify(step.from ?? ORIGIN, body); } catch { g = 'throw'; }
        if (g?.status === 200 && g.current) { grants.push(g); result = { status: 200, locked: g.locked, op: g.op }; }
        else result = g;
        break;
      }
      case 'current': result = grants[step.grant ?? grants.length - 1].current(); break;
      case 'list': result = auth.list(); break;
      case 'lock': auth.setLocked(step.value); break;
      case 'disable': auth.disable(); break;
      case 'password': auth.passwordChanged(); break;
      case 'revoke': body = { id: dev(step.device ?? 0) }; result = auth.revoke(body.id); break;
      case 'revokeAll': auth.revokeAll(); break;
      case 'invalidate': auth.invalidatePending(); break;
      default: throw new Error('passo ' + step.op);
    }
    log.push(['step', step.op, body === undefined ? null : body, result === undefined ? null : result]);
  }
  return { script, log, rints, bytes };
}

const ok = [{ op: 'open' }, { op: 'pair', key: 0 }, { op: 'decide' }];
const okWith = key => [{ op: 'open' }, { op: 'pair', key }, { op: 'decide' }];
// Sorteio que repete o nonce de um desafio ainda ativo: o Map.set troca a entrada pela mesma chave,
// então sobra uma só (e cabe um terceiro desafio); a mesma verificação só passa uma vez.
const REPETIDO = '5a'.repeat(32);
const repetido = [...ok, { op: 'bytes', values: [REPETIDO, REPETIDO] }, { op: 'challenge' }, { op: 'challenge' }, { op: 'challenge' },
  { op: 'verify', nonce: 0 }, { op: 'verify', nonce: 1 }, { op: 'challenge' }, { op: 'verify', nonce: 2 }, { op: 'verify', nonce: 3 }];
const scripts = [
  // caminho feliz e provas
  [{ op: 'open' }, { op: 'local' }, { op: 'pair', key: 0 }, { op: 'local' }, { op: 'approval' }, { op: 'decide' }, { op: 'list' }, { op: 'challenge' }, { op: 'verify' },
    { op: 'current' }, { op: 'challenge' }, { op: 'verify', key: 1 }, { op: 'challenge', opName: 'acao-intencao/hunt.pause/2' }, { op: 'verify' },
    { op: 'challenge', opName: 'acao-confirmar/AAAAAAAAAAAAAAAAAAAAAA' }, { op: 'verify', signOp: 'snapshot' }, { op: 'advance', wall: 1000, mono: 1000 }, { op: 'list' },
    { op: 'verify', nonce: 0 }],
  // código errado: penalidade dobra até 5 min; decisão boa zera
  [{ op: 'open' }, ...Array(4).fill({ op: 'pair', code: '00000000' }), { op: 'local' }, { op: 'pair', code: '00000000' }, { op: 'local' }, { op: 'open' },
    { op: 'advance', mono: 29_999 }, { op: 'open' }, { op: 'advance', mono: 1 }, { op: 'open' }, ...Array(5).fill({ op: 'pair', code: '00000000' }), { op: 'advance', mono: 59_999 },
    { op: 'open' }, { op: 'advance', mono: 1 }, { op: 'open' }, ...Array(5).fill({ op: 'pair', code: '00000000' }), { op: 'advance', mono: 120_000 }, { op: 'open' },
    ...Array(5).fill({ op: 'pair', code: '00000000' }), { op: 'advance', mono: 240_000 }, { op: 'open' }, ...Array(5).fill({ op: 'pair', code: '00000000' }),
    { op: 'advance', mono: 299_999 }, { op: 'open' }, { op: 'advance', mono: 1 }, { op: 'open' }, { op: 'pair' }, { op: 'decide' }, { op: 'open' },
    ...Array(5).fill({ op: 'pair', code: '00000000' }), { op: 'advance', mono: 30_000 }, { op: 'open' }],
  // prazos: código 90 s (civil e monotônico), pendente 60 s, código novo troca o anterior
  [{ op: 'clock', mono: 500.25 }, { op: 'open' }, { op: 'advance', mono: 89_999.5 }, { op: 'local' }, { op: 'advance', mono: 0.25 }, { op: 'local' }, { op: 'pair' },
    { op: 'open' }, { op: 'advance', wall: 89_999 }, { op: 'local' }, { op: 'advance', wall: 1 }, { op: 'local' }, { op: 'open' }, { op: 'open' }, { op: 'pair' },
    { op: 'advance', wall: 30_000, mono: 59_999 }, { op: 'local' }, { op: 'advance', mono: 1 }, { op: 'approval' }, { op: 'decide', id: 'x' }],
  // decisão: id errado, recusa, bloqueado
  [{ op: 'open' }, { op: 'pair' }, { op: 'decide', id: 'outro' }, { op: 'approval' }, { op: 'decide', approve: false }, { op: 'approval' }, { op: 'open' }, { op: 'pair' },
    { op: 'lock', value: true }, { op: 'approval' }, { op: 'open' }, { op: 'local' }, { op: 'lock', value: true }, { op: 'lock', value: false }, { op: 'open' }, { op: 'pair' },
    { op: 'lock', value: false }, { op: 'decide' }, { op: 'list' }],
  // bloqueio invalida desafios e concessões; época nova
  [...ok, { op: 'challenge' }, { op: 'challenge' }, { op: 'verify', nonce: 0 }, { op: 'lock', value: true }, { op: 'current' }, { op: 'verify', nonce: 1 }, { op: 'challenge' },
    { op: 'verify' }, { op: 'lock', value: false }, { op: 'challenge' }, { op: 'invalidate' }, { op: 'verify' }, { op: 'challenge' }, { op: 'verify' }, { op: 'current' }],
  // expiração do aparelho: 30 min sem uso e 24 h desde a aprovação
  [...ok, { op: 'advance', wall: 29 * 60_000, mono: 29 * 60_000 }, { op: 'challenge' }, { op: 'verify' }, { op: 'advance', wall: 29 * 60_000 }, { op: 'list' },
    { op: 'advance', wall: 60_000 }, { op: 'list' }, ...okWith(1), ...Array.from({ length: 50 }, () => [{ op: 'advance', mono: 29 * 60_000 }, { op: 'challenge', device: 1 },
      { op: 'verify' }]).flat(), { op: 'list' }],
  // cota de 24 por minuto e no máximo 2 desafios guardados
  [...ok, ...Array(3).fill({ op: 'challenge' }), { op: 'verify', nonce: 2 }, { op: 'verify', nonce: 0 }, ...Array(20).fill({ op: 'challenge' }), { op: 'verify', nonce: 1 },
    { op: 'advance', mono: 59_999 }, { op: 'challenge' }, { op: 'advance', mono: 1 }, { op: 'challenge' }, { op: 'verify' }, { op: 'advance', mono: 30_000 },
    { op: 'verify', nonce: 1 }],
  // quatro aparelhos no máximo
  [...okWith(0), ...okWith(1), ...okWith(2), { op: 'open' }, { op: 'pair', key: 3 }, ...okWith(3), { op: 'open' }, { op: 'list' }, { op: 'revoke', device: 1 }, ...okWith(4),
    { op: 'list' }, { op: 'revoke', device: 1 }, { op: 'revokeAll' }, { op: 'list' }],
  // aparelho com o mesmo id de um já aprovado (sorteio repetido)
  [...ok, { op: 'open' }, { op: 'bytes', values: [] }, { op: 'pair', key: 1 }, { op: 'list' }],
  // relógios que lançam, voltam ou saem da faixa: desliga de vez
  [...ok, { op: 'nowThrow' }, { op: 'list' }, { op: 'open' }, { op: 'pair' }, { op: 'challenge' }],
  [...ok, { op: 'challenge' }, { op: 'monoThrow' }, { op: 'verify' }, { op: 'list' }],
  [...ok, { op: 'clock', wall: 999_999 }, { op: 'list' }, { op: 'clock', wall: 2_000_000 }, { op: 'open' }],
  [...ok, { op: 'clock', mono: 499 }, { op: 'list' }],
  [{ op: 'clock', wall: 1.5 }, { op: 'open' }, { op: 'clock', wall: 2 }, { op: 'open' }],
  [{ op: 'clock', wall: 9007199254740992 }, { op: 'open' }],
  [{ op: 'clock', mono: -1 }, { op: 'open' }],
  [{ op: 'clock', wall: -1 }, { op: 'open' }],
  [...ok, { op: 'challenge' }, { op: 'verify' }, { op: 'password' }, { op: 'current' }, { op: 'list' }, { op: 'open' }],
  [...ok, { op: 'disable' }, { op: 'pair' }, { op: 'decide' }],
  // corpos e origens recusados
  [{ op: 'open' }, { op: 'pair', from: 'https://outro.ts.net' }, { op: 'pair', body: { code: '1', publicKey: keys[0].b64 } }, { op: 'pair', body: { code: '123456789', publicKey: keys[0].b64 } },
    { op: 'pair', body: { code: '١٢٣٤٥٦٧٨', publicKey: keys[0].b64 } }, { op: 'pair', body: { code: '12345678', publicKey: keys[0].b64, x: 'y' } }, { op: 'pair', body: { code: '12345678' } },
    { op: 'pair', key: offCurve }, { op: 'pair', key: k1 }, { op: 'pair', key: residual }, { op: 'pair', key: keys[0].b64.slice(1) }, { op: 'pair', key: keys[0].b64 + 'A' },
    { op: 'pair', key: keys[0].b64.replace(/-/g, '+').replace(/_/g, '/') }, { op: 'pair', key: keys[0].b64.slice(0, 120) + '==' }, { op: 'pair', key: 'á'.repeat(122) },
    { op: 'pair', code: '00000000' }, { op: 'local' }],
  [...ok, { op: 'challenge', from: 'https://outro.ts.net' }, { op: 'challenge', opName: 'snapshot ' }, { op: 'challenge', opName: 'acao-intencao/hunt.pause/4' },
    { op: 'challenge', opName: 'acao-intencao/hunt.stop/1' }, { op: 'challenge', opName: 'acao-confirmar/' + 'A'.repeat(21) }, { op: 'challenge', body: { deviceId: 'curto', op: 'snapshot' } },
    { op: 'challenge', body: { deviceId: 'AAAAAAAAAAAAAAAAAAAAAB', op: 'snapshot' } }, { op: 'challenge', body: { deviceId: 'AAAAAAAAAAAAAAAAAAAAAA', op: 'snapshot', x: '' } },
    { op: 'challenge', device: 'AAAAAAAAAAAAAAAAAAAAAA' }, { op: 'challenge' },
    { op: 'verify', signature: 'A'.repeat(85) }, { op: 'verify', nonce: 0 }, { op: 'challenge' }, { op: 'verify', from: 'https://outro.ts.net' }, { op: 'verify', device: 'AAAAAAAAAAAAAAAAAAAAAA' },
    { op: 'verify', signature: 'A'.repeat(86) }, { op: 'verify', nonce: 1 }, { op: 'challenge' },
    { op: 'verify', body: { deviceId: 'AAAAAAAAAAAAAAAAAAAAAA', nonce: 'x', signature: 'y' } }, { op: 'verify', body: { deviceId: 'AAAAAAAAAAAAAAAAAAAAAA', nonce: 'A'.repeat(43) } }],
  // código com 9 dígitos (sorteio fora da faixa): o JS lança no timingSafeEqual
  [{ op: 'rint', values: [123_456_789] }, { op: 'open' }, { op: 'pair', code: '12345678' }, { op: 'local' }, { op: 'rint', values: [7] }, { op: 'open' }, { op: 'pair' }],
  // nonce repetido com desafio ativo (sempre por último: não muda o sorteio dos roteiros anteriores)
  repetido
];

(function main() {
  const out = [];
  scripts.forEach((script, i) => {
    if (i === 8) {
      // O primeiro aparelho do roteiro usa o 2º sorteio de bytes; repetir os mesmos bytes no par seguinte.
      const probe = run(i, ok);
      script[script.findIndex(s => s.op === 'bytes')] = { op: 'bytes', values: [probe.bytes[0][1]] };
    }
    const r = run(i, script);
    if (script === repetido) r.nome = 'nonce-repetido';
    out.push(r);
  });
  const fixture = { origin: ORIGIN, originCases, parsed, keys: keys.map(k => k.der.toString('hex')), pubTable, hashTable, verifyTable, scenarios: out };
  fs.mkdirSync(FIX, { recursive: true });
  fs.writeFileSync(path.join(FIX, 'mobile_auth.json'), JSON.stringify(fixture) + '\n');
  if (newSignatures) {
    const sorted = Object.fromEntries(Object.entries(signatures).sort(([a], [b]) => a < b ? -1 : 1));
    fs.writeFileSync(SIGS, JSON.stringify(sorted, null, 0) + '\n');
    console.log(newSignatures + ' assinaturas novas gravadas; rode de novo para conferir que nada muda');
  }
  console.log(originCases.length + ' origens, ' + parsed.length + ' corpos, ' + out.length + ' roteiros, ' + Object.keys(verifyTable).length + ' verificações');
})();
