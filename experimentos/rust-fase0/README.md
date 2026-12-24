# Prova Rust fase 0 (experimental)

Pergunta: o PokeIdle Multi pode ser refeito em **Rust + Tauri 2** no Windows sem perder o que o app
exige do navegador embutido? Este diretório é só um protótipo de prova. O app não usa nada daqui.
Tudo roda com **página, servidor e extensão sintéticos em 127.0.0.1**. Nunca abre o jogo nem uma conta real.

## O que é provado

| Item | Como o protótipo prova | Equivalente no app Electron |
| --- | --- | --- |
| 0. Execução limpa | As 2 rodadas saem com código 0, gravam o resultado com o nonce da própria rodada e sem erros do roteiro (inclusive erro ao ocultar) | — |
| 1. 4 contas isoladas | 4 webviews filhas numa janela. Cada conta grava `localStorage` e um cookie persistente com o próprio número. As contas precisam ser exatamente 1–4, sem repetir, e a página tem de dizer a mesma conta e a mesma rodada (nonce) nas três fotos: visível, antes de ocultar e oculta. A rodada 2 reabre com a mesma pasta e cada conta precisa ver o próprio valor. Cenários `perfil` (um perfil WebView2 por conta, `profile_identifier`, **um** processo de navegador, conferido pelos PIDs) e `diretorio` (uma pasta e um navegador por conta) | `partition: persist:pokeidle-account-N` |
| 2. Extensão MV3 | `AddBrowserExtension` direto no perfil de cada conta, **antes** de navegar, com ID e erro devolvidos. O content script marca o DOM, o service worker grava `chrome.storage.local` com o **nonce da rodada** e uma janela oculta da mesma conta abre `chrome-extension://ID/cockpit.html` e lê o storage. O ID precisa ser o mesmo na carga, no DOM, no cockpit e na URL; o valor lido tem de ser o desta rodada. Vale para as 2 rodadas (instalação e reabertura) | `session.extensions.loadExtension` e cockpit do Rotom Sniper (`rotom-sniper.js`) |
| 3. Injeção e quadros de WebSocket | `initialization_script_for_all_frames` roda antes da página, e a página lê o marcador na **primeira instrução**. O protocolo DevTools do WebView2 (`CallDevToolsProtocolMethod` mais os receptores de `Network.webSocketFrameReceived/Sent`) conta só os quadros do socket `/ws?n=RODADA&c=N` da conta com `"c":"N"`, e registra duplicados e quadros de outra conta. Enviados e recebidos no CDP têm de bater com os da página (diferença de até 3 quadros) nas três fotos. O servidor conta por rodada e por conta: o total dele tem de cobrir o que a página enviou (até 3 em trânsito) e o que o CDP recebeu na mesma rodada. `Runtime.evaluate` com `awaitPromise` (promessa que espera um `setTimeout` de verdade) e `userGesture`, com um controle sem gesto, substitui `executeJavaScript(código, true)` | `webContents.debugger` (`monitor.js`) e `executeJavaScript` |
| 4. Janela oculta ou minimizada | `hide()` ou `minimize()` por 360 s. O **estado nativo** da janela é lido pelo PowerShell no Windows (`EnumWindows`, `IsWindowVisible`, `IsIconic`) a cada ~10 s, com um controle positivo antes de ocultar. As amostras precisam ter horário válido, em ordem, e cobrir o trecho oculto que o app registrou (bordas de até 20 s, intervalos de até 30 s). O timer de 100 ms (na página), o ping de 1 s e os quadros recebidos (na página e no CDP) precisam manter o ritmo no total e **em cada janela inteira de 10 s** do relógio monotônico, inclusive depois de 5 min. O servidor confere só o total da rodada, não cada janela. Há um cenário de controle (`perfil-oculta-padrao`) que roda sem os argumentos anti-throttle | `backgroundThrottling: false` e `win.hide()` para a bandeja |
| 5. Memória | O PowerShell soma **todos** os processos de cada lado: a árvore do processo raiz mais os que o motor informa (`GetProcessInfos` no WebView2, `app.getAppMetrics` no Electron). A medição só vale se o motor listou os processos sem erro, se a raiz e os navegadores conhecidos estão na lista, se cada processo tem um registro próprio, se os totais batem com a soma e se ela terminou no trecho certo (visível ou oculto). Qualquer falta vira "não confirmado". Tauri e Electron 44.13.2 rodam o **mesmo roteiro** em execuções alternadas **na mesma VM** (job `pareado`, T1 E1 E2 T2) | mesma versão e integridade do `package-lock.json` do app |

## Arquivos
- `prova-tauri/`: protótipo Rust (Tauri 2.13.1, webview2-com 0.39.1, Rust 1.101.0 fixado, `Cargo.lock` travado).
- `electron-ref/`: referência Electron com o mesmo roteiro (`main.cjs`).
- `comum/`: página da conta e servidor HTTP/WebSocket sintético (Node, sem dependências).
- `extensao/fase0-sintetica/`: extensão MV3 sintética.
- `ci/rodar-cenario.ps1`: roda um cenário (servidor, rodada 1 e rodada 2), mede a memória e o estado nativo da janela e termina com código 1 se alguma rodada falhar. Os perfis sintéticos das contas ficam numa pasta temporária fora de `-Saida`. `ci/avaliar.cjs` dá o veredito por item, as anotações e o resumo.
- `testes/`: testes locais do servidor, da página e da extensão (com `chrome` simulado) em `fase0.test.cjs`, e do veredito em `veredito.test.cjs` (cada resultado parcial, ausente ou inválido tem de reprovar). `fixtura.cjs` monta os cenários sintéticos.
- `../../.github/workflows/rust-fase0.yml`: CI só para `exp/rust-*`, com `contents: read`, ações fixadas por hash e sem segredos.

## Rodar
- Testes locais (qualquer sistema, Node 24): `node --test experimentos/rust-fase0/testes/*.test.cjs`. Se houver proxy no ambiente, rode sem `HTTP(S)_PROXY`/`NODE_USE_ENV_PROXY`, porque o WebSocket local não pode passar por ele.
- CI: um push numa branch `exp/rust-*` compila no `windows-2025` e roda `diretorio-oculta` e o controle `perfil-oculta-padrao`. Também roda, para cada modo (oculta e minimizada), um job pareado com Tauri `perfil` e Electron alternados na mesma VM. Cada item sai como anotação. O job `avaliar` só passa se **todos** os itens obrigatórios saírem `confirmado` (memória: `medido`) e se os dois grupos pareados tiverem 2 pares válidos. Parcial, ausente ou inválido reprova. O controle só fica dispensado do item 4. A razão de memória ≤ 0,7× é um critério de **decisão** mostrado no resumo. Não é teste da CI.
- Artefatos: só `*.json` e `*.txt` de diagnóstico da pasta do cenário, por lista de arquivos (nunca a pasta de dados das contas).
- Manual no Windows (PowerShell 7, Node 24, Rust 1.101 e WebView2 Runtime):
  ```powershell
  cd experimentos/rust-fase0/prova-tauri; cargo build --release --locked; cd ../../..
  ./experimentos/rust-fase0/ci/rodar-cenario.ps1 -App tauri -Exe experimentos/rust-fase0/prova-tauri/target/release/prova-fase0.exe `
    -Saida $env:TEMP/fase0/perfil-oculta -Cenario perfil-oculta -Isolamento perfil -Modo oculta -SemThrottle 1 -SegundosOculta 360
  node experimentos/rust-fase0/ci/avaliar.cjs --falhar --resumo $env:TEMP/fase0/resumo.md $env:TEMP/fase0/perfil-oculta
  ```

## O que a CI não prova (roteiro manual curto, só com o protótipo sintético)
1. **Máquina real**: na máquina de referência, rode o comando manual acima alternando Tauri `perfil-oculta` e o Electron (`-App electron -Exe .../electron.exe -Isolamento particao -SemThrottle 0`), com o mesmo `-Grupo` e `-Ordem` 1 e 2 em cada lado, e avalie com `--grupos=<grupo>` (a GPU real muda os números da CI).
2. **Ocultação longa**: repita com `-SegundosOculta 2400` (40 min). O critério é o mesmo: timer ≥ 8/s, ping e quadros ≥ 0,85/s.
3. **Tela bloqueada ou suspensão**: durante a rodada 2 com 40 min, bloqueie a tela (Win+L) por 10 min e confira o item 4 no resumo.
4. **Windows 10**, se ainda houver alguma máquina com ele: o mesmo comando do passo 1.
Extensões reais (Rotom Sniper, /hunt) e o jogo ficam **fora** desta fase. Só podem entrar numa fase seguinte, com autorização do responsável.
