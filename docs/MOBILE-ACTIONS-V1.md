# Celular · ações nomeadas v1 (beta, opt-in)

Extensão de [MOBILE-AUTH-V1](MOBILE-AUTH-V1.md) e [MOBILE-API-V1](MOBILE-API-V1.md):
o celular pode pedir **uma ação de lista fechada**, sempre com confirmação
nativa no PC. Complementa os limites de [MOBILE-SECURITY](MOBILE-SECURITY.md).
Nada é ligado por padrão: o opt-in é próprio, local e desligado.

Esta rodada entrega o contrato, o servidor, a autenticação, a auditoria, os
efeitos locais e a opção em Ajustes → Celular. **A PWA ainda não tem botões de
ação** e não há imagem de tela nem toque → clique. O que não foi testado em
Windows, telefone e Tailscale reais está marcado como **não confirmado**.

## Lista fechada

Só existem quatro nomes. Qualquer outro valor é recusado sem efeito.

| Ação | Conta | Efeito enquanto o app estiver aberto |
| --- | --- | --- |
| `hunt.pause` | 0–3 | Trava temporária do Auto-hunt (retorno e troca) daquela conta. |
| `hunt.resume` | 0–3 | Retira a trava; o Auto-hunt volta ao que já estava configurado. |
| `alerts.mute` | 0–3 | Silencia os avisos daquela conta, exceto `shiny`. |
| `alerts.unmute` | 0–3 | Retira o silêncio temporário daquela conta. |

`account` é a posição 0–3 (a tela mostra “conta 1” a “conta 4”). No corpo do
pedido (`/api/v1/action`) e no `op` assinado vai como string `"0"`–`"3"`; nas
respostas (202 e 200) `account` volta como número `0`–`3`. A conta precisa
estar habilitada no app, não estar em transição e ter view viva (webContents
presente e não destruída); isso é conferido tanto no pedido quanto na
aplicação, e a conta que quebra entre a aprovação e a confirmação é recusada
sem efeito.

- **Hunt:** pausar só é aceito com o Auto-hunt ligado na conta (`autoHunt`) e
  sem execução reservada em andamento. A trava age sobre o que o app faria
  (retorno/troca); ela **não para o jogo**, não desliga a extensão `/hunt`, não
  muda o modo V2, não troca destino, não limpa falhas, não fura Torre, agenda
  ou cotas. Retomar só é aceito se a conta estiver pausada por esta ação.
- **Avisos:** o silêncio temporário vale para os avisos da conta no Windows,
  no celular e nos canais remotos, e para o alerta de saúde da página (que
  fica só na Atividade, marcado). **Shiny continua saindo.** Não altera
  `alerts`, `notify`, `accountAlerts` nem o “Não incomodar”; não é um “Não
  incomodar” global e não silencia avisos sem conta (objetivos, atualização).
- As duas travas são só memória do processo principal, independentes entre si
  e por conta. Valem até retomar/reativar ou fechar o app. **Não se desfazem
  sozinhas** ao desligar o acesso do celular, revogar aparelhos, bloquear,
  trocar a origem, desligar o opt-in ou **parar/reiniciar o servidor do
  celular** (elas pertencem ao processo principal; parar o servidor descarta
  só o pedido pendente). Para voltar antes de fechar o app é preciso uma ação
  de retomar/reativar (pelo celular ou fechando o app).

## Opt-in próprio (PC)

- Preferência local `mobileActionsEnabled`, **desligada por padrão** e fora do
  backup exportado. Sem `true`, nenhum pedido cria diálogo, intenção ou efeito.
- Em Ajustes → Celular, a chave **Permitir ações pelo celular** envia o comando
  local `mobile-actions-opt-in` com `true` ou `false` (só interface principal,
  desbloqueada). Ligar pede confirmação nativa no PC; cancelar mantém
  desligado; falha ao salvar desfaz a escolha. Desligar não pede diálogo.
- Desligar o opt-in apaga o pedido pendente e recusa pedidos novos; as travas
  já aplicadas continuam até retomar/reativar ou fechar o app. O pedido
  pendente apagado ao desligar é registrado uma vez como “Ação recusada: opção
  desligada”.
- O status local ganha `actions` (booleano). Ele não autoriza nada sozinho.

## Rotas (somente POST em `/api/v1/*`)

Mesmas regras de Host/Origin, tamanho (4 KiB), tipos, cotas (120 POST/min
globais, 24 pedidos/min por aparelho, contando desafios e provas), prazos e
respostas de erro da API v1. `GET` nessas rotas responde 405. Não há rota de
consulta de ações nem de estado das travas.

O desafio (`/api/v1/challenge`) aceita, além de `snapshot`, exatamente:

- `acao-intencao/<ação>/<conta>` — ex.: `acao-intencao/hunt.pause/0`;
- `acao-confirmar/<id>` — id do pedido (22 caracteres base64url).

A assinatura é a mesma mensagem de quatro LF da autenticação, trocando
`snapshot` pelo `op` exato:

```text
pokeidle-mobile-v1
<origem>
<deviceId>
<op>
<nonce>
```

O `op` carrega a ação e a conta, ou o id do pedido. Trocar a ação, a conta, o
id ou usar uma prova de `snapshot` não passa. Na outra direção, a leitura
(`/api/v1/snapshot`) exige `op=snapshot`: prova de ação ou de confirmação não
abre o snapshot, e a recusa acontece antes de gerar o quadro. O nonce continua
de uso único.

### 1. Pedir — `POST /api/v1/action`

Corpo exato: `{deviceId, nonce, signature, action, account}` (todos strings).

**202** `{id, action, account, summary, expiresIn}` — `id` aleatório (16 bytes
base64url), `account` número 0–3, `summary` texto fixo (ex.: “Pausar hunt
automática da conta 2”), `expiresIn` 30 (segundos). Ao criar, o PC abre o
diálogo nativo **em paralelo**:
“Permitir ação pelo celular?” com o resumo fixo e o aviso de que cancelar ou
negar não executa nada. A resposta do celular não espera o diálogo.

Só existe **um pedido pendente por vez**. Outro pedido enquanto um está
pendente responde 409. Vencido o prazo, o pedido some e pode ser feito outro.
Só existe também **um diálogo nativo de ação em voo**: enquanto o diálogo
aberto não é respondido (mesmo que o pedido já tenha vencido ou sido
cancelado), um novo pedido responde 409 e não abre outro diálogo. Resposta
tardia do diálogo antigo é ignorada e não aplica nada; um pedido invalidado
antes de o diálogo abrir não abre diálogo. A pendência é conferida no mesmo
passo em que o diálogo é invocado: cancelar entre a reserva do slot e a
abertura não chama o diálogo e libera o slot; erro no diálogo também libera o
slot (o pedido fica negado).

### 2. Confirmar — `POST /api/v1/action/confirm`

Corpo exato: `{deviceId, nonce, signature, id}`.

- **202** `{state:"pending", expiresIn}` — o PC ainda não respondeu; o celular
  pode consultar de novo com novo desafio e nova assinatura. Consultar não
  aplica nem consome o pedido.
- **200** `{state:"done", action, account}` — o PC aprovou, a condição foi
  revalidada e o efeito foi aplicado **uma única vez**. Esse 200 só é
  entregue se a autorização do aparelho ainda valer no envio. Se ela vencer
  durante a aplicação síncrona, a ação continua aplicada uma única vez (e
  auditada como “Ação aplicada”), mas o servidor não manda 200 nem 401 com
  recusa: encerra a conexão sem resposta, deixando o desfecho indeterminado
  para o celular, sem reenviar dados ao aparelho vencido. Repetir não reaplica:
  o pedido já foi consumido.
- **403/409** `{"error":"denied"}` — negado, vencido, de outro aparelho,
  desconhecido, opt-in desligado, estado mudou ou o efeito falhou. O pedido é
  consumido e não se repete.

O pedido só é aplicado quando todas as condições valem no momento da
confirmação: opt-in ligado, sessão viva e desbloqueada, aparelho ainda
autorizado (a mesma prova por aparelho), prazo de 30 s, PC aprovou, conta
habilitada e condição da ação ainda verdadeira. A aprovação do PC depois de
o pedido vencer, ser negado ou a sessão cair é ignorada. Não há repetição
automática, fila nem nova tentativa depois de erro.

O prazo de 30 s conta pelo relógio civil **e** pelo monotônico: vence o que
chegar primeiro aos 30 s, e leitura inválida ou regressiva de qualquer um
invalida o pedido (a prova de confirmação, mesmo nova, não reabre o prazo).

O **ponto de efetivação** é a trava em memória (pausa ou silêncio) mudar.
Falha antes dele (condição falsa, trava que lança) não deixa efeito e responde
recusa. Falha de atualização visual depois dele (interromper o motor, observar
o Auto-hunt, publicar a tela) é registrada e **não** transforma a ação aplicada
em recusa: a resposta continua 200 `done`, com uso único e auditoria de
aplicada, desde que a autorização do aparelho ainda valha na entrega (ver
acima).

## Recusa por padrão

Não age, entre outros casos: `actions` ausente no servidor; opt-in desligado;
ação fora da lista; conta inválida; aparelho não autorizado, revogado ou
expirado; assinatura inválida ou `op` diferente; app bloqueado, fechado ou
servidor desligado; pedido vencido; PC cancelou, negou ou o diálogo falhou;
diálogo respondido depois de invalidado; condição da ação falsa ou que lança;
efeito retornou falso ou lançou; relógio inválido. **Erro ou dado inválido
nunca vira ação.**

**Recusa com corpo só quando nada foi criado nem aplicado:** `401`, `403` ou
`409` com `{"error":"denied"}` significa que este pedido não deixou efeito.
Se a autorização do aparelho vencer (ou a conexão cair) depois de o pedido
ter sido criado ou a ação aplicada, a conexão é encerrada sem resposta HTTP
(desfecho indeterminado), sem novo `refused` na auditoria; o “Ação pedida” ou
“Ação aplicada” já registrado é a prova local. O celular não deve supor que
uma queda de conexão equivale a recusa nem repetir às cegas: o pedido é de
uso único e some ao vencer.

## Auditoria (Registro de erros)

Eventos fixos no mesmo registro do acesso pelo celular, com o número do
aparelho e o resumo fixo da ação (sem id do pedido, chave, assinatura, corpo
ou endereço):

- “Ação pedida · aparelho N: Pausar hunt automática da conta 2”
- “Ação negada · aparelho N: …”, “Ação expirada · aparelho N: …”, “Ação
  cancelada · aparelho N: …” ou “Ação recusada: opção desligada · aparelho N: …”
- “Ação aplicada · aparelho N: …” (só depois de o efeito confirmar)

Cada pedido tem um único desfecho terminal na auditoria: aplicada, negada,
expirada, cancelada ou recusada pela opção desligada. Parar o servidor cancela
o pendente e registra “Ação cancelada”; desligar o opt-in registra “Ação
recusada: opção desligada”; vencido o prazo, “Ação expirada”. Se o PC já havia
negado o pedido, a negação não é repetida no cancelamento, na expiração nem na
confirmação seguinte. O texto é sempre o resumo fixo, sem id do pedido, chave,
assinatura, corpo ou endereço; o aparelho entra só pelo número.

Revogar o aparelho dono (individualmente ou em conjunto) ou expirar a
autorização encerra o pedido pendente dele uma única vez como “Ação cancelada”,
antes de “Autorização revogada” ou “Autorização expirada”; revogar outro
aparelho não cancela a intenção de um aparelho diferente. A autorização vence a
partir de 24 h da emissão ou 30 min sem uso; o vencimento é detectado na
próxima chamada ao autorizador (pedido do celular, comando local ou a ronda de
1 min do servidor, que chama `auth.list()`). O prazo de 30 s do pedido de ação
é verificado ao pedir uma ação, ao confirmar o pedido correspondente ou quando
o diálogo do PC retorna normalmente. Se o pedido ainda não teve desfecho, a
parada ou perda da autorização o cancela sem verificar o prazo. A ronda do
servidor não verifica os 30 s.

Tentativas de aparelho desconhecido entram só na contagem de recusas, como
hoje. A auditoria não decide a ação: falha ao registrar não autoriza nem
desfaz um efeito.

## Testes e limites

`tests/mobile-actions.test.js`, `tests/mobile-actions-server.test.js`,
`tests/mobile-controller.test.js` e `tests/mobile-access-ui.test.js` cobrem:
lista fechada, opt-in desligado, aparelho não autenticado, ação fora da lista,
prova de snapshot em rota de ação, PC negando, diálogo com erro, pedido
vencido, estado mudado, efeito que falha ou lança, uso único, outro aparelho,
auditoria sem segredo e a chave local. Também cobrem a fronteira HTTP na
expiração da autorização durante a aplicação (conexão encerrada sem recusa
depois do efeito único), o limite de um diálogo de ação em voo (expiração,
parada do servidor e resposta tardia) e o registro único da invalidação
auditada com motivo fixo. Cobrem também a revogação individual, a revogação
geral, a expiração do aparelho e a revogação de outro aparelho sem cancelar a
intenção alheia (com “Ação cancelada” uma única vez antes de “Autorização
revogada”/“Autorização expirada”), e o cancelamento entre a reserva do slot e a
abertura do diálogo (zero chamadas de `confirm`; erro do diálogo libera o slot).

Fora desta rodada: botões na PWA; “Não incomodar” global; trocar a conta em
foco; imagem ou toque; ações com o app bloqueado; aumento de cota ou escopo.
O comportamento real em Windows, telefone e Tailscale é **não confirmado**.
