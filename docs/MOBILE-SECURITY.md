# Acesso pelo celular — limites de segurança da beta 1.3

Revisão sobre 53cb38e, apenas leitura. As únicas escritas previstas são as ações nomeadas de [MOBILE-ACTIONS-V1](MOBILE-ACTIONS-V1.md), com opt-in próprio desligado, confirmação no PC e lista fechada; o restante continua somente leitura.
Ver também [instalação](MOBILE-SETUP.md), [autenticação](MOBILE-AUTH-V1.md)
e [campos do detalhe](MOBILE-API-V1-1.md).

## Modelo de ameaças (STRIDE)

O processo principal do PC, o pacote local, a conta do SO e a administração
da tailnet precisam ser confiáveis. Dados do jogo, páginas remotas, rede e
requisições ao loopback não são autoridade. O app escuta em 127.0.0.1, porta
efêmera. HTTPS termina no Tailscale Serve do próprio PC. A ACL deve permitir
somente o celular necessário. Nunca Funnel, porta do roteador ou origem
compartilhada. O app não instala nem inicia o proxy.

- **Falsificação/adulteração:** Wi-Fi hostil, outro nó e DNS rebinding.
  Host literal, Origin HTTPS obrigatório no POST, sem inferência por proxy;
  validação estrita dos campos, ativos enumerados e sem CORS ou cookies.
  Esses cabeçalhos não autenticam clientes não navegador. Código de oito
  dígitos (90 s), uma pendência (60 s), conferência da impressão no PC e
  prova por instalação (WebCrypto P-256, nonce de 30 s). Operação, aparelho e
  origem entram na mensagem; a geração invalida o estado do servidor.
- **Repetição e corrida:** consumo único, até dois desafios por aparelho,
  expiração pelo primeiro dos relógios civil e monotônico, recuo observado
  desabilita o autorizador. Revalidação antes do envio. Bloqueio efetivo do
  app fecha o serviço; desbloquear não o reabre. Sem pares persistidos no PC.
  Não é possível retirar bytes já entregues, capturas ou cópias do telefone.
- **Elevação de privilégio:** nenhum comando administrativo pela API.
  IPC reservado à UI local desbloqueada, WebContents, frame principal e
  URL exata; confirmação nativa para ligar, abrir código e aprovar. Conta e
  live sem preload. Um PC com malware ou renderer local comprometido está
  fora da garantia: isolar, encerrar a publicação e revogar os aparelhos.
- **Divulgação:** somente projeções fechadas, sem chats, URLs, nick ou texto
  do aviso. Eventos limitados aos 20 mais recentes autorizados, com redação
  adicional no modo privado. Isso não oculta as estatísticas das contas
  habilitadas. Alertas externos independentes e o histórico local do monitor
  têm outras regras. A origem fica nas preferências locais, não no backup
  exportado. Nomes dos certificados HTTPS podem aparecer em registros públicos.
- **XSS, CSRF e enquadramento:** recursos locais, CSP com default-src 'none',
  frame-ancestors 'none', base-uri e form-action 'none', nosniff, no-store,
  no-referrer. DOM por nós de texto e listas fechadas, sem service worker.
  IndexedDB guarda apenas identidade (ID, chave pública e chave privada não
  exportável). Código na própria origem ainda poderia solicitar assinaturas.
  Um telefone desbloqueado pode ler até revogação ou expiração (30 min de
  inatividade, 24 h absolutas). Bloquear o telefone e remover nó perdido.
- **Negação de serviço:** 16 conexões, 8 KiB de cabeçalhos, 4 KiB por corpo,
  prazos absolutos de 5/10 s, 120 POST/min globais, 24 pedidos/min por par,
  quatro pares. Cinco erros de código encerram a janela; espera crescente
  até cinco minutos por instância. Não há garantia de disponibilidade
  contra saturação da rede, do proxy ou do processo principal.
- **Repúdio:** auditoria local por ordinal, eventos fixos e contadores,
  não prova inviolável. Não registrar ID, endereço, credencial ou corpo.

## Evidência reproduzível

Executar `npm test` com Node 24. Não precisa de Tailscale.

- `mobile-server`: loopback HTTP, TCP e verificador real. Host/Origin
  (caixa, porta, ponto, IDN, userinfo), proxy ignorado, alvo literal,
  métodos, barras, escapes simples/duplos, NUL codificado, tipos de conteúdo,
  duplicatas de campos relevantes, conflito de enquadramento, chunks inválidos,
  tamanho em fluxo, lentidão, JSON profundo, chaves especiais e duplicadas,
  políticas em sucesso, recusas e 400 do parser. Uma conexão inválida ou
  vencida pode ser encerrada sem resposta; isso não é resposta HTTP.
- `mobile-auth` e `mobile-server`: interoperabilidade WebCrypto/Node, SPKI,
  curva, ponto e parâmetros, DER versus P1363, tamanhos e limites inválidos,
  vínculos e consumo, troca de geração, aprovação no prazo limite, relógios,
  respostas uniformes para IDs válidos sem autorização, cotas e cardinalidade.
  Verifica contrato, não equivalência de tempo nem consumo exato de heap.
- `mobile-controller`, `command-guard`, `backup-session`: fluxo assinado,
  lock durante leitura, reinício, troca/remoção de senha, restauração, saída,
  suspensão, comandos inválidos, conta/live, iframe e URL incorreta.
  Blocos do main executados em VM com dependências simuladas, não Electron.
- `mobile-detail`, `mobile-snapshot` e `mobile-controller`: frames sintéticos
  welcome/chat/batalha e aviso com canários passam por game-watch e monitor.
  Conferem projeção assinada, eventos, app-log em memória e escrita simulada,
  relatório e exportação. Não certificam todos os logs de terceiros ou
  preferências voluntárias como nomes definidos pelo usuário.
- `mobile-client` e `mobile-web`: DOM e IndexedDB simulados, chave WebCrypto,
  armazenamento, rejeição de campos com markup, aspas, bidi e texto longo,
  bloqueio, expiração da tela, pagehide e resposta atrasada durante leitura.
  **Pendente na PWA2:** antes de iniciar a leitura, o formulário da base
  53cb38e mantém o código digitado no DOM simulado após pagehide. Limpar
  campo, impressão e anúncio, cancelar espera e descartar retornos tardios
  inclusive durante o pareamento. Repetir também em abas e detalhe.
- `mobile-serve`: execFile substituído por simulador, caminho absoluto,
  shell desativado, duas listas de argumentos fixas, tempo e tamanho
  limitados. Tipos inesperados, Funnel ou conflito não devem produzir
  instrução de publicação. O texto PowerShell manual inclui apenas a porta
  local inteira validada; origem e porta não são argumentos das consultas.
  Não valida toda a semântica de versões futuras do CLI.

## Antes de liberar — Yuri, Windows + telefone reais

1. Na beta instalada, configurar senha, confirmar que começa desligado.
   Conferir MagicDNS, HTTPS, nome neutro, ACL restrita e ausência de Funnel
   e conflito na 443. Sem confirmação, não prosseguir.
2. Conferir origem e porta da sessão e seguir MOBILE-SETUP em primeiro
   plano. Validar certificado, Host/Origin preservados e acesso apenas
   pelo telefone permitido. Não relaxar validação se o proxy os alterar.
3. Comparar impressões, negar um pedido, aprovar outro. Verificar leitura,
   privacidade, expiração, revogação e novo pareamento. Testar troca de
   aba, ocultar, voltar e tela de aplicativos recentes inclusive no formulário.
4. Encerrar Serve com Ctrl+C antes de parar. Testar bloqueio, suspensão,
   restauração e saída; exigir serviço desligado e nova aprovação ao voltar.
   Conferir `tailscale serve status` inclusive após interrupção inesperada:
   o app não remove rotas e a porta pode ser reutilizada por outro processo.
5. Revisar Registro de erros, relatório e backup com dados fictícios.
   Verificar também a saída do proxy e carga no Windows. Não compartilhar
   códigos, identidade, nomes privados ou capturas com dados reais.
