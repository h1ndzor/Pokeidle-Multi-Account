# Faz o papel do pokeidle-multi-rust.exe nos testes de conferir.ps1. Os passos de cada fase vêm de $env:FALSO_<FASE>.
$null, $saida, $fase = $args
New-Item -ItemType Directory -Force (Join-Path $saida 'dados') | Out-Null
Start-Sleep -Milliseconds 1200
Set-Content (Join-Path $saida "$fase.json") ([Environment]::GetEnvironmentVariable("FALSO_$($fase.ToUpper())"))
if ($env:FALSO_QUEDA) { Set-Content (Join-Path $saida "$fase-queda.txt") $env:FALSO_QUEDA }
[Environment]::Exit([int]($env:FALSO_CODIGO ?? 0))
