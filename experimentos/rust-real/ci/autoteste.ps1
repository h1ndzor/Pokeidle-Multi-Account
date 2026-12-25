# Conferência automática do .exe na CI, com a extensão sintética e SEM abrir o jogo (ver app/src/autoteste.rs).
param([Parameter(Mandatory)][string]$Exe, [Parameter(Mandatory)][string]$Extensao, [Parameter(Mandatory)][string]$Saida)
$ErrorActionPreference = 'Stop'
$erros = @()
New-Item -ItemType Directory -Force -Path $Saida | Out-Null
# Quem herdar estas variáveis não pode abrir depuração nem trocar a pasta: o app precisa ignorá-las.
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--remote-debugging-port=9333'
$env:WEBVIEW2_USER_DATA_FOLDER = Join-Path $Saida 'pasta-errada'
$p = Start-Process -FilePath $Exe -ArgumentList '--autoteste', "`"$Saida`"", "`"$Extensao`"" -PassThru
$null = $p.Handle # Sem isto o ExitCode pode vir vazio.
$visto = $false
$fim = (Get-Date).AddMinutes(8)
while (-not $p.HasExited -and (Get-Date) -lt $fim) {
  # Só o navegador deste teste: a linha de comando dele cita a pasta de saída.
  $linhas = @(Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($Saida) } | ForEach-Object CommandLine)
  if ($linhas) { $visto = $true }
  if ($linhas -match '--remote-debugging-(port|pipe)') { $erros += 'o navegador embutido abriu com depuração remota'; break }
  Start-Sleep -Seconds 5
}
if (-not $p.HasExited) { $p.Kill($true); $erros += 'o programa não terminou a tempo' }
elseif ($p.ExitCode -ne 0) { $erros += "código de saída $($p.ExitCode)" }
if (-not $visto) { $erros += 'nenhum processo do navegador embutido foi visto na pasta do teste' }
if (Test-Path (Join-Path $Saida 'pasta-errada')) { $erros += 'o programa obedeceu a WEBVIEW2_USER_DATA_FOLDER' }
if (Test-Path (Join-Path $env:LOCALAPPDATA 'PokeIdleMultiTesteRust')) { $erros += 'o autoteste mexeu na pasta de uso real' }
if (Test-Path (Join-Path $env:APPDATA 'PokeIdleMulti')) { $erros += 'o programa criou a pasta do app atual' }
$json = Join-Path $Saida 'autoteste.json'
if (Test-Path $json) {
  $r = Get-Content -Raw -Encoding utf8 $json | ConvertFrom-Json
  foreach ($x in $r.passos) { Write-Output ("{0} {1} [{2}]" -f $(if ($x.ok) { 'ok   ' } else { 'FALHA' }), $x.passo, $x.detalhe) }
  foreach ($x in $r.passos | Where-Object { -not $_.ok }) { $erros += "$($x.passo): $($x.detalhe)" }
  if (-not $r.ok -and -not $erros) { $erros += 'autoteste sem sucesso' }
} else { $erros += 'autoteste.json não foi gravado' }
foreach ($e in $erros) { Write-Output "::error title=App de teste em Rust::$e" }
if ($erros) { exit 1 }
