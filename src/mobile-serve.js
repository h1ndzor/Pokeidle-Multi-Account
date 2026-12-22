'use strict';

const { execFile } = require('node:child_process');
const { validOrigin } = require('./mobile-policy');

const executable = 'C:\\Program Files\\Tailscale\\tailscale.exe';
const options = { shell: false, windowsHide: true, timeout: 5000, maxBuffer: 1024 * 1024, encoding: 'utf8' };
const record = v => v !== null && typeof v === 'object' && !Array.isArray(v);

function readStatus(run, args) {
  return new Promise((resolve, reject) => {
    run(executable, args, { ...options }, (error, stdout) => {
      if (error) return reject(error);
      try {
        const data = JSON.parse(stdout);
        if (!record(data)) throw Error();
        resolve(data);
      } catch { reject(Error('JSON inválido')); }
    });
  });
}

// ServeConfig do nó e configurações temporárias. Não supor que uma rota é nossa,
// nem mesmo se a porta local coincidir: pode ter sido reciclada pelo Windows.
function routes(config) {
  let funnel = false, conflict443 = false, unknown = false;
  function inspect(c, nested) {
    if (!record(c)) { unknown = true; return; }
    for (const [key, map] of Object.entries(c)) {
      if (!record(map)) { unknown = true; continue; }
      switch (key) {
        case 'AllowFunnel':
          for (const flag of Object.values(map)) {
            if (flag === true) funnel = true;
            else if (flag !== false) unknown = true;
          }
          break;
        case 'TCP':
        case 'Web':
          for (const addr of Object.keys(map)) {
            const port = key === 'TCP' ? addr : addr.slice(addr.lastIndexOf(':') + 1);
            if (port === '443') conflict443 = true;
            if (!record(map[addr]) || !/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535 ||
                (key === 'Web' && addr.lastIndexOf(':') <= 0)) unknown = true;
          }
          break;
        case 'Foreground':
        case 'Services':
          if (nested) unknown = true;
          else for (const child of Object.values(map)) inspect(child, true);
          break;
        default: unknown = true;
      }
    }
  }
  inspect(config, false);
  return { funnel: funnel || (unknown ? null : false), conflict443: conflict443 || (unknown ? null : false) };
}

function dnsName(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9.-]+$/.test(value)) return null;
  const name = value.toLowerCase().replace(/\.$/, '');
  return validOrigin('https://' + name) ? name : null;
}

function guidance(d, origin, port) {
  const steps = d.instructions;
  if (d.funnel) steps.push('Funnel detectado: pode haver acesso público. Não prossiga. Peça ao administrador para revisar a publicação.');
  if (d.conflict443) steps.push('A porta 443 já tem uma rota. Não inicie outra nem substitua a existente.');
  if (d.funnel === null || d.conflict443 === null)
    steps.push('Não foi possível conferir as rotas do Serve. Não prossiga sem verificar a configuração.');
  if (d.connected !== true) steps.push('Conecte o PC e o celular à mesma rede Tailscale e verifique de novo.');
  else {
    if (!d.suggestedOrigin) steps.push('Confira o nome completo do PC no Tailscale e verifique de novo.');
    if (d.magicDNS !== true) steps.push('Confira se o MagicDNS está ligado em DNS para o celular encontrar o PC pelo nome.');
    if (d.https !== true) steps.push('Use um nome neutro antes de ativar HTTPS em DNS: o nome do certificado fica em registros públicos. Verifique de novo.');
  }
  if (steps.length) return;
  steps.push('Confira o nome do PC (o certificado aparece em registros públicos) e limite o acesso TCP 443 a este celular nas regras do Tailscale.');
  if (origin !== d.suggestedOrigin) {
    if (port != null) steps.push('Antes de trocar a origem, encerre o Serve anterior com Ctrl+C. A troca desliga o acesso local.');
    steps.push('Confira e confirme a origem sugerida no aplicativo. Isso salva o endereço, mas não publica o painel. Verifique de novo.');
    return;
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    steps.push('Ligue o acesso local para abrir uma porta no PC e verifique de novo.');
    return;
  }
  const target = 'http://127.0.0.1:' + port;
  d.command = '& "' + executable + '" serve --https=443 ' + target;
  steps.push('No PowerShell, execute o comando abaixo. Ele encaminha HTTPS da rede Tailscale para o painel local enquanto o terminal ficar aberto.',
    'Confira “Available within your tailnet”, ' + origin + ' e o destino ' + target + '. Se algo diferir, pressione Ctrl+C e não abra o painel. Se estiver correto, abra o endereço HTTPS no celular com Tailscale ligado.',
    'Mantenha o terminal aberto. Antes de desligar, bloquear ou sair, pressione Ctrl+C e confira se a rota sumiu em tailscale serve status.');
}

// O primeiro argumento é estado local do controlador, nunca conteúdo do IPC.
async function checkServe({ origin, port } = {}, { run = execFile, platform = process.platform, now = Date.now } = {}) {
  const d = { checkedAt: now(), installed: null, connected: null, magicDNS: null, https: null,
    suggestedOrigin: null, funnel: null, conflict443: null, command: null, instructions: [] };
  if (platform !== 'win32') {
    d.instructions.push('A verificação automática está disponível apenas no Windows.');
    return d;
  }
  try {
    const status = await readStatus(run, ['status', '--json']);
    d.installed = true;
    if (typeof status.BackendState === 'string')
      d.connected = status.BackendState === 'Running' && record(status.CurrentTailnet) &&
        record(status.Self) && status.Self.Online === true &&
        (!Object.hasOwn(status.Self, 'Expired') || status.Self.Expired === false);
    if (d.connected) {
      const magic = status.CurrentTailnet.MagicDNSEnabled;
      if (typeof magic === 'boolean') d.magicDNS = magic;
      const name = dnsName(status.Self.DNSName);
      if (name) {
        d.suggestedOrigin = 'https://' + name;
        if (status.CertDomains === null) d.https = false;
        if (Array.isArray(status.CertDomains) && status.CertDomains.every(v => typeof v === 'string'))
          d.https = status.CertDomains.some(v => dnsName(v) === name);
      }
    }
  } catch (error) {
    if (error?.code === 'ENOENT') {
      d.installed = false;
      d.instructions.push('Tailscale não encontrado na pasta padrão. Instale o aplicativo oficial no PC e no celular e entre na mesma rede.');
      return d;
    }
    d.instructions.push('Não foi possível ler o estado do Tailscale. Confira o aplicativo e tente de novo.');
    return d;
  }
  try {
    Object.assign(d, routes(await readStatus(run, ['serve', 'status', '--json'])));
  } catch { /* sem prova de rota livre, não oferecer comando */ }
  guidance(d, origin, port);
  return d;
}

module.exports = { checkServe };
