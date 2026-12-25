# Só troca o que não existe fora do Windows (a lista de processos) e roda o script real.
param($Script, $Exe, $Saida)
function global:Get-CimInstance { if (Test-Path (Join-Path $Saida 'dados')) { [pscustomobject]@{ CommandLine = "msedgewebview2.exe --user-data-dir=$Saida $env:FALSO_LINHA" } } }
& $Script -Exe $Exe -Saida $Saida
exit $LASTEXITCODE
