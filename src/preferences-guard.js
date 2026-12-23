// Guarda das preferências (robustez da abertura): decide quando o preferences.json autoriza gravações automáticas.
// Regra: só arquivo AUSENTE é primeira execução. Arquivo presente que não pôde ser lido (permissão, pasta) ou que
// não é um JSON válido não vira "valores padrão": as gravações automáticas ficam suspensas até uma ação explícita
// (começar de novo com os padrões, com confirmação na tela, ou recuperar o arquivo fora do app), e o original é
// preservado numa cópia local quando dá para lê-lo. Sem Electron e sem fs: a decisão da leitura entra pronta
// (classifyStart) e o teste de existência do nome da cópia entra por parâmetro, para rodar no Node.
//
// - classifyStart({ exists, readable, valid }) diz o que fazer com a leitura: 'first-run' (arquivo ausente),
//   'normal' (lido e válido) ou 'suspended' (com reason 'unreadable' ou 'invalid'). 'preserve' marca quando vale
//   copiar: só quando o arquivo abre, mas o conteúdo não é JSON — se a leitura falhou, não há o que copiar.
// - createPreferencesGuard guarda o estado suspenso da sessão: suspend e resume mudam de uma vez, canSave decide
//   cada gravação e o primeiro motivo fica (ele descreve a leitura da abertura, não um erro seguinte).
// - copyName/uniqueCopyName geram o nome exclusivo da cópia preservada (preferences.quebrado-<momento>.json);
//   o carimbo entra já seguro para nome de arquivo no Windows (dois-pontos viram traço) e colisão recebe numeração.
const MAX_SUFFIX = 100; // Limite da numeração contra colisões; passado disso, a gravação falha sozinha e é registrada.
const REASONS = { unreadable: true, invalid: true };

// Decisão da abertura, a partir do que deu para saber do arquivo.
function classifyStart({ exists, readable, valid } = {}) {
  if (!exists) return { outcome: 'first-run', reason: '', preserve: false };
  if (readable && valid) return { outcome: 'normal', reason: '', preserve: false };
  if (!readable) return { outcome: 'suspended', reason: 'unreadable', preserve: false };
  return { outcome: 'suspended', reason: 'invalid', preserve: true };
}

// Nome exclusivo para a cópia: preferences.quebrado-<carimbo>.json; se já existir, -2, -3…
function uniqueCopyName(base = 'preferences.json', stamp = '', exists = () => false) {
  const stem = base.replace(/\.[^.]*$/, '');
  const ext = base.slice(stem.length) || '.json';
  const moment = String(stamp ?? '').replace(/[^A-Za-z0-9-]/g, '-').slice(0, 40);
  const withSuffix = suffix => stem + '.quebrado' + (moment ? '-' + moment : '') + suffix + ext;
  let name = withSuffix('');
  for (let n = 2; n < MAX_SUFFIX && exists(name); n++) name = withSuffix('-' + n);
  return name;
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
    // Nome exclusivo da cópia que preserva o original (na mesma pasta dos dados do app).
    copyName() { return uniqueCopyName('preferences.json', stamp, exists); }
  };
}

module.exports = { classifyStart, createPreferencesGuard, uniqueCopyName };
