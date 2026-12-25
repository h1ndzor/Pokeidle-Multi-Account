# Conferência automática do .exe na CI, com a extensão sintética e SEM abrir o jogo (ver app/src/autoteste.rs).
param([Parameter(Mandatory)][string]$Exe, [Parameter(Mandatory)][string]$Extensao, [Parameter(Mandatory)][string]$Saida)
$ErrorActionPreference = 'Stop'
$erros = @()
New-Item -ItemType Directory -Force -Path $Saida | Out-Null
# Quem herdar estas variáveis não pode abrir depuração nem trocar a pasta: o app precisa ignorá-las.
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--remote-debugging-port=9333'
$env:WEBVIEW2_USER_DATA_FOLDER = Join-Path $Saida 'pasta-errada'
# Uma segunda abertura do programa: devolve o processo, e Resultado-Segunda espera e lê o que ela decidiu.
$jsonSegunda = Join-Path $Saida 'segunda.json'
function Abrir-Segunda {
  Remove-Item -Force -ErrorAction SilentlyContinue $jsonSegunda
  $s = Start-Process -FilePath $Exe -ArgumentList '--autoteste-segunda', "`"$Saida`"" -PassThru
  $null = $s.Handle
  $s
}
function Resultado-Segunda($s, $caso, $esperado, $minimoMs) {
  if (-not $s.WaitForExit(40000)) { $s.Kill($true); return "segunda abertura ($caso): não terminou" }
  if (-not (Test-Path $jsonSegunda)) { return "segunda abertura ($caso): sem resultado" }
  $r = Get-Content -Raw -Encoding utf8 $jsonSegunda | ConvertFrom-Json
  Write-Host "segunda abertura ($caso): $($r.resultado) em $($r.ms) ms"
  if ($r.resultado -ne $esperado -or $r.ms -lt $minimoMs) { return "segunda abertura ($caso): esperava $esperado com pelo menos $minimoMs ms, veio $($r.resultado) em $($r.ms) ms" }
}
$json = Join-Path $Saida 'autoteste.json'
$p = Start-Process -FilePath $Exe -ArgumentList '--autoteste', "`"$Saida`"", "`"$Extensao`"" -PassThru
$null = $p.Handle # Sem isto o ExitCode pode vir vazio.
$visto = $false
$fechando = $null
$fim = (Get-Date).AddMinutes(15)
while (-not $p.HasExited -and (Get-Date) -lt $fim) {
  # Só o navegador deste teste: a linha de comando dele cita a pasta de saída.
  $linhas = @(Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($Saida) } | ForEach-Object CommandLine)
  if ($linhas -and -not $visto) {
    $visto = $true
    $erros += @(Resultado-Segunda (Abrir-Segunda) 'programa aberto' 'Mostrada' 0)
  }
  if ($linhas -match '--remote-debugging-(port|pipe)') { $erros += 'o navegador embutido abriu com depuração remota'; break }
  if (-not $fechando -and (Test-Path $json)) { $fechando = Abrir-Segunda } # O programa grava este arquivo e fecha.
  Start-Sleep -Milliseconds 500
}
if (-not $p.HasExited) { $p.Kill($true); $erros += 'o programa não terminou a tempo' }
elseif ($p.ExitCode -ne 0) { $erros += "código de saída $($p.ExitCode)" }
if ($fechando) { $erros += @(Resultado-Segunda $fechando 'programa fechando' 'Livre' 0) }
elseif (Test-Path $json) { Write-Host 'segunda abertura (programa fechando): ele fechou antes de dar tempo; o caso abaixo cobre a espera' }
# Os dois casos com tempo controlado: este script segura a trava no lugar do programa.
if ($p.HasExited) {
  $trava = [System.Threading.Mutex]::new($false, 'Local\PokeIdleMultiTesteRustAutoteste')
  $minha = $false
  try { $minha = $trava.WaitOne(5000) } catch [System.Threading.AbandonedMutexException] { $minha = $true }
  if (-not $minha) { $erros += 'a trava não soltou depois que o programa terminou' }
  else {
    $s = Abrir-Segunda
    Start-Sleep -Seconds 5
    $trava.ReleaseMutex()
    $erros += @(Resultado-Segunda $s 'trava solta depois de 5 s' 'Livre' 1000)
    $null = $trava.WaitOne(5000)
    $erros += @(Resultado-Segunda (Abrir-Segunda) 'trava nunca solta' 'Presa' 19000)
    $trava.ReleaseMutex()
  }
}
if (-not $visto) { $erros += 'nenhum processo do navegador embutido foi visto na pasta do teste' }
if (Test-Path (Join-Path $Saida 'pasta-errada')) { $erros += 'o programa obedeceu a WEBVIEW2_USER_DATA_FOLDER' }
if (Test-Path (Join-Path $env:LOCALAPPDATA 'PokeIdleMultiTesteRust')) { $erros += 'o autoteste mexeu na pasta de uso real' }
if (Test-Path (Join-Path $env:APPDATA 'PokeIdleMulti')) { $erros += 'o programa criou a pasta do app atual' }
if (Test-Path $json) {
  $r = Get-Content -Raw -Encoding utf8 $json | ConvertFrom-Json
  foreach ($x in $r.passos) { Write-Output ("{0} {1} [{2}]" -f $(if ($x.ok) { 'ok   ' } else { 'FALHA' }), $x.passo, $x.detalhe) }
  foreach ($x in $r.passos | Where-Object { -not $_.ok }) { $erros += "$($x.passo): $($x.detalhe)" }
  # Um passo que não rodou também é "não confirmado": a lista precisa estar completa nas 4 contas.
  foreach ($n in 1..4) {
    foreach ($passo in 'extensão não abre janela nem aba', 'painel recusa arquivo de fora e mantém o arraste interno',
      'conta recusa arquivo de fora e mantém o arraste interno', 'página da conta não alcança comandos do programa', 'continua viva depois de window.close()') {
      if (@($r.passos | Where-Object { $_.passo -eq "conta ${n}: $passo" }).Count -ne 1) { $erros += "NÃO CONFIRMADO: conta ${n}: $passo não rodou" }
    }
  }
  if (-not $r.ok -and -not $erros) { $erros += 'autoteste sem sucesso' }
} else { $erros += 'autoteste.json não foi gravado' }
foreach ($e in $erros) { Write-Output "::error title=App de teste em Rust::$e" }
if ($erros) { exit 1 }
