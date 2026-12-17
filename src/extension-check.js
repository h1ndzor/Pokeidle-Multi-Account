// Verificações de consistência para extensões descompactadas. Não provam autoria.
'use strict';
const path = require('node:path');
const crypto = require('node:crypto');
const MiB = 1024 * 1024;
const validId = id => typeof id === 'string' && /^[a-p]{32}$/.test(id);
function check(ok) {
  if (!ok) throw Error('Extensão inválida: confira a origem, o manifesto, os caminhos e os limites de tamanho.');
}
function local(file) {
  return typeof file === 'string' && file.length > 0 && !/[\\:%\x00-\x1f]/.test(file)
    && !file.split('/').some(part => !part || part === '..' || /[. ]$/.test(part));
}
function directory(dir, fs) {
  check(!dir.split(/[\\/]/).includes('..'));
  const absolute = path.resolve(dir);
  const root = path.parse(absolute).root;
  let current = root;
  for (const part of absolute.slice(root.length).split(path.sep)) {
    current = path.join(current, part);
    const stat = fs.lstatSync(current);
    check(stat.isDirectory() && !stat.isSymbolicLink());
  }
}
function fileStat(item, fs, limit) {
  const stat = fs.lstatSync(item);
  check(stat.isFile() && stat.nlink === 1 && stat.size <= limit);
  return stat;
}
function inspectTree(dir, fs) {
  directory(dir, fs);
  let total = 0, count = 0;
  function walk(folder, depth) {
    check(depth <= 16);
    for (const name of fs.readdirSync(folder)) {
      check(++count <= 4096 && local(name));
      const file = path.join(folder,name);
      const stat = fs.lstatSync(file);
      check(!stat.isSymbolicLink());
      if (stat.isDirectory()) walk(file, depth + 1);
      else {
        total += fileStat(file, fs, 32 * MiB).size;
        check(total <= 128 * MiB);
      }
    }
  }
  walk(dir, 0);
}
function strings(list, validate = s => typeof s === 'string' && s.length > 0) {
  check(Array.isArray(list) && list.every(validate));
}
function icons(value) {
  if (typeof value === 'string') check(local(value));
  else {
    check(value && typeof value === 'object' && !Array.isArray(value));
    strings(Object.values(value),local);
  }
}
function read(dir, fs) {
  directory(dir, fs);
  const file = path.join(dir, 'manifest.json');
  fileStat(file, fs, MiB);
  const m = JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/, ''));
  check(m && [2,3].includes(m.manifest_version) && typeof m.name === 'string' && m.name.trim() && m.name.length <= 75);
  check(typeof m.version === 'string' && /^(?:0|[1-9]\d{0,4})(?:\.(?:0|[1-9]\d{0,4})){0,3}$/.test(m.version)
    && m.version.split('.').every(n => +n <= 65535) && /[1-9]/.test(m.version));
  if ('short_name' in m) check(typeof m.short_name === 'string');
  for (const key of ['action','browser_action','page_action','options_ui','background','side_panel','sandbox','chrome_url_overrides']) {
    if (key in m) check(m[key] && typeof m[key] === 'object' && !Array.isArray(m[key]));
  }
  for (const key of ['permissions','optional_permissions','host_permissions','optional_host_permissions']) {
    if (key in m) strings(m[key]);
  }
  for (const value of [m.icons,m.action?.default_icon,m.browser_action?.default_icon,m.page_action?.default_icon]) {
    if (value !== undefined) icons(value);
  }
  for (const file of [m.action?.default_popup,m.browser_action?.default_popup,m.page_action?.default_popup,m.options_page,
    m.options_ui?.page,m.background?.service_worker,m.background?.page,m.side_panel?.default_path,m.devtools_page,
    ...Object.values(m.chrome_url_overrides ?? {})]) if (file !== undefined) check(local(file));
  for (const list of [m.background?.scripts,m.sandbox?.pages]) if (list !== undefined) strings(list,local);
  if ('content_scripts' in m) {
    check(Array.isArray(m.content_scripts));
    for (const script of m.content_scripts) {
      strings(script.matches);
      check(script.matches.length && (script.js?.length || script.css?.length));
      for (const list of [script.js,script.css]) if (list !== undefined) strings(list,local);
    }
  }
  if ('web_accessible_resources' in m) {
    check(Array.isArray(m.web_accessible_resources));
    for (const res of m.web_accessible_resources) {
      if (m.manifest_version === 2) check(local(res));
      else strings(res.resources, local);
    }
  }
  return m;
}

// O ID do Chromium usa os primeiros 128 bits do SHA-256 da chave PÚBLICA
// do manifesto, quando presente. Um invasor pode copiá-la junto com o nome.
function identity(manifest, expected, browserId) {
  if (browserId !== undefined) check(validId(browserId) && (!expected || expected === browserId));
  const id = expected || browserId;
  if ('id' in manifest) check(validId(manifest.id) && (!id || manifest.id === id));
  if ('key' in manifest) {
    check(typeof manifest.key === 'string' && manifest.key.length <= 8192 && /^[a-zA-Z0-9+/]+=*$/.test(manifest.key));
    const der = Buffer.from(manifest.key,'base64');
    crypto.createPublicKey({ key:der, format:'der', type:'spki' });
    const derived = crypto.createHash('sha256').update(der).digest('hex').slice(0,32)
      .replace(/./g, digit => String.fromCharCode(97 + parseInt(digit,16)));
    check(!id || derived === id);
    check(!manifest.id || derived === manifest.id);
  }
}
module.exports = { read, identity, inspectTree, directory, local };
