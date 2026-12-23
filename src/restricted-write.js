'use strict';
// Gravação atômica de arquivo de preferências: temporário NOVO e EXCLUSIVO ao lado do destino,
// restrito (0600) já na criação, e troca pelo rename no fim. Um .tmp antigo (mesmo 0644) nunca
// é reaproveitado: o novo nome é único e abre com 'wx'. Em falha, o temporário novo é apagado e
// o destino fica como estava.
const crypto = require('node:crypto');

const temporaryPath = target => `${target}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;

function writeRestricted(fs, target, data) {
  const temporary = temporaryPath(target);
  // Só o arquivo que ESTE escritor abriu pode ser apagado: se o nome já existia (EEXIST), ele é de outro.
  let fd;
  try { fd = fs.openSync(temporary, 'wx', 0o600); } catch (problem) { throw problem; }
  try {
    try { fs.writeFileSync(fd, data); } finally { fs.closeSync(fd); }
    fs.renameSync(temporary, target);
  } catch (problem) {
    try { fs.rmSync(temporary, { force: true }); } catch { /* O temporário fica; a próxima gravação usa outro nome. */ }
    throw problem;
  }
}

module.exports = { writeRestricted, temporaryPath };
