// Gera tests/fixtures/app-updates.json rodando o JS original (src/app-updates.js) com um
// atualizador de mentira e timers colecionáveis, como no teste do app. Cada passo registra
// o que mudou; o teste Rust reproduz os mesmos passos na máquina portada.
const { gravar } = require('./gerar-comum.cjs');
const { EventEmitter } = require('node:events');
const { createUpdates, CHECK_EVERY_MS, INSTALL_GRACE_MS } = require('../../../../src/app-updates');

const setImmediateAsync = () => new Promise(resolve => setImmediate(resolve));

async function rodarCenario(c) {
  const flags = [], chamadas = [], anuncios = [], erros = [], estados = [], timers = [], salvos = [], canalErros = [];
  let notificacoes = 0;
  let comportamento = {};

  const updater = new EventEmitter();
  for (const nome of ['autoDownload', 'autoInstallOnAppQuit', 'allowPrerelease', 'allowDowngrade']) {
    let valor = undefined;
    Object.defineProperty(updater, nome, {
      get: () => valor,
      set: v => { valor = v; flags.push([nome, v]); },
      configurable: true
    });
  }
  const tokenNovo = () => ({ cancelled: false, cancel() { this.cancelled = true; chamadas.push('cancel'); } });
  const emitir = ev => {
    if (ev.tipo === 'checking-for-update') updater.emit('checking-for-update');
    else if (ev.tipo === 'update-available') updater.emit('update-available', 'versao' in ev ? { version: ev.versao } : {});
    else if (ev.tipo === 'update-not-available') updater.emit('update-not-available');
    else if (ev.tipo === 'download-progress') updater.emit('download-progress', 'percento' in ev ? { percent: ev.percento } : {});
    else if (ev.tipo === 'update-downloaded') updater.emit('update-downloaded', 'versao' in ev ? { version: ev.versao } : {});
    else if (ev.tipo === 'error') updater.emit('error', Error(ev.mensagem));
  };
  // Cada fase emite os seus eventos: verificação emite disponibilidade/erro; download emite progresso e conclusão.
  const daVerificacao = ev => ['checking-for-update', 'update-available', 'update-not-available', 'error'].includes(ev.tipo);
  const doDownload = ev => ['download-progress', 'update-downloaded', 'error'].includes(ev.tipo);
  updater.checkForUpdates = async () => {
    chamadas.push('check');
    for (const ev of comportamento.emite || []) if (daVerificacao(ev)) emitir(ev);
    if (comportamento.erro !== undefined) throw Error(comportamento.erro);
    return comportamento.semToken ? {} : { cancellationToken: tokenNovo() };
  };
  updater.downloadUpdate = async token => {
    chamadas.push('download');
    for (const ev of comportamento.emite || []) if (doDownload(ev)) emitir(ev);
    if (comportamento.cancelaToken) token.cancelled = true;
    if (comportamento.erro !== undefined) throw Error(comportamento.erro);
  };
  updater.quitAndInstall = (silent, runAfter) => {
    if (comportamento.quitErro !== undefined) throw Error(comportamento.quitErro);
    chamadas.push('install silent=' + silent + ' runAfter=' + runAfter);
  };

  const control = createUpdates({
    updater,
    enabled: c.habilitado !== false,
    version: c.versao !== undefined ? c.versao : '0.4.0',
    preference: c.preferencia,
    disabledReason: c.motivo !== undefined ? c.motivo : 'modo de desenvolvimento',
    notify: () => { notificacoes++; },
    prepareInstall: async () => {
      if (comportamento.prepareErro !== undefined) {
        if (comportamento.prepareErro === null) throw undefined;
        throw Error(comportamento.prepareErro);
      }
      chamadas.push('flush');
    },
    announce: version => anuncios.push(version === undefined ? null : version),
    onError: error => erros.push(error && error.message !== undefined ? error.message : null),
    every: (fn, ms) => timers.push({ fn, ms }),
    delay: (fn, ms) => timers.push({ fn, ms })
  });

  for (const passo of c.passos) {
    if (passo.config) comportamento = passo.config;
    if (passo.acao) await control.action(passo.acao);
    if (passo.evento) emitir(passo.evento);
    if ('travar' in passo) control.setLocked(passo.travar);
    if ('canal' in passo) {
      try {
        control.setChannel(passo.canal, valor => {
          if (passo.persistErro !== undefined) throw Error(passo.persistErro);
          salvos.push(valor);
        });
      } catch (e) { canalErros.push(e.message); }
    }
    if (passo.saindo) control.markQuitting();
    if ('desarmar' in passo) control.disarmInstall(passo.desarmar === null ? undefined : passo.desarmar);
    if (passo.iniciar) control.start();
    if (typeof passo.tico === 'number') { comportamento = passo.config || {}; await timers[passo.tico].fn(); }
    if (typeof passo.prazo === 'number') { await timers[passo.prazo].fn(); }
    if (passo.estado) estados.push(control.getState());
    await setImmediateAsync();
  }

  return { flags, chamadas, anuncios, erros, estados, timers: timers.map(t => t.ms), salvos, canalErros, notificacoes };
}

const ok = { emite: [{ tipo: 'update-available', versao: '0.5.0' }, { tipo: 'download-progress', percento: 65 }, { tipo: 'update-downloaded', versao: '0.5.0' }] };
const baixa = { emite: [{ tipo: 'download-progress', percento: 65 }, { tipo: 'update-downloaded', versao: '0.5.0' }] };
const base = c => ({ passos: [], ...c });

(async () => {
const cenarios = [];
const adicionar = async c => {
  c = base(c);
  c.saida = await rodarCenario(c);
  cenarios.push(c);
};

// 1. Caminho feliz: baixa, avisa uma vez, instala ao fechar desbloqueado; trava e destrava.
await adicionar({
  nome: 'baixa avisa e instala ao fechar', habilitado: true, versao: '0.4.0',
  passos: [
    { estado: true },
    { acao: 'install', config: baixa },
    { estado: true },
    { acao: 'check', config: ok },
    { estado: true },
    { travar: true }, { estado: true },
    { travar: false }, { estado: true },
    { evento: { tipo: 'update-downloaded', versao: '0.5.0' } }, { estado: true }
  ]
});

// 2. Instalar duas vezes: a segunda não repete.
await adicionar({
  nome: 'instalar duas vezes',
  passos: [
    { acao: 'check', config: ok },
    { acao: 'download', config: baixa },
    { acao: 'install', config: {} },
    { acao: 'install', config: {} },
    { estado: true }
  ]
});

// 3. Tique periódico com versão pronta não verifica de novo; erro depois de pronta não perde.
await adicionar({
  nome: 'periodico com versao pronta', iniciar: true,
  passos: [
    { iniciar: true },
    { estado: true },
    { tico: 0, config: ok },
    { acao: 'download', config: baixa },
    { estado: true },
    { tico: 0, config: ok },
    { estado: true },
    { evento: { tipo: 'error', mensagem: 'rede' } },
    { estado: true }
  ]
});

// 4. Modo de desenvolvimento não consulta nem instala.
await adicionar({
  nome: 'desabilitado', habilitado: false, motivo: 'modo de desenvolvimento',
  passos: [
    { estado: true },
    { acao: 'check', config: ok },
    { acao: 'install', config: baixa },
    { iniciar: true },
    { estado: true },
    { travar: true }, { travar: false },
    { estado: true }
  ]
});

// 5. Falha de rede: verifica de novo, inclusive no meio.
await adicionar({
  nome: 'falha de rede e retoma',
  passos: [
    { acao: 'check', config: { erro: 'offline' } },
    { estado: true },
    { acao: 'check', config: { emite: [{ tipo: 'update-available', versao: '0.5.0' }, { tipo: 'error', mensagem: 'caiu' }], semToken: true } },
    { estado: true },
    { acao: 'check', config: ok },
    { acao: 'download', config: baixa },
    { estado: true }
  ]
});

// 6. Cada falha vai para o registro com o erro original; instalar sem versão não é falha.
await adicionar({
  nome: 'erros no registro',
  passos: [
    { acao: 'check', config: { erro: 'offline' } },
    { evento: { tipo: 'error', mensagem: '404' } },
    { estado: true },
    { acao: 'install', config: baixa },
    { evento: { tipo: 'error', mensagem: 'caiu' } },
    { estado: true }
  ]
});

// 7. Troca de canal descarta oferta e pacote pronto; flags mudam só na próxima consulta.
await adicionar({
  nome: 'troca de canal e flags',
  passos: [
    { canal: 'beta' }, { estado: true },
    { acao: 'check', config: ok },
    { acao: 'download', config: baixa },
    { estado: true },
    { canal: 'stable' }, { estado: true },
    { acao: 'install', config: {} },
    { estado: true },
    { acao: 'check', config: ok },
    { estado: true }
  ]
});

// 8. Estável recusa manifesto pré-release e conclusão atrasada.
await adicionar({
  nome: 'estavel recusa prerelease',
  passos: [
    { acao: 'check', config: { emite: [{ tipo: 'update-available', versao: '2.0.0-beta.1' }] } },
    { estado: true },
    { acao: 'download', config: baixa },
    { evento: { tipo: 'update-downloaded', versao: '2.0.0-beta.1' } },
    { acao: 'install', config: baixa },
    { estado: true }
  ]
});

// 9. Tag final com build mal rotulado passa no canal estável (o corte do + não tem hífen).
await adicionar({
  nome: 'tag final com build',
  passos: [
    { acao: 'check', config: { emite: [{ tipo: 'update-available', versao: '2.0.0+build-x' }] } },
    { estado: true },
    { acao: 'download', config: baixa },
    { estado: true }
  ]
});

// 10. Preferência Beta resiste: versão final instalada não rebaixa a escolha.
await adicionar({
  nome: 'preferencia beta com versao final', preferencia: 'beta', versao: '1.2.0',
  passos: [
    { estado: true },
    { acao: 'check', config: { emite: [{ tipo: 'update-available', versao: '1.3.0-beta.1' }] } },
    { estado: true }
  ]
});

// 11. Sem escolha salva, a estável não aceita a beta oferecida.
await adicionar({
  nome: 'sem preferencia recusa beta', versao: '1.2.0',
  passos: [
    { estado: true },
    { acao: 'check', config: { emite: [{ tipo: 'update-available', versao: '1.3.0-beta.1' }] } },
    { estado: true }
  ]
});

// 12. Escolher Estável antes de sair da beta: escolha guardada, sem rebaixar.
await adicionar({
  nome: 'escolher estavel na beta', preferencia: 'beta', versao: '1.3.0-beta.1',
  passos: [
    { estado: true },
    { canal: 'stable' }, { estado: true },
    { acao: 'check', config: { emite: [{ tipo: 'update-available', versao: '1.3.0-beta.1' }] } },
    { estado: true }
  ]
});

// 13. Erro ao instalar sem o app sair: libera Verificar, lembra a versão, não repete ao fechar.
await adicionar({
  nome: 'erro ao instalar sem sair',
  passos: [
    { acao: 'check', config: ok },
    { acao: 'download', config: baixa },
    { acao: 'install', config: { quitErro: 'não saiu' } },
    { estado: true },
    { acao: 'check', config: ok },
    { estado: true },
    { acao: 'install', config: {} },
    { estado: true }
  ]
});

// 14. Prazo de segurança devolve a tela sem evento de erro.
await adicionar({
  nome: 'prazo de seguranca',
  passos: [
    { acao: 'check', config: ok },
    { acao: 'download', config: baixa },
    { acao: 'install', config: {} },
    { estado: true },
    { prazo: 0 },
    { estado: true }
  ]
});

// 15. Fechamento confirmado: erro novo silenciado e prazo sem efeito.
await adicionar({
  nome: 'saindo silencia',
  passos: [
    { acao: 'check', config: ok },
    { acao: 'download', config: baixa },
    { acao: 'install', config: {} },
    { saindo: true },
    { evento: { tipo: 'error', mensagem: 'tarde demais' } },
    { estado: true },
    { prazo: 0 },
    { estado: true }
  ]
});

// 16. Sessões sem gravar desarmam a saída; travar e destravar não rearma.
await adicionar({
  nome: 'desarma por sessoes',
  passos: [
    { acao: 'check', config: ok },
    { acao: 'download', config: baixa },
    { estado: true },
    { desarmar: 'Versão pronta, mas não instala ao fechar nesta saída.' },
    { estado: true },
    { travar: true }, { travar: false },
    { estado: true }
  ]
});

// 17. Desarmar sem mensagem mantém a atual.
await adicionar({
  nome: 'desarmar sem mensagem',
  passos: [
    { acao: 'check', config: ok },
    { acao: 'download', config: baixa },
    { desarmar: null },
    { estado: true }
  ]
});

// 18. Depois de erro ao instalar, o tique com a MESMA versão não rearma a instalação ao fechar.
await adicionar({
  nome: 'tique mesma versao nao rearma', iniciar: true,
  passos: [
    { iniciar: true },
    { acao: 'check', config: ok },
    { acao: 'download', config: baixa },
    { acao: 'install', config: { quitErro: 'não saiu' } },
    { estado: true },
    { tico: 0, config: ok },
    { estado: true },
    { acao: 'install', config: {} },
    { estado: true }
  ]
});

// 19. Versão nova depois do erro rearma a instalação ao fechar.
await adicionar({
  nome: 'versao nova rearma', iniciar: true,
  passos: [
    { iniciar: true },
    { acao: 'check', config: ok },
    { acao: 'download', config: baixa },
    { acao: 'install', config: { quitErro: 'não saiu' } },
    { estado: true },
    { tico: 0, config: { emite: [{ tipo: 'update-available', versao: '0.6.0' }, { tipo: 'download-progress', percento: 80 }, { tipo: 'update-downloaded', versao: '0.6.0' }] } },
    { estado: true }
  ]
});

// 20. Trocar de canal esquece a versão que falhou.
await adicionar({
  nome: 'canal novo esquece falha', iniciar: true,
  passos: [
    { iniciar: true },
    { acao: 'check', config: ok },
    { acao: 'download', config: baixa },
    { acao: 'install', config: { quitErro: 'não saiu' } },
    { tico: 0, config: ok },
    { estado: true },
    { canal: 'beta' },
    { tico: 0, config: ok },
    { estado: true }
  ]
});

// 21. Falha ao persistir o canal não esquece a versão que falhou.
await adicionar({
  nome: 'persistencia falha mantem estado', iniciar: true,
  passos: [
    { iniciar: true },
    { acao: 'check', config: ok },
    { acao: 'download', config: baixa },
    { acao: 'install', config: { quitErro: 'não saiu' } },
    { estado: true },
    { canal: 'beta', persistErro: 'EIO: disco falhou' },
    { estado: true },
    { tico: 0, config: ok },
    { estado: true }
  ]
});

// 22. Escolher o mesmo canal não esquece a versão que falhou.
await adicionar({
  nome: 'mesmo canal mantem', iniciar: true,
  passos: [
    { iniciar: true },
    { acao: 'check', config: ok },
    { acao: 'download', config: baixa },
    { acao: 'install', config: { quitErro: 'não saiu' } },
    { canal: 'stable' }, { estado: true },
    { tico: 0, config: ok },
    { estado: true }
  ]
});

// 23. Exceção síncrona de quitAndInstall é falha da tentativa, sem mensagem genérica.
await adicionar({
  nome: 'quitAndInstall lanca', iniciar: true,
  passos: [
    { iniciar: true },
    { acao: 'check', config: ok },
    { acao: 'download', config: baixa },
    { acao: 'install', config: { quitErro: 'instalador explodiu' } },
    { estado: true },
    { tico: 0, config: ok },
    { estado: true }
  ]
});

// 24. Falha no preparo tem mensagem própria.
await adicionar({
  nome: 'preparo falha com mensagem',
  passos: [
    { acao: 'check', config: ok },
    { acao: 'download', config: baixa },
    { acao: 'install', config: { prepareErro: 'Não foi possível gravar as sessões de 2 conta(s). A atualização não começou.' } },
    { estado: true }
  ]
});

// 25. Preparo rejeita sem mensagem: usa a mensagem padrão (error?.message || ...).
await adicionar({
  nome: 'preparo falha sem mensagem',
  passos: [
    { acao: 'check', config: ok },
    { acao: 'download', config: baixa },
    { acao: 'install', config: { prepareErro: null } },
    { estado: true }
  ]
});

// 26. Preparo falha com mensagem vazia: também cai na mensagem padrão.
await adicionar({
  nome: 'preparo falha mensagem vazia',
  passos: [
    { acao: 'check', config: ok },
    { acao: 'download', config: baixa },
    { acao: 'install', config: { prepareErro: '' } },
    { estado: true }
  ]
});

// 27. Bloqueio cancela o download (cancelamento por dentro da chamada) e volta ao repouso.
await adicionar({
  nome: 'download cancelado',
  passos: [
    { acao: 'check', config: { emite: [{ tipo: 'update-available', versao: '0.5.0' }], semToken: true } },
    { estado: true },
    { travar: true }, { estado: true },
    { travar: false, config: { emite: [{ tipo: 'download-progress', percento: 30 }], cancelaToken: true, erro: 'cancelado' } },
    { estado: true },
    { acao: 'check', config: { emite: [{ tipo: 'update-available', versao: '0.5.0' }], semToken: true } },
    { estado: true }
  ]
});

// 28. Check sem token de cancelamento: oferta vazia não baixa.
await adicionar({
  nome: 'check sem token',
  passos: [
    { acao: 'check', config: { emite: [{ tipo: 'update-available', versao: '0.5.0' }], semToken: true } },
    { estado: true },
    { acao: 'download', config: baixa },
    { estado: true }
  ]
});

// 29. Percentos: clamp em 0..100, arredondamento meio para cima, NaN/ausente viram 0.
await adicionar({
  nome: 'percentos variados',
  passos: [
    { acao: 'check', config: { emite: [
      { tipo: 'update-available', versao: '0.5.0' },
      { tipo: 'download-progress', percento: 0 },
      { tipo: 'download-progress', percento: 99.4 },
      { tipo: 'download-progress', percento: 99.5 },
      { tipo: 'download-progress', percento: 100 },
      { tipo: 'download-progress', percento: 150 },
      { tipo: 'download-progress', percento: 'NaN' },
      { tipo: 'download-progress' },
      { tipo: 'download-progress', percento: '50' },
      { tipo: 'download-progress', percento: '' },
      { tipo: 'download-progress', percento: null },
      { tipo: 'download-progress', percento: true },
      { tipo: 'update-downloaded', versao: '0.5.0' }
    ] } },
    { estado: true }
  ]
});

// 30. Conclusão de outra versão é descartada.
await adicionar({
  nome: 'conclusao de outra versao',
  passos: [
    { acao: 'check', config: { emite: [{ tipo: 'update-available', versao: '0.5.0' }, { tipo: 'update-downloaded', versao: '0.9.9' }] } },
    { estado: true }
  ]
});

// 31. Evento checking-for-update e update-not-available nos estados certos e errados.
await adicionar({
  nome: 'eventos de verificacao',
  passos: [
    { evento: { tipo: 'checking-for-update' } }, { estado: true },
    { evento: { tipo: 'update-not-available' } }, { estado: true },
    { evento: { tipo: 'error', mensagem: 'estranho' } },
    { estado: true },
    { acao: 'check', config: { emite: [{ tipo: 'checking-for-update' }, { tipo: 'update-not-available' }] } },
    { estado: true },
    { evento: { tipo: 'checking-for-update' } },
    { estado: true }
  ]
});

// 32. Ação desconhecida não faz nada (o JS ignora nomes fora dos três).
await adicionar({
  nome: 'acao desconhecida',
  passos: [
    { acao: 'bogus', config: ok },
    { estado: true }
  ]
});

// 33. Versão não textual no canal estável lança dentro do evento (TypeError do split).
await adicionar({
  nome: 'versao ausente no estavel',
  passos: [
    { acao: 'check', config: { emite: [{ tipo: 'update-available' }] } },
    { estado: true }
  ]
});

// 34. Versão nula no canal estável lança com a mensagem de null.
await adicionar({
  nome: 'versao nula no estavel',
  passos: [
    { acao: 'check', config: { emite: [{ tipo: 'update-available', versao: null }] } },
    { estado: true }
  ]
});

// 35. Canal beta com oferta e conclusão textuais: baixa e fica pronta, como no JS. Manifesto
// sem versão aqui o JS aceita e a porta recusa — divergência intencional (ver README), coberta
// fora dos fixtures pelos testes de divergência em tests/app_updates.rs.
await adicionar({
  nome: 'beta com oferta e conclusao textuais', preferencia: 'beta', versao: '1.2.0',
  passos: [
    { estado: true },
    { acao: 'check', config: { emite: [{ tipo: 'update-available', versao: '1.3.0-beta.1' }, { tipo: 'update-downloaded', versao: '1.3.0-beta.1' }] } },
    { estado: true },
    { acao: 'download', config: { emite: [{ tipo: 'update-downloaded', versao: '1.3.0-beta.1' }] } },
    { estado: true }
  ]
});

// 36. Canal inválido lança; canal válido durante checking lança (estava verificando).
await adicionar({
  nome: 'canal invalido e durante checking',
  passos: [
    { canal: 'canary' },
    { canal: 42 },
    { canal: null },
    { acao: 'check', config: {} },
    { estado: true },
    { canal: 'beta' },
    { estado: true }
  ]
});

// 37. Dois start: dois tiques periódicos.
await adicionar({
  nome: 'start duas vezes',
  passos: [
    { iniciar: true },
    { iniciar: true },
    { estado: true }
  ]
});

// 38. O anúncio não repete para a mesma versão, mas anuncia versão nova.
await adicionar({
  nome: 'anuncio por versao',
  passos: [
    { acao: 'check', config: ok },
    { acao: 'download', config: baixa },
    { evento: { tipo: 'update-downloaded', versao: '0.5.0' } },
    { acao: 'install', config: { quitErro: 'não saiu' } },
    { acao: 'check', config: { emite: [{ tipo: 'update-available', versao: '0.6.0' }, { tipo: 'download-progress', percento: 90 }, { tipo: 'update-downloaded', versao: '0.6.0' }] } },
    { estado: true }
  ]
});

// 39. A mesma versão que falhou chega de novo: pronta, mas sem instalar ao fechar (com desarme).
await adicionar({
  nome: 'mesma versao falhada desarma', iniciar: true,
  passos: [
    { iniciar: true },
    { acao: 'check', config: ok },
    { acao: 'download', config: baixa },
    { acao: 'install', config: { quitErro: 'não saiu' } },
    { tico: 0, config: ok },
    { estado: true }
  ]
});

// 40. Instalar com o app bloqueado: o guard trava a ação no meio.
await adicionar({
  nome: 'instalar bloqueado',
  passos: [
    { acao: 'check', config: ok },
    { acao: 'download', config: baixa },
    { travar: true },
    { acao: 'install', config: {} },
    { estado: true }
  ]
});

gravar('app-updates', {
  constantes: { CHECK_EVERY_MS, INSTALL_GRACE_MS },
  cenarios
});
})();
