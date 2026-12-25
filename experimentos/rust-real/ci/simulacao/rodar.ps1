# Só troca o que não existe fora do Windows (a lista de processos) e roda o script real.
param($Script, $Exe, $Saida)
# Como no programa real, o navegador só aparece depois que o programa pegou a trava e criou a pasta de dados.
function global:Get-CimInstance { if (Test-Path (Join-Path $Saida 'dados')) { [pscustomobject]@{ CommandLine = "msedgewebview2.exe --user-data-dir=$Saida" } } }
& $Script -Exe $Exe -Extensao $PSScriptRoot -Saida $Saida
exit $LASTEXITCODE
