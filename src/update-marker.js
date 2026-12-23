// Marca da versão esperada de uma atualização: o app grava qual versão deve estar instalada quando o instalador
// assume o fechamento e confere na abertura seguinte, para o registro dizer se a atualização terminou. É um
// arquivo pequeno e à parte nos dados do app; versão e hora não são dados sensíveis, mas o arquivo nasce restrito.
// Nunca lança: falha de disco na gravação só devolve false, e arquivo ausente, quebrado ou ilegível vale como
// "sem marca" (o quebrado sai do caminho para não acumular). A conferência é uma vez por abertura (consume).
function createUpdateMarker({ file, fs, now = Date.now } = {}) {
  let consumed = false;
  return {
    // Guarda a versão que deve estar no próximo início. Falha de disco não atrapalha a saída do app.
    mark(version) {
      if (typeof version !== 'string' || !version) return false;
      try { fs.writeFileSync(file, JSON.stringify({ version, at: now() }), { mode: 0o600 }); return true; }
      catch { return false; }
    },
    // Lê e apaga a marca; depois da primeira leitura, mais nada (uma conferência por abertura).
    consume() {
      if (consumed) return null;
      consumed = true;
      let raw = null;
      try { raw = fs.readFileSync(file, 'utf8'); } catch { return null; }
      try { fs.rmSync(file, { force: true }); } catch { /* fica para a próxima abertura tentar de novo */ }
      try { const data = JSON.parse(raw); return typeof data?.version === 'string' && data.version ? data.version : null; }
      catch { return null; }
    }
  };
}

module.exports = { createUpdateMarker };
