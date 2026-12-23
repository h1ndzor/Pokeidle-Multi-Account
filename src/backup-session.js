// Backup das configurações no processo principal: a ponte entre a tela e o arquivo preferences.json. As regras do que pode
// sair e do que pode voltar estão em backup.js; aqui há só disco, prazo e registro. Sem Electron: o fs, o relógio e o
// registro entram por parâmetro, para dar para testar no Node.
//
// - exportTo grava o backup no caminho que a pessoa escolheu. Sai do preferences.json do disco, não da memória do app: é o
//   que vale se o app fechar. Arquivo ausente conta como preferências vazias.
// - previewFrom confere um arquivo de backup: o tamanho antes de ler tudo e, depois, o parseBackup. O que passou fica só na
//   memória, com um token de uso único e prazo de 2 minutos. A resposta traz contagens e mensagem de erro, nunca o conteúdo.
// - apply exige uma prévia válida: guarda as preferências atuais em preferences.antes-do-backup.json (por cima da anterior)
//   e só então grava o backup por cima delas. Se algum passo falha, o preferences.json fica como estava. A memória do app
//   não muda: o carregamento normal valida cada chave quando o app reinicia.
// - pin diz o que o app grava no preferences.json depois de um backup aplicado, para um salvar comum não desfazer o backup
//   (os nomes vêm como a escrita os resolveu: o null do arquivo fica com o nome local que a importação preservou).
// - Toda gravação é atômica: arquivo temporário ao lado e troca por rename. O registro recebe só nome de arquivo, contagens
//   e código de erro: nunca o conteúdo do arquivo nem caminho completo.
const path = require('node:path');
const crypto = require('node:crypto');
const { exportOf, parseBackup, mergeInto, MAX_BYTES } = require('./backup');

const TTL_MS = 2 * 60 * 1000; // Prazo da prévia, contado do momento em que ela foi feita.
const BIG = 'O arquivo é grande demais para ser um backup (o máximo é 256 KB).';
const UNREADABLE = 'O arquivo do backup não pôde ser lido.';
const NO_PREVIEW = 'Faça a prévia do backup de novo antes de aplicar: ela vale por 2 minutos e serve uma vez só.';

// Nome sugerido ao exportar, com a data de hoje no computador da pessoa; relógio quebrado não derruba o diálogo.
function backupFileName(now = Date.now()) {
  const date = new Date(now);
  if (!Number.isFinite(date.getTime())) return 'pokeidle-multi-backup.json';
  const pad = value => String(value).padStart(2, '0');
  return 'pokeidle-multi-backup-' + date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + '.json';
}

// Código de um erro de disco (EACCES, ENOSPC…) para a mensagem e o registro. A mensagem original fica fora: ela traz o
// caminho inteiro do arquivo.
const codeOf = problem => typeof problem?.code === 'string' && /^[A-Z0-9_]{1,40}$/.test(problem.code) ? ' (código ' + problem.code + ')' : '';
// Contagem com a palavra no plural certo.
const many = (count, word) => count + ' ' + word + (count === 1 ? '' : 's');
// Valor de uma preferência como o app o grava, para comparar com o de outro momento; o que não dá para ler nunca é igual.
const serial = value => { try { return JSON.stringify(value); } catch { return Symbol('ilegível'); } };

function createBackupSession({ file, fs, log = {}, now = Date.now, version = '', ttl = TTL_MS, token = () => crypto.randomBytes(16).toString('hex') }) {
  const info = message => log.info?.(message), fail = message => log.error?.(message);
  const name = target => path.basename(String(target)).slice(0, 120); // No registro só o nome do arquivo, e curto.
  const before = path.join(path.dirname(file), path.basename(file, path.extname(file)) + '.antes-do-backup.json');
  // No Windows, maiúsculas e minúsculas dão no mesmo arquivo.
  const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
  let pending = null; // Prévia feita e ainda não usada: { token, expires, preferencias }.
  let applied = null; // Backups aplicados nesta execução: { preferencias, before }.

  // Escreve `target` de uma vez só: grava no temporário ao lado e troca pelo definitivo no fim. Se algum passo falha, o
  // temporário some e o destino continua como estava.
  function replace(target, put) {
    const temporary = target + '.tmp';
    try { put(temporary); fs.renameSync(temporary, target); }
    catch (problem) {
      try { fs.rmSync(temporary, { force: true }); } catch { /* O temporário fica; a próxima gravação passa por cima. */ }
      throw problem;
    }
  }

  // Preferências atuais como estão no disco; sem arquivo, vazias. Arquivo ilegível é erro: o backup não sai nem entra pela metade.
  function current() {
    if (!fs.existsSync(file)) return {};
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch (problem) {
      throw Object.assign(new Error('As preferências atuais do app não puderam ser lidas do disco' + codeOf(problem) + '. Nada foi alterado.'), { clean: true });
    }
  }

  // Falha de uma etapa: registra e devolve para a tela uma mensagem sem caminho. `clean` marca erro que já foi escrito aqui.
  function refused(what, problem, fallback) {
    const message = problem?.clean ? problem.message : fallback(codeOf(problem));
    fail('Falha ao ' + what + ': ' + message);
    throw new Error(message);
  }

  function exportTo(target) {
    const label = name(target);
    // O backup é um arquivo à parte: nunca por cima das preferências do app nem da cópia de segurança delas.
    if ([file, before].some(own => same(own, target))) {
      info('Exportação recusada: ' + label + ' é arquivo do próprio app');
      throw new Error('Escolha outro nome: este arquivo é o das preferências do app.');
    }
    let out;
    try { out = exportOf(current(), { version, now }); }
    catch (problem) { return refused('exportar o backup (' + label + ')', problem, () => 'As preferências atuais do app não puderam ser lidas do disco.'); }
    try { replace(target, temporary => fs.writeFileSync(temporary, JSON.stringify(out, null, 2))); }
    catch (problem) { return refused('exportar o backup (' + label + ')', problem, code => 'Não foi possível gravar o arquivo do backup' + code + '. Escolha outra pasta.'); }
    const count = Object.keys(out.preferencias).length;
    info('Backup exportado para ' + label + ': ' + many(count, 'preferência') + '.' + (out.descartadas ? ' Descartados por parecerem senha ou token: ' + out.descartadas + '.' : ''));
    return { descartadas: out.descartadas };
  }

  function previewFrom(source) {
    const label = name(source);
    let back;
    try {
      // O tamanho é conferido antes de ler tudo; o parseBackup confere de novo.
      if (fs.statSync(source).size > MAX_BYTES) back = { ok: false, erro: BIG };
      else back = parseBackup(fs.readFileSync(source, 'utf8'), { strict: true });
    } catch { back = { ok: false, erro: UNREADABLE }; }
    // A prévia nova toma o lugar da anterior; uma recusada deixa nenhuma, para "aplicar" não usar um arquivo cuja conferência falhou.
    pending = null;
    if (!back.ok) { fail('Backup recusado (' + label + '): ' + back.erro); return { ok: false, quantas: 0, descartadas: 0, erro: back.erro }; }
    pending = { token: token(), expires: now() + ttl, preferencias: back.preferencias };
    const quantas = Object.keys(back.preferencias).length;
    info('Prévia do backup ' + label + ': ' + many(quantas, 'preferência') + '.' + (back.descartadas ? ' Descartados: ' + back.descartadas + '.' : ''));
    return { ok: true, quantas, descartadas: back.descartadas, erro: '' };
  }

  function apply(memory) {
    const preview = pending && now() < pending.expires ? pending : null;
    pending = preview; // A vencida sai da memória.
    if (!preview) { fail('Backup não aplicado: não há prévia válida (não feita, vencida ou já usada).'); throw new Error(NO_PREVIEW); }
    let stage = 'ler as preferências atuais';
    let gravado = null; // O que o disco passa a ter depois da escrita; os nomes já resolvidos servem ao estado do pin.
    try {
      const saved = current();
      stage = 'guardar a cópia de segurança';
      if (fs.existsSync(file)) replace(before, temporary => {
        // A origem privada também fica de fora da cópia local pré-restauração.
        if (saved && Object.hasOwn(saved, 'mobileAccess')) {
          const { mobileAccess, ...local } = saved;
          fs.writeFileSync(temporary, JSON.stringify(local, null, 2));
        } else fs.copyFileSync(file, temporary);
      });
      stage = 'gravar as preferências';
      gravado = mergeInto(saved, preview.preferencias); // O null de nome vira o nome local da posição.
      replace(file, temporary => fs.writeFileSync(temporary, JSON.stringify(gravado, null, 2)));
    } catch (problem) { return refused('aplicar o backup, ao ' + stage, problem, code => 'O backup não pôde ser aplicado' + code + '. As preferências ficaram como estavam.'); }
    pending = null; // Uso único: cada prévia serve para uma aplicação.
    const preferencias = mergeInto(applied?.preferencias, preview.preferencias);
    // O estado do pin é o que a escrita de fato resolveu, vindo o backup com nomes ou sem eles (backup antigo pode
    // omitir a chave). Se o pin guardasse os nomes do backup anterior, um salvar comum depois de uma segunda importação
    // sem nomes reporia por cima o nome que a pessoa escolheu no disco entre as importações; e um null da importação
    // voltava a virar o nome padrão quando o app reiniciasse.
    if (Object.hasOwn(gravado, 'names')) preferencias.names = gravado.names;
    else delete preferencias.names;
    applied = { preferencias, before: Object.fromEntries(Object.keys(preferencias).map(key => [key, key === 'kick' ? Object.fromEntries(Object.keys(preferencias.kick).map(k => [k, serial(memory?.kick?.[k])])) : serial(memory?.[key])])) };
    info('Backup aplicado: ' + many(Object.keys(preview.preferencias).length, 'preferência') + ' por cima das atuais; cópia de segurança em ' + path.basename(before) + '. Vale quando o app reiniciar.');
    return { ok: true, reiniciar: true };
  }

  // O que gravar no preferences.json depois de um backup aplicado. Sem isto, o salvar comum (voto, posição da janela, opção
  // mudada) gravaria a memória do app, que ainda não tem o backup, e o desfaria. As chaves do backup vão por cima da memória,
  // menos as que a pessoa mudou nela depois de aplicar: essas ficam com o valor novo. Os nomes já chegam resolvidos como
  // na escrita da aplicação. Se a conta falhar, o backup vai por cima inteiro mesmo assim. Nunca altera a memória recebida.
  function pin(memory) {
    if (!applied || !memory || typeof memory !== 'object') return memory;
    try {
      const out = { ...memory };
      for (const key of Object.keys(applied.preferencias)) {
        if (key === 'kick') {
          out.kick = { ...memory.kick };
          for (const field of Object.keys(applied.preferencias.kick)) {
            if (serial(memory.kick?.[field]) === applied.before.kick[field]) out.kick[field] = applied.preferencias.kick[field];
          }
        } else if (serial(memory[key]) === applied.before[key]) out[key] = applied.preferencias[key];
      }
      return out;
    } catch { return mergeInto(memory, applied.preferencias); }
  }

  return { file, before, exportTo, previewFrom, apply, pin, get applied() { return applied?.preferencias ?? null; } };
}

module.exports = { createBackupSession, backupFileName };
