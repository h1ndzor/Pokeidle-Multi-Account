// Eventos do navegador, não um detector de progresso da caça. Só avisa: recarregar é sempre decisão da pessoa.
// log(tipo, mensagem, detalhe) avisa o registro de erros: 'falha' quando um problema começa (ou muda de motivo)
// e 'volta' quando a página carrega depois dele.
function createHealth({ options, notify, changed, later = setTimeout, cancel = clearTimeout, log = () => {} }) {
  let stable, stopped = false, incident = false, reported = '';
  let state = { problem: false, message: 'Aguardando página' };
  return {
    state: () => ({ ...state }),
    fail(message, detail = '') {
      if (stopped) return;
      if (stable) cancel(stable); stable = null;
      const first = !incident; incident = true;
      state.problem = true; state.message = message;
      if (reported !== message) { reported = message; log('falha', message, detail); } // Uma linha por problema.
      if (first && options().alerts) notify(message);
      changed();
    },
    loaded() {
      if (stopped) return;
      state.problem = false; state.message = 'Página carregada (caça não verificada)';
      if (reported) { reported = ''; log('volta', state.message); }
      if (stable) cancel(stable);
      stable = later(() => { incident = false; stable = null; changed(); }, 60000);
      stable?.unref?.(); changed();
    },
    manual() { if (stable) cancel(stable); stable = null; incident = false; state.problem = false; state.message = 'Recarregando…'; changed(); },
    stop() { stopped = true; if (stable) cancel(stable); }
  };
}
module.exports = { createHealth };
