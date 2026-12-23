// Guarda das preferências (robustez da abertura): decide quando o preferences.json autoriza gravações automáticas.
// Regra: só ausência CONFIRMADA é primeira execução — e ausência confirmada é o ENOENT da leitura direta. Uma
// consulta de existência que responde "não existe" por erro passageiro (EIO, antivírus) não autoriza nada: como
// não se sabe o que há no arquivo, sobrescrever seria apagar o original. Arquivo presente que não pôde ser lido
// (permissão, pasta) ou que não é um JSON válido (inclusive raiz que não é objeto, como `[]`) não vira "valores
// padrão": as gravações automáticas ficam suspensas até uma ação explícita (começar de novo com os padrões, com
// confirmação na tela, ou recuperar o arquivo fora do app), e o original é preservado numa cópia local quando dá
// para lê-lo. Sem Electron e sem fs: a leitura entra pronta ({ raw } ou { error }), para rodar no Node.
//
// - startRead(resultadoDaLeitura) diz o que fazer: 'first-run' (ENOENT confirmado), 'normal' (lido, JSON válido
//   com raiz objeto; devolve o objeto em `saved`) ou 'suspended' (com reason 'unreadable' ou 'invalid').
//   'preserve' marca quando vale copiar: só quando o arquivo abre, mas o conteúdo não é JSON — se a leitura
//   falhou, não há o que copiar. classifyStart continua existindo para quem decide por partes.
// - createPreferencesGuard guarda o estado suspenso da sessão: suspend e resume mudam de uma vez, canSave decide
//   cada gravação e o primeiro motivo fica (ele descreve a leitura da abertura, não um erro seguinte).
// - copyName/uniqueCopyName geram o nome exclusivo da cópia preservada (preferences.quebrado-<momento>.json);
//   o carimbo entra já seguro para nome de arquivo no Windows (dois-pontos viram traço) e colisão recebe
//   numeração. Esgotados os nomes (base, -2…-99), devolve null: quem chama falha sozinha em vez de substituir
//   um nome ocupado — a cópia é criada com exclusão (flag 'wx') e restrição 0600 por quem grava.
const MAX_SUFFIX = 100; // Limite da numeração contra colisões: base e -2…-99. Passado disso, sem nome livre.
const REASONS = { unreadable: true, invalid: true };

// Só o ENOENT da leitura direta confirma ausência; existSync devolve false em qualquer erro de consulta, sem
// dizer o motivo, e esse false não pode ser tratado como "primeira execução".
function isAbsent(error) { return error?.code === 'ENOENT'; }

// Raiz das preferências precisa ser um objeto: JSON válido que é lista (`[]`), literal ou null não é um conjunto
// de preferências e não pode ser aplicado como se fosse.
function validRoot(value) { return Boolean(value) && typeof value === 'object' && !Array.isArray(value); }

// Decisão da abertura por partes (a leitura decide exists/readable/valid; aqui só o que fazer com elas).
function classifyStart({ exists, readable, valid } = {}) {
  if (!exists) return { outcome: 'first-run', reason: '', preserve: false };
  if (readable && valid) return { outcome: 'normal', reason: '', preserve: false };
  if (!readable) return { outcome: 'suspended', reason: 'unreadable', preserve: false };
  return { outcome: 'suspended', reason: 'invalid', preserve: true };
}

// Leitura de abertura inteira: recebe o resultado da leitura direta do arquivo ({ raw } em caso de sucesso ou
// { error } com o motivo) e devolve o que fazer. Nunca consulta fs nem o disco.
function startRead(result = {}) {
  const error = result.error;
  if (error !== undefined) {
    if (!isAbsent(error)) return { outcome: 'suspended', reason: 'unreadable', preserve: false, exists: true };
    return { outcome: 'first-run', reason: '', preserve: false, exists: false };
  }
  let saved;
  let valid = false;
  try { saved = JSON.parse(result.raw); valid = validRoot(saved); } catch { valid = false; }
  if (valid) return { outcome: 'normal', reason: '', preserve: false, exists: true, saved };
  return { outcome: 'suspended', reason: 'invalid', preserve: true, exists: true };
}

// Nome exclusivo para a cópia: preferences.quebrado-<carimbo>.json; se já existir, -2, -3… Sem vaga, null.
function uniqueCopyName(base = 'preferences.json', stamp = '', exists = () => false) {
  const stem = base.replace(/\.[^.]*$/, '');
  const ext = base.slice(stem.length) || '.json';
  const moment = String(stamp ?? '').replace(/[^A-Za-z0-9-]/g, '-').slice(0, 40);
  const withSuffix = suffix => stem + '.quebrado' + (moment ? '-' + moment : '') + suffix + ext;
  let name = withSuffix('');
  if (!exists(name)) return name;
  for (let n = 2; n < MAX_SUFFIX; n++) {
    const candidate = withSuffix('-' + n);
    if (!exists(candidate)) return candidate;
  }
  return null;
}

function createPreferencesGuard({ stamp = '', exists = () => false } = {}) {
  let suspended = false, reason = '';
  return {
    get suspended() { return suspended; },
    get reason() { return reason; },
    // Suspende as gravações automáticas. O primeiro motivo fica: ele descreve a leitura da abertura.
    suspend(next) {
      if (suspended) return;
      suspended = true;
      reason = REASONS[next] ? next : '';
    },
    // Ação explícita confirmada (redefinição na tela, ou arquivo recuperado e app reaberto): volta a gravar.
    resume() { suspended = false; reason = ''; },
    canSave() { return !suspended; },
    // Nome exclusivo da cópia que preserva o original (na mesma pasta dos dados do app); null quando esgota.
    copyName() { return uniqueCopyName('preferences.json', stamp, exists); }
  };
}

module.exports = { classifyStart, startRead, isAbsent, validRoot, createPreferencesGuard, uniqueCopyName };
