# suporte: diagnóstico, extensões e acesso pelo celular

| JS (`src/`) | Rust | O que ficou de fora |
|---|---|---|
| `diagnostics.js` | `diagnostics.rs` | nada |
| `problem-report.js` | `problem_report.rs` (+ `letras.rs`) | nada |
| `google-login-log.js` | `google_login_log.rs` | escutar os eventos da página |
| `session-flush.js` | `session_flush.rs` | disparar as gravações e medir o tempo (a decisão vem em `Passo`) |
| `process-usage.js` | `process_usage.rs` | nada |
| `windows-memory.js` | `windows_memory.rs` | rodar o PowerShell |
| `browser-links.js` | `browser_links.rs` | abrir o programa (trait `Sistema`) |
| `extension-check.js` | `extension_check.rs` (+ `caminho.rs`) | nada |
| `rotom-sniper.js` | `rotom_sniper.rs` | sessões, janelas, cockpit aberto e armazenamento da extensão (Electron) |
| `mobile-audit.js` | `mobile_audit.rs` | nada |
| `mobile-policy.js` | `mobile_policy.rs` | nada; as regras são as de `regras::mobile_rules` |
| `mobile-action-host.js` | `mobile_action_host.rs` | nada |
| `mobile-serve.js` | `mobile_serve.rs` | rodar o Tailscale (trait `Consulta`) |
| `mobile-controller.js` | `mobile_controller.rs` | servidor HTTP (`mobile-server.js`) e fila de ações (`mobile-actions.js`): traits `Servidor` e `Acoes` |

Disco, processos, relógio, diálogos e rede entram por trait ou parâmetro. Não há aqui implementação de produção
dessas interfaces: quem integrar ao Tauri escreve cada uma, seguindo o que o comentário do trait exige.
Dependências: só `registro`, `regras`, `remoto`, `util` e `serde_json`; nenhuma externa nova.

Fixtures: `node tests/gerar-<modulo>.cjs` roda o JS original com dados inventados. Rodar de novo não muda nenhum byte.

## O que NÃO é igual (consciente)

- **Extensões, a cópia guardada.** A troca de versão passa por `<destino>.novo` e `<destino>.antigo`. Se uma troca foi
  interrompida e só `.antigo` está boa, o original a apaga na importação seguinte, antes de a nova entrar no lugar. Em geral a
  nova existe em `.novo` nessa hora; para não sobrar nenhuma são precisas três falhas seguidas. Aqui a operação para com
  `Erro::CopiaGuardada`, nada é apagado e nada é recuperado sozinho (decisão do Yuri). Quem integrar deve chamar
  `copia_guardada` ao abrir o app e mostrar `AVISO_COPIA_GUARDADA`. Na dúvida (o disco não deixou conferir), conta como boa.
  **Custo:** até a pessoa mexer à mão nessa pasta, toda importação é recusada e a extensão fica fora do app. No original, com a
  atualização automática ligada e a extensão no navegador, ela volta sozinha ao abrir. Em aberto, para o Yuri decidir.
- **Extensões, a cópia nova.** É conferida de novo logo antes da troca (inteira, sem links, com o mesmo manifesto que foi
  preparado) e depois dela; o original confere só ao copiar. Troca de outro arquivo que não o manifesto não é percebida.
- **Extensões, chave pública.** O Node aceita qualquer chave que o OpenSSL leia. Aqui só RSA na forma que o Chromium gera, ou
  P-256. Ed25519, P-384, RSA-PSS e DER fora do padrão são recusados. Nunca o contrário.
- **Extensões, manifesto.** O texto inteiro é conferido com `serde_json` antes de virar árvore: número que estoura (`1e400`),
  metade de par substituto e aninhamento acima de 128 são recusados, inclusive valor inválido escondido por chave repetida.
- **Erros sem caminho.** O JS repassa o texto do sistema (`ENOENT ... C:\Users\...`). Aqui a mensagem é fixa.
- **Relatório de problema.** O original deixa passar o nome da pasta do usuário, **inclusive em `C:\Users`**, quando a linha tem duas
  pastas (`C:\Users\Public e C:\Users\Ana\x`: a primeira leva junto o começo da segunda) ou barras dobradas (texto em JSON). Fora de
  `C:\Users`, também quando a pasta vem seguida de espaço ou pontuação, tem espaço duplo ou caractere invisível, está em endereço
  (`file:///D:/Perfis/Ana%20Maria`) ou foi cortada pelo limite do registro (`Zac…`). E deixa passar nick com espaço duplo, tabulação,
  caractere invisível ou cortado. Aqui tudo isso é apagado, também nas linhas de diagnóstico.
  - São duas defesas: a pasta reconhecida pelo caminho e, depois do filtro, `Users\<nome>` e o último nome da pasta do perfil depois
    de qualquer barra. A segunda não depende do começo do caminho, que o registro pode já ter tirado.
  - Na dúvida apaga a mais: `D:\Perfis\Ana Junior` vira `%USERPROFILE% Junior`, `E:\x\Ana` vira `E:\x\<usuario>`, e I, i e ı são a mesma letra.
  - **Continua passando:** o nome da pasta fora de um caminho (`usuário Ana entrou`), porque a pasta pode se chamar `app` ou `erro`;
    acento em caractere separado (`a` + U+0301) quando a pasta ou o nick o traz junto, ou o contrário; nome curto do Windows
    (`ZACARI~1`) fora de `C:\Users`; e outra pasta que começa com o nome colado em letra ou número (`Zacarias2`). Sem a pasta do
    perfil informada, só `Users\<nome>` é reconhecido; o app sempre a informa.
- **O filtro do registro é outro crate.** `registro::app_log`, igual ao original, não reconhece `C:\\Users\\nome` com barras dobradas e
  também engole o começo da segunda pasta: o nome fica no arquivo de registro do PC. O relatório o limpa ao copiar.
- **Links.** Endereço com host internacionalizado é recusado, como já faz `regras`, nas duas escritas (`bücher.example` e
  `xn--bcher-kva.example`).
- **Controlador do celular em passos.** Cada `await` virou um `Passo` que o app devolve depois (`responder`, `ligado`, `conferido`).
  Devolver sempre a `Conferencia`, mesmo na falha: até lá não há outra consulta (no JS, uma promessa presa faz o mesmo).
- **`mobileActionsEnabled` quando o disco falha.** O JS deixa a chave com valor `undefined`; aqui ela é removida. O arquivo
  gravado é o mesmo.
- **Tipos.** Conta fora de 0 a 3, porta negativa ou fracionada e origem que não é texto não existem nas assinaturas.

## Para quem integrar

- `Disco::estado` é `lstat`: nunca segue link, e junção do Windows conta como `Link`. Se não souber contar os nomes do arquivo
  (`nlink`), devolver erro, nunca 1.
- `MobileController::auth` é o `sync()` do servidor: chamar no começo de cada pedido **e** antes de cada resposta.
- Chamar `stop` em bloqueio, troca de senha, restauração de backup, suspensão e saída, e `minuto` a cada minuto ligado.
- `Silencio` já tem as regras prontas em `util::quiet_hours`; falta só o fuso do PC.
