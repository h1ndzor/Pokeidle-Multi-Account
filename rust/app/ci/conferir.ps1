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
}

# Um passo que não rodou também é "não confirmado": o que importa precisa aparecer em todas as contas.
$porConta = 'abre no endereço do jogo com a página sintética', 'só enxerga os próprios dados', 'página do jogo não alcança comandos',
  'página do jogo não recebe a ponte das telas', 'quadro do jogo não abre as telas do app', 'site de fora bloqueado', 'site bloqueado aparece no título da janela', 'janela nova bloqueada',
  'continua viva depois de window.close()', 'números lidos da própria página', 'conexão do jogo é vista abrir e cair, e só ela'
$gerais = @{
  gravar = 'a janela abre', 'controle: a tela alcança o comando do app, e só ele', 'site bloqueado aparece numa mensagem na tela', 'conta sem proteção aparece no título da janela', 'conta sem proteção aparece numa mensagem na tela', 'conta sem proteção não abre o jogo', 'com painel aberto, ele fica por cima do jogo', 'automação responde que ainda não está disponível', 'mudanças nas telas vão para o arquivo'
  reler  = 'a janela abre', 'controle: a tela alcança o comando do app, e só ele', 'site bloqueado aparece numa mensagem na tela', 'preferências voltam na segunda abertura'
}
$telas = 'rail.html', 'status.html', 'index.html', 'toggle.html', 'grid-shortcut.html', 'cards.html'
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
  $exigidos = @($gerais[$fase]) + @($telas | ForEach-Object { "tela $_`: carrega e recebe o estado" }) + @(foreach ($n in 1..4) { $porConta | ForEach-Object { "conta $n`: $_" } })
  foreach ($e in $exigidos) { if (-not @($passos | Where-Object { $_.passo -eq $e }).Count) { Reprovar "$fase`: NÃO CONFIRMADO, não rodou: $e" '' } }
  Anotar 'notice' "Montagem em Rust: $fase" "$(@($passos | Where-Object { $_.ok -eq $true }).Count) de $($passos.Count) passos ok. WebView2 $($r.motor)"
}

foreach ($fase in 'gravar', 'reler') {
  Etapa "rodar $fase" { Rodar $fase }
  Etapa "passos de $fase" { Conferir $fase }
}
Etapa 'pastas e navegador' {
  if (-not $script:visto) { Reprovar 'nenhum processo do navegador embutido foi visto na pasta do teste' '' }
  if (Test-Path (Join-Path $Saida 'pasta-errada')) { Reprovar 'o programa obedeceu a WEBVIEW2_USER_DATA_FOLDER' '' }
  if (Test-Path (Join-Path $env:LOCALAPPDATA 'PokeIdleMultiRust')) { Reprovar 'a conferência mexeu na pasta de uso real' '' }
  foreach ($p in $env:APPDATA, $env:LOCALAPPDATA) { if (Test-Path (Join-Path $p 'PokeIdleMulti')) { Reprovar 'o programa criou a pasta do app atual' $p } }
}
if ($script:erros.Count) { Anotar-Erros; exit 1 }
