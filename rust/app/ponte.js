// Cria o window.poke que as telas de src/ esperam (o papel de src/preload.js) e marca nelas o que ainda não existe em
// Rust. Entra só nas telas do app, nunca na página do jogo. O texto de NAO vem de catalogo.rs.
(() => {
  'use strict';
  const NAO = __NAO_DISPONIVEL__;
  // Painéis que esta versão não usa: o vigia da Kick/Twitch no navegador (as lives ficam no app) e o acesso pelo celular.
  const SECOES_OCULTAS = Object.freeze(['twitch-panel', 'kick-panel', 'mobile-panel']);
  Object.defineProperty(window, '__pokeSecoesOcultas', { value: SECOES_OCULTAS });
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
    }
  }

  // Painel → aviso e o que fica parado. Sem lista, o painel inteiro fica parado.
  const PAINEIS = {
    'account-panel': ['Funcionam: nome, cor, lugar, ligar, som, modo leve, estoque, lembretes, avisos e a /hunt (só consulta). O navegador dos links ainda não está disponível em Rust.',
      ['#pa-browser < label']],
    'health-panel': ['Os avisos do Windows e do celular funcionam. O aviso do vigia da Kick no navegador ainda não está disponível em Rust.',
      ['#notify-options [data-key=kick] < label', '#remote-types [data-key=kick] < label']],
    'appearance-panel': ['Os atalhos funcionam com o foco nas telas do app. O atalho global ainda não está disponível em Rust.', ['#shortcut-global < label']],
    'performance': ['Funcionam o uso de CPU e memória, os modos, os perfis e as opções do Windows. O Modo econômico só vale depois de fechar e abrir o programa. "Liberar memória recarregando a conta" ainda não existe em Rust: nenhuma conta é recarregada por causa da memória, e os perfis não mexem nela. Fechar os popups de votação ainda não está disponível em Rust.',
      ['#memory-enabled < .card', '#close-popups < .card']],
    'password-panel': ['A senha funciona. O modo estrito de sites está sempre ligado nesta versão: só abrem o jogo e os logins.', ['#estrito-sites < label']],
    'lives-app-panel': ['As lives oficiais da Twitch e da Kick abrem em janelas escondidas e mudas deste programa (dá para fechar o navegador). Entrar, abrir, fechar, recarregar, sair, mostrar o saldo, marcar favoritos (contam como seguida), pôr as seguidas primeiro e trocar a live quando cai ou encerra funcionam. Padrão: trocar sozinha e avisar; a opção "Só avisar" mostra o botão Trocar na notificação do Windows. A leitura automática do botão Seguir foi removida nesta versão: só o favorito manual conta como seguida. Fechar uma live à mão a mantém fechada até você abrir de novo ou o jogo mostrar que ela encerrou e ela voltar (queda de conexão do jogo não conta); se a última live cair, o app avisa e continua procurando. Em "Só avisar", um aviso por vaga, e o Trocar abre a live daquele aviso. Favoritos e o modo de troca ficam guardados ao fechar e abrir o app. Pegar o baú e o Daily da Kick está indisponível em Rust: ainda não dá para garantir que o botão clicado seja o grátis, e um engano gastaria seus pontos. Nada clica na página das lives.',
      ['#livesAppAutoBau < label', '#livesAppDailyKick < label']],
    'log-panel': ['Funcionam a leitura do registro, limpar, abrir a pasta e copiar o relatório de problema.', []],
    'lives-panel': [NAO], 'links-panel': [NAO], 'app-updates': [NAO]
  };
  function parar(el) { el.inert = true; el.style.opacity = '.45'; }
  function achar(regra) {
    const [alvo, dono] = regra.split(' < ');
    const el = document.querySelector(alvo);
    return dono ? el?.closest(dono) : el;
  }
  function marcarPaineis() {
    for (const id of SECOES_OCULTAS) {
      const painel = document.getElementById(id);
      if (painel) painel.hidden = true;
      const aba = document.getElementById('tab-' + id.replace(/-panel$/, ''));
      if (aba) aba.hidden = true;
    }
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
    } else erros.push('memória sem cartão');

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

  // ---- /hunt for PokeIdle (só consulta) ----
  // A aba e o painel entram no instante em que pages.js publica window.PokePages: o HTML de src/ já está todo na página, e
  // renderer.js ainda não leu as abas. Assim a aba é uma aba como as outras (mostrar, esconder, buscar), sem mexer em src/.
  // O app não lê nada da /hunt e não age pelo que ela mostra: estes controles só importam, ligam, desligam e removem.
  const HUNT_AVISO = 'Atenção: a /hunt roda dentro da página do jogo, onde você também faz login, e envia medições das suas caças (mapa, abates por hora, tempo de caça) a um servidor do autor dela. Vem desligada: ligue só nas contas em que quiser.';
  let huntErro = null; // { texto, ate }: o último erro de um pedido da /hunt, mostrado no painel por 20 s.
  function criarHunt() {
    const abas = document.getElementById('settings-tabs'), porConta = document.getElementById('account-panel');
    const vizinhoAba = document.getElementById('tab-account'), vizinhoPainel = porConta;
    if (!abas || !porConta || !vizinhoAba || document.getElementById('hunt-panel')) { if (abas && !document.getElementById('hunt-panel')) erros.push('/hunt sem lugar'); return; }
    const novo = (tag, dados = {}, filhos = []) => { const el = Object.assign(document.createElement(tag), dados); el.append(...filhos); return el; };
    const aba = novo('button', { type: 'button', id: 'tab-hunt', title: '/hunt (consulta)' }, [
      novo('span', { className: 'tab-icon icon-slot' }), novo('span', { className: 'tab-label', textContent: '/hunt (consulta)' })]);
    aba.setAttribute('role', 'tab'); aba.dataset.panel = 'hunt-panel';
    aba.setAttribute('aria-label', '/hunt (consulta)'); aba.setAttribute('aria-controls', 'hunt-panel');
    aba.firstChild.dataset.icon = 'espadas'; aba.firstChild.setAttribute('aria-hidden', 'true');
    vizinhoAba.after(aba);
    const botao = (id, texto, classe = '') => novo('button', { type: 'button', id, textContent: texto, className: classe });
    const situacao = novo('div', { id: 'hunt-status', className: 'status-box' }); situacao.setAttribute('role', 'status');
    const aviso = novo('p', { id: 'hunt-aviso', className: 'status-box', textContent: HUNT_AVISO }); aviso.setAttribute('role', 'note'); aviso.style.color = '#ecc079';
    const painel = novo('section', { id: 'hunt-panel', className: 'settings-section', tabIndex: -1, hidden: true }, [
      novo('div', { className: 'section-head' }, [novo('h2', { textContent: '🗡 /hunt for PokeIdle' }), novo('span', { id: 'hunt-version', className: 'pill' })]),
      novo('p', { className: 'section-desc', textContent: 'Extensão de outro autor, só para consulta: mostra na página do jogo as melhores hunts por XP/h e ouro/h. Ela não joga, não clica e não troca de caça; o app também não lê nada dela.' }),
      aviso,
      novo('div', { className: 'card' }, [
        novo('h3', { textContent: 'Extensão' }),
        novo('p', { textContent: 'O app copia a /hunt que a Chrome Web Store instalou no seu Chrome, Edge, Brave, Opera ou Vivaldi (só a do ID da loja) e só aceita uma versão que peça o mesmo que a da loja: nenhuma permissão e só a página do jogo. Uma pasta copiada à mão não é aceita. Ela não se atualiza sozinha: para trocar de versão, importe de novo, e ligue de novo nas contas.' }),
        Object.assign(novo('div', { className: 'hunt-acoes' }, [botao('hunt-import', 'Importar do navegador', 'action-primary'), botao('hunt-remove', 'Remover', 'action-danger')]),
          { style: 'display:flex;flex-wrap:wrap;gap:8px;margin:8px 0' }),
        situacao,
        novo('small', { textContent: 'Sem a extensão no navegador: instale "/hunt for PokeIdle" pela Chrome Web Store e clique em Importar. Depois da primeira importação, feche e abra o app para poder ligar nas contas.' })]),
      novo('div', { className: 'card', id: 'hunt-accounts-card' }, [
        novo('h3', { textContent: 'Contas' }),
        novo('p', { textContent: 'Ligar ou desligar recarrega só a página daquela conta.' }),
        novo('div', { id: 'hunt-accounts', className: 'account-grid' })])]);
    painel.setAttribute('role', 'tabpanel'); painel.setAttribute('aria-labelledby', 'tab-hunt');
    vizinhoPainel.after(painel);
    for (let id = 0; id < 4; id++) {
      const entrada = novo('input', { type: 'checkbox', className: 'switch', id: 'hunt-conta-' + id });
      const linha = novo('label', { className: 'hunt-conta' }, [novo('strong', { textContent: 'Conta ' + (id + 1) }), entrada, novo('small')]);
      linha.style.cssText = 'display:flex;flex-direction:column;gap:4px';
      linha.htmlFor = entrada.id;
      entrada.addEventListener('change', () => ligarHunt(id, entrada.checked, entrada));
      document.getElementById('hunt-accounts').append(linha);
    }
    // No painel "Por conta", para a conta escolhida nele.
    const chave = novo('input', { type: 'checkbox', className: 'switch', id: 'rust-hunt-conta' });
    const nota = novo('small', { id: 'rust-hunt-conta-nota' });
    const linha = novo('label', { className: 'setting' }, [novo('span', { className: 'setting-text' }, [novo('strong', { textContent: 'Ligar a /hunt nesta conta' }), nota]), chave]);
    linha.htmlFor = chave.id;
    porConta.append(novo('div', { className: 'card', id: 'rust-hunt-conta-card' }, [novo('h3', { textContent: '🗡 /hunt for PokeIdle (consulta)' }), linha]));
    chave.addEventListener('change', () => { const id = contaDoPainel(); if (id !== null) ligarHunt(id, chave.checked, chave); });
    document.getElementById('pa-picker')?.addEventListener('click', () => setTimeout(() => desenharHunt(ultimo)));
    for (const [id, nome] of [['hunt-import', 'hunt-import'], ['hunt-remove', 'hunt-remove']]) {
      document.getElementById(id).addEventListener('click', async e => {
        const b = e.currentTarget; b.disabled = true;
        try { await pedirHunt(nome); } finally { b.disabled = false; desenharHunt(ultimo); }
      });
    }
  }
  // A conta que o painel "Por conta" mostra agora (o botão marcado na escolha), ou null.
  function contaDoPainel() {
    const i = [...(document.getElementById('pa-picker')?.children ?? [])].findIndex(b => b.getAttribute('aria-pressed') === 'true');
    return i >= 0 ? i : null;
  }
  async function pedirHunt(nome, valor) {
    try { const r = await command(nome, valor); huntErro = null; return r; }
    catch (e) { huntErro = { texto: e.message, ate: Date.now() + 20000 }; desenharHunt(ultimo); return null; }
  }
  async function ligarHunt(id, liga, entrada) {
    entrada.disabled = true;
    try { await pedirHunt('hunt-enabled', { id, enabled: liga }); } finally { entrada.disabled = false; desenharHunt(ultimo); }
  }
  function textoDaConta(conta, hunt) {
    if (!hunt?.installed) return 'Não importada: veja Ajustes → /hunt (consulta).';
    if (!conta.enabled) return 'conta desligada';
    return !conta.hunt?.enabled ? 'desligada' : conta.hunt.loaded ? 'carregada nesta conta' : 'aguardando';
  }
  function desenharHunt(estado) {
    const hunt = estado?.hunt, painel = document.getElementById('hunt-panel');
    if (!hunt || !painel || !Array.isArray(estado.accounts)) return;
    document.getElementById('hunt-version').textContent = hunt.installed ? 'v' + hunt.version : 'não importada';
    document.getElementById('hunt-import').textContent = hunt.installed ? 'Importar de novo do navegador' : 'Importar do navegador';
    document.getElementById('hunt-remove').hidden = !hunt.installed;
    for (const id of ['hunt-import', 'hunt-remove']) if (hunt.busy) document.getElementById(id).disabled = true;
    const recente = huntErro && Date.now() < huntErro.ate ? huntErro.texto : '';
    const situacao = document.getElementById('hunt-status');
    situacao.textContent = hunt.busy ? 'Trabalhando…' : recente || hunt.message || (hunt.installed ? '' : 'Não importada.');
    situacao.classList.toggle('error', !hunt.busy && Boolean(recente));
    document.getElementById('hunt-accounts-card').hidden = !hunt.installed;
    const quantas = Number(estado.accountCount) || 4;
    estado.accounts.forEach((conta, id) => {
      const entrada = document.getElementById('hunt-conta-' + id);
      if (!entrada) return;
      const linha = entrada.closest('label');
      linha.hidden = id >= quantas;
      linha.querySelector('strong').textContent = conta.name || 'Conta ' + (id + 1);
      entrada.checked = Boolean(conta.hunt?.enabled);
      entrada.disabled = Boolean(hunt.busy) || !hunt.installed;
      linha.querySelector('small').textContent = textoDaConta(conta, hunt);
    });
    const id = contaDoPainel(), chave = document.getElementById('rust-hunt-conta');
    if (id !== null && chave && estado.accounts[id]) {
      chave.checked = Boolean(estado.accounts[id].hunt?.enabled);
      chave.disabled = Boolean(hunt.busy) || !hunt.installed;
      document.getElementById('rust-hunt-conta-nota').textContent = (recente ? recente + ' ' : '') + textoDaConta(estado.accounts[id], hunt);
    }
  }
  let paginas;
  Object.defineProperty(window, 'PokePages', {
    configurable: true,
    get: () => paginas,
    set(v) {
      paginas = v;
      if (v?.groups?.ajustes && document.getElementById('settings-tabs')) {
        const i = v.groups.ajustes.indexOf('account-panel');
        if (!v.groups.ajustes.includes('hunt-panel')) v.groups.ajustes.splice(i < 0 ? v.groups.ajustes.length : i + 1, 0, 'hunt-panel');
        criarHunt();
      }
    }
  });

  function receber(canal, dado) {
    if (canal === 'state') ultimo = preparar(dado);
    for (const f of ouvintes[canal] ?? []) f(dado);
    if (canal === 'state') desenharHunt(ultimo);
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
  });
})();
