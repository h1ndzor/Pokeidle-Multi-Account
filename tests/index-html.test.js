// Garante dependências locais e a política de segurança da página.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { ICONS } = require('../src/icons');
const html = fs.readFileSync(require('node:path').join(__dirname, '../src/index.html'), 'utf8');
test('ícones declarados existem na tabela fechada', () => {
  for (const match of html.matchAll(/data-icon="([^"]+)"/g)) assert.ok(Object.hasOwn(ICONS, match[1]));
});
test('dependências carregam em ordem antes do renderer', () => {
  const names = [...html.matchAll(/<script src="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(names, ['format.js', 'pulse.js', 'icons.js', 'activity.js', 'objectives-view.js', 'twitch-view.js', 'lives-app-view.js', 'autohunt-v2-view.js', 'estoque-view.js', 'bar.js', 'light-mode.js', 'home-view.js', 'settings-tools.js', 'pages.js', 'commands.js', 'schedule-view.js', 'shortcuts.js', 'setup.js', 'setup-view.js', 'mobile-access-view.js', 'renderer.js', 'palette.js']);
});
test('CSP permanece exata e não há código inline', () => {
  assert.equal(html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1], "default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'");
  assert.doesNotMatch(html, /style="|onclick=/i);
});

test('as 24 abas possuem slots vazios sem emojis e com o mapeamento esperado', () => {
  const tabs = [...html.matchAll(/<button[^>]*role="tab"[^>]*>(.*?)<\/button>/g)];
  assert.equal(tabs.length, 24);
  const names = 'atividade relogio alvo tarefas engrenagem contas colunas video mira espadas castelo ingresso video video tv sino raio video atualizar tarefas chave escudo escudo tv'.split(' ');
  tabs.forEach((tab, index) => {
    const slots = [...tab[1].matchAll(/<span class="tab-icon icon-slot" aria-hidden="true" data-icon="([^"]+)">([^<]*)<\/span>/g)];
    assert.equal(slots.length, 1);
    assert.equal(slots[0][1], names[index]);
    assert.equal(slots[0][2], '');
    assert.ok(Object.hasOwn(ICONS, slots[0][1]));
  });
});

test('seção de atividade está ligada à aba', () => {
  assert.match(html, /id="tab-activity" data-panel="activity-panel"/);
  assert.match(html, /id="activity-panel"[^>]*aria-labelledby="tab-activity"[^>]*hidden/);
});

test('seção de objetivos está ligada à aba', () => {
  assert.match(html, /id="tab-objectives" data-panel="objectives-panel"/);
  assert.match(html, /id="objectives-panel"[^>]*aria-labelledby="tab-objectives"[^>]*hidden/);
});

test('seletor de visão mantém Grid e oferece três modos com ícones locais', () => {
  const group = html.match(/<div id="view-modes" class="segmented" role="group" aria-label="Modo de visão">([\s\S]*?)<\/div>/);
  assert.ok(group);
  const buttons = [...group[1].matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)];
  assert.equal(buttons.length, 3);
  assert.deepEqual(buttons.map(button => button[1].match(/data-mode="([^"]+)"/)[1]), ['grid', 'colunas', 'foco']);
  assert.match(buttons[0][1], /id="grid"/);
  for (const button of buttons) {
    assert.match(button[1], /type="button"/);
    assert.match(button[2], /class="label view-label"/);
    assert.ok(Object.hasOwn(ICONS, button[2].match(/data-icon="([^"]+)"/)[1]));
  }
  assert.doesNotMatch(html, /style="|onclick=/i);
});

test('intervalos de recarga no seletor coincidem com as opções aceitas no processo principal', () => {
  const select = html.match(/<select id="memory-hours">([\s\S]*?)<\/select>/);
  assert.ok(select);
  const values = [...select[1].matchAll(/<option value="([^"]+)">/g)].map(match => match[1]);
  const main = fs.readFileSync(require('node:path').join(__dirname, '../src/main.js'), 'utf8');
  const hours = main.match(/\bMEMORY_HOURS\s*=\s*\[([^\]]+)\]/);
  assert.ok(hours);
  assert.equal(values.join(','), '0,0.5,1,2,4,6,8,12,24');
  assert.deepEqual(values.map(Number), JSON.parse('[' + hours[1] + ']'));
});

test('manter o jogo aberto por conta é um controle de marcação', () => {
  assert.match(html, /<input\b(?=[^>]*\bid="pa-light-pin")(?=[^>]*\btype="checkbox")[^>]*>/);
});

test('aba Twitch aponta para o painel com aviso idêntico ao contrato', () => {
  assert.match(html, /id="tab-twitch" data-panel="twitch-panel"/);
  assert.match(html, /id="twitch-panel"[^>]*aria-labelledby="tab-twitch"[^>]*hidden/);
  assert.equal(html.match(/<p id="twitch-risk">([^<]+)<\/p>/)[1], require('../src/twitch-farm').CONSENT_TEXT);
});

test('início com o Windows tem interruptor ao lado da bandeja sem estilo ou evento inline', () => {
  assert.match(html, /id="tray-mode"[^>]*><\/label>\s*<label[^>]*>[^\n]*Iniciar com o Windows[^\n]*id="start-with-windows" type="checkbox"/);
  assert.doesNotMatch(html, /\s(?:style|onclick)\s*=/i);
});

test('grupos preservam todas as abas, sem repetir ids, e apontam aos respectivos painéis', () => {
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  const structure = [...html.matchAll(/class="tab-group" role="presentation">([^<]+)|id="tab-([^"]+)" data-panel="([^"]+)"/g)].map(m => {
    if (m[1]) return m[1];
    assert.ok(html.includes('id="' + m[3] + '" class="settings-section" role="tabpanel" aria-labelledby="tab-' + m[2] + '"'));
    return m[2];
  });
  assert.deepEqual(structure, ['Visão geral','summary','activity','objectives','dailies','Contas','appearance','identity','account','lives','Automação do jogo','sniper','hunt','torre','passe','Farming','twitch','lives-app','kick','Aplicativo','health','performance','links','updates','about','log','password','backup','mobile']);
  for (const tag of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
    assert.match(tag[1], /^ src="[\w.-]+\.js"$/);
    assert.equal(tag[2], '');
  }
});

test('cada painel existente pertence a exatamente uma página e cada aba tem destino', () => {
  const pages = require('../src/pages');
  const panels = [...html.matchAll(/id="([^"]+)" class="settings-section" role="tabpanel"/g)].map(m => m[1]);
  assert.deepEqual(Object.values(pages.groups).flat().sort(), panels.sort());
  assert.deepEqual(Object.keys(pages.groups).sort(), ['ajustes','atividade','automacao','contas','farming','objetivos','painel']);
  for (const [page, section] of Object.entries(pages.rail)) {
    if (page !== 'contas') assert.equal(pages.pageOf(pages.panelOf(section)), page);
  }
});
test('busca inclui todas as seções de Ajustes e ignora acentos e caixa', () => {
  const {groups,searchSettings} = require('../src/pages');
  const describe = id => [{label:html.match(new RegExp('data-panel="'+id+'" title="([^"]+)"'))[1]}];
  for (const id of groups.ajustes) assert.ok(searchSettings(describe(id)[0].label,describe).some(hit=>hit.id===id));
  assert.equal(searchSettings('APARENCIA',describe)[0].id,'appearance-panel');
  assert.deepEqual(searchSettings('inexistente',describe),[]);
});

test('Registro de erros: a aba aponta para a seção, com quatro botões e a área de texto somente leitura', () => {
  assert.match(html, /id="tab-log" data-panel="log-panel" title="Registro de erros" aria-label="Registro de erros" aria-controls="log-panel"/);
  assert.match(html, /id="log-panel" class="settings-section" role="tabpanel" aria-labelledby="tab-log" tabindex="-1" hidden/);
  for (const [id, label] of [['log-refresh', 'Atualizar'], ['log-copy', 'Copiar'], ['log-open', 'Abrir pasta'], ['log-clear', 'Limpar']]) {
    const button = html.match(new RegExp('<button[^>]*\\bid="' + id + '"[^>]*>([^<]*)</button>'));
    assert.ok(button, id); assert.equal(button[1], label);
  }
  assert.match(html, /<button[^>]*class="action-danger"[^>]*id="log-clear"/, 'Limpar pede a confirmação de dois cliques');
  const area = html.match(/<pre id="log-view"[^>]*tabindex="0"[^>]*>([^<]*)<\/pre>/);
  assert.ok(area, 'área somente leitura, sem campo editável');
  assert.equal(area[1], 'Nenhum evento registrado ainda.');
  assert.match(html, /<p class="section-desc">O registro fica só neste computador\. Ao pedir ajuda, copie o relatório de problema \(ou só estas linhas\) e cole na mensagem; nenhum dos dois traz senhas nem endereços completos\.<\/p>/);
  assert.doesNotMatch(html, /<textarea|contenteditable/i);
});

test('a tela do registro recebe texto só por textContent e pede as linhas ao abrir a seção', () => {
  const renderer = fs.readFileSync(require('node:path').join(__dirname, '../src/renderer.js'), 'utf8');
  assert.match(renderer, /logView\.textContent = /);
  assert.match(renderer, /if \(id === 'log-panel'\) void refreshLog\(\)/);
  assert.equal((renderer.match(/innerHTML/g) ?? []).length, 1, 'continua sendo o único innerHTML do renderer');
  const css = fs.readFileSync(require('node:path').join(__dirname, '../src/styles.css'), 'utf8');
  assert.match(css, /\.log-view \{[^}]*font: 12px\/1\.6 var\(--font-mono\)/, 'fonte monoespaçada pela folha de estilo, sem estilo inline');
});

test('Backup: a aba aponta para a seção, com exportar, importar, a confirmação da importação e o reinício que pede dois cliques', () => {
  assert.match(html, /id="tab-backup" data-panel="backup-panel" title="Backup" aria-label="Backup" aria-controls="backup-panel"/);
  assert.match(html, /id="backup-panel" class="settings-section" role="tabpanel" aria-labelledby="tab-backup" tabindex="-1" hidden/);
  for (const [id, label] of [['backup-export', 'Exportar configurações'], ['backup-import', 'Importar configurações'], ['backup-apply', 'Confirmar'], ['backup-cancel', 'Cancelar'], ['backup-restart', 'Reiniciar agora']]) {
    const button = html.match(new RegExp('<button[^>]*\\bid="' + id + '"[^>]*>([^<]*)</button>'));
    assert.ok(button, id); assert.equal(button[1], label); assert.match(button[0], /type="button"/);
  }
  assert.match(html, /<button[^>]*class="action-danger"[^>]*id="backup-restart"[^>]*aria-describedby="backup-restart-note"/, 'Reiniciar pede a confirmação de dois cliques e explica o risco');
  assert.match(html, /<span id="backup-restart-note">Contas na arena do Boss, na Torre, no Místico ou no Safari podem perder a partida\. Reinicie quando nenhuma estiver lá\.<\/span>/);
  assert.doesNotMatch(html, /class="action-danger"[^>]*id="backup-(?:export|import|apply|cancel)"/, 'Confirmar já é a segunda etapa da importação: não pede outro clique');
  assert.match(html, /<p class="section-desc">O backup guarda só as configurações do app\. Não leva senhas, logins das contas, avisos do celular nem credenciais da Twitch ou da Kick\. Da Kick, só leva a opção de prioridade e a lista ordenada de canais\.<\/p>/);
  // As duas regiões de status nascem vazias e sem caixa, mas sempre na árvore de acessibilidade.
  assert.match(html, /<p id="backup-confirm-text" role="status" aria-live="polite"><\/p>/);
  assert.match(html, /<div id="backup-status" class="status-box" role="status" aria-live="polite"><\/div>/);
  assert.match(html, /id="backup-confirm-buttons" class="settings-actions" role="group" aria-labelledby="backup-confirm-text" hidden/);
  const css = fs.readFileSync(require('node:path').join(__dirname, '../src/styles.css'), 'utf8');
  assert.match(css, /#backup-confirm-text:not\(:empty\) \{[^}]*var\(--warn\)/, 'a pergunta é um quadro com os tokens da paleta');
  assert.match(css, /#backup-status:empty \{ display: block; margin: 0; padding: 0; \}/);
  assert.doesNotMatch(html, /\s(?:style|onclick)\s*=/i);
});

test('a tela do backup chama os comandos como o registro (fora de command) e desativa os botões enquanto respondem', () => {
  const renderer = fs.readFileSync(require('node:path').join(__dirname, '../src/renderer.js'), 'utf8');
  assert.match(renderer, /window\.PokeSettings\.createBackupPanel\(\{ onExpire: drawBackup \}\)/, 'a pergunta que vence sozinha sai da tela na hora');
  for (const step of ['export', 'preview', 'apply', 'restart']) assert.match(renderer, new RegExp("backupStep\\('" + step + "'\\)"), step);
  assert.doesNotMatch(renderer, /command\('backup-/, 'os comandos do backup devolvem valor: não passam pelo command() que redesenha o estado');
  assert.match(renderer, /for \(const button of backupButtons\) button\.disabled = true;/);
  assert.match(renderer, /if \(id === 'backup-panel'\) drawBackup\(\)/, 'ao abrir a seção, confere se a pergunta venceu');
  assert.equal((renderer.match(/innerHTML/g) ?? []).length, 1, 'continua sendo o único innerHTML do renderer');
});

test('Novidades da versão: a aba Sobre tem o espaço do indicador e a seção, o cartão vazio e escondido antes das versões', () => {
  assert.match(html, /<span class="tab-label">Sobre<\/span><span class="tab-badge" id="badge-about"><\/span><\/button>/);
  assert.match(html, /<p class="section-desc">Esta é uma versão beta\. Consulte as versões ao relatar um problema\.<\/p>\s*<!--[^\n]*-->\s*<div id="about-news" class="card" hidden><\/div>\s*<dl class="card versions">/,
    'o cartão nasce vazio e escondido: só o renderer o preenche, e só enquanto houver novidades');
  // O renderer.js procura estes ids ao desenhar as novidades e o indicador da aba.
  for (const id of ['about-news', 'badge-about', 'tab-about']) assert.equal(html.split('id="' + id + '"').length - 1, 1, id + ' aparece uma única vez');
});

test('a tela das novidades usa o desenho de PokeSettings, dispensa pela interface e continua sem innerHTML nem estilo inline', () => {
  const read = name => fs.readFileSync(require('node:path').join(__dirname, '../src/' + name), 'utf8');
  const renderer = read('renderer.js'), tools = read('settings-tools.js'), css = read('styles.css');
  assert.match(renderer, /window\.PokeSettings\.createReleaseNotesView\(/);
  assert.match(renderer, /newsShown = newsView\.render\(\{ root: newsBox, notes: state\.releaseNotes \}\);/, 'as novidades vêm do estado, já em texto');
  assert.match(renderer, /command\('release-notes-dismiss'\)/, 'dispensar passa pelo processo principal, que grava a versão já vista');
  assert.match(renderer, /badge\('about', newsShown \? 'nova' : ''/, 'o indicador da aba Sobre acende enquanto há novidades');
  assert.equal((renderer.match(/innerHTML/g) ?? []).length, 1, 'continua sendo o único innerHTML do renderer');
  assert.doesNotMatch(tools, /innerHTML|outerHTML|insertAdjacentHTML|\.style\b|setAttribute\('style'/, 'as novidades entram só por textContent, sem HTML nem estilo inline');
  assert.match(css, /#about-news \{ grid-column: 1\/-1; \}/, 'o cartão ocupa a linha inteira, pela folha de estilo');
  assert.match(css, /:root\[data-text=large\] #about-news li \{ font-size: var\(--page-text\); \}/, 'acompanha o tamanho de texto escolhido em Aparência');
});

test('Relatório de problema: cartão dentro do Registro de erros, antes das linhas, com o botão que copia e a região de status do resultado', () => {
  const panel = html.match(/<section id="log-panel"[^>]*>([\s\S]*?)<\/section>/)[1];
  const card = panel.match(/<div class="card">\s*<h3>Relatório de problema<\/h3>([\s\S]*?)<\/div>\s*<div class="card">\s*<h3>Últimas linhas<\/h3>/);
  assert.ok(card, 'o cartão vem antes do de Últimas linhas, na mesma seção');
  const button = card[1].match(/<button[^>]*\bid="problem-report-copy"[^>]*>([^<]*)<\/button>/);
  assert.ok(button); assert.equal(button[1], 'Copiar relatório de problema'); assert.match(button[0], /type="button"/);
  assert.doesNotMatch(card[1], /action-danger/, 'copiar não apaga nada: não pede confirmação');
  assert.match(card[1], /<div class="settings-actions"><button[^>]*>[^<]*<\/button><span id="problem-report-status" role="status" aria-live="polite"><\/span><\/div>/,
    'o resultado é avisado numa região de status, ao lado do botão');
  assert.match(card[1], /<p>Copia um texto pronto[^<]*últimos 50 eventos do registro\. Não traz senhas, cookies, e-mails, o nome ou o nick das contas nem a pasta do usuário do Windows\.<\/p>/,
    'diz o que copia e o que nunca copia');
  assert.doesNotMatch(panel, /<textarea|contenteditable|\s(?:style|onclick)\s*=/i);
  for (const id of ['problem-report-copy', 'problem-report-status']) assert.equal(html.split('id="' + id + '"').length - 1, 1, id + ' aparece uma única vez');
  const css = fs.readFileSync(require('node:path').join(__dirname, '../src/styles.css'), 'utf8');
  assert.match(css, /#log-panel > \.card \{ grid-column: 1\/-1; \}/, 'os dois cartões da seção ocupam a linha inteira, pela folha de estilo');
});

test('a tela do relatório de problema pede o comando sem valor, desativa o botão enquanto ele responde e só escreve o resultado por textContent', () => {
  const renderer = fs.readFileSync(require('node:path').join(__dirname, '../src/renderer.js'), 'utf8');
  const start = renderer.indexOf('// Relatório de problema:'), block = renderer.slice(start, renderer.indexOf('\n};\n', start) + 4);
  assert.ok(start > 0 && block.includes("problemButton.onclick = async () => {"), 'o bloco do relatório existe');
  assert.match(block, /await window\.poke\.command\('problem-report-copy'\)/, 'pede o relatório ao processo principal, sem valor');
  assert.doesNotMatch(block, /[^.\w]command\('problem-report-copy/, 'não passa pelo command() que redesenha o estado');
  assert.match(block, /problemButton\.disabled = true;[^\n]*\n\s+try \{ await window\.poke\.command\('problem-report-copy'\); problemStatus\.textContent = 'Copiado\. Cole o relatório onde for pedir ajuda\.'; \}\n\s+catch \(error\) \{ problemStatus\.textContent = errorText\(error\); \}\n\s+finally \{ problemButton\.disabled = false;/,
    'desativa antes de pedir, avisa Copiado. ou o erro e reativa no fim');
  assert.match(block, /if \(focused && document\.activeElement === document\.body\) problemButton\.focus\(\);/, 'quem usou o teclado não perde o foco quando o botão desativa');
  assert.doesNotMatch(block, /innerHTML|outerHTML|insertAdjacentHTML|\.style\b|setAttribute\('style'/, 'o resultado entra só por textContent, sem HTML nem estilo inline');
  assert.equal((renderer.match(/innerHTML/g) ?? []).length, 1, 'continua sendo o único innerHTML do renderer');
});

test('Não incomodar e modo privacidade: dois cartões em Alertas, com o interruptor, os dois horários, o estado da janela e nada inline', () => {
  const panel = html.match(/<section id="health-panel"[^>]*>([\s\S]*?)<\/section>/)[1];
  const at = piece => { const index = panel.indexOf(piece); assert.ok(index > 0, 'falta ' + piece); return index; };
  const remote = at('<div class="card" id="remote-card">'), quiet = at('<div class="card" id="quiet-card">'), privacy = at('<div class="card" id="privacy-card">');
  const recover = at('<strong>Tentar recuperar automaticamente</strong>');
  assert.ok(remote < quiet && quiet < privacy && privacy < recover, 'os dois cartões vêm depois do de Avisos no celular e antes do de recuperação');
  const quietCard = panel.slice(quiet, privacy), privacyCard = panel.slice(privacy, recover);
  assert.match(quietCard, /<h3>[^<]*Não incomodar<\/h3>\s*<p class="card-desc">[^<]*<\/p>/);
  for (const word of ['Windows e do celular', 'Atividade', 'silenciado', 'Shiny e lendário sempre avisam']) assert.ok(quietCard.includes(word), word + ': a descrição diz o que acontece com os avisos');
  assert.match(quietCard, /<label class="setting"><span class="setting-text"><strong>Não incomodar<\/strong><small>Pelo relógio deste computador\. A janela pode atravessar a meia-noite\.<\/small><\/span><input type="checkbox" id="quiet-enabled" class="switch"><\/label>/,
    'é um interruptor, e a descrição diz de qual relógio é a janela');
  assert.match(quietCard, /<div class="quiet-hours" role="group" aria-label="Horário do Não incomodar">\s*<label for="quiet-start">Início<input type="time" id="quiet-start"><\/label>\s*<label for="quiet-end">Fim<input type="time" id="quiet-end"><\/label>\s*<\/div>/,
    'início e fim são campos de horário, cada um com o seu rótulo');
  assert.match(quietCard, /<small id="quiet-status" class="quiet-status" role="status"><\/small>\s*<\/div>\s*$/, 'o estado da janela nasce vazio, numa região de status, como o último elemento do cartão');
  assert.match(privacyCard, /<h3>[^<]*Modo privacidade<\/h3>\s*<p class="card-desc">[^<]*<\/p>/);
  for (const word of ['sem detalhes da conta', '"Aviso de uma conta"', 'sem número, nome ou espécie', 'Atividade']) assert.ok(privacyCard.includes(word), word);
  assert.match(privacyCard, /<label class="setting"><span class="setting-text"><strong>Modo privacidade<\/strong><small>[^<]*<\/small><\/span><input type="checkbox" id="private-alerts" class="switch"><\/label>/);
  // Os campos não trazem valor nem marcação prontos: quem os preenche é o estado. Nada de estilo nem de evento inline.
  assert.doesNotMatch(quietCard + privacyCard, /<input[^>]*\s(?:value|checked)=/);
  assert.doesNotMatch(quietCard + privacyCard, /\s(?:style|onclick)\s*=/i);
  for (const id of ['quiet-card', 'quiet-enabled', 'quiet-start', 'quiet-end', 'quiet-status', 'privacy-card', 'private-alerts']) {
    assert.equal(html.split('id="' + id + '"').length - 1, 1, id + ' aparece uma única vez');
  }
  const css = fs.readFileSync(require('node:path').join(__dirname, '../src/styles.css'), 'utf8');
  assert.match(css, /\.quiet-hours \{ display: flex; flex-wrap: wrap;/, 'início e fim lado a lado, pela folha de estilo');
  assert.match(css, /#quiet-status:empty \{ display: none; \}/, 'sem a opção ligada, a linha do estado não ocupa lugar');
});

test('a tela do "Não incomodar" manda só a opção que mudou, pelo comando validado no processo principal, e continua sem innerHTML nem estilo inline', () => {
  const read = name => fs.readFileSync(require('node:path').join(__dirname, '../src/' + name), 'utf8');
  const renderer = read('renderer.js'), activity = read('activity.js'), css = read('styles.css');
  const start = renderer.indexOf('// "Não incomodar" e modo privacidade.'), end = renderer.indexOf('// Diárias.', start);
  assert.ok(start > 0 && end > start, 'o bloco do Não incomodar existe');
  const block = renderer.slice(start, end);
  for (const piece of ["command('quiet-options', { enabled: quiet.enabled.checked })", "command('quiet-options', { privacy: quiet.privacy.checked })",
    "command('quiet-options', { start: quiet.start.value })", "command('quiet-options', { end: quiet.end.value })"]) assert.ok(block.includes(piece), piece);
  assert.equal((block.match(/command\('quiet-options'/g) ?? []).length, 4, 'cada controle manda um comando, só com o que mudou');
  assert.equal((block.match(/command\('/g) ?? []).length, 4, 'nenhum outro comando nasce neste bloco');
  for (const piece of ['quiet.enabled.checked = q.enabled === true;', 'quiet.privacy.checked = state.privateAlerts === true;',
    'if (document.activeElement !== quiet.start) quiet.start.value = q.start;', 'if (document.activeElement !== quiet.end) quiet.end.value = q.end;',
    'quiet.status.textContent = !q.enabled ?', 'Silenciando agora, até ', 'Só shiny e lendário avisam.', 'Fora da janela: silencia das ']) assert.ok(block.includes(piece), piece);
  assert.ok(renderer.indexOf('renderRemote(state);\n  renderQuiet(state);') > 0, 'o desenho roda a cada estado, junto do de Avisos no celular');
  assert.doesNotMatch(block, /innerHTML|outerHTML|insertAdjacentHTML|\.style\b|setAttribute\('style'/);
  assert.equal((renderer.match(/innerHTML/g) ?? []).length, 1, 'continua sendo o único innerHTML do renderer');
  // A Atividade marca o aviso segurado com um texto, nunca com HTML.
  assert.match(activity, /if \(item\.silenced === true\) content\.append\(element\('span', 'activity-silenced', '🔕 silenciado'\)\);/);
  assert.doesNotMatch(activity, /innerHTML|outerHTML|insertAdjacentHTML|\.style\b|setAttribute\('style'/);
  assert.match(css, /\.activity-silenced \{ justify-self: start;[^}]*border-radius: var\(--radius-pill\); color: var\(--text-dim\);/, 'a marca é um rótulo discreto, com os tokens da paleta');
});

test('histórico em Atividade oferece períodos, conta e exportação sem scripts inline', () => {
  const panel = html.split('id="activity-panel"')[1].split('</section>')[0];
  assert.match(panel, /<summary>Histórico de sessões<\/summary>/);
  assert.match(panel, /value="daily">14 dias/);
  assert.match(panel, /value="weekly">8 semanas/);
  assert.match(panel, /id="history-account" aria-label="Conta"/);
  assert.match(panel, /id="history-export"[^>]*>Exportar CSV/);
});

test('barra e Automação usam o Sniper da conta ativa, sem HTML dinâmico nem handlers inline', () => {
  const top = html.split('<div class="top">')[1].split('<dialog')[0];
  const panel = html.split('<section id="sniper-panel"')[1].split('</section>')[0];
  assert.match(top, /<button [^>]*id="sniper-open"[^>]*hidden[^>]*aria-label="[^"]+"[^>]*>[^<]*<span [^>]*data-icon="mira"/);
  assert.match(panel, /<button [^>]*id="sniper-panel-open"[^>]*>Abrir painel do Sniper<\/button>/);
  assert.doesNotMatch(top + panel, /\s(?:style|on\w+)\s*=|<script/i);
  const renderer = fs.readFileSync(require.resolve('../src/renderer'), 'utf8');
  assert.equal((renderer.match(/innerHTML/g) ?? []).length, 1);
  const block = renderer.split('function renderSniper(state)')[1].split('function renderHunt')[0];
  assert.match(block, /state\.accounts\[state\.activeAccount\]/);
  assert.match(block, /open\.hidden = panelOpen\.hidden = !sniper\.installed/);
  assert.match(block, /classList\.toggle\('on', Boolean\(account\?\.sniper\.loaded\)\)/);
  assert.match(block, /open\.setAttribute\('aria-label', open\.title\)/);
  assert.deepEqual([...block.matchAll(/command\('([^']+)'/g)].map(m => m[1]), ['sniper-cockpit']);
  assert.match(block, /open\.onclick = panelOpen\.onclick = .*'sniper-cockpit', \{ id: account\.id \}/);
});

test('cockpit conserva a validação de conta no processo principal e o bloqueio por senha', () => {
  const main = fs.readFileSync(require.resolve('../src/main'), 'utf8');
  const handler = main.split("command === 'sniper-cockpit'")[1].split('else if')[0];
  assert.match(handler, /!Number\.isInteger\(value\?\.id\) \|\| value\.id < 0 \|\| value\.id > 3\) throw [^;]+;\s*sniper\.openCockpit\(value\.id\)/);
  const { allowed } = require('../src/command-guard');
  for (const origin of ['ui','lock']) assert.equal(allowed(origin, 'sniper-cockpit', { id: 0 }, true), false);
});
