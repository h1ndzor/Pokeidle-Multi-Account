# Integração local 1.0.0-beta.7

Base feat/f5-canal ccf2eb8. Merge 72baf42 de F11 982aeee (inclui F6 2b6ee1d e F7 a81eeaa); merge 3f09fff de F8 b09ff53 (inclui F10 eac2927). F10 já era ancestral de F8: git merge --no-ff feat/f10-mini retornou Already up to date. São duas entradas de merge, três pontas presentes; F9 não incluída.

Conflitos de F8: README.md manteve atalhos e histórico; src/styles.css manteve os blocos de atalhos/auto-hunt e histórico; src/main.js reuniu setupOpen, atalhos e miniReport no estado e manteve os comandos de atalhos e report-mini em blocos separados. Demais arquivos integrados pelo Git. Sem alteração deliberada de lógica. Teste isolado de bloqueio recebeu os simuladores de suspensão e configuração de atalhos. Exemplos de atualização e expressão esperada alinhados à nova versão. Mantidas notas históricas.

Provas no checkout Linux: npm test — 864 passaram, zero falhas, pulos ou cancelamentos. node --check src/main.js passou. grep -c innerHTML src/renderer.js = 1. git diff feat/f5-canal -G '[Cc]ontent-[Ss]ecurity-[Pp]olicy' -- 'src/*.html' vazio. git diff --check feat/f5-canal vazio.

ZIP de fontes rastreadas sem CLAUDE.md e com identificador original substituído por marcador apenas nas cópias de package.json e src/main.js. Restaurar antes do build conforme docs/BETA7-WINDOWS.md. Hash do pacote no registro externo. Sem instalação, Electron nativo, Windows, Excel, jogo, rede, notificações reais ou atualização de release testados. Sem push.
