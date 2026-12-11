// Novidades da versão (Ajustes → Sobre): a seção da versão atual do ATUALIZACOES.md, em texto puro, e a decisão de mostrar
// ou não. Sem Electron e sem DOM: a leitura do arquivo e a gravação da preferência entram por parâmetro, para testar no Node.
//
// - Formato do arquivo: cada versão começa com um título de segundo nível (## 1.0.0-beta.4 — pré-lançamento). A versão é a
//   primeira palavra do título, no formato de versão que a tela Sobre aceita; o que vem depois dela no título fica de fora.
//   Os outros títulos de segundo nível (Para quem usa, Como o código funciona…) e os de primeiro nível fecham a seção: o que
//   vem depois não é novidade de versão nenhuma. Título de terceiro nível ou menor vira uma linha de texto da seção.
// - parseNotes devolve, para cada versão do arquivo, as linhas da seção em texto puro. Linha que começa com -, * ou número é
//   item de lista (bullet); as outras são texto. As marcações do Markdown (negrito, itálico, código e link) saem, porque a
//   tela só mostra texto. Linha indentada continua o item anterior; linhas de texto seguidas formam um parágrafo. Cada linha
//   tem no máximo MAX_LINE caracteres e cada seção no máximo MAX_LINES linhas: o estado da interface leva as novidades.
// - createReleaseNotes decide ao abrir o app. Sem versão já vista (primeira execução) ou sem novidades desta versão, nada
//   aparece e start grava a versão atual. Com a versão vista diferente da atual (atualização, ou volta para uma versão
//   anterior), as novidades da versão atual ficam no estado até a pessoa dispensar; dispensar grava a versão atual.
// - Nunca lança por causa do arquivo: ausente, ilegível ou sem a seção é "sem novidades". Só dispensar repassa a falha da
//   gravação, para a tela avisar e as novidades continuarem até conseguir gravar.
const VERSION = /^\d+(?:\.\d+){2,3}(?:[-+][a-zA-Z0-9.-]+)?$/; // O mesmo formato de versão da tela Sobre (settings-tools.js).
const MAX_LINES = 80; // Linhas de cada seção.
const MAX_LINE = 600; // Caracteres de cada linha.
const isVersion = value => typeof value === 'string' && value.length <= 48 && VERSION.test(value);
const clip = text => text.length > MAX_LINE ? text.slice(0, MAX_LINE - 1).trimEnd() + '…' : text;

// Texto de uma linha sem as marcações do Markdown: link e imagem ficam só com o texto; negrito, itálico e código perdem os
// sinais. Espaços repetidos viram um só. O resto (endereços, <b>, emojis) fica como está: a tela mostra como texto.
function plain(text) {
  const inner = (match, before) => before + match.slice(before.length + 1, -1);
  return text
    .replace(/!?\[([^\]]*)\]\([^()\s]*\)/g, '$1')
    .replace(/\*\*(?=\S)[^*]+\*\*/g, match => match.slice(2, -2))
    .replace(/(^|[^*\w])\*(?=\S)[^*]+\*(?![*\w])/g, inner)
    .replace(/(^|[^_\w])_(?=\S)[^_]+_(?![_\w])/g, inner)
    .replace(/`[^`]+`/g, match => match.slice(1, -1))
    .replace(/\s+/g, ' ').trim();
}

function parseNotes(text) {
  const notes = {};
  if (typeof text !== 'string') return notes;
  let version = null, lines = null, open = null; // `open`: item ou parágrafo que a linha seguinte pode continuar.
  const add = (bullet, value) => {
    if (!value || lines.length >= MAX_LINES) return null;
    const line = { bullet, text: clip(value) };
    lines.push(line);
    return line;
  };
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.replace(/^\s*(?:>\s?)+/, '').trim(); // Citação (>) vira texto comum.
    const heading = /^(#{1,6})(?:\s+(.*))?$/.exec(line);
    if (heading) {
      const next = heading[1].length === 2 ? (heading[2] ?? '').split(/\s+/)[0] : '';
      if (isVersion(next)) { version = next; lines = notes[next] ??= []; open = null; } // A seção de uma versão.
      else if (heading[1].length > 2 && lines) open = add(false, plain(heading[2] ?? '')); // Título menor: linha de texto.
      else { version = null; lines = null; open = null; } // Título de primeiro nível, ou de segundo sem versão: fim da seção.
      continue;
    }
    if (!version) continue;
    if (!line || /^([-*_])\1{2,}$/.test(line)) { open = null; continue; } // Linha em branco ou separador: começa outro bloco.
    const item = /^[-*+]\s+(\S.*)$/.exec(line) || /^\d+[.)]\s+(\S.*)$/.exec(line);
    if (item) { open = add(true, plain(item[1])); continue; }
    const joined = plain(line);
    if (!joined) { open = null; continue; }
    if (open && (/^\s/.test(raw) || !open.bullet)) open.text = clip(open.text + ' ' + joined);
    else open = add(false, joined);
  }
  for (const key of Object.keys(notes)) if (!notes[key].length) delete notes[key];
  return notes;
}

function notesFor(text, version) { return isVersion(version) ? parseNotes(text)[version] ?? [] : []; }

// A versão cujas novidades a pessoa já viu, como está nas preferências. Qualquer outra coisa vale como "ainda não viu nenhuma".
function seenVersionOf(value) { return isVersion(value) ? value : ''; }

// `read` devolve o texto do ATUALIZACOES.md; `persist` grava a versão já vista nas preferências e lança se não conseguir.
function createReleaseNotes({ version = '', seen = '', read = () => '', persist = () => {} } = {}) {
  let lines = [];
  try { lines = notesFor(read(), version); } catch { lines = []; } // Arquivo ausente ou ilegível: sem novidades.
  // Só há o que mostrar quando já existe uma versão vista e ela é outra: na primeira execução não se mostra nada antigo.
  let pending = isVersion(version) && isVersion(seen) && seen !== version && lines.length ? { version, lines } : null;
  const view = () => pending ? { version: pending.version, lines: pending.lines.map(line => ({ ...line })) } : null;
  return {
    view,
    // Primeira execução, ou versão sem novidades no arquivo: grava a versão atual, para não aparecer nada antigo depois.
    start() {
      if (pending || seen === version || !isVersion(version)) return;
      try { persist(version); seen = version; } catch { /* O save já registrou o erro; o app tenta de novo na próxima abertura. */ }
    },
    // A pessoa dispensou: grava a versão atual. Se a gravação falhar, o erro vai para a tela e as novidades continuam.
    dismiss() {
      if (pending) { persist(version); seen = version; pending = null; }
      return view();
    }
  };
}

module.exports = { isVersion, plain, parseNotes, notesFor, seenVersionOf, createReleaseNotes, MAX_LINES, MAX_LINE };
