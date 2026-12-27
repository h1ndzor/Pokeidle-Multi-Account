# Checklist no Windows — PokeIdle Multi 1.2.0-beta.1

> **Histórico — não execute.** Esta versão tem funções que agem no jogo sozinhas, proibidas pelos Termos do jogo desde 27/12/2026 e retiradas na 1.5.0-beta.1. Use o [checklist da 1.5](CHECKLIST-WINDOWS-1-5.md).

Use contas de teste. Para repetir os testes de Lives, Auto hunt v2, modo estrito e economia, veja também o [checklist da 1.1](CHECKLIST-WINDOWS-1-1.md).

## 1. Atualizar pelo botão

1. Depois que a 1.2.0-beta.1 for publicada, abra a **1.1.0-beta.1** e vá a **Ajustes → Atualizações**. Selecione o canal **Beta** e clique em **Verificar**. O artefato de CI não aparece no atualizador antes da publicação.
2. Depois do download, clique em **Atualizar** (ou **Reiniciar agora**). Se o app avisar que alguma conta está em atividade que não pode ser interrompida, aguarde antes de confirmar.
3. Ao reabrir, confira em **Ajustes → Sobre** a versão **1.2.0-beta.1**, confira o cartão **Novidades da versão** e veja se as contas continuam logadas.

## 2. Ligar o aviso de live encerrada

1. Em **Ajustes → Avisos**, confirme que **Live oficial terminou** está desligado por padrão. Ligue no Windows e, se quiser testar, também no celular.
2. Com duas contas acompanhando a mesma live oficial, espere o jogo confirmar o fim. Confira em **Atividade** que chegou um único aviso, sem repetição ao reconectar. Se a live apenas sumir da lista sem confirmação do jogo, não deve haver aviso.

## 3. Conferir a prioridade da Kick

1. Em **Ajustes → Kick**, confira se a lista de prioridade salva foi mantida, mas não é usada enquanto o interruptor de prioridade estiver desligado.
2. Ligue o interruptor e, com dois canais oficiais ao vivo, confira se a ordem escolhida é respeitada. Desligue novamente e veja se a lista fica salva sem ser aplicada.

## 4. Enviar só a amostra do formato do estoque

1. Com uma conta de teste no jogo, confira o estoque no **Painel** e em **Ajustes → Por conta**. “Ainda não disponível” é esperado enquanto o formato real do jogo não for confirmado.
2. Abra **Ajustes → Registro de erros → Copiar relatório de problema**. Cole o texto num editor local e localize **Formato do estoque (amostra)**.
3. Confira que a seção não contém valores nem dados pessoais. Envie **só essa seção**, não o relatório inteiro. Se a seção não aparecer, diga apenas que não apareceu.

## 5. Repetir os pontos que mudaram

- Nas Lives, se a live travar ou o botão de recompensa não aparecer, confira se a linha explica o que aconteceu. Navegue com **Tab**: quando a lista atualizar, o foco deve permanecer no botão equivalente ou ficar na lista.
- No **Auto hunt v2**, teste um valor de minutos que o app ajuste (por exemplo, **15,5**). O aviso deve mostrar o valor aplicado só após salvar; não deve aparecer se a operação for cancelada ou falhar.
