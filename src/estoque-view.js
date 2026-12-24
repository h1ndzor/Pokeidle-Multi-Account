'use strict';
// Textos da tela de estoque (bolas, poções e revives). Só formata o que o estado
// já traz em game.estoque; não lê a página, não envia comandos e não inventa
// números: grupo indisponível continua indisponível.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PokeEstoqueView = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  const GRUPOS = ['bolas', 'pocoes', 'revives'];
  const ROTULOS = { bolas: 'Bolas', pocoes: 'Poções', revives: 'Revives' };
  const AVISOS = { baixo: 'estoque baixo', zerado: 'zerado', desligado: 'automação desligada' };
  const AVISO_LONGO = {
    baixo: 'Estoque baixo: acaba em menos de 24 h.',
    zerado: 'Estoque zerado.',
    desligado: 'A automação desligou com o estoque baixo.'
  };
  const INDISPONIVEL = 'Estoque: ainda não disponível';

  function vistaDe(grupo) {
    const g = grupo && typeof grupo === 'object' && !Array.isArray(grupo) ? grupo : null;
    const disponivel = Boolean(g) && g.disponivel === true;
    const aviso = disponivel && Object.hasOwn(AVISOS, g.aviso) ? g.aviso : null;
    const duracaoTexto = typeof g?.duracaoTexto === 'string' && g.duracaoTexto.trim() ? g.duracaoTexto.trim() : 'indisponível';
    const duracaoMs = disponivel && typeof g.duracaoMs === 'number' && Number.isFinite(g.duracaoMs) && g.duracaoMs >= 0 ? g.duracaoMs : null;
    return {
      disponivel,
      ativo: disponivel && typeof g.ativo === 'boolean' ? g.ativo : null,
      duracaoMs,
      // Zero exato aparece como "zerado" mesmo com a automação desligada (sem criar aviso).
      texto: disponivel ? (duracaoMs === 0 || aviso === 'zerado' ? 'zerado' : duracaoTexto) : 'indisponível',
      aviso
    };
  }

  function viewOf(estoque) {
    const e = estoque && typeof estoque === 'object' && !Array.isArray(estoque) ? estoque : null;
    const grupos = {};
    for (const chave of GRUPOS) {
      const g = e?.grupos && typeof e.grupos === 'object' && !Array.isArray(e.grupos) ? e.grupos[chave] : null;
      grupos[chave] = vistaDe(g);
    }
    const disponivel = GRUPOS.some(chave => grupos[chave].disponivel);
    const alerta = GRUPOS.some(chave => grupos[chave].aviso !== null);
    return { disponivel, alerta, grupos };
  }

  function partes(view) {
    return GRUPOS.map(chave => {
      const g = view.grupos[chave];
      let texto = `${ROTULOS[chave]}: ${g.texto}`;
      if (g.aviso && g.texto !== AVISOS[g.aviso]) texto += ` (${AVISOS[g.aviso]})`;
      return { chave, rotulo: ROTULOS[chave], texto, aviso: g.aviso };
    });
  }

  function texto(view) {
    const v = view && view.grupos ? view : viewOf(view);
    if (!v.disponivel) return INDISPONIVEL;
    return 'Estoque — ' + partes(v).map(p => p.texto).join(' · ');
  }

  return { GRUPOS, ROTULOS, AVISOS, INDISPONIVEL, viewOf, partes, texto,
    avisoTexto: aviso => Object.hasOwn(AVISO_LONGO, aviso) ? AVISO_LONGO[aviso] : '' };
});
