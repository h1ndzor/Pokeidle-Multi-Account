# Só troca o que não existe fora do Windows (a lista de processos) e roda o script real.
param($Script, $Exe, $Saida)
function global:Get-CimInstance { [pscustomobject]@{ CommandLine = "msedgewebview2.exe --user-data-dir=$Saida" } }
& $Script -Exe $Exe -Extensao $PSScriptRoot -Saida $Saida
exit $LASTEXITCODE
