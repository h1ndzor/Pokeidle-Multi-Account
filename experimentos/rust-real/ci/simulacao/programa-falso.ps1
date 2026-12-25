# Faz o papel do teste-rust-real.exe nos testes de autoteste.ps1. A trava é DE VERDADE e, como no programa real, quem a
# pega termina sem soltar (o sistema a marca como abandonada). Os passos vêm de $env:FALSO_PASSOS (JSON).
$modo, $saida = $args[0], $args[1]
$dados = Join-Path $saida 'dados'; $marca = Join-Path $dados 'mostrar'
$trava = [System.Threading.Mutex]::new($false, 'Local\PokeIdleMultiTesteRustAutoteste')
function Pegar($ms) { try { $trava.WaitOne($ms) } catch [System.Threading.AbandonedMutexException] { $true } }
if ($modo -eq '--autoteste-segunda') {
  $relogio = [Diagnostics.Stopwatch]::StartNew(); $r = 'Presa'
  if (Pegar 0) { $r = 'Livre' } else {
    Set-Content $marca ''
    while ($relogio.ElapsedMilliseconds -lt 20000) {
      if (Pegar 250) { $r = 'Livre'; break }
      if (-not (Test-Path $marca)) { $r = 'Mostrada'; break }
    }
  }
  "{`"resultado`":`"$r`",`"ms`":$($relogio.ElapsedMilliseconds)}" | Set-Content (Join-Path $saida 'segunda.json')
  [Environment]::Exit(0)
}
$null = Pegar 0
New-Item -ItemType Directory -Force $dados | Out-Null # Depois da trava: é o sinal de que o navegador falso já existe.
Remove-Item -Force -ErrorAction SilentlyContinue $marca
$fim = (Get-Date).AddSeconds(6)
while ((Get-Date) -lt $fim) { Remove-Item -Force -ErrorAction SilentlyContinue $marca; Start-Sleep -Milliseconds 200 }
if ($env:FALSO_TRAVOU) { $env:FALSO_PASSOS | Set-Content (Join-Path $saida 'autoteste-parcial.json'); [Environment]::Exit(7) }
$env:FALSO_PASSOS | Set-Content (Join-Path $saida 'autoteste.json')
Start-Sleep -Seconds 3
[Environment]::Exit(0)
