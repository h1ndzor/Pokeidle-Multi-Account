# Roda o conferir.ps1 REAL uma vez por pasta de $Casos, num processo só: são centenas de relatórios. Aqui também o programa é
# trocado: a "execução" é copiar o relatório da pasta do caso. Serve no Windows e fora dele. O programa falso de verdade, em
# outro processo, fica com rodar.ps1.
param($Script, $Casos, $Resultado)
$ErrorActionPreference = 'Stop'
function global:Start-Sleep { }
function global:Get-CimInstance { [pscustomobject]@{ CommandLine = "msedgewebview2.exe --user-data-dir=$global:Saida" } }
function global:Start-Process {
  param($FilePath, $ArgumentList, [switch]$PassThru)
  $relatorio = Join-Path $global:Caso "$($ArgumentList[2]).json"
  if (Test-Path $relatorio) { Copy-Item $relatorio $global:Saida }
  # Na primeira pergunta ainda está aberto: é quando o script procura o navegador.
  [pscustomobject]@{ Handle = 1; ExitCode = 0; perguntas = 0 } | Add-Member -PassThru ScriptProperty HasExited { $this.perguntas++; $this.perguntas -gt 1 }
}
$todos = foreach ($c in Get-ChildItem -Directory $Casos | Sort-Object Name) {
  $global:Caso = $c.FullName
  $global:Saida = (New-Item -ItemType Directory -Force (Join-Path $c.FullName 'saida')).FullName
  $global:LASTEXITCODE = 0
  $linhas = @(& $Script -Exe $Script -Saida $global:Saida)
  [pscustomobject]@{ caso = $c.Name; codigo = $global:LASTEXITCODE; linhas = $linhas }
}
ConvertTo-Json -Depth 4 @($todos) | Set-Content -Encoding utf8 $Resultado
