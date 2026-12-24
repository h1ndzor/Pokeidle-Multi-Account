'use strict';
// Estoque puro de bolas, poções e revives por conta. Recebe o estado cru do
// jogo ({ balls, items, automation, catalogoBolas, itensNossos }), soma só os
// IDs que a automação da conta usa, mede o consumo por hora em janelas
// deslizantes de 1 h e 6 h (ignorando lacunas > 5 min e reposição) e estima a
// duração do estoque. O relógio entra por parâmetro (`agora` em ms); nada aqui
// toca electron, disco, rede ou o relógio interno. Entradas hostis nunca
// lançam: viram o estado vazio/seguro.

const GRUPOS = Object.freeze(['bolas', 'pocoes', 'revives']);
const GRUPO_LABEL = Object.freeze({ bolas: 'Bolas', pocoes: 'Poções', revives: 'Revives' });
const VERSAO = 1;
const HORA_MS = 3600000;
const DIA_MS = 86400000;
const JANELA_CURTA_MS = HORA_MS;
const JANELA_LONGA_MS = 6 * HORA_MS;
const LACUNA_MAX_MS = 300000; // > 5 min sem amostra não conta
const MAX_TEMPO = 253402300799000; // ano 9999 em ms
const MAX_QTD = 1e12;
const MAX_AMOSTRAS = 2000;
const MAX_ITENS = 200;
const MAX_LISTA = 500;
const MIN_CONSUMO = 1e-9; // abaixo disso o gasto é ~0
const PADRAO = Object.freeze({ limiarHoras: 24 });
const LIMIAR_MIN_H = 0;
const LIMIAR_MAX_H = 8760; // um ano
const PROIBIDAS = new Set(['__proto__', 'constructor', 'prototype']);
const CONTROLE = /[\u0000-\u001f\u007f-\u009f]/g;

const tempoValido = v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= MAX_TEMPO;

function proprio(obj, chave) {
  try {
    return obj && typeof obj === 'object' && Object.hasOwn(obj, chave) ? obj[chave] : undefined;
  } catch {
    return undefined;
  }
}

function limparNome(valor, max = 80) {
  if (typeof valor !== 'string') return '';
  return valor.replace(CONTROLE, ' ').trim().slice(0, max);
}

function normalizarQtd(valor) {
  let n;
  if (typeof valor === 'number') n = valor;
  else if (typeof valor === 'string' && /^\d{1,13}$/.test(valor.trim())) n = Number(valor.trim());
  else return null;
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.min(MAX_QTD, Math.floor(n));
}

function normalizarId(valor) {
  if (typeof valor === 'number') {
    if (!Number.isSafeInteger(valor) || valor < 0 || valor > 1e12) return null;
    return String(valor);
  }
  if (typeof valor !== 'string') return null;
  const s = valor.trim();
  if (!s || s.length > 40 || PROIBIDAS.has(s)) return null;
  if (/^\d{1,12}$/.test(s)) return String(Number(s));
  return /^[\w.-]+$/.test(s) ? s : null;
}

function lerListaIds(valor) {
  const saida = [];
  const vistos = new Set();
  const guardar = bruto => {
    const id = normalizarId(bruto);
    if (id !== null && !vistos.has(id)) { vistos.add(id); saida.push(id); }
  };
  try {
    if (Array.isArray(valor)) {
      for (const item of valor.slice(0, MAX_LISTA)) guardar(item);
    } else if (valor && typeof valor === 'object') {
      for (const chave of Object.keys(valor).slice(0, MAX_LISTA)) {
        if (PROIBIDAS.has(chave)) continue;
        const v = proprio(valor, chave);
        if (v !== false && v !== 0 && v !== null) guardar(chave);
      }
    }
  } catch { /* lista hostil vira vazia */ }
  return saida;
}

function lerToggle(automation, nomes) {
  if (!automation) return null;
  for (const nome of nomes) {
    let v;
    try { v = Object.hasOwn(automation, nome) ? automation[nome] : undefined; } catch { continue; }
    if (typeof v === 'boolean') return v;
    if (v === 1 || v === 0) return Boolean(v);
    if (typeof v === 'string') {
      const s = v.trim().toLowerCase();
      if (['true', 'on', 'sim', '1', 'ligado'].includes(s)) return true;
      if (['false', 'off', 'nao', 'não', '0', 'desligado'].includes(s)) return false;
    }
  }
  return null;
}

function entradasCatalogo(origem) {
  const lista = [];
  try {
    if (Array.isArray(origem)) {
      for (let i = 0; i < Math.min(origem.length, MAX_LISTA); i++) lista.push({ chave: null, valor: origem[i] });
    } else if (origem && typeof origem === 'object') {
      for (const chave of Object.keys(origem).slice(0, MAX_LISTA)) {
        if (PROIBIDAS.has(chave)) continue;
        lista.push({ chave, valor: proprio(origem, chave) });
      }
    }
  } catch { /* catálogo hostil é ignorado */ }
  return lista;
}

function lerCatalogo(origem) {
  const mapa = new Map();
  for (const { chave, valor } of entradasCatalogo(origem)) {
    try {
      let bruto = valor;
      if (typeof bruto === 'string') bruto = { nome: bruto };
      if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) continue;
      const id = normalizarId(proprio(bruto, 'id') ?? proprio(bruto, 'ballId') ?? proprio(bruto, 'itemId') ?? chave);
      if (id === null || mapa.has(id)) continue;
      const nome = limparNome(proprio(bruto, 'nome') ?? proprio(bruto, 'name') ?? proprio(bruto, 'label'));
      const categoria = proprio(bruto, 'categoria') ?? proprio(bruto, 'category');
      mapa.set(id, {
        nome: nome || null,
        categoria: typeof categoria === 'string' ? categoria.trim().toLowerCase().slice(0, 20) : null
      });
    } catch { /* entrada hostil não entra no catálogo */ }
  }
  return mapa;
}

function lerContagens(origem) {
  const mapa = new Map();
  const guardar = (idBruto, qtdBruto) => {
    const id = normalizarId(idBruto);
    const qtd = normalizarQtd(qtdBruto);
    if (id !== null && qtd !== null) mapa.set(id, qtd);
  };
  try {
    if (Array.isArray(origem)) {
      for (const item of origem.slice(0, MAX_LISTA)) {
        if (!item || typeof item !== 'object') continue;
        const id = proprio(item, 'id') ?? proprio(item, 'ballId') ?? proprio(item, 'itemId') ?? proprio(item, 'chave');
        const qtd = proprio(item, 'qtd') ?? proprio(item, 'quantidade') ?? proprio(item, 'quantity') ?? proprio(item, 'count');
        guardar(id, qtd);
      }
    } else if (origem && typeof origem === 'object') {
      for (const chave of Object.keys(origem).slice(0, MAX_LISTA)) {
        if (PROIBIDAS.has(chave)) continue;
        const valor = proprio(origem, chave);
        if (valor && typeof valor === 'object' && !Array.isArray(valor)) {
          const id = proprio(valor, 'id') ?? proprio(valor, 'ballId') ?? proprio(valor, 'itemId') ?? chave;
          const qtd = proprio(valor, 'qtd') ?? proprio(valor, 'quantidade') ?? proprio(valor, 'quantity') ?? proprio(valor, 'count');
          guardar(id, qtd);
        } else {
          guardar(chave, valor);
        }
      }
    }
  } catch { /* contagem hostil vira vazia */ }
  return mapa;
}

function lerAutomacao(automation) {
  const a = automation && typeof automation === 'object' && !Array.isArray(automation) ? automation : null;
  return {
    ballIds: lerListaIds(proprio(a, 'ballIds')),
    reviveIds: lerListaIds(proprio(a, 'reviveIds')),
    potionIds: lerListaIds(proprio(a, 'potionIds')),
    toggles: {
      // Os nomes exatos dos interruptores não estão no repositório do app; estes
      // apelidos cobrem o que foi descrito e, sem nenhum, vale "há IDs = ligado".
      bolas: lerToggle(a, ['lancar', 'lancarBolas', 'ballEnabled', 'ballOn', 'ballsEnabled', 'usarBolas']),
      revives: lerToggle(a, ['usarRevive', 'usarRevives', 'reviveEnabled', 'reviveOn', 'reviver', 'revive']),
      pocoes: lerToggle(a, ['usarPocao', 'usarPocoes', 'potionEnabled', 'potionOn', 'potion', 'pocoes'])
    }
  };
}

function grupoVazio() {
  return { ativo: false, estoque: 0, itens: [] };
}

function montarGrupo(ids, contagens, catalogo, ligado, padraoNome) {
  const itens = [];
  let estoque = 0;
  for (const id of ids) {
    const cat = catalogo.get(id);
    const qtd = contagens.get(id) ?? 0;
    itens.push({ id, nome: cat?.nome || `${padraoNome} ${id}`, qtd });
    estoque = Math.min(MAX_QTD, estoque + qtd);
  }
  const ativo = ids.length > 0 && (ligado === null ? true : ligado === true);
  return { ativo, estoque, itens };
}

// Estado cru -> grupos normalizados com a soma só dos IDs usados pela automação.
function lerEntrada(entrada) {
  const vazio = () => ({ bolas: grupoVazio(), pocoes: grupoVazio(), revives: grupoVazio() });
  try {
    if (!entrada || typeof entrada !== 'object' || Array.isArray(entrada)) return vazio();
    const balls = lerContagens(proprio(entrada, 'balls'));
    const items = lerContagens(proprio(entrada, 'items'));
    const catalogoBolas = lerCatalogo(proprio(entrada, 'catalogoBolas'));
    const catalogoItens = lerCatalogo(proprio(entrada, 'itensNossos'));
    const automacao = lerAutomacao(proprio(entrada, 'automation'));
    return {
      bolas: montarGrupo(automacao.ballIds, balls, catalogoBolas, automacao.toggles.bolas, 'Bola'),
      revives: montarGrupo(automacao.reviveIds, items, catalogoItens, automacao.toggles.revives, 'Item'),
      pocoes: montarGrupo(automacao.potionIds, items, catalogoItens, automacao.toggles.pocoes, 'Item')
    };
  } catch {
    return vazio();
  }
}

function lerConfig(config) {
  const c = config && typeof config === 'object' && !Array.isArray(config) ? config : {};
  const bruto = proprio(c, 'limiarHoras');
  const n = typeof bruto === 'number' && Number.isFinite(bruto) ? bruto : PADRAO.limiarHoras;
  return { limiarHoras: Math.min(LIMIAR_MAX_H, Math.max(LIMIAR_MIN_H, n)) };
}

function grupoEstadoVazio() {
  return { ativo: false, estoque: 0, itens: [], amostras: [], desligouBaixo: false };
}

function base() {
  return { versao: VERSAO, grupos: { bolas: grupoEstadoVazio(), pocoes: grupoEstadoVazio(), revives: grupoEstadoVazio() } };
}

const estadoInicial = () => base();

function sanearItens(lista) {
  const saida = [];
  if (!Array.isArray(lista)) return saida;
  for (const it of lista.slice(0, MAX_ITENS)) {
    if (!it || typeof it !== 'object') continue;
    const id = normalizarId(proprio(it, 'id'));
    const qtd = normalizarQtd(proprio(it, 'qtd'));
    if (id === null || qtd === null) continue;
    saida.push({ id, nome: limparNome(proprio(it, 'nome')) || `Item ${id}`, qtd });
  }
  return saida;
}

function sanearAmostras(lista) {
  const bons = [];
  if (!Array.isArray(lista)) return bons;
  const origem = lista.length > MAX_AMOSTRAS ? lista.slice(-MAX_AMOSTRAS) : lista;
  for (const a of origem) {
    if (!a || typeof a !== 'object') continue;
    const at = proprio(a, 'at');
    const qtd = normalizarQtd(proprio(a, 'qtd'));
    if (tempoValido(at) && qtd !== null) bons.push({ at, qtd });
  }
  bons.sort((x, y) => x.at - y.at);
  const saida = [];
  for (const b of bons) {
    if (saida.length && saida[saida.length - 1].at === b.at) saida[saida.length - 1] = b;
    else saida.push(b);
  }
  return saida.slice(-MAX_AMOSTRAS);
}

function sanearGrupo(g) {
  const saida = grupoEstadoVazio();
  if (!g || typeof g !== 'object' || Array.isArray(g)) return saida;
  saida.ativo = proprio(g, 'ativo') === true;
  saida.estoque = normalizarQtd(proprio(g, 'estoque')) ?? 0;
  saida.itens = sanearItens(proprio(g, 'itens'));
  saida.amostras = sanearAmostras(proprio(g, 'amostras'));
  saida.desligouBaixo = proprio(g, 'desligouBaixo') === true;
  return saida;
}

function sanear(estado) {
  const saida = base();
  try {
    if (!estado || typeof estado !== 'object' || Array.isArray(estado)) return saida;
    const grupos = proprio(estado, 'grupos');
    if (!grupos || typeof grupos !== 'object') return saida;
    for (const chave of GRUPOS) saida.grupos[chave] = sanearGrupo(proprio(grupos, chave));
  } catch { /* estado hostil vira vazio */ }
  return saida;
}

const serializar = estado => {
  try { return JSON.stringify(sanear(estado)); } catch { return JSON.stringify(base()); }
};

function desserializar(dados) {
  try {
    if (typeof dados === 'string') {
      if (dados.length > 600000) return base();
      return sanear(JSON.parse(dados));
    }
    return sanear(dados);
  } catch {
    return base();
  }
}

// Consumo/hora numa janela deslizante. Pares com lacuna > 5 min ou reposição
// não entram; só o trecho do par dentro da janela conta no numerador e no
// tempo coberto. Sem tempo coberto -> taxa nula (nunca divide por zero).
function taxaJanela(amostras, agora, janelaMs) {
  if (!Array.isArray(amostras) || amostras.length < 2 || !tempoValido(agora)) {
    return { taxa: null, cobertoMs: 0, consumido: 0 };
  }
  const inicio = agora - janelaMs;
  let coberto = 0, consumido = 0;
  for (let i = 1; i < amostras.length; i++) {
    const a = amostras[i - 1], b = amostras[i];
    if (b.at > agora) break;
    const dt = b.at - a.at;
    if (dt <= 0 || dt > LACUNA_MAX_MS) continue;
    if (b.qtd > a.qtd) continue; // reposição não vira consumo negativo
    const de = Math.max(a.at, inicio);
    const ate = Math.min(b.at, agora);
    if (ate <= de) continue;
    const fracao = (ate - de) / dt;
    coberto += ate - de;
    consumido += (a.qtd - b.qtd) * fracao;
  }
  if (coberto <= 0) return { taxa: null, cobertoMs: 0, consumido: 0 };
  return { taxa: consumido / (coberto / HORA_MS), cobertoMs: coberto, consumido };
}

function taxaEscolhida(curta, longa) {
  if (curta.taxa !== null && curta.taxa > MIN_CONSUMO) return curta.taxa;
  if (longa.taxa !== null && longa.taxa > MIN_CONSUMO) return longa.taxa;
  if (curta.taxa !== null || longa.taxa !== null) return 0;
  return null;
}

// Duração em português simples: "zerado" (zero exato), "menos de 1 h", "5 h 20 min", "9 dias".
function formatarDuracao(ms) {
  if (ms === null || ms === undefined || typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) {
    return 'sem consumo medido';
  }
  if (ms === 0) return 'zerado';
  if (ms < HORA_MS) return 'menos de 1 h';
  if (ms < DIA_MS) {
    const horas = Math.floor(ms / HORA_MS);
    const minutos = Math.floor((ms % HORA_MS) / 60000);
    return minutos > 0 ? `${horas} h ${minutos} min` : `${horas} h`;
  }
  const dias = Math.floor(ms / DIA_MS);
  return `${dias} ${dias === 1 ? 'dia' : 'dias'}`;
}

function avisoDoGrupo(chave, g, estoque, duracaoMs, limiarMs, tempoOk, duracaoTexto) {
  if (!g.ativo) return g.desligouBaixo && tempoOk ? 'desligado' : null;
  if (estoque <= 0) return 'zerado';
  if (duracaoMs !== null && duracaoMs < limiarMs) return 'baixo';
  return null;
}

function textoAviso(chave, tipo, duracaoTexto) {
  if (!tipo) return null;
  const rotulo = GRUPO_LABEL[chave].toLowerCase();
  if (tipo === 'zerado') return `Estoque de ${rotulo} zerado.`;
  if (tipo === 'baixo') return `Estoque de ${rotulo} acaba em ${duracaoTexto}.`;
  return `Automação de ${rotulo} desligou com estoque baixo.`;
}

// Registra uma leitura do estado (normalizada) no instante `agora`. Devolve um
// estado novo, sem mutar o recebido. Reposição (estoque subiu) recomeça a
// série; relógio atrás não empilha amostra; grupo desligado limpa a série e,
// se estava ligado e o estoque estava baixo, marca `desligouBaixo`.
function registrar(estado, entrada, agora, config) {
  const cfg = lerConfig(config);
  const s = sanear(estado);
  if (!tempoValido(agora)) return s;
  if (!entrada || typeof entrada !== 'object' || Array.isArray(entrada)) return s;
  let norm;
  try { norm = lerEntrada(entrada); } catch { return s; }
  return registrarGrupos(s, norm, agora, cfg);
}

// Caminho estrito do monitor. Não usar apelidos nem inferir "ligado" pelos IDs.
// Cada leitor confirmado entrega {ativo, itens:[{id,qtd}]} só dos IDs selecionados,
// com quantidade explícita inclusive para zero. Ausência não é desligamento.
function registrarConfirmado(estado, entrada, agora, leitores = {}) {
  const s = sanear(estado);
  if (!tempoValido(agora)) return base();
  const norm = {};
  for (const chave of GRUPOS) {
    norm[chave] = grupoVazio();
    try {
      const lista = chave === 'bolas' ? entrada?.balls : entrada?.items;
      if (lista != null && entrada.automation != null) {
        const g = leitores[chave]?.(lista, entrada.automation);
        if (typeof g?.ativo === 'boolean' && Array.isArray(g.itens) && g.itens.length && g.itens.length <= MAX_ITENS &&
            g.itens.every(it => Number.isSafeInteger(it?.qtd) && it.qtd >= 0 && it.qtd <= MAX_QTD)) {
          const itens = sanearItens(g.itens);
          if (new Set(itens.map(it => it.id)).size === g.itens.length) {
            itens.sort((a, b) => a.id.localeCompare(b.id));
            const total = itens.reduce((n, it) => n + it.qtd, 0);
            // Soma acima do teto rejeita o grupo inteiro: nada de total parcial silencioso.
            if (total <= MAX_QTD) norm[chave] = { ativo: g.ativo, estoque: total, itens };
          }
        }
      }
    } catch { /* Formato desconhecido: indisponível. */ }
    const antes = s.grupos[chave].itens, atual = norm[chave].itens;
    if (!atual.length || antes.length !== atual.length || antes.some((it, i) => it.id !== atual[i].id)) {
      s.grupos[chave] = grupoEstadoVazio(); // troca de seleção não é consumo
    }
  }
  return registrarGrupos(s, norm, agora, PADRAO);
}

function registrarGrupos(s, norm, agora, cfg) {
  const limiarMs = cfg.limiarHoras * HORA_MS;
  const corte = agora - (JANELA_LONGA_MS + LACUNA_MAX_MS);
  const grupos = {};
  for (const chave of GRUPOS) {
    const prev = s.grupos[chave];
    const novo = norm[chave];
    let amostras = [];
    let desligouBaixo = false;
    if (novo.ativo) {
      amostras = prev.ativo ? prev.amostras.map(a => ({ at: a.at, qtd: a.qtd })) : [];
      const ultima = amostras.length ? amostras[amostras.length - 1] : null;
      if (!ultima || agora >= ultima.at) {
        if (ultima && novo.estoque > ultima.qtd) amostras = []; // reposição recomeça a série
        amostras.push({ at: agora, qtd: novo.estoque });
      }
      while (amostras.length > 2 && amostras[0].at < corte && amostras[1].at < corte) amostras.shift();
      if (amostras.length > MAX_AMOSTRAS) amostras = amostras.slice(-MAX_AMOSTRAS);
    } else {
      if (prev.ativo) {
        const lista = prev.amostras.map(a => ({ at: a.at, qtd: a.qtd }));
        const ultima = lista.length ? lista[lista.length - 1] : null;
        if (!ultima || agora >= ultima.at) {
          if (ultima && novo.estoque > ultima.qtd) lista.splice(0, lista.length);
          lista.push({ at: agora, qtd: novo.estoque });
        }
        const consumo = taxaEscolhida(
          taxaJanela(lista, agora, JANELA_CURTA_MS),
          taxaJanela(lista, agora, JANELA_LONGA_MS)
        );
        let duracao = null;
        if (novo.estoque <= 0) duracao = 0;
        else if (consumo !== null && consumo > MIN_CONSUMO) duracao = novo.estoque / consumo * HORA_MS;
        desligouBaixo = novo.estoque <= 0 || (duracao !== null && duracao < limiarMs);
      }
      amostras = [];
    }
    grupos[chave] = {
      ativo: novo.ativo,
      estoque: novo.estoque,
      itens: novo.itens.map(i => ({ id: i.id, nome: i.nome, qtd: i.qtd })),
      amostras,
      desligouBaixo
    };
  }
  return { versao: VERSAO, grupos };
}

// Consulta pura no instante `agora`: devolve por grupo estoque, consumo/hora
// (1 h, 6 h e a taxa usada), duração, texto e aviso. Nada é mutado.
function calcular(estado, agora, config) {
  const cfg = lerConfig(config);
  const s = sanear(estado);
  const tempoOk = tempoValido(agora);
  const limiarMs = cfg.limiarHoras * HORA_MS;
  const grupos = {};
  const avisos = [];
  for (const chave of GRUPOS) {
    const g = s.grupos[chave];
    const curta = tempoOk ? taxaJanela(g.amostras, agora, JANELA_CURTA_MS)
      : { taxa: null, cobertoMs: 0, consumido: 0 };
    const longa = tempoOk ? taxaJanela(g.amostras, agora, JANELA_LONGA_MS)
      : { taxa: null, cobertoMs: 0, consumido: 0 };
    const consumoHora = tempoOk ? taxaEscolhida(curta, longa) : null;
    let duracaoMs = null;
    if (g.estoque <= 0) duracaoMs = 0;
    else if (consumoHora !== null && consumoHora > MIN_CONSUMO) {
      duracaoMs = Math.min(Number.MAX_SAFE_INTEGER, g.estoque / consumoHora * HORA_MS);
    }
    const duracaoTexto = duracaoMs === null ? 'sem consumo medido' : formatarDuracao(duracaoMs);
    const tipo = avisoDoGrupo(chave, g, g.estoque, duracaoMs, limiarMs, tempoOk, duracaoTexto);
    const avisoTexto = textoAviso(chave, tipo, duracaoTexto);
    grupos[chave] = {
      ativo: g.ativo,
      estoque: g.estoque,
      itens: g.itens.map(i => ({ id: i.id, nome: i.nome, qtd: i.qtd })),
      consumoHora1h: curta.taxa,
      consumoHora6h: longa.taxa,
      cobertoMs1h: curta.cobertoMs,
      cobertoMs6h: longa.cobertoMs,
      consumoHora,
      duracaoMs,
      duracaoTexto,
      semConsumo: duracaoMs === null,
      aviso: tipo,
      avisoTexto
    };
    if (tipo) avisos.push({ grupo: chave, tipo, texto: avisoTexto });
  }
  return {
    versao: VERSAO,
    agora: tempoOk ? agora : null,
    limiarHoras: cfg.limiarHoras,
    limiarMs,
    grupos,
    avisos
  };
}

module.exports = {
  GRUPOS, PADRAO, VERSAO, HORA_MS, DIA_MS, JANELA_CURTA_MS, JANELA_LONGA_MS,
  LACUNA_MAX_MS, estadoInicial, lerEntrada, registrar, registrarConfirmado, calcular,
  formatarDuracao, sanear, serializar, desserializar, lerConfig
};
