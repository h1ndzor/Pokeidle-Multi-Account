# Conferência automática do .exe na CI, com a extensão sintética e SEM abrir o jogo (ver app/src/autoteste.rs).
# Tudo que reprova ou não se confirma sai como anotação ::error::, legível sem login pela API pública. As anotações
# só têm nomes de conferência e valores sintéticos. Uma falha DESTE script também vira anotação e nunca esconde as outras.
param([Parameter(Mandatory)][string]$Exe, [Parameter(Mandatory)][string]$Extensao, [Parameter(Mandatory)][string]$Saida)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$script:erros = [System.Collections.Generic.List[object]]::new()
function Reprovar($nome, $detalhe, $conta) { $script:erros.Add([pscustomobject]@{ nome = $nome; detalhe = "$detalhe"; conta = $conta }) }
# Roda uma etapa; se ela mesma quebrar, registra e segue para as outras.
function Etapa($nome, [scriptblock]$bloco) {
  try { . $bloco } catch { Reprovar "o script da conferência quebrou em: $nome" "$($_.Exception.Message) (linha $($_.InvocationInfo.ScriptLineNumber))" }
}
function Cortar($texto, $max) { if ($texto.Length -gt $max) { $texto.Substring(0, $max) + '…' } else { $texto } }
function Anotar($nivel, $titulo, $texto) {
  $t = $texto.Replace('%', '%25').Replace("`r", '').Replace("`n", '%0A')
  Write-Output "::$nivel title=$titulo::$t"
}
# O GitHub guarda só 10 anotações de erro por passo: a primeira lista tudo pelo nome, e as outras trazem os detalhes.
function Anotar-Erros {
  $porNome = @($script:erros | Group-Object nome)
  $cabe = [Math]::Min(1100, [int](24000 / $porNome.Count / 2)) # Com muitas reprovações, detalhes menores, mas de todas.
  $grupos = @($porNome | ForEach-Object {
      $contas = @($_.Group.conta | Where-Object { $_ })
      $onde = if ($contas) { " (contas $($contas -join ', '))" } else { '' }
      $detalhes = @($_.Group.detalhe | Where-Object { $_ } | Select-Object -Unique | Select-Object -First 2 | ForEach-Object { Cortar $_ $cabe })
      [pscustomobject]@{ nome = "$($_.Name)$onde"; texto = "$($_.Name)$onde`n$($detalhes -join "`n")" }
    })
  Anotar 'error' 'App de teste em Rust: resumo' (Cortar ("$($grupos.Count) conferências reprovadas ou não confirmadas:`n- " + (@($grupos.nome) -join "`n- ")) 3800)
  $partes = [System.Collections.Generic.List[string]]::new()
  foreach ($g in $grupos) {
    if ($partes.Count -and $partes[-1].Length + $g.texto.Length -lt 3800) { $partes[$partes.Count - 1] += "`n---`n" + $g.texto } else { $partes.Add($g.texto) }
  }
  foreach ($p in $partes | Select-Object -First 8) { Anotar 'error' 'App de teste em Rust: detalhes' $p }
}

New-Item -ItemType Directory -Force -Path $Saida | Out-Null
$Exe = (Resolve-Path $Exe).Path; $Extensao = (Resolve-Path $Extensao).Path; $Saida = (Resolve-Path $Saida).Path
$json = Join-Path $Saida 'autoteste.json'
$jsonParcial = Join-Path $Saida 'autoteste-parcial.json'
$jsonSegunda = Join-Path $Saida 'segunda.json'
# Quem herdar estas variáveis não pode abrir depuração nem trocar a pasta: o app precisa ignorá-las.
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--remote-debugging-port=9333'
$env:WEBVIEW2_USER_DATA_FOLDER = Join-Path $Saida 'pasta-errada'

# Uma segunda abertura do programa: devolve o processo, e Conferir-Segunda espera e lê o que ela decidiu.
function Abrir-Segunda {
  Remove-Item -Force -ErrorAction SilentlyContinue $jsonSegunda
  Start-Process -FilePath $Exe -ArgumentList '--autoteste-segunda', "`"$Saida`"" -PassThru
}
function Conferir-Segunda($s, $caso, $esperado, $minimoMs) {
  $nome = "segunda abertura, $caso"
  if (-not $s.WaitForExit(40000)) { $s.Kill($true); Reprovar $nome 'não terminou'; return }
  if (-not (Test-Path $jsonSegunda)) { Reprovar $nome 'sem resultado'; return }
  $r = Get-Content -Raw -Encoding utf8 $jsonSegunda | ConvertFrom-Json
  Write-Host "$nome`: $($r.resultado) em $($r.ms) ms"
  if ($r.resultado -ne $esperado -or $r.ms -lt $minimoMs) { Reprovar $nome "esperava $esperado com pelo menos $minimoMs ms, veio $($r.resultado) em $($r.ms) ms" }
}

$script:p = $null; $script:visto = $false; $script:fechando = $null
Etapa 'rodar o programa' {
  $script:p = Start-Process -FilePath $Exe -ArgumentList '--autoteste', "`"$Saida`"", "`"$Extensao`"" -PassThru
  $null = $script:p.Handle # Sem isto o ExitCode pode vir vazio.
  $fim = (Get-Date).AddMinutes(15)
  while (-not $script:p.HasExited -and (Get-Date) -lt $fim) {
    # Só o navegador deste teste: a linha de comando dele cita a pasta de saída.
    $linhas = @(Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($Saida) } | ForEach-Object CommandLine)
    if ($linhas -and -not $script:visto) {
      $script:visto = $true
      Conferir-Segunda (Abrir-Segunda) 'programa aberto' 'Mostrada' 0
    }
    if ($linhas -match '--remote-debugging-(port|pipe)') { Reprovar 'o navegador embutido abriu com depuração remota' ''; break }
    if (-not $script:fechando -and (Test-Path $json)) { $script:fechando = Abrir-Segunda } # O programa grava este arquivo e fecha.
    Start-Sleep -Milliseconds 500
  }
}
Etapa 'esperar o programa sair' {
  if (-not $script:p) { Reprovar 'o programa não abriu' ''; return }
  if (-not $script:p.HasExited) { $script:p.Kill($true); $null = $script:p.WaitForExit(10000); Reprovar 'o programa não terminou a tempo' '' }
  elseif ($script:p.ExitCode -ne 0) { Reprovar 'o programa saiu com erro' ("código {0} (0x{0:X8})" -f $script:p.ExitCode) }
  if ($script:fechando) { Conferir-Segunda $script:fechando 'programa fechando' 'Livre' 0 }
  elseif (Test-Path $json) { Write-Host 'segunda abertura, programa fechando: ele fechou antes de dar tempo; a etapa seguinte cobre a espera' }
}
# Os dois casos com tempo controlado: este script segura a trava no lugar do programa.
Etapa 'trava da segunda abertura' {
  $trava = [System.Threading.Mutex]::new($false, 'Local\PokeIdleMultiTesteRustAutoteste')
  # O programa termina sem soltar a trava, e o Windows avisa isso com uma exceção. A trava é nossa mesmo assim.
  function Pegar-Trava { try { $trava.WaitOne(5000) } catch [System.Threading.AbandonedMutexException] { $true } }
  if (-not (Pegar-Trava)) { Reprovar 'a trava não soltou depois que o programa terminou' ''; return }
  $s = Abrir-Segunda
  Start-Sleep -Seconds 5
  $trava.ReleaseMutex()
  Conferir-Segunda $s 'trava solta depois de 5 s' 'Livre' 1000
  if (-not (Pegar-Trava)) { Reprovar 'a trava não soltou depois da segunda abertura' ''; return }
  Conferir-Segunda (Abrir-Segunda) 'trava nunca solta' 'Presa' 19000
  $trava.ReleaseMutex()
}
Etapa 'pastas e navegador' {
  if (-not $script:visto) { Reprovar 'nenhum processo do navegador embutido foi visto na pasta do teste' '' }
  if (Test-Path (Join-Path $Saida 'pasta-errada')) { Reprovar 'o programa obedeceu a WEBVIEW2_USER_DATA_FOLDER' '' }
  if (Test-Path (Join-Path $env:LOCALAPPDATA 'PokeIdleMultiTesteRust')) { Reprovar 'o autoteste mexeu na pasta de uso real' '' }
  if (Test-Path (Join-Path $env:APPDATA 'PokeIdleMulti')) { Reprovar 'o programa criou a pasta do app atual' '' }
}
Etapa 'passos do programa' {
  $lido = $json
  if (-not (Test-Path $json)) {
    Reprovar 'autoteste.json não foi gravado' 'o programa parou no meio; os passos abaixo são os que deram tempo'
    if (-not (Test-Path $jsonParcial)) { return }
    $lido = $jsonParcial
  }
  $r = Get-Content -Raw -Encoding utf8 $lido | ConvertFrom-Json
  $passos = @($r.passos)
  foreach ($x in $passos) {
    Write-Output ('{0} {1} [{2}]' -f $(if ($x.ok -eq $true) { 'ok   ' } else { 'FALHA' }), $x.passo, $x.detalhe)
    if ($x.ok -ne $true) {
      if ($x.passo -match '^conta (\d): (.+)$') { Reprovar $Matches[2] $x.detalhe $Matches[1] } else { Reprovar $x.passo $x.detalhe }
    }
  }
  # Um passo que não rodou também é "não confirmado": a lista precisa estar completa nas 4 contas.
  foreach ($n in 1..4) {
    foreach ($passo in 'extensão não abre janela nem aba', 'painel recusa arquivo de fora e mantém o arraste interno',
      'conta recusa arquivo de fora e mantém o arraste interno', 'página da conta não alcança comandos do programa', 'continua viva depois de window.close()') {
      if (@($passos | Where-Object { $_.passo -eq "conta ${n}: $passo" }).Count -ne 1) { Reprovar "NÃO CONFIRMADO, não rodou: $passo" '' $n }
    }
  }
  $motor = @($passos | Where-Object { $_.detalhe -like 'WebView2 *' } | Select-Object -First 1).detalhe
  # Sai também quando tudo passa: diz se quem impedia o arraste interno era a trava ou o mouse simulado.
  $causas = @($passos | ForEach-Object { if ("$($_.detalhe)" -match 'CAUSA: ([^;]+);') { $Matches[1] } } | Group-Object | ForEach-Object { "$($_.Name) ($($_.Count)x)" })
  $arraste = if ($causas) { "`nArraste: $($causas -join '; ')" } else { '' }
  Anotar 'notice' 'App de teste em Rust' "$(@($passos | Where-Object { $_.ok -eq $true }).Count) de $($passos.Count) passos ok. $motor$arraste"
  if ($r.ok -ne $true -and -not $script:erros.Count) { Reprovar 'autoteste sem sucesso' '' }
}
if ($script:erros.Count) { Anotar-Erros; exit 1 }
