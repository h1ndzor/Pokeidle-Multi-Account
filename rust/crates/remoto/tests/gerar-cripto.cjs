// Gera tests/fixtures/cripto.json: vetores para conferir a cripto real do Rust (`CriptoReal`)
// contra o `node:crypto`, chamado exatamente como em src/mobile-auth.js, e contra o próprio
// createMobileAuth original de ponta a ponta. Tudo sintético: chaves de escalares inventados ou
// geradas na hora, mensagens inventadas, origem de exemplo. Nenhuma chave real.
//
// ECDSA do Node sorteia `k` e as chaves geradas na hora mudam a cada execução: as duas coisas
// ficam congeladas em fixtures/cripto_congelado.json. Rodar de novo não muda nada.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const FIX = path.join(__dirname, 'fixtures');
const FROZEN = path.join(FIX, 'cripto_congelado.json');
const frozen = fs.existsSync(FROZEN) ? JSON.parse(fs.readFileSync(FROZEN, 'utf8')) : { chaves: {}, assinaturas: {} };
let novos = 0;
const hex = b => Buffer.from(b).toString('hex');
const b64 = b => Buffer.from(b).toString('base64url');
const sha = b => crypto.createHash('sha256').update(b).digest();

// ---- DER mínimo para montar SPKI de teste ----
const len = n => n < 128 ? Buffer.from([n]) : n < 256 ? Buffer.from([0x81, n]) : Buffer.from([0x82, n >> 8, n & 255]);
const tlv = (tag, body) => Buffer.concat([Buffer.from([tag]), len(body.length), body]);
const OID_EC = Buffer.from('06072a8648ce3d0201', 'hex');
const OID_P256 = Buffer.from('06082a8648ce3d030107', 'hex');
const OID_K256 = Buffer.from('06052b8104000a', 'hex');
const spki = (point, { alg = OID_EC, params = OID_P256, unused = 0 } = {}) =>
  tlv(0x30, Buffer.concat([tlv(0x30, Buffer.concat([alg, params])), tlv(0x03, Buffer.concat([Buffer.from([unused]), point]))]));

const P = BigInt('0xFFFFFFFF00000001000000000000000000000000FFFFFFFFFFFFFFFFFFFFFFFF');
const N = BigInt('0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551');
const big = b => BigInt('0x' + (hex(b) || '0'));
const bytes32 = v => Buffer.from(v.toString(16).padStart(64, '0'), 'hex');

// ---- chaves sintéticas (mesmos escalares do gerar-mobile-auth.cjs, o maior possível e n - d0,
// que é a chave do ponto de y negado) ----
const SCALARS = ['01'.repeat(32), '02'.repeat(32), '0a'.repeat(32), '1f'.repeat(32), '3c'.repeat(32), (N - 1n).toString(16),
  (N - BigInt('0x' + '01'.repeat(32))).toString(16)];
const keys = SCALARS.map(d => {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.setPrivateKey(Buffer.from(d, 'hex'));
  const pub = ecdh.getPublicKey();
  const priv = crypto.createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', d: b64(Buffer.from(d, 'hex')), x: b64(pub.subarray(1, 33)), y: b64(pub.subarray(33)) } });
  const der = crypto.createPublicKey(priv).export({ format: 'der', type: 'spki' });
  if (!der.equals(spki(pub))) throw new Error('montagem do SPKI difere do Node');
  return { priv, der, ecdh };
});
const k0 = keys[0];
const point0 = k0.ecdh.getPublicKey();

// Chaves de outros tipos: geradas uma vez e congeladas (só a parte pública interessa).
function frozenKey(nome, gen) {
  if (!frozen.chaves[nome]) {
    frozen.chaves[nome] = hex(gen().publicKey.export({ format: 'der', type: 'spki' }));
    novos++;
  }
  return Buffer.from(frozen.chaves[nome], 'hex');
}
const other = {
  secp256k1: frozenKey('secp256k1', () => crypto.generateKeyPairSync('ec', { namedCurve: 'secp256k1' })),
  p384: frozenKey('p384', () => crypto.generateKeyPairSync('ec', { namedCurve: 'P-384' })),
  ed25519: frozenKey('ed25519', () => crypto.generateKeyPairSync('ed25519')),
  x25519: frozenKey('x25519', () => crypto.generateKeyPairSync('x25519')),
  rsa: frozenKey('rsa', () => crypto.generateKeyPairSync('rsa', { modulusLength: 1024 }))
};

// ---- 1. createPublicKey + parseKey, como o original ----
function node(der) {
  try {
    const key = crypto.createPublicKey({ key: der, format: 'der', type: 'spki' });
    const r = { ok: true, type: key.asymmetricKeyType, curve: key.asymmetricKeyDetails?.namedCurve ?? null };
    // Ponto que o Node entendeu, na forma não comprimida (para conferir que o Rust leu o mesmo ponto).
    if (r.curve === 'prime256v1') {
      // O ponto no infinito é aceito pelo createPublicKey, mas o export lança: fica `null`.
      try {
        const jwk = key.export({ format: 'jwk' });
        r.ponto = '04' + hex(Buffer.from(jwk.x, 'base64url')) + hex(Buffer.from(jwk.y, 'base64url'));
      } catch { r.ponto = null; }
    }
    return r;
  } catch { return { ok: false }; }
}
const withPoint = (x, y) => spki(Buffer.concat([Buffer.from([4]), x, y]));
const x0 = point0.subarray(1, 33), y0 = point0.subarray(33);
const flip = (b, i) => { const c = Buffer.from(b); c[i] ^= 1; return c; };
if (!keys[6].der.equals(withPoint(x0, bytes32(P - big(y0))))) throw new Error('n - d0 não dá o ponto de y negado');
// [nome, der, índice da chave privada quando existe]
const keyCases = [
  ...keys.map((k, i) => ['p256-' + i, k.der, i]),
  ['p256-comprimida', spki(k0.ecdh.getPublicKey(null, 'compressed'))],
  ['p256-comprimida-outra-paridade', spki(Buffer.concat([Buffer.from([k0.ecdh.getPublicKey(null, 'compressed')[0] ^ 1]), x0]))],
  ['p256-y-negado', withPoint(x0, bytes32(P - big(y0))), 6],
  ['fora-da-curva-01', withPoint(Buffer.alloc(32, 1), Buffer.alloc(32, 1))],
  ['fora-da-curva-y-trocado', withPoint(x0, flip(y0, 31))],
  ['zero-zero', withPoint(Buffer.alloc(32), Buffer.alloc(32))],
  ['x-igual-p', withPoint(bytes32(P), y0)],
  ['y-igual-p', withPoint(x0, bytes32(P))],
  ['y-mais-p-estoura', withPoint(x0, Buffer.alloc(32, 255))],
  ['tudo-ff', withPoint(Buffer.alloc(32, 255), Buffer.alloc(32, 255))],
  ['infinito', spki(Buffer.from([0]))],
  ['hibrida', spki(k0.ecdh.getPublicKey(null, 'hybrid'))],
  ['oid-secp256k1-ponto-p256', spki(point0, { params: OID_K256 })],
  ['bits-nao-usados', spki(point0, { unused: 1 })],
  ['byte-a-mais', Buffer.concat([k0.der, Buffer.from([0])])],
  ['cortada', k0.der.subarray(0, 90)],
  ['comprimento-nao-minimo', Buffer.concat([Buffer.from([0x30, 0x81, 0x59]), k0.der.subarray(2)])],
  ['vazia', Buffer.alloc(0)],
  ['lixo', sha('lixo')],
  ...Object.entries(other)
];
const chaves = keyCases.map(([nome, der]) => {
  const r = node(der);
  return { nome, der: hex(der), node: r, aceita: r.ok === true && r.type === 'ec' && r.curve === 'prime256v1' };
});

// ---- 2. SHA-256 ----
const hashInputs = [Buffer.alloc(0), Buffer.from('abc'), Buffer.alloc(55, 0x61), Buffer.alloc(56, 0x61), Buffer.alloc(64, 0x61), Buffer.alloc(65, 0x61),
  Buffer.from('ação 😀'), Buffer.alloc(1000, 7), ...keys.map(k => k.der)];
const hashes = hashInputs.map(b => ({ entrada: hex(b), sha256: crypto.createHash('sha256').update(b).digest('hex') }));

// ---- 3. crypto.verify, como o original ----
function sign(keyIndex, msg) {
  const id = keyIndex + '|' + sha(msg).toString('hex');
  if (!frozen.assinaturas[id]) {
    frozen.assinaturas[id] = b64(crypto.sign('sha256', msg, { key: keys[keyIndex].priv, dsaEncoding: 'ieee-p1363' }));
    novos++;
  }
  return Buffer.from(frozen.assinaturas[id], 'base64url');
}
function verify(der, msg, sig) {
  try {
    return crypto.verify('sha256', msg, { key: crypto.createPublicKey({ key: der, format: 'der', type: 'spki' }), dsaEncoding: 'ieee-p1363' }, sig);
  } catch { return 'throw'; }
}
const rs = (r, s) => Buffer.concat([bytes32(r), bytes32(s)]);
const ORIGIN = 'https://pc.tail1234.ts.net:8443';
const protocolo = ['pokeidle-mobile-v1', ORIGIN, 'AAAAAAAAAAAAAAAAAAAAAA', 'snapshot', 'B'.repeat(43)].join('\n');
const msgs = [Buffer.from(protocolo), Buffer.alloc(0), Buffer.from('ação 😀 \u0000'), Buffer.alloc(5000, 0x5a)];
const assinaturas = [];
const addSig = (nome, chave, msg, sig) => assinaturas.push({ nome, chave, mensagem: hex(msg), assinatura: hex(sig), node: verify(keys[chave].der, msg, sig) });
keys.forEach((k, ki) => msgs.forEach((m, mi) => {
  const sig = sign(ki, m);
  const r = big(sig.subarray(0, 32)), s = big(sig.subarray(32));
  addSig(`valida-k${ki}-m${mi}`, ki, m, sig);
  addSig(`s-alto-k${ki}-m${mi}`, ki, m, rs(r, N - s));
  addSig(`outra-chave-k${ki}-m${mi}`, (ki + 1) % keys.length, m, sig);
}));
{
  const m = msgs[0];
  const sig = sign(0, m);
  const r = big(sig.subarray(0, 32)), s = big(sig.subarray(32));
  const variants = {
    'r-zero': rs(0n, s), 's-zero': rs(r, 0n), 'tudo-zero': Buffer.alloc(64), 'r-igual-n': rs(N, s), 's-igual-n': rs(r, N),
    's-mais-n': s + N < 2n ** 256n ? rs(r, s + N) : null, 'r-mais-n': r + N < 2n ** 256n ? rs(r + N, s) : null,
    'r-um': rs(1n, s), 's-um': rs(r, 1n), 'n-menos-1': rs(N - 1n, N - 1n), 'tudo-ff': Buffer.alloc(64, 255),
    'r-trocado-bit': flip(sig, 31), 's-trocado-bit': flip(sig, 63), 'r-s-invertidos': Buffer.concat([sig.subarray(32), sig.subarray(0, 32)]),
    'curta-63': sig.subarray(0, 63), 'longa-65': Buffer.concat([sig, Buffer.from([0])]), 'vazia': Buffer.alloc(0),
    // A mesma assinatura em DER (o formato que o Node usaria sem `dsaEncoding`): tamanho errado para P1363.
    'der': (() => { const d = (x) => { let b = bytes32(x); while (b.length > 1 && b[0] === 0 && !(b[1] & 0x80)) b = b.subarray(1); if (b[0] & 0x80) b = Buffer.concat([Buffer.from([0]), b]); return tlv(2, b); };
      return tlv(0x30, Buffer.concat([d(r), d(s)])); })()
  };
  for (const [nome, v] of Object.entries(variants)) if (v) addSig(nome, 0, m, v);
  addSig('mensagem-trocada-bit', 0, flip(m, 0), sig);
  addSig('mensagem-com-byte-a-mais', 0, Buffer.concat([m, Buffer.from([0])]), sig);
  addSig('mensagem-cortada', 0, m.subarray(0, m.length - 1), sig);
  addSig('assinatura-sha384', 0, m, (() => { const id = '0|sha384|' + sha(m).toString('hex');
    if (!frozen.assinaturas[id]) { frozen.assinaturas[id] = b64(crypto.sign('sha384', m, { key: k0.priv, dsaEncoding: 'ieee-p1363' })); novos++; }
    return Buffer.from(frozen.assinaturas[id], 'base64url'); })());
}

// ---- 4. Ponta a ponta: o createMobileAuth original com cripto do Node de verdade ----
const { createMobileAuth } = require('../../../../src/mobile-auth');
function flow(index, publicKey, prove) {
  const rints = [], bytes = [];
  let counter = 0;
  const auth = createMobileAuth({
    origin: ORIGIN, audit: null, now: () => 1_000_000, monotonic: () => 500,
    randomInt: max => { const v = 31_415_926; rints.push([max, v]); return v; },
    randomBytes: n => { const b = sha('ponta:' + index + ':' + ++counter).subarray(0, n); bytes.push([n, hex(b)]); return b; }
  });
  const out = { publicKey };
  const code = auth.openPair().code;
  out.pair = auth.pair(ORIGIN, { code, publicKey });
  if (out.pair.status === 202) {
    out.approval = auth.approval();
    out.decide = auth.decide(out.pair.body.deviceId, true);
    const deviceId = out.pair.body.deviceId;
    const op = prove.op ?? 'snapshot';
    const ch = auth.challenge(ORIGIN, { deviceId, op });
    const nonce = ch.body.nonce;
    const signature = prove.sig({ deviceId, op, nonce, message: Buffer.from(['pokeidle-mobile-v1', ORIGIN, deviceId, prove.signOp ?? op, prove.signNonce?.(nonce) ?? nonce].join('\n')) });
    out.prova = { deviceId, op, nonce, signature };
    let g;
    try { g = auth.verify(ORIGIN, { deviceId, nonce, signature }); } catch { g = 'throw'; }
    out.verify = g?.status === 200 && g.current ? { status: 200, locked: g.locked, op: g.op } : g;
  }
  out.rints = rints;
  out.bytes = bytes;
  return out;
}
const good = ({ message }) => b64(sign(0, message));
const mut = f => ({ message }) => { const s = sign(0, message); return b64(f(s, big(s.subarray(0, 32)), big(s.subarray(32)))); };
const pairCases = keyCases.filter(([, der]) => der.length === 91).map(([nome, der, ki]) => [nome, b64(der), ki ?? 0]);
const proofCases = [
  ['valida', { sig: good }],
  ['valida-acao', { op: 'acao-intencao/hunt.pause/2', sig: good }],
  ['s-alto', { sig: mut((s, r, ss) => rs(r, N - ss)) }],
  ['r-zero', { sig: mut((s, r, ss) => rs(0n, ss)) }],
  ['s-zero', { sig: mut((s, r) => rs(r, 0n)) }],
  ['r-igual-n', { sig: mut((s, r, ss) => rs(N, ss)) }],
  ['s-igual-n', { sig: mut((s, r) => rs(r, N)) }],
  ['tudo-zero', { sig: () => b64(Buffer.alloc(64)) }],
  ['tudo-ff', { sig: () => b64(Buffer.alloc(64, 255)) }],
  ['r-trocado-bit', { sig: mut(s => flip(s, 0)) }],
  ['s-trocado-bit', { sig: mut(s => flip(s, 40)) }],
  ['outra-chave', { sig: ({ message }) => b64(sign(1, message)) }],
  ['outra-op', { signOp: 'acao-intencao/hunt.pause/2', sig: good }],
  ['outro-nonce', { signNonce: n => 'C'.repeat(n.length), sig: good }]
];
const pontaAPonta = [
  ...pairCases.map(([nome, pk, ki], i) => ({ nome: 'par-' + nome, ...flow('par' + i, pk, { sig: ({ message }) => b64(sign(ki, message)) }) })),
  ...proofCases.map(([nome, p], i) => ({ nome: 'prova-' + nome, ...flow('prova' + i, b64(k0.der), p) }))
];

(function main() {
  const fixture = { origin: ORIGIN, chaves, hashes, assinaturas, pontaAPonta };
  fs.mkdirSync(FIX, { recursive: true });
  fs.writeFileSync(path.join(FIX, 'cripto.json'), JSON.stringify(fixture) + '\n');
  if (novos) {
    const sort = o => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a < b ? -1 : 1));
    fs.writeFileSync(FROZEN, JSON.stringify({ chaves: sort(frozen.chaves), assinaturas: sort(frozen.assinaturas) }) + '\n');
    console.log(novos + ' itens congelados novos; rode de novo para conferir que nada muda');
  }
  const conta = (l, f) => l.filter(f).length;
  console.log(`${chaves.length} chaves (${conta(chaves, c => c.aceita)} aceitas), ${hashes.length} hashes, ${assinaturas.length} assinaturas ` +
    `(${conta(assinaturas, a => a.node === true)} válidas, ${conta(assinaturas, a => a.node === 'throw')} lançam), ${pontaAPonta.length} pontas a ponta`);
})();
