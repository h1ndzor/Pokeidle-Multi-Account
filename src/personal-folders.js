// Nome da pasta do usuário do Windows: some do registro gravado no PC (app-log.js) e do relatório de problema (problem-report.js).
//
// - maskPaths troca por <usuario> a pasta de qualquer usuário (C:\Users\<nome>) e a do perfil informada (que pode ficar fora de C:\Users),
//   com barra simples, repetida (texto em JSON) ou de endereço (file:///), e quantas houver na linha.
// - maskLeftovers troca por <nome> o que ficou sem o começo do caminho: Users\<nome> e o último nome da pasta do perfil junto de uma barra.
//   Só depois de os endereços da internet terem perdido o caminho, para não mexer neles.
// - Na dúvida apaga a mais. O nome solto na frase, fora de um caminho, não é reconhecido: a pasta pode se chamar "app" ou "erro".
// - As duas recebem o texto já achatado por flatten: sem caractere invisível, espaços juntos, acento junto da letra.
// - Puro e sem Electron.
const USER = '<usuario>', NAME_MARK = '<nome>';
const CUT = '…'; // O que o registro põe no fim da linha que passou do limite.
const INVISIBLES = /[\p{Default_Ignorable_Code_Point}\p{Cf}]/gu;
const CONTROLS = /[\p{Cc}\u2028\u2029]/gu;
const WORD = '[\\p{L}\\p{N}_]', GLUED = '(?![\\p{L}\\p{N}])'; // GLUED: "Ana2" é outra pasta; "Ana_x" e "Ana fim", na dúvida, não.
// O nome da pasta pode ter espaço e dois-pontos, então só para na barra, em um sinal proibido ou onde começa outro caminho ou endereço.
const CHAR = '[^\\\\/<>"|?*\\u0000-\\u001f]';
const OTHER = `(?:(?<!${WORD})[a-z][a-z0-9+.-]*:\\/\\/|(?<!${WORD})[a-z]:[\\\\/]|[a-z]:(?!\\/\\/)[\\\\/])`;
const NAME = `${CHAR}(?:(?!\\s*${OTHER})${CHAR})*`;
// Em file:// a pasta vira uma letra só, que o filtro de endereços apaga: com espaço de verdade, ele cortaria no meio do nome.
const FILE_USERS = new RegExp(`(file:\\/\\/)(?:\\S*?[\\\\/])?users[\\\\/]+${NAME}`, 'giu');
const USERS = new RegExp(`[a-z]:[\\\\/]+users[\\\\/]+${NAME}`, 'giu');
const LOOSE_USERS = new RegExp(`((?<=[\\\\/])users[\\\\/]+|(?<!${WORD})users\\\\+)${NAME}`, 'giu');
// Pasta absoluta com pelo menos um nome, sem barra repetida no meio.
const FOLDER = new RegExp(`^(?:[a-z]:[\\\\/]|\\\\\\\\|\\/)(?:${CHAR}+[\\\\/])*${CHAR}+$`, 'iu');

const flatten = text => String(text).replace(INVISIBLES, '').replace(CONTROLS, ' ').normalize('NFC').replace(/\s+/g, ' ');
// Texto procurado como ele é, sem diferenciar maiúsculas; I, i, İ e ı contam como a mesma letra (İ em minúscula vira i + U+0307).
const literal = text => text.replace(/[.*+?^$(){}|[\]\\/]/g, '\\$&').replace(/[iıİ]/gi, '[iıİ]\\u0307?');
// Como o Node escreve um caminho em endereço (Ana%20Maria), com as barras do original.
const asURL = text => text.replace(/[^!-~]|["#%<>?`{}^]/gu, encodeURIComponent);

// Troca o começo de um dos nomes (duas letras ou mais) que o limite do registro cortou no fim da linha: "Zac…".
function maskCut(text, names, mark, before) {
  if (!text.endsWith(CUT)) return text;
  const body = text.slice(0, -1), lower = body.toLowerCase();
  for (const name of names) for (let size = Math.min(name.length - 1, body.length); size >= 2; size--) {
    const at = body.length - size;
    if (lower.slice(at) === name.slice(0, size).toLowerCase() && before.test(body.slice(0, at))) return body.slice(0, at) + mark + CUT;
  }
  return text;
}

// Prepara a pasta do perfil para as funções abaixo. null se o texto não parece uma pasta com nome.
function profileFolder(home) {
  if (typeof home !== 'string') return null;
  const folder = flatten(home.toWellFormed()).trim().replace(/[\\/]+$/, '');
  if (!FOLDER.test(folder)) return null;
  const forms = [...new Set([folder, asURL(folder)])].map(form => form.split(/[\\/]+/));
  const whole = forms.map(parts => parts.map(literal).join('[\\\\/]+')).join('|');
  const names = [...new Set(forms.map(parts => parts.at(-1)))].filter(name => name.length >= 2); // Uma letra só apagaria pedaço de qualquer caminho.
  const any = names.map(literal).join('|');
  // Finais do nome depois de um espaço: é o que sobra em "https://a.b Maria/x" e "key=<oculto> Maria\x", de linhas gravadas por versões anteriores.
  const tails = names.flatMap(name => [...name.matchAll(/ /g)].map(space => literal(name.slice(space.index + 1))));
  const rules = [any && `(?<=[\\\\/])(?:${any})${GLUED}|(?<!${WORD})(?:${any})(?=[\\\\/])`, tails.length && `(?<=(?:\\/\\/|<oculto>)\\S* )(?:${tails.join('|')})${GLUED}`].filter(Boolean);
  return { whole: new RegExp(`(?:${whole})${GLUED}`, 'giu'), names, parts: rules.length ? new RegExp(rules.join('|'), 'giu') : null };
}
function maskPaths(text, folder) {
  const out = text.replace(FILE_USERS, '$1/x').replace(USERS, USER);
  return folder ? out.replace(folder.whole, USER) : out;
}
function maskLeftovers(text, folder) {
  const out = text.replace(LOOSE_USERS, '$1' + NAME_MARK);
  return folder ? maskCut(folder.parts ? out.replace(folder.parts, NAME_MARK) : out, folder.names, NAME_MARK, /[\\/]$/) : out;
}

module.exports = { flatten, literal, maskCut, profileFolder, maskPaths, maskLeftovers };
