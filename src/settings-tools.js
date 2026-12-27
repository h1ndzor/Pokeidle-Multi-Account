// Dados de diagnóstico, janela de confirmação e a lógica da tela de backup; desenho das novidades da versão em Sobre.
// Sem acesso ao estado do jogo.
(() => {
  function about(appVersion, versions = {}) {
    const clean = value => typeof value === 'string' && value.length <= 48 &&
      /^\d+(?:\.\d+){2,3}(?:[-+][a-zA-Z0-9.-]+)?$/.test(value) ? value : 'indisponível';
    return { appVersion: clean(appVersion), electron: clean(versions.electron),
      chrome: clean(versions.chrome), node: clean(versions.node) };
  }
  function confirmation(schedule = setTimeout, cancel = clearTimeout) {
    let pending;
    function reset() {
      if (!pending) return;
      cancel(pending.timer);
      pending.restore();
      pending = null;
    }
    return { reset, press(key, arm) {
      const accepted = pending?.key === key;
      reset();
      if (!accepted) pending = { key, restore: arm(), timer: schedule(reset, 5000) };
      return accepted;
    } };
  }
  // Registro de erros: a tela recebe do processo principal só texto (já limpo); qualquer outra coisa vale como vazio.
  const LOG_EMPTY = 'Nenhum evento registrado ainda.';
  function logText(value) { return typeof value === 'string' ? value.replace(/\r/g, '').trim() : ''; }
  // Backup das configurações: a tela recebe do processo principal texto ou objeto e só monta a mensagem. Do caminho do
  // arquivo fica só o nome. "cancelado" não é erro. A prévia aceita vira uma pergunta (Confirmar ou Cancelar) que vale
  // por 2 minutos, o mesmo prazo da prévia lá no processo principal: vencida, ela some e a pessoa escolhe o arquivo de novo.
  const BACKUP_TTL_MS = 2 * 60 * 1000;
  const BACKUP_EXPIRED = 'A prévia venceu. Escolha o arquivo de novo.';
  const BACKUP_APPLIED = 'Backup aplicado. Reinicie o app para ele valer.';
  const BACKUP_FAILED = 'O app não conseguiu concluir esta etapa do backup. Tente de novo.';
  const phrase = value => typeof value === 'string' ? value.trim() : '';
  const isCount = value => Number.isSafeInteger(value) && value >= 0;
  // Contagem com a palavra certa: as duas terminam diferente no plural (configuração → configurações).
  const many = (count, one, more) => count + ' ' + (count === 1 ? one : more);
  // Último trecho do caminho, com a barra do Windows ou a do Unix; o que não é caminho com nome fica vazio.
  function fileNameOf(value) { return typeof value === 'string' ? value.split(/[\\/]/).pop().trim() : ''; }
  // Nomes de configurações para mostrar: só textos com conteúdo.
  const isNames = value => Array.isArray(value) && value.every(name => phrase(name) !== '');
  // Prévia do app em Rust, que só traz de volta aparência, nomes e disposição: diz pelo nome o que vem do arquivo e o que
  // fica como está neste computador. O app atual não manda as listas e continua com a pergunta por contagem.
  function backupChoice({ quantas, descartadas, trazidas, mantidas }) {
    const stays = mantidas.length ? '\nFica como está neste computador, mesmo estando no arquivo: ' + mantidas.join(', ') + '.' : '';
    if (!quantas) return { text: 'Este arquivo não tem nada que o app traga de volta. Nada foi mudado.' + stays, error: false };
    const ignored = descartadas ? '\n' + many(descartadas, 'valor do arquivo foi ignorado', 'valores do arquivo foram ignorados') + ' por segurança.' : '';
    return { text: 'Vem do backup: ' + trazidas.join(', ') + '.' + stays + ignored + '\nConfirmar? Vale depois de reiniciar o app.', error: false, confirm: true };
  }
  // Mensagem de uma etapa do backup. `outcome` é o que o comando devolveu ({ ok: true, value }) ou o erro dele
  // ({ ok: false, error }), com a mensagem em português que o processo principal escreveu. A resposta da prévia aceita
  // traz `confirm`; a de aplicar, `applied`. Reiniciar sem erro não tem o que mostrar (devolve null).
  function backupMessage(step, outcome) {
    if (!outcome?.ok) return { text: phrase(outcome?.error) || BACKUP_FAILED, error: true };
    const value = outcome.value, name = fileNameOf(value);
    const failed = { text: phrase(value?.erro) || BACKUP_FAILED, error: true };
    if (step === 'export') {
      if (value === 'cancelado') return { text: 'Exportação cancelada.', error: false };
      return name ? { text: 'Backup salvo: ' + name + '.', error: false } : failed;
    }
    if (step === 'preview') {
      if (value?.ok !== true) return value?.erro === 'cancelado' ? { text: 'Importação cancelada.', error: false } : failed;
      if (!isCount(value.quantas) || !isCount(value.descartadas)) return failed;
      if (value.trazidas !== undefined || value.mantidas !== undefined) {
        return isNames(value.trazidas) && isNames(value.mantidas) && value.trazidas.length === value.quantas ? backupChoice(value) : failed;
      }
      const kept = many(value.quantas, 'configuração', 'configurações'), ignored = many(value.descartadas, 'ignorada', 'ignoradas');
      return { text: `Importar ${kept} (${ignored})? O app vai reiniciar para valer.`, error: false, confirm: true };
    }
    if (step === 'apply') return value?.ok === true ? { text: BACKUP_APPLIED, error: false, applied: true } : failed;
    return null;
  }
  // Estado da tela de backup, sem DOM: recebe a resposta de cada comando e diz o que mostrar (mensagem, pergunta da
  // importação e o pedido de reinício). O temporizador e o relógio entram por parâmetro, para dar para testar no Node.
  // `onExpire` é chamado quando a pergunta vence sozinha: é a única mudança que não nasce de uma resposta a um clique.
  function createBackupPanel({ schedule = setTimeout, cancel = clearTimeout, now = Date.now, ttl = BACKUP_TTL_MS, onExpire = () => {} } = {}) {
    let status = { text: '', error: false }, question = null, applied = false, timer = null;
    const view = () => ({ status, question: question?.text ?? null, applied });
    // Tira a pergunta da tela e diz se havia uma; se ela é que venceu, deixa no lugar o aviso para escolher o arquivo de novo.
    function drop(expired) {
      if (timer !== null) { cancel(timer); timer = null; }
      const shown = question !== null;
      question = null;
      if (expired && shown) status = { text: BACKUP_EXPIRED, error: false };
      return shown;
    }
    function ask(text) {
      question = { text, expires: now() + ttl };
      timer = schedule(() => { timer = null; if (drop(true)) onExpire(); }, ttl);
    }
    return {
      view,
      // Confere o prazo na hora de usar: o temporizador pode atrasar com a janela em segundo plano.
      check() { if (question && now() >= question.expires) drop(true); return view(); },
      cancel() { drop(false); status = { text: 'Importação cancelada.', error: false }; return view(); },
      receive(step, outcome) {
        const message = backupMessage(step, outcome);
        if (!message) return view();
        if (step === 'preview' || step === 'apply') drop(false); // Prévia nova ou aplicação: a pergunta anterior não vale mais.
        status = message.confirm ? { text: '', error: false } : { text: message.text, error: message.error };
        if (message.confirm) ask(message.text);
        if (message.applied) applied = true;
        return view();
      }
    };
  }
  // Novidades da versão: a tela recebe do processo principal a versão e as linhas, já em texto puro (release-notes.js). Qualquer
  // outra coisa vale como "nada para mostrar". Os limites são os mesmos do processo principal.
  const NEWS_MAX_LINES = 80, NEWS_MAX_LINE = 600;
  function releaseNotes(value) {
    if (!value || typeof value !== 'object' || about(value.version).appVersion === 'indisponível' || !Array.isArray(value.lines)) return null;
    const lines = value.lines.slice(0, NEWS_MAX_LINES).flatMap(item => {
      const text = typeof item?.text === 'string' ? item.text.slice(0, NEWS_MAX_LINE).trim() : '';
      return text ? [{ bullet: item.bullet === true, text }] : [];
    });
    return lines.length ? { version: value.version, lines } : null;
  }
  // Desenha as novidades no cartão de Sobre, só com texto (nunca HTML nem estilo inline). O desenho só se repete quando as
  // novidades mudam: o estado chega a cada poucos segundos, e refazer os nós levaria embora a seleção do texto e o foco no
  // botão de dispensar. Enquanto o app responde ao dispensar, o botão fica desativado; `onDismiss` recebe antes se o foco estava
  // no cartão (botão desativado perde o foco), para a tela devolvê-lo a um lugar adequado. Devolve as novidades na tela, ou null.
  function createReleaseNotesView({ document, onDismiss }) {
    const el = (tag, className, text) => {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
    };
    let drawn;
    return {
      render({ root, notes }) {
        const news = releaseNotes(notes), signature = JSON.stringify(news);
        if (signature !== drawn) {
          drawn = signature;
          const nodes = [];
          if (news) {
            nodes.push(el('h3', '', 'Novidades da versão ' + news.version));
            let list;
            for (const { bullet, text } of news.lines) {
              if (bullet) { if (!list) nodes.push(list = el('ul')); list.append(el('li', '', text)); }
              else { list = null; nodes.push(el('p', '', text)); }
            }
            const dismiss = el('button', '', 'Dispensar');
            dismiss.type = 'button';
            dismiss.onclick = () => {
              const focused = root.contains(document.activeElement);
              dismiss.disabled = true;
              Promise.resolve().then(() => onDismiss(focused)).catch(() => {}).finally(() => { dismiss.disabled = false; });
            };
            const actions = el('div', 'settings-actions');
            actions.append(dismiss);
            nodes.push(actions);
          }
          root.replaceChildren(...nodes);
          root.hidden = !news;
        }
        return news;
      }
    };
  }
  const api = { about, confirmation, logText, LOG_EMPTY, fileNameOf, backupMessage, createBackupPanel, BACKUP_TTL_MS, releaseNotes, createReleaseNotesView };
  if (typeof module !== 'undefined') module.exports = api;
  else window.PokeSettings = api;
})();
