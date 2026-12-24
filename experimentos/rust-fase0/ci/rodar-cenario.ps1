# Roda um cenário da prova fase 0 no Windows (CI ou manual) e mede a memória e o estado da janela.
#   Rodada 1: curta (10 s oculta), grava armazenamento de cada conta numa pasta de dados nova.
#   Rodada 2: mesma pasta de dados (confere persistência e isolamento), oculta por -SegundosOculta,
#             com marcadores medir-visivel / medir-oculta para a medição de memória.
# Cada rodada recebe um nonce próprio (FASE0_NONCE): a extensão grava esse valor e o avaliador confere que a
# leitura do cockpit é desta rodada, não de uma anterior.
# O estado da janela (oculta/minimizada) é lido do próprio Windows (EnumWindows, IsWindowVisible, IsIconic), não
# do que o app diz. Termina com código 1 se alguma rodada não saiu com código 0 ou não gravou o resultado.
# Só usa o servidor sintético em 127.0.0.1. Os dados das contas (perfis sintéticos) ficam FORA de -Saida e
# nunca entram no artefato; em -Saida só há JSON e textos de diagnóstico.
param(
  [Parameter(Mandatory = $true)][ValidateSet('tauri', 'electron')][string]$App,
  [Parameter(Mandatory = $true)][string]$Exe,
  [Parameter(Mandatory = $true)][string]$Saida,
  [string]$Cenario = 'manual',
  [ValidateSet('perfil', 'diretorio', 'particao')][string]$Isolamento = 'perfil',
  [ValidateSet('oculta', 'minimizada')][string]$Modo = 'oculta',
  [ValidateSet('0', '1')][string]$SemThrottle = '1',
  [int]$SegundosOculta = 360,
  [int]$Porta = 47800,
  # Grupo de pareamento de memória (mesma VM, execuções alternadas) e posição no grupo.
  [string]$Grupo = '',
  [int]$Ordem = 0
)
$ErrorActionPreference = 'Stop'

# Falha cedo e com mensagem clara se o executável do app não existir (evita que a execução
# morra no meio com erro genérico de Start-Process).
if (-not (Test-Path -LiteralPath $Exe)) {
  Write-Output "::error title=Fase 0 ($Cenario)::Executável do app não encontrado: $Exe"
  exit 1
}

$raiz = Split-Path -Parent $PSScriptRoot
$Saida = [System.IO.Path]::GetFullPath($Saida)
New-Item -ItemType Directory -Force -Path $Saida | Out-Null
$dados = Join-Path ([System.IO.Path]::GetTempPath()) ('fase0-dados-' + [guid]::NewGuid().ToString('N'))
$agoraMs = { [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
$PREFIXO_JANELA = 'Prova fase 0'

if ($IsWindows) {
  Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class Fase0Janelas {
  private delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] private static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "GetWindowTextW")] private static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  // Janelas de primeiro nível do processo cujo título começa com o prefixo: "VM|título" (V e M = 0/1).
  public static string[] Listar(uint pid, string prefixo) {
    var saida = new List<string>();
    EnumWindows((h, l) => {
      uint dono;
      GetWindowThreadProcessId(h, out dono);
      if (dono != pid) return true;
      var sb = new StringBuilder(512);
      GetWindowText(h, sb, sb.Capacity);
      var t = sb.ToString();
      if (t.StartsWith(prefixo, StringComparison.Ordinal)) saida.Add((IsWindowVisible(h) ? "1" : "0") + (IsIconic(h) ? "1" : "0") + "|" + t);
      return true;
    }, IntPtr.Zero);
    return saida.ToArray();
  }
}
'@
}

function Amostra-Janela([int]$RaizPid) {
  $janelas = @()
  if ($IsWindows) {
    $janelas = @([Fase0Janelas]::Listar([uint32]$RaizPid, $PREFIXO_JANELA) | ForEach-Object {
        [ordered]@{ visivel = ($_[0] -eq '1'); minimizada = ($_[1] -eq '1'); titulo = $_.Substring(3) } })
  }
  return [ordered]@{ ms = & $agoraMs; janelas = @($janelas) }
}

function Arvore($Sementes, $Procs) {
  $porPai = @{}
  foreach ($p in $Procs) { $k = [int]$p.ParentProcessId; if (-not $porPai.ContainsKey($k)) { $porPai[$k] = New-Object System.Collections.ArrayList }; [void]$porPai[$k].Add($p) }
  $porPid = @{}
  foreach ($p in $Procs) { $porPid[[int]$p.ProcessId] = $p }
  $vistos = @{}
  $saida = New-Object System.Collections.ArrayList
  $fila = New-Object System.Collections.Queue
  foreach ($s in $Sementes) {
    if ($porPid.ContainsKey([int]$s) -and -not $vistos.ContainsKey([int]$s)) { $vistos[[int]$s] = $true; [void]$saida.Add($porPid[[int]$s]); $fila.Enqueue($porPid[[int]$s]) }
  }
  while ($fila.Count -gt 0) {
    $pai = $fila.Dequeue()
    if (-not $porPai.ContainsKey([int]$pai.ProcessId)) { continue }
    # Filho de verdade: aponta para o pai e nasceu depois dele (PID reaproveitado não entra).
    foreach ($f in $porPai[[int]$pai.ProcessId]) {
      if ($f.CreationDate -ge $pai.CreationDate -and -not $vistos.ContainsKey([int]$f.ProcessId)) { $vistos[[int]$f.ProcessId] = $true; [void]$saida.Add($f); $fila.Enqueue($f) }
    }
  }
  return , $saida
}

# Soma TODOS os processos do lado medido: a árvore do processo raiz mais a árvore de cada processo que o próprio
# motor informa (processos-<fase>.json, gravado pelo app logo antes do marcador), sem repetir. Registra o que
# faltou, o que estava fora da árvore da raiz e o que ficou sem privado-WS: o avaliador recusa medição incompleta.
function Medir([int]$RaizPid, [string]$ArquivoPids) {
  $procs = @(Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name, WorkingSetSize, PrivatePageCount, CreationDate)
  $privado = @{}
  foreach ($p in @(Get-CimInstance Win32_PerfFormattedData_PerfProc_Process -ErrorAction SilentlyContinue)) { $privado[[int]$p.IDProcess] = [int64]$p.WorkingSetPrivate }
  $vivos = @{}
  foreach ($p in $procs) { $vivos[[int]$p.ProcessId] = $true }
  $esperados = @(); $fonte = $null; $errosMotor = @()
  if (Test-Path $ArquivoPids) {
    $lista = Get-Content -Raw $ArquivoPids | ConvertFrom-Json
    $fonte = $lista.fonte
    $esperados = @($lista.pids | ForEach-Object { [int]$_.pid } | Where-Object { $_ -gt 0 } | Sort-Object -Unique)
    $errosMotor = @($lista.erros)
  }
  if (-not $vivos.ContainsKey($RaizPid)) { return [ordered]@{ emMs = & $agoraMs; erro = 'processo raiz não encontrado'; raizPid = $RaizPid; esperados = $esperados } }
  $daRaiz = @{}
  foreach ($p in (Arvore @($RaizPid) $procs)) { $daRaiz[[int]$p.ProcessId] = $true }
  $todos = Arvore (@($RaizPid) + $esperados) $procs
  $itens = @(foreach ($p in $todos) {
      [pscustomobject]@{ nome = $p.Name; pid = [int]$p.ProcessId; ws = [int64]$p.WorkingSetSize; privado = [int64]$p.PrivatePageCount
        wsPrivado = $(if ($privado.ContainsKey([int]$p.ProcessId)) { $privado[[int]$p.ProcessId] } else { $null }) }
    })
  $mb = { param($v) [math]::Round($v / 1MB, 1) }
  $somaWsPriv = [int64](($itens | Where-Object { $null -ne $_.wsPrivado } | Measure-Object -Property wsPrivado -Sum).Sum)
  $somaPriv = [int64](($itens | Measure-Object -Property privado -Sum).Sum)
  $somaWs = [int64](($itens | Measure-Object -Property ws -Sum).Sum)
  return [ordered]@{
    emMs = & $agoraMs
    raizPid = $RaizPid
    fonte = $fonte
    errosMotor = @($errosMotor)
    esperados = @($esperados)
    faltando = @($esperados | Where-Object { -not $vivos.ContainsKey($_) })
    foraDaArvore = @($esperados | Where-Object { $vivos.ContainsKey($_) -and -not $daRaiz.ContainsKey($_) })
    semPrivado = @($itens | Where-Object { $null -eq $_.wsPrivado } | ForEach-Object { $_.pid })
    processos = @($itens).Count
    wsPrivadoBytes = $somaWsPriv
    privadoBytes = $somaPriv
    wsPrivadoMB = & $mb $somaWsPriv
    privadoMB = & $mb $somaPriv
    wsMB = & $mb $somaWs
    porNome = @($itens | Group-Object { $_.nome } | ForEach-Object { [ordered]@{ nome = $_.Name; n = $_.Count; wsPrivadoMB = & $mb (($_.Group | Where-Object { $null -ne $_.wsPrivado } | Measure-Object -Property wsPrivado -Sum).Sum) } })
    itens = @($itens)
  }
}

function Encerrar-Arvore([int]$RaizPid) {
  try { & taskkill.exe /T /F /PID $RaizPid 2>&1 | Out-Null }
  catch { Stop-Process -Id $RaizPid -Force -ErrorAction SilentlyContinue }
}

# Identifica a máquina (VM) para o pareamento: o avaliador só compara memória da mesma máquina, imagem e commit.
$boot = ''
try { if ($IsWindows) { $boot = (Get-CimInstance Win32_OperatingSystem).LastBootUpTime.ToUniversalTime().ToString('o') } } catch { $boot = '' }
$execucao = [ordered]@{
  cenario = $Cenario; app = $App; isolamento = $Isolamento; modo = $Modo; semThrottle = ($SemThrottle -eq '1'); segundosOculta = $SegundosOculta
  grupo = $Grupo; ordem = $Ordem
  commit = "$env:GITHUB_SHA"; imagem = "$env:ImageOS $env:ImageVersion".Trim()
  maquina = "$([System.Environment]::MachineName)|boot:$boot"
  inicioMs = & $agoraMs; fimMs = $null; servidor = $null; rodadas = @()
}
$gravar = { $execucao | ConvertTo-Json -Depth 6 | Set-Content -Encoding utf8 (Join-Path $Saida 'execucao.json') }
& $gravar  # já no início: o artefato tem sempre a mesma raiz, mesmo se algo falhar depois

$servidor = $null
try {
  # Servidor sintético.
  $env:FASE0_PORTA = "$Porta"
  $env:FASE0_SERVIDOR_ESTADO = Join-Path $Saida 'servidor.json'
  $oculto = @{}
  if ($IsWindows) { $oculto.WindowStyle = 'Hidden' }
  $servidor = Start-Process -FilePath 'node' -ArgumentList @("`"$(Join-Path $raiz 'comum' 'servidor.cjs')`"") -PassThru @oculto `
    -RedirectStandardOutput (Join-Path $Saida 'servidor-saida.txt') -RedirectStandardError (Join-Path $Saida 'servidor-erro.txt')
  $pronto = $false
  for ($k = 0; $k -lt 30 -and -not $pronto; $k++) {
    try { $pronto = (Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 "http://127.0.0.1:$Porta/saude").Content -eq 'ok' } catch { Start-Sleep -Milliseconds 500 }
  }
  $execucao.servidor = $(if ($pronto) { 'ok' } else { 'não respondeu' })
  if (-not $pronto) { Write-Output "::error title=Fase 0 ($Cenario)::Servidor sintético não respondeu" }

  foreach ($rodada in 1, 2) {
    if (-not $pronto) { break }
    $saidaRodada = Join-Path $Saida "rodada$rodada"
    New-Item -ItemType Directory -Force -Path $saidaRodada | Out-Null
    $segundos = $(if ($rodada -eq 1) { 10 } else { $SegundosOculta })
    $nonce = [guid]::NewGuid().ToString('N')
    $env:FASE0_URL = "http://127.0.0.1:$Porta"
    $env:FASE0_SAIDA = $saidaRodada
    $env:FASE0_DADOS = $dados
    $env:FASE0_EXT = Join-Path $raiz 'extensao' 'fase0-sintetica'
    $env:FASE0_ISOLAMENTO = $Isolamento
    $env:FASE0_MODO = $Modo
    $env:FASE0_SEM_THROTTLE = $SemThrottle
    $env:FASE0_SEGUNDOS_OCULTA = "$segundos"
    $env:FASE0_RODADA = "$rodada"
    $env:FASE0_NONCE = $nonce
    $env:FASE0_MEDIR = $(if ($rodada -eq 2) { '1' } else { '0' })
    $argumentos = @()
    if ($App -eq 'electron') { $argumentos = @("`"$(Join-Path $raiz 'electron-ref' 'main.cjs')`"") }
    $inicio = Get-Date
    $proc = if ($argumentos.Count) { Start-Process -FilePath $Exe -ArgumentList $argumentos -PassThru } else { Start-Process -FilePath $Exe -PassThru }
    $null = $proc.Handle  # guarda o handle: sem isso o ExitCode de Start-Process pode vir vazio
    $memoria = [ordered]@{ visivel = $null; oculta = $null }
    $janela = [ordered]@{ prefixo = $PREFIXO_JANELA; modo = $Modo; controle = $null; ocultouMs = $null; reexibirMs = $null; amostras = @() }
    $proxAmostra = 0
    $limite = $inicio.AddSeconds($segundos + 360)
    $estourou = $false
    while (-not $proc.HasExited) {
      if ((Get-Date) -gt $limite) { $estourou = $true; Encerrar-Arvore $proc.Id; break }
      $ms = & $agoraMs
      if ($null -eq $janela.ocultouMs -and (Test-Path (Join-Path $saidaRodada 'ocultou'))) { $janela.ocultouMs = $ms }
      if ($null -ne $janela.ocultouMs -and $null -eq $janela.reexibirMs) {
        if ($ms -ge $proxAmostra) { $janela.amostras += Amostra-Janela $proc.Id; $proxAmostra = $ms + 10000 }
        # O app espera 2 s depois deste marcador antes de mostrar a janela: a amostra acima ainda é do trecho oculto.
        if (Test-Path (Join-Path $saidaRodada 'reexibir')) { $janela.reexibirMs = & $agoraMs }
      }
      foreach ($fase in 'visivel', 'oculta') {
        if ($null -eq $memoria[$fase] -and (Test-Path (Join-Path $saidaRodada "medir-$fase"))) {
          # Controle positivo do detector de janela: com a janela visível ele precisa vê-la visível.
          if ($fase -eq 'visivel') { $janela.controle = Amostra-Janela $proc.Id }
          Start-Sleep -Seconds 3
          $memoria[$fase] = Medir $proc.Id (Join-Path $saidaRodada "processos-$fase.json")
          $m = $memoria[$fase]
          Write-Output "Memória ($Cenario, $fase): $($m.processos) processos, privado-WS $($m.wsPrivadoMB) MB, commit $($m.privadoMB) MB, WS $($m.wsMB) MB, faltando $(@($m.faltando).Count), sem privado $(@($m.semPrivado).Count)"
        }
      }
      Start-Sleep -Milliseconds 500
    }
    $proc.WaitForExit(30000) | Out-Null
    $codigo = $(if ($estourou) { 'tempo esgotado' } elseif ($proc.HasExited) { $proc.ExitCode } else { 'não terminou' })
    if ($rodada -eq 2) { $memoria | ConvertTo-Json -Depth 8 | Set-Content -Encoding utf8 (Join-Path $saidaRodada 'memoria.json') }
    $janela | ConvertTo-Json -Depth 8 | Set-Content -Encoding utf8 (Join-Path $saidaRodada 'janela.json')
    $temResultado = Test-Path (Join-Path $saidaRodada 'resultado.json')
    $execucao.rodadas += [ordered]@{
      rodada = $rodada; codigo = $codigo; segundos = [math]::Round(((Get-Date) - $inicio).TotalSeconds, 1); resultado = $temResultado; nonce = $nonce
      vigia = (Test-Path (Join-Path $saidaRodada 'vigia-estourou'))
      erroApp = ((Test-Path (Join-Path $saidaRodada 'erro-tauri.txt')) -or (Test-Path (Join-Path $saidaRodada 'erro-electron.txt')))
    }
    Write-Output "Rodada $rodada ($Cenario): código $codigo, resultado.json $temResultado"
    & $gravar
    Start-Sleep -Seconds 3
  }
}
finally {
  if ($servidor) { Encerrar-Arvore $servidor.Id }
  $execucao.fimMs = & $agoraMs
  & $gravar
  # Perfis sintéticos das contas: fora da pasta do artefato; a falha da limpeza só gera aviso.
  if (Test-Path $dados) {
    try { Remove-Item -Recurse -Force $dados } catch { Write-Output "::warning title=Fase 0 ($Cenario)::Não consegui apagar a pasta temporária de dados: $($_.Exception.Message)" }
  }
}

$falhas = @($execucao.rodadas | Where-Object { $_.codigo -isnot [int] -or $_.codigo -ne 0 -or -not $_.resultado -or $_.vigia -or $_.erroApp })
if ($execucao.servidor -ne 'ok' -or @($execucao.rodadas).Count -ne 2 -or $falhas.Count -gt 0) {
  Write-Output "::error title=Fase 0 ($Cenario)::Execução incompleta: servidor $($execucao.servidor), $(@($execucao.rodadas).Count) rodada(s), $($falhas.Count) com código diferente de 0, sem resultado, vigia ou erro do app"
  exit 1
}
exit 0
