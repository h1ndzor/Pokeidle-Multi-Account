// Cria o window.poke que as telas de src/ esperam (o papel de src/preload.js) e marca nelas o que ainda não existe em
// Rust. Entra só nas telas do app, nunca na página do jogo. O texto de NAO vem de catalogo.rs.
(() => {
  'use strict';
  const NAO = __NAO_DISPONIVEL__;
  const interno = window.__TAURI_INTERNALS__;
  const ouvintes = { state: [], atalho: [], senhas: [] };
  const erros = []; // Lido só pela conferência automática.
  let ultimo;

  window.addEventListener('error', e => { if (erros.length < 20) erros.push(String(e.message)); });
  window.addEventListener('unhandledrejection', e => { if (erros.length < 20) erros.push(String(e.reason?.message ?? e.reason)); });

  let aviso, relogio;
  function avisar(texto) {
    if (!aviso) {
      aviso = document.createElement('div');
      aviso.setAttribute('role', 'status');
      Object.assign(aviso.style, { position: 'fixed', left: '6px', right: '6px', bottom: '3px', zIndex: '2147483647', padding: '2px 8px', borderRadius: '6px',
        background: '#342d22', color: '#ecc079', font: '12px "Segoe UI", sans-serif', textAlign: 'center', whiteSpace: 'normal', pointerEvents: 'none' });
    }
    aviso.textContent = texto;
    document.body.append(aviso);
    clearTimeout(relogio);
    relogio = setTimeout(() => aviso.remove(), 4000);
  }

  // CPU que o Windows não informou chega nula. As telas de src/ contam com um número: umas chamam toFixed, e as outras
  // mostrariam 0%, que é outra coisa. O texto é acertado assim que a tela o escreve, antes de aparecer.
  const SEM_CPU = Object.freeze({ toFixed: () => '—' });
  let totalSemCpu = false;
  function preparar(estado) {
    const uso = estado?.usage !== undefined ? estado.usage : estado?.count !== undefined ? estado : undefined; // O rodapé só recebe o total.
    if (uso === undefined) return estado;
    totalSemCpu = Boolean(uso?.total) && uso.total.cpu === null;
    for (const medida of [uso?.total, ...(uso?.accounts ?? [])]) if (medida?.cpu === null) medida.cpu = SEM_CPU;
    return estado;
  }
  const TEXTOS_DA_CPU = [['usage', /—% CPU/g, 'CPU indisponível'], ['cpu', /^CPU 0%$/, 'CPU —', true], ['home-measures', /^CPU: 0%/, 'CPU indisponível', true]];
  function vigiarCpu() {
    for (const [id, era, fica, doTotal] of TEXTOS_DA_CPU) {
      const alvo = document.getElementById(id);
      if (!alvo) continue;
      new MutationObserver(() => {
        let texto = alvo;
        while (texto.firstChild) texto = texto.firstChild;
        if (texto.nodeType === Node.TEXT_NODE && (totalSemCpu || !doTotal)) texto.data = texto.data.replace(era, fica);
      }).observe(alvo, { childList: true });
    }
  }

  async function command(nome, valor) {
    try { return preparar(await interno.invoke('comando', { nome, valor: valor === undefined ? null : valor, temValor: valor !== undefined })); }
    catch (erro) {
      if (String(erro) === NAO) avisar(NAO);
      throw new Error(String(erro));
    } finally { setTimeout(marcarBotoes); } // A tela se redesenha com a resposta e desfaz a marca.
  }

  // Botões sempre à vista de coisas que ainda não existem: clicar explica, em vez de não fazer nada.
  const BOTOES = '#ultra, #passe, button.sniper, #sniper-panel-open, #sniper-accounts button';
  function marcarBotoes() {
    for (const b of document.querySelectorAll(BOTOES)) {
      if (!b.dataset.semRust) {
        b.dataset.semRust = '1';
        b.addEventListener('click', e => { e.preventDefault(); e.stopImmediatePropagation(); avisar(NAO); }, true);
        // A tela desabilita o botão ao se redesenhar, e a busca de comandos clica logo em seguida: um botão desabilitado
        // ignora o clique e o aviso não sairia.
        b.disabled = false;
        Object.defineProperty(b, 'disabled', { get: () => false, set() {} });
      }
      b.setAttribute('aria-disabled', 'true');
      b.title = NAO;
      b.setAttribute('aria-label', (b.textContent.trim() || 'Abrir o Rotom Sniper') + ': ' + NAO);
      b.style.opacity = '.5';
    }
  }

  // Painel → aviso e o que fica parado. Sem lista, o painel inteiro fica parado.
  const PAINEIS = {
    'objectives-panel': ['Os seus objetivos funcionam. O voto é lido do jogo; Passe e Torre automáticos ainda não estão disponíveis em Rust.', []],
    'identity-panel': ['A agenda só guarda os horários por enquanto. Ainda não disponível em Rust: voltar à última hunt e atalhos de teclado dentro da página do jogo.', ['#auto-hunt-accounts < .card']],
    'account-panel': ['Funcionam: nome, cor, lugar, ligar, som, modo leve, estoque e avisos. As extensões estão desligadas nas contas nesta versão. O resto ainda não está disponível em Rust.',
      ['#pa-torre-swap < .card', '#pa-passe-auto < .card', '#pa-hunt2']],
    'health-panel': ['Os avisos do Windows e do celular funcionam. Os do Rotom Sniper, da Kick, do Passe e da Torre automática ainda não estão disponíveis em Rust.',
      ['#notify-options [data-key=sniper] < label', '#notify-options [data-key=kick] < label', '#remote-types [data-key=sniper] < label', '#remote-types [data-key=kick] < label', '#remote-types [data-key=torre-dia] < label']],
    'appearance-panel': ['Os atalhos funcionam com o foco nas telas do app. O atalho global ainda não está disponível em Rust.', ['#shortcut-global < label']],
    'performance': ['Funcionam o uso de CPU e memória, os modos, os perfis e as opções do Windows. O Modo econômico só vale depois de fechar e abrir o programa. "Liberar memória recarregando a conta" ainda não existe em Rust: nenhuma conta é recarregada por causa da memória, e os perfis não mexem nela. ULTRA e popups ainda não estão disponíveis.',
      ['#ultra-binding < .card', '#memory-enabled < .card', '#close-popups < .card']],
    'log-panel': ['Funcionam a leitura do registro, limpar, abrir a pasta e copiar o relatório de problema.', []],
    'password-panel': ['A senha funciona. O modo estrito de sites está sempre ligado nesta versão: só abrem o jogo e os logins.', ['#estrito-sites < label']],
    'activity-panel': ['A lista, o histórico, o CSV e os raros funcionam. Avisos do Rotom Sniper e da Kick ainda não estão disponíveis em Rust.', []],
    'dailies-panel': [NAO], 'twitch-panel': [NAO],
    'lives-app-panel': ['As lives oficiais da Twitch e da Kick abrem em janelas escondidas e mudas deste programa (dá para fechar o navegador). Entrar, abrir, fechar, recarregar, sair, mostrar o saldo, marcar favoritos (contam como seguida), pôr as seguidas primeiro e trocar a live quando cai ou encerra funcionam. Padrão: trocar sozinha e avisar; a opção "Só avisar" mostra o botão Trocar na notificação do Windows. A leitura automática do botão Seguir foi removida nesta versão: só o favorito manual conta como seguida. Fechar uma live à mão a mantém fechada até você abrir de novo ou o jogo mostrar que ela encerrou e ela voltar (queda de conexão do jogo não conta); se a última live cair, o app avisa e continua procurando. Em "Só avisar", um aviso por vaga, e o Trocar abre a live daquele aviso. Favoritos e o modo de troca ficam guardados ao fechar e abrir o app. Pegar o baú e o Daily da Kick está indisponível em Rust: ainda não dá para garantir que o botão clicado seja o grátis, e um engano gastaria seus pontos. Nada clica na página das lives.',
      ['#livesAppAutoBau < label', '#livesAppDailyKick < label']],
    'kick-panel': [NAO], 'lives-panel': [NAO],
    'sniper-panel': ['Desligado nas contas nesta versão: o jogo pede o login na mesma página em que se joga, e uma extensão ligada poderia ler essa tela. Funcionam só importar (para ver se a extensão é aceita), escolher a pasta e remover. Ainda não disponível em Rust: o cockpit, copiar regras e atualizar sozinho.',
      ['#sniper-auto < label']],
    'hunt-panel': ['Desligada nas contas nesta versão: o jogo pede o login na mesma página em que se joga, e uma extensão ligada poderia ler essa tela. Funcionam só importar (para ver se a extensão é aceita), escolher a pasta e remover. Ainda não disponível em Rust: atualizar sozinho.', ['#hunt-auto < label']],
    'torre-panel': [NAO], 'passe-panel': [NAO], 'links-panel': [NAO], 'app-updates': [NAO], 'backup-panel': [NAO], 'mobile-panel': [NAO]
  };
  function parar(el) { el.inert = true; el.style.opacity = '.45'; }
  function achar(regra) {
    const [alvo, dono] = regra.split(' < ');
    const el = document.querySelector(alvo);
    return dono ? el?.closest(dono) : el;
  }
  function marcarPaineis() {
    const faltou = [];
    for (const [id, [texto, partes]] of Object.entries(PAINEIS)) {
      const painel = document.getElementById(id);
      if (!painel) { faltou.push(id); continue; }
      const nota = document.createElement('p');
      nota.className = 'status-box';
      nota.dataset.semRust = id;
      nota.setAttribute('role', 'note');
      nota.style.color = '#ecc079';
      nota.textContent = texto;
      for (const el of partes ? partes.map(achar) : [...painel.children].filter(el => !el.classList.contains('section-head'))) {
        if (el) parar(el); else faltou.push(id);
      }
      const titulo = painel.querySelector('.section-head');
      if (titulo) titulo.after(nota); else painel.prepend(nota);
    }
    for (const regra of ['#menu-browser < label']) { const el = achar(regra); if (el) parar(el); else faltou.push(regra); }
    // Uma tela que mudou de nome não pode perder o aviso em silêncio.
    if (faltou.length) erros.push('aviso sem lugar: ' + faltou.join(', '));

    // O cartão de memória descreve uma recarga que não existe neste app: aqui ele explica isso em vez de prometer.
    const memoria = document.querySelector('#memory-enabled')?.closest('.card');
    if (memoria) {
      const textos = [
        ['small', 'Em Rust esta opção ainda não existe: nenhuma conta é recarregada por causa da memória.'],
        ['details p', 'A recarga por memória do app atual ainda não existe neste programa. Se uma conta ficar pesada, use o botão ↻ dela.']];
      for (const [seletor, texto] of textos) {
        const el = memoria.querySelector(seletor);
        if (el) el.textContent = texto; else erros.push('memória sem ' + seletor);
      }
    }

    // O painel promete guardar as regras ao remover e fala do cockpit: nenhum dos dois foi provado ou existe aqui.
    const doSniper = document.querySelector('#sniper-accounts ~ small');
    if (doSniper) doSniper.textContent = 'Nesta versão, as extensões ficam desligadas em todas as contas.';
    else erros.push('sniper sem texto');

    // O cartão da agenda descreve contas que ligam e desligam por horário. Aqui os horários só são guardados.
    const agenda = document.getElementById('schedule-list'), cartao = agenda?.closest('.card');
    const [descricao, detalhe] = [cartao?.querySelector('p'), cartao?.querySelector('#schedule-list ~ small')];
    if (descricao && detalhe) {
      descricao.textContent = 'Escolha os horários de cada conta e salve. Nesta versão eles só ficam guardados: nenhuma conta liga ou desliga por eles.';
      detalhe.textContent = 'Uma faixa pode terminar no dia seguinte.';
      new MutationObserver(() => {
        for (const titulo of agenda.querySelectorAll('summary')) {
          const texto = titulo.firstChild;
          if (texto?.data?.endsWith(' · Agenda ativa')) texto.data = texto.data.replace(/Agenda ativa$/, 'Horários guardados');
        }
      }).observe(agenda, { childList: true, subtree: true });
    } else erros.push('agenda sem texto');

    // O assistente desenha cada passo na hora. A escolha do perfil fica em Ajustes, que mostra o que cada um muda; o texto
    // de ajuda daqui fala de uma recarga por memória que não existe neste app.
    const corpo = document.getElementById('setup-body');
    new MutationObserver(() => {
      const campos = [...corpo.querySelectorAll('select')].filter(c => [...c.options].some(o => o.value === 'Equilibrado'));
      for (const c of campos) {
        const linha = c.closest('label');
        if (linha.inert) continue;
        parar(linha);
        if (linha.nextElementSibling?.tagName === 'P') linha.nextElementSibling.remove();
        const nota = document.createElement('small');
        nota.textContent = 'Escolha o perfil depois, em Ajustes > Desempenho.';
        linha.after(nota);
      }
    }).observe(corpo, { childList: true });
  }

  // Só neste app: para onde vai a memória, por grupo, e o relatório para copiar. O texto vem pronto do Rust (ponte::memoria),
  // sem nomes, canais, endereços nem pastas.
  function cartaoDeMemoria() {
    const uso = document.getElementById('usage')?.closest('.card');
    if (!uso) { erros.push('memória por grupo sem lugar'); return; }
    const novo = (tag, dados) => Object.assign(document.createElement(tag), dados);
    const cartao = novo('div', { className: 'card', id: 'rust-memoria' });
    const saida = novo('pre', { id: 'rust-memoria-texto', textContent: 'Clique em Atualizar para ver a última medida.' });
    Object.assign(saida.style, { whiteSpace: 'pre-wrap', maxHeight: '320px', overflow: 'auto', font: '12px Consolas, monospace' });
    const ver = novo('button', { type: 'button', id: 'rust-memoria-ver', textContent: 'Atualizar' });
    const copiar = novo('button', { type: 'button', id: 'rust-memoria-copiar', textContent: 'Copiar relatório de memória' });
    const situacao = novo('small', { id: 'rust-memoria-situacao' });
    situacao.setAttribute('role', 'status');
    ver.addEventListener('click', async () => {
      try { saida.textContent = await command('memory-report'); } catch (e) { saida.textContent = e.message; }
    });
    copiar.addEventListener('click', async () => {
      situacao.textContent = 'Copiando…';
      try { await command('memory-report-copy'); situacao.textContent = 'Copiado. Cole onde quiser com Ctrl+V.'; } catch (e) { situacao.textContent = e.message; }
    });
    cartao.append(novo('h3', { textContent: 'Para onde vai a memória' }),
      novo('p', { textContent: 'Soma de todos os processos do programa, por grupo: contas, telas, lives, navegador e o próprio programa. O relatório não leva nomes, canais, endereços nem pastas.' }),
      saida, ver, copiar, situacao);
    uso.after(cartao);
  }

  function receber(canal, dado) {
    if (canal === 'state') ultimo = preparar(dado);
    for (const f of ouvintes[canal] ?? []) f(dado);
    marcarBotoes();
  }
  Object.defineProperty(window, '__pokeReceber', { value: receber });
  Object.defineProperty(window, '__pokeErros', { value: erros });
  Object.defineProperty(window, 'poke', { value: Object.freeze({
    command,
    onState(f) { ouvintes.state.push(f); if (ultimo !== undefined) f(ultimo); },
    onCommandShortcut(f) { ouvintes.atalho.push(f); },
    onClearPasswords(f) { ouvintes.senhas.push(f); }
  }) });
  document.addEventListener('DOMContentLoaded', () => {
    if (document.getElementById('settings-panel')) { marcarPaineis(); cartaoDeMemoria(); }
    vigiarCpu();
    marcarBotoes();
  });
})();
