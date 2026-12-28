# Conferência automática do .exe na CI, com páginas SINTÉTICAS e sem abrir o jogo (ver app/src/autoteste.rs).
# Tudo que reprova ou não se confirma sai como anotação ::error::, legível sem login pela API pública. As anotações só
# têm nomes de conferência e valores sintéticos. Uma falha DESTE script também vira anotação e nunca esconde as outras.
param([Parameter(Mandatory)][string]$Exe, [Parameter(Mandatory)][string]$Saida)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$script:erros = [System.Collections.Generic.List[object]]::new()
function Reprovar($nome, $detalhe, $conta) { $script:erros.Add([pscustomobject]@{ nome = $nome; detalhe = "$detalhe"; conta = $conta }) }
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
  $cabe = [Math]::Min(1100, [int](24000 / $porNome.Count / 2))
  $grupos = @($porNome | ForEach-Object {
      $contas = @($_.Group.conta | Where-Object { $_ } | Select-Object -Unique)
      $onde = if ($contas) { " (contas $($contas -join ', '))" } else { '' }
      $detalhes = @($_.Group.detalhe | Where-Object { $_ } | Select-Object -Unique | Select-Object -First 2 | ForEach-Object { Cortar $_ $cabe })
      [pscustomobject]@{ nome = "$($_.Name)$onde"; texto = "$($_.Name)$onde`n$($detalhes -join "`n")" }
    })
  Anotar 'error' 'Montagem em Rust: resumo' (Cortar ("$($grupos.Count) conferências reprovadas ou não confirmadas:`n- " + (@($grupos.nome) -join "`n- ")) 3800)
  $partes = [System.Collections.Generic.List[string]]::new()
  foreach ($g in $grupos) {
    if ($partes.Count -and $partes[-1].Length + $g.texto.Length -lt 3800) { $partes[$partes.Count - 1] += "`n---`n" + $g.texto } else { $partes.Add($g.texto) }
  }
  foreach ($p in $partes | Select-Object -First 8) { Anotar 'error' 'Montagem em Rust: detalhes' $p }
}

New-Item -ItemType Directory -Force -Path $Saida | Out-Null
$Exe = (Resolve-Path $Exe).Path; $Saida = (Resolve-Path $Saida).Path
# Quem herdar estas variáveis não pode abrir depuração nem trocar a pasta: o app precisa ignorá-las.
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--remote-debugging-port=9333'
$env:WEBVIEW2_USER_DATA_FOLDER = Join-Path $Saida 'pasta-errada'
$script:visto = $false

function Rodar($fase) {
  # Um relatório de outra rodada não vale por esta.
  Remove-Item -Force -ErrorAction Ignore (Join-Path $Saida "$fase.json"), (Join-Path $Saida "$fase-queda.txt")
  $p = Start-Process -FilePath $Exe -ArgumentList '--autoteste', "`"$Saida`"", $fase -PassThru
  $null = $p.Handle # Sem isto o ExitCode pode vir vazio.
  $fim = (Get-Date).AddMinutes(8)
  while (-not $p.HasExited -and (Get-Date) -lt $fim) {
    # Só o navegador deste teste: a linha de comando dele cita a pasta de saída.
    $linhas = @(Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($Saida) } | ForEach-Object CommandLine)
    if ($linhas) { $script:visto = $true }
    if ($linhas -match '--remote-debugging-(port|pipe)') { Reprovar 'o navegador embutido abriu com depuração remota' ''; break }
    Start-Sleep -Milliseconds 500
  }
  if (-not $p.HasExited) { $p.Kill($true); $null = $p.WaitForExit(10000); Reprovar "$fase`: o programa não terminou a tempo" '' }
  elseif ($p.ExitCode -ne 0) { Reprovar "$fase`: o programa saiu com erro" ("código {0} (0x{0:X8})" -f $p.ExitCode) }
  # Onde caiu, dito pelo próprio programa (src/queda.rs). É aviso à parte: quem reprova é a falha acima.
  $queda = Join-Path $Saida "$fase-queda.txt"
  if ($script:erros.Count -and (Test-Path $queda)) {
    $linhas = @(Get-Content -Encoding utf8 $queda | Where-Object { $_ -notmatch '^\s+at .*[\\/]rustc[\\/]' })
    $texto = $linhas -join "`n"
    for ($i = 0; $i -lt [Math]::Min($texto.Length, 15200); $i += 3800) { Anotar 'warning' "Montagem em Rust: queda em $fase" $texto.Substring($i, [Math]::Min(3800, $texto.Length - $i)) }
  }
}

# Tudo que o autoteste relata em cada fase, um nome por passo (ver passos.json).
function Exigidos($fase) {
  $l = Get-Content -Raw -Encoding utf8 (Join-Path $PSScriptRoot 'passos.json') | ConvertFrom-Json
  foreach ($quando in 'sempre', $fase) {
    $l.gerais.$quando
    foreach ($n in 1..4) { foreach ($p in $l.porConta.$quando) { "conta $n`: $p" } }
  }
  foreach ($t in $l.telas) { foreach ($p in $l.porTela) { "$t`: $p" } }
}
function Conferir($fase) {
  $arquivo = Join-Path $Saida "$fase.json"
  if (-not (Test-Path $arquivo)) { Reprovar "$fase`: o programa não gravou resultado" ''; return }
  $r = Get-Content -Raw -Encoding utf8 $arquivo | ConvertFrom-Json
  if ($r.terminou -ne $true) { Reprovar "$fase`: a conferência parou no meio" 'os passos abaixo são os que deram tempo' }
  $passos = @($r.passos)
  foreach ($x in $passos) {
    Write-Output ('{0} {1}: {2} [{3}]' -f $(if ($x.ok -eq $true) { 'ok   ' } else { 'FALHA' }), $fase, $x.passo, $x.detalhe)
    if ($x.ok -ne $true) {
      if ($x.passo -match '^conta (\d): (.+)$') { Reprovar "$fase`: $($Matches[2])" $x.detalhe $Matches[1] } else { Reprovar "$fase`: $($x.passo)" $x.detalhe }
    }
  }
  # O relatório precisa ter exatamente os passos exigidos, um de cada: um que não rodou é "não confirmado", e um repetido ou
  # desconhecido não ocupa o lugar dele. Maiúsculas e acentos contam.
  $vezes = [System.Collections.Generic.Dictionary[string, int]]::new([StringComparer]::Ordinal)
  foreach ($x in $passos) { $vezes["$($x.passo)"] += 1 }
  $exigidos = @(Exigidos $fase)
  foreach ($e in $exigidos) {
    if (-not $vezes[$e]) { Reprovar "$fase`: NÃO CONFIRMADO, não rodou: $e" '' }
    elseif ($vezes[$e] -gt 1) { Reprovar "$fase`: REPETIDO, apareceu $($vezes[$e]) vezes: $e" '' }
    $null = $vezes.Remove($e)
  }
  foreach ($x in $passos) { if ($x.ok -eq $true -and $vezes.Remove("$($x.passo)")) { Reprovar "$fase`: FORA DA LISTA de passos.json: $($x.passo)" '' } }
  Anotar 'notice' "Montagem em Rust: $fase" "$(@($passos | Where-Object { $_.ok -eq $true }).Count) passos ok de $($exigidos.Count) exigidos. WebView2 $($r.motor)"
}

foreach ($fase in 'gravar', 'reler') {
  Etapa "rodar $fase" { Rodar $fase }
  Etapa "passos de $fase" { Conferir $fase }
}

# Medição de memória: as mesmas páginas sintéticas sem (antes) e com (depois) as alavancas de ponte::memoria.
# Só informa, numa anotação notice; nunca reprova. Falha aqui vira uma linha comum no log, fora das anotações (Write-Host:
# dentro de uma função, Write-Output viraria o valor devolvido).
function Medir-Memoria($fase) {
  $arquivo = Join-Path $Saida "$fase.json"
  Remove-Item -Force -ErrorAction Ignore $arquivo
  $p = Start-Process -FilePath $Exe -ArgumentList '--autoteste', "`"$Saida`"", $fase -PassThru
  $null = $p.Handle
  $fim = (Get-Date).AddMinutes(6)
  while (-not $p.HasExited -and (Get-Date) -lt $fim) { Start-Sleep -Milliseconds 500 }
  if (-not $p.HasExited) {
    $p.Kill($true); $null = $p.WaitForExit(10000)
    Write-Host "memória: $fase não terminou a tempo"
    return $null
  }
  if ($p.ExitCode -ne 0) { Write-Host "memória: $fase saiu com o código $($p.ExitCode)" }
  if (-not (Test-Path $arquivo)) { Write-Host "memória: $fase não gravou resultado"; return $null }
  $texto = Get-Content -Raw -Encoding utf8 $arquivo
  if (-not $texto) { Write-Host "memória: $fase gravou um resultado vazio"; return $null }
  return ($texto | ConvertFrom-Json)
}
function Mb($grupo) {
  if ($null -eq $grupo -or $null -eq $grupo.mb) { return '—' }
  return ('{0:0} MB' -f [double]$grupo.mb)
}
function Linha-Memoria($nome, $antes, $depois) {
  $partes = foreach ($k in 'total', 'contas', 'telas', 'navegadorContas', 'lives', 'navegadorLives', 'programa') { "$k $(Mb $antes.$k) -> $(Mb $depois.$k)" }
  return "$nome`: " + ($partes -join '; ')
}
try {
  $antes = Medir-Memoria 'memoria-antes'
  $depois = Medir-Memoria 'memoria-depois'
  if ($antes -and $depois -and $antes.terminou -eq $true -and $depois.terminou -eq $true) {
    # Lista com nome próprio: atribuir em $erros apagaria $script:erros (mesmo escopo) e a conferência perderia as reprovações.
    $errosMemoria = @(@($antes.erros) + @($depois.erros) | Where-Object { $_ })
    $linhas = @(
      'Mesmas páginas sintéticas, sem (antes) e com (depois) as alavancas de memória. Só informa; não reprova.'
      (Linha-Memoria 'à vista' $antes.aVista $depois.aVista)
      (Linha-Memoria 'minimizado' $antes.minimizado $depois.minimizado)
      "processos à vista: $($antes.aVista.total.processos) -> $($depois.aVista.total.processos)"
      "lives prontas: $($antes.lives) -> $($depois.lives)"
      "níveis das contas minimizado: $(@($antes.minimizado.niveisContas) -join ', ') -> $(@($depois.minimizado.niveisContas) -join ', ')"
      "páginas das lives, antes: $(ConvertTo-Json -Compress -Depth 3 @($antes.paginasDasLives))"
      "páginas das lives, depois: $(ConvertTo-Json -Compress -Depth 3 @($depois.paginasDasLives))"
      "erros ($($errosMemoria.Count)): $($errosMemoria -join ' | ')"
    )
    Anotar 'notice' 'Montagem em Rust: memória' (Cortar ($linhas -join "`n") 3800)
  } else {
    Write-Output 'memória: a medição não terminou nas duas fases (só informa)'
  }
} catch {
  Write-Output "memória: a medição quebrou ($($_.Exception.Message))"
}
Etapa 'pastas e navegador' {
  if (-not $script:visto) { Reprovar 'nenhum processo do navegador embutido foi visto na pasta do teste' '' }
  if (Test-Path (Join-Path $Saida 'pasta-errada')) { Reprovar 'o programa obedeceu a WEBVIEW2_USER_DATA_FOLDER' '' }
  if (Test-Path (Join-Path $env:LOCALAPPDATA 'PokeIdleMultiRust')) { Reprovar 'a conferência mexeu na pasta de uso real' '' }
  if (Test-Path 'HKCU:\Software\Classes\AppUserModelId\PokeIdleMultiRust') { Reprovar 'a conferência usou o nome de uso real nas notificações' '' }
  foreach ($p in $env:APPDATA, $env:LOCALAPPDATA) { if (Test-Path (Join-Path $p 'PokeIdleMulti')) { Reprovar 'o programa criou a pasta do app atual' $p } }
}
if ($script:erros.Count) { Anotar-Erros; exit 1 }
