'use strict';
// Leitura pura do ranking da /hunt. A extensão ainda não foi confirmada, então
// os nomes de campos dela vivem todos neste mapa: cada campo normalizado aceita
// apelidos, na ordem em que aparecem. Linhas inválidas, não liberadas ou
// inviáveis são descartadas; nada aqui lança.

const CAMPOS = Object.freeze({
  regiao: Object.freeze(['regiao', 'regiaoNome', 'region']),
  nome: Object.freeze(['nome', 'name']),
  slug: Object.freeze(['slug', 'id']),
  nivel: Object.freeze(['nivel', 'level', 'nivelMinimo']),
  xpH: Object.freeze(['xpH', 'xpTreinadorH', 'xpPorHora']),
  ouroH: Object.freeze(['ouroH', 'goldH', 'ouroPorHora']),
  abatesH: Object.freeze(['abatesH', 'kph', 'abatesPorHora']),
  shinyH: Object.freeze(['shinyH', 'shinyPorHora']),
  liberada: Object.freeze(['liberada', 'liberado', 'acessivel', 'available']),
  inviavel: Object.freeze(['inviavel', 'inviável', 'invalida', 'blocked']),
  outland: Object.freeze(['outland', 'numeroOutland', 'outlandNum'])
});

const MAX_LINHAS = 500;
const MAX_TAXA = 1e9;
const SLUG = /^[a-z0-9-]{1,40}$/;
const REGIAO = /^[a-z0-9-]{1,30}$/;
const CONTROLE = /[\u0000-\u001f\u007f-\u009f]/g;

const textoLimpo = (v, max) => typeof v === 'string'
  ? v.replace(CONTROLE, ' ').trim().slice(0, max) : '';

function numero(v, { inteiro = false, max = MAX_TAXA } = {}) {
  let n;
  if (typeof v === 'number') n = v;
  else if (typeof v === 'string' && /^[+-]?\d+(?:[.,]\d+)?$/.test(v.trim())) n = Number(v.trim().replace(',', '.'));
  else return NaN;
  if (!Number.isFinite(n) || n < 0) return NaN;
  if (inteiro && !Number.isSafeInteger(n)) return NaN;
  return Math.min(max, n);
}

const verdadeiro = v => v === true || v === 1 || v === 'true' || v === '1';

const listaCampos = (campos, chave) => {
  const lista = campos && typeof campos === 'object' && !Array.isArray(campos) ? campos[chave] : undefined;
  return Array.isArray(lista) && lista.length && lista.every(k => typeof k === 'string' && k) ? lista : CAMPOS[chave];
};

function lerLinha(row, campos) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
  const valor = chave => {
    for (const nome of listaCampos(campos, chave)) {
      if (Object.hasOwn(row, nome)) {
        const v = row[nome];
        if (v !== undefined && v !== null) return v;
      }
    }
    return undefined;
  };

  const regiaoBruta = textoLimpo(valor('regiao'), 60).toLowerCase().replace(/\s+/g, '-');
  if (!REGIAO.test(regiaoBruta)) return null;

  const slugBruto = valor('slug');
  if (typeof slugBruto !== 'string' || !SLUG.test(slugBruto)) return null;

  if (!verdadeiro(valor('liberada'))) return null;
  if (verdadeiro(valor('inviavel'))) return null;

  const nivel = numero(valor('nivel'), { inteiro: true, max: Number.MAX_SAFE_INTEGER });
  if (!Number.isFinite(nivel) || nivel > 100000) return null;

  const taxas = {};
  for (const chave of ['xpH', 'ouroH', 'abatesH', 'shinyH']) {
    const bruto = valor(chave);
    if (bruto === undefined) { taxas[chave] = 0; continue; }
    const n = numero(bruto);
    if (!Number.isFinite(n)) return null;
    taxas[chave] = n;
  }

  const nome = textoLimpo(valor('nome'), 60).replace(/\s+/g, ' ') || slugBruto;

  let outland = null;
  if (regiaoBruta === 'outland' || regiaoBruta.startsWith('outland-')) {
    const direto = numero(valor('outland'), { inteiro: true, max: 10000 });
    if (Number.isFinite(direto)) outland = direto;
    else {
      const sufixo = /^outland-(\d{1,4})$/.exec(regiaoBruta);
      outland = sufixo ? Number(sufixo[1]) : 0;
    }
  }

  return {
    regiao: regiaoBruta,
    nome,
    slug: slugBruto,
    nivel,
    xpH: taxas.xpH,
    ouroH: taxas.ouroH,
    abatesH: taxas.abatesH,
    shinyH: taxas.shinyH,
    liberada: true,
    inviavel: false,
    outland
  };
}

function normalizarRanking(ranking, campos) {
  try {
    let linhas = ranking;
    if (ranking && typeof ranking === 'object' && !Array.isArray(ranking)) {
      if (Object.hasOwn(ranking, 'linhas')) linhas = ranking.linhas;
      else if (Object.hasOwn(ranking, 'itens')) linhas = ranking.itens;
    }
    if (!Array.isArray(linhas)) return [];
    const vistos = new Set();
    const saida = [];
    for (const row of linhas.slice(0, MAX_LINHAS)) {
      let linha;
      try { linha = lerLinha(row, campos); } catch { linha = null; }
      if (!linha || vistos.has(linha.slug)) continue;
      vistos.add(linha.slug);
      saida.push(linha);
    }
    return saida;
  } catch {
    return [];
  }
}

const CHAVES = Object.freeze({ xp: 'xpH', ouro: 'ouroH', abates: 'abatesH', shiny: 'shinyH' });

function melhorPor(linhas, objetivo, campos) {
  try {
    if (typeof objetivo !== 'string' || !Object.hasOwn(CHAVES, objetivo)) return null;
    const rows = normalizarRanking(linhas, campos);
    if (!rows.length) return null;
    const chave = CHAVES[objetivo];
    let melhor = null;
    for (const linha of rows) if (!melhor || linha[chave] > melhor[chave]) melhor = linha;
    return melhor ? { ...melhor } : null;
  } catch {
    return null;
  }
}

const ehOutland = linha => !!linha && typeof linha.regiao === 'string' &&
  (linha.regiao === 'outland' || linha.regiao.startsWith('outland-'));

// Farm: a Outland liberada mais alta (pelo número, quando houver) e, dentro
// dela, a área com mais abates/h. Sem número em nenhuma linha, compara todas.
function melhorOutland(linhas, campos) {
  try {
    const rows = normalizarRanking(linhas, campos).filter(ehOutland);
    if (!rows.length) return null;
    let maiorNumero = 0;
    for (const linha of rows) if (Number.isFinite(linha.outland) && linha.outland > maiorNumero) maiorNumero = linha.outland;
    let melhor = null;
    for (const linha of rows) {
      if ((linha.outland ?? 0) !== maiorNumero) continue;
      if (!melhor || linha.abatesH > melhor.abatesH ||
          (linha.abatesH === melhor.abatesH && linha.xpH > melhor.xpH)) melhor = linha;
    }
    return melhor ? { ...melhor } : null;
  } catch {
    return null;
  }
}

module.exports = { normalizarRanking, melhorPor, melhorOutland, ehOutland, CAMPOS };
