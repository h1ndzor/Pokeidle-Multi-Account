# PokeIdle Multi — guia para agentes

## O que é

App Electron para Windows que reúne 3 ou 4 contas do PokeIdle (https://pokeidle.io) na mesma janela, cada uma
com login, zoom e som próprios. Além disso: resumo e alertas das contas (só lendo o jogo), avisos no celular,
Diárias, Passe e Torre automáticos, Rotom Sniper e /hunt como extensões, vigia da Kick e atualização silenciosa.
No trilho, **Atividade** reúne avisos e **Objetivos** mostra tarefas diárias e semanais.
A barra alterna **Grid**, **Colunas** e **Foco**. Também há relatório flutuante, opção de esconder na
bandeja, modo leve com escolha por conta de manter o jogo visível e recarga agendada de 30 min a 24 h
(sem recarregar automaticamente a conta ampliada por memória ou horário).
Páginas do trilho: Painel, Contas, Objetivos, Atividade, Farming, Automação e Ajustes. Só Contas mostra as views do jogo.
Detalhes de uso no [README.md](README.md).

O dono do projeto (Yuri) está aprendendo a trabalhar com agentes: explique o que faz em português simples.

## Estrutura de `src/`

Processo principal (main):
- `main.js` — cria a janela e as views (uma por conta), guarda `preferences.json`, trata o IPC `command` e liga todos os módulos.
- `light-mode.js` — lógica pura do modo leve: quais contas desenham e dados seguros dos cartões.
- `format.js` — formatação pt-BR de números, usada em Node e na página.
- `ui-layout.js` — calcula as medidas da barra única e das views, incluindo a divisão entre jogo e coluna direita no Foco (lógica pura).
- `account-health.js` — saúde de cada conta e recarga automática com espera de 15/30/60 s.
- `app-updates.js` — máquina de estados da atualização em volta do electron-updater.
- `app-log.js` — registro de erros e eventos em `logs`, dentro da pasta de dados do app: rodízio de arquivos, texto limpo antes de gravar (sem senhas, cookies nem endereços completos) e as últimas linhas na memória. Consultado em Ajustes → Registro de erros.
- `personal-folders.js` — tira o nome da pasta do usuário do Windows do registro e do relatório de problema (lógica pura).
- `browser-links.js` — acha Chrome/Edge/Firefox e abre links no navegador escolhido por conta.
- `vote-popups.js` — popups de votação (IdleHub/TopIdle) na sessão da conta.
- `game-clock.js` — horas de Brasília: dia do jogo, virada da Torre às 18h.
- `game-watch.js` — lê as mensagens do WebSocket do jogo (`welcome`, `estado`, `batalha`) e tem o PROBE injetado.
- `monitor.js` — liga o depurador nas páginas, consulta a cada 20 s e dispara alertas, lembretes e recarga de memória.
- `passe.js` — pegar o Passe de Batalha (código injetado na página do jogo).
- `ultra.js` — liga/desliga o modo ULTRA do jogo em todas as contas.
- `page-owner.js` — descarta, no Passe e no ULTRA, a resposta de uma página que não é mais a da conta.
- `torre-auto.js` — entrada diária automática na Torre e lembrete.
- `torre-escolha.js` — política pura para a vantagem de andar.
- `torre-escolha-run.js` — tentativa única por conta/subida/andar/prazo; congela o principal, espera e relê o estado. `torre-escolha-dom.js` valida a impressão digital, marca e confirma no mesmo script síncrono. Sem mensagens ao servidor.
- `torre-escolha-sonda.js` — observação DOM com diagnóstico local sem identificadores; `torre-escolha-pref.js` — normalização da preferência por conta e rollback de gravação. A calibração do relógio é privada do game-watch e depende do handshake observado pelo monitor.
- `torre-swap.js` — troca automática do pokémon em campo a cada andar da Torre.
- `rotom-sniper.js` — copia as extensões (Rotom Sniper, /hunt) do navegador e carrega nas partições; janela do cockpit.
- `remote-alerts.js` — fila de avisos para Discord, Telegram e ntfy.
- `kick-bridge.js` — servidor HTTP só em 127.0.0.1, com chave, que recebe o status do script da Kick.
- `kick-userscript.js` — funções do script Violentmonkey da Kick (testadas no Node e montadas com `toString`).
- `kick-watch.js` — vigia por aba da Kick: decide trocar de live, recarregar e avisar.

Preload e interface (renderer):
- `preload.js` — expõe `window.poke = { command, onState }` para as views da interface.
- `index.html` + `renderer.js` + `styles.css` — barra única de Contas, engrenagem por conta e conteúdo das páginas.
- `pages.js` — mapeia seções existentes às páginas e aos atalhos do trilho.
- `tokens.css` e `palette.js` — tokens e aplicação das paletas Gelo, Brasa e Névoa nas superfícies locais; seletor provisório em Ajustes → Desempenho.
- `rail.*` e `status.*` — superfícies locais isoladas, com apresentação pura em `chrome-ui.js`. O main verifica webContents, frame principal e URL local antes da lista fechada de comandos e valores por origem em `command-guard.js`. Não disponibilize o estado inteiro às views auxiliares.
- `cards.*` — views isoladas do modo leve, do cartão de problema e da coluna do Foco; recebem dados filtrados conforme o modo. A coluna salva a preferência `focusColumn` e alterna por seta ou Ctrl+Alt+J.
- `toggle.*` — botão que mostra/esconde a barra.
- `grid-shortcut.*` — botão de voltar ao grid com a barra escondida.

Fora de `src/`: `scripts/build-online-installer.cjs` (instalador online), `scripts/test-*.cjs` (testes E2E com
Playwright, fora do `npm test`), `installer/` (bootstrapper em C#, ver `installer/README.md`),
`electron-builder.config.cjs` e `release-config.json` (canal de atualização no GitHub).

## Rodar, testar e gerar o instalador

No PowerShell, use `npm.cmd`:

- `npm.cmd ci` — instala as dependências.
- `npm.cmd start` — abre o app com os mesmos dados do app instalado (não abre se ele já estiver aberto).
- `npm.cmd run start:dev` — perfil separado em `%APPDATA%\PokeIdleMulti-Dev`. Prefira este para testar.
- `npm.cmd test` — testes (`node --test tests/*.test.js`). Rode sempre antes de dizer que terminou e mostre o resultado.
- `npm.cmd run dist` — gera o instalador NSIS em `dist/` (não publica nada).
- `npm.cmd run dist:online` — gera `dist/PokeIdle-Multi-Install.exe`.
- Distribuição estável: ver [ATUALIZACOES.md](ATUALIZACOES.md). Para a beta no Windows, siga o [guia de release](docs/GUIA-RELEASE.md).

## Convenções

Código:
- JavaScript puro, CommonJS (`require` / `module.exports = { ... }` no fim do arquivo). Sem TypeScript, sem bundler.
- Ponto e vírgula, aspas simples, 2 espaços. Código denso, funções curtas de uma linha, `?.` e `??`.
- Nomes de código em inglês (`createX`, `state`, `notify`); termos do jogo em português (`passe`, `torre`, `hunt`).
- Comentários e textos da interface em português do Brasil, com acentos.
- Cada arquivo começa com um comentário em português explicando o que faz e suas regras.
- Lógica testável em fábricas `createX({ ... })` com dependências injetadas (`now`, `later`, `every`, `notify`, `fetch`, `fs`…).
  Só `main.js` (e um pouco de `vote-popups.js` e `rotom-sniper.js`) fala direto com o Electron.
- Funções `page*` e as do `kick-userscript.js` são enviadas com `fn.toString()`: precisam ser autocontidas (sem closure, sem `require`).
- Ações no jogo sempre pelos botões do próprio jogo; nada é enviado direto ao servidor.
- `preferences.json` é gravado com arquivo `.tmp` + rename. Novos links e tokens de aviso exigem `safeStorage` (`enc:`); se a cifra falhar, recuse a gravação. Valores antigos em texto claro continuam legíveis, sem migração automática.

Testes:
- Um arquivo por módulo: `tests/<modulo>.test.js`, com `node:test` e `node:assert/strict`, importando `../src/<modulo>`.
- Nomes dos testes são frases em português descrevendo o comportamento.
- Sem Electron nos testes: relógios, páginas e fetch de mentira, objetos inline (não há pasta de fixtures).
- Funcionalidade nova ou correção vem com teste.

Git e documentação:
- Branches `feat/<nome>` e `fix/<nome>` a partir de `main`; merge na `main`.
- Mensagens de commit em português, terminando com a versão quando ela muda: `... (0.4.7)`.
- Toda funcionalidade nova atualiza o README.md (para quem usa) e move a ideia para "Feito" no IDEIAS.md.
- Documentação sempre em português simples.

## Regras do dono (obrigatórias)

- **Nunca abrir, ler ou listar nada em `%APPDATA%\PokeIdleMulti` (nem `PokeIdleMulti-Dev`).** Lá ficam os logins
  (cookies das partições) e os tokens de aviso (`preferences.json`). São dados pessoais das contas.
- Não fazer commit, push nem merge sem o Yuri pedir. Trabalhar sempre numa branch nova.
- Uma mudança por vez. Antes de dizer que terminou, rodar `npm.cmd test` e mostrar o comando e o resultado.
- Se algo estiver confuso, perguntar antes de fazer.
- Não mexer nos agentes OpenClaw (Alpha e Omega, em `~/openclaw-docker` no WSL).

## Não mexer (quebra logins ou o app)

- Nomes das partições `persist:pokeidle-account-N` (`src/main.js:137`), a pasta `PokeIdleMulti` (`src/main.js:34`)
  e o `appId` `local.pokeidle.multi`: mudar faz perder os logins.
- Chaves do `preferences.json` (padrões em `src/main.js`): renomear apaga a preferência de quem já usa.
- Pastas `extensions/rotom-sniper` e `extensions/hunt-for-pokeidle`: o ID da extensão vem do caminho; mover apaga as regras do Sniper.
- Segurança das views: `nodeIntegration: false`, `contextIsolation: true`, `sandbox: true`, CSP nos HTML, permissões
  negadas nas páginas do jogo. O IPC `command` só pode ser chamado pela interface local, nunca pelas páginas do jogo.
- `kick-bridge.js` só escuta em 127.0.0.1 e confere a chave; não abrir para a rede.
- Seletores e chaves do jogo usados no código injetado (`#cfg-ultra`, `#trr-janela`, `sessao-hunt:<nick>`…):
  só mudar se o jogo mudar, e conferindo no jogo real.
- `KICK_SCRIPT_VERSION` e o protocolo do script estão ligados ao `kick-watch.js`; subir a versão ao mudar o script.
- Nome do instalador `PokeIdle-Multi-Setup-X.Y.Z.exe` e `release-config.json`: o instalador online depende deles.
- `deleteAppDataOnUninstall: false` no package.json: desinstalar não pode apagar as contas.

## Ideias pendentes

Ficam no [IDEIAS.md](IDEIAS.md): "A fazer", "Para decidir depois", ideias do Hubzy (pode se inspirar na organização das telas; nunca copiar código, textos, imagens ou o visual idêntico deles) e "Feito". O estudo do modo leve sem navegador fica em `MODO-LEVE.md` (quando estiver no git).
