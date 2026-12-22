# Autenticação móvel v1 · leitura

Contrato para o cliente e para o futuro servidor; este módulo não abre rotas.
Somente POST JSON (objetos exatos, sem extensões ou campos duplicados), sem
query, cookies, CORS ou cache. Usar a mesma origem HTTPS dedicada. O servidor
deve validar Host e Origin únicos contra a configuração, nunca inferir a origem
do pedido. Todas as strings binárias são base64url canônica, sem padding,
espaços, quebras ou bits residuais não nulos.

1. No celular gerar com WebCrypto
   `subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify'])`.
   Exportar **só** `subtle.exportKey('spki', keys.publicKey)` (DER de 91 bytes,
   id-ecPublicKey, curva nomeada prime256v1, ponto não comprimido). Comparar no
   PC e celular os 8 primeiros bytes de SHA-256 do DER em hexadecimal maiúsculo
   em quatro grupos de quatro caracteres, separados por hífen.
2. POST **/api/v1/pair** `{code,publicKey}` (code string de oito dígitos ASCII,
   inclusive zeros iniciais, publicKey SPKI acima, 122 caracteres). Código
   gerado localmente, vale 90 s. Novo código cancela código ou aprovação
   anterior. Cinco erros invalidam e impõem espera global de 30, 60, 120, 240,
   depois 300 s (aprovação bem-sucedida reinicia a progressão).
   **202** `{deviceId}` (16 bytes aleatórios, 22 caracteres) NÃO significa
   aprovação. Aguardar comparação e aprovação no PC (janela de 60 s). Não há
   consulta de status: tentar leitura após confirmação do usuário, sempre com
   novo desafio. Negado ou expirado requer novo par. Guardar só id público e
   CryptoKey privada não exportável em IndexedDB da origem ou RAM. Nunca
   colocar código, id, nonce ou assinatura em URL, logs ou localStorage.
3. POST **/api/v1/challenge** `{deviceId,op:"snapshot"}` →
   **200** `{nonce,expiresIn:30}` (32 bytes, 43 caracteres, prazo em segundos).
   Igual para id desconhecido, pendente, expirado ou revogado: nesse caso o
   nonce é descartado. Até dois desafios pendentes; máximo 24 pedidos por
   minuto móvel por aparelho, contando desafio e leitura, inclusive provas
   recusadas. Para não confirmar um id ativo, exceder a cota individual dá
   desafio descartável ou 401 na leitura; 429 fica para a cota global.
4. POST **/api/v1/snapshot** `{deviceId,nonce,signature}` (assinatura de 64
   bytes, 86 caracteres) → **200** conforme [MOBILE-API-V1](MOBILE-API-V1.md).
   Assinar exatamente estes bytes UTF-8 (quatro LF, sem LF final, sem BOM;
   origem serializada do navegador, sem barra final, porta não padrão incluída;
   id e nonce como strings canônicas, não decodificados):

```js
const bytes = new TextEncoder().encode(
  ['pokeidle-mobile-v1', location.origin, deviceId, 'snapshot', nonce].join('\n')
);
const raw = await crypto.subtle.sign(
  {name: 'ECDSA', hash: 'SHA-256'}, keys.privateKey, bytes
);
// signature = base64url(raw); IEEE P1363: r || s, dois inteiros de 32 bytes
// big-endian, não DER. Não calcular hash antes de chamar sign.
```

O nonce é de uso único, mesmo em erro de assinatura; geração é vínculo
interno no servidor. Só existe a operação literal snapshot e o escopo read.
Até quatro aparelhos em RAM por instância, 24 h absolutas ou 30 min sem
leitura autenticada. Lock e unlock descartam desafios e pareamentos em curso;
durante lock só um novo desafio válido permite receber {"locked":true}.
Revogação, troca de senha, desligamento e reinício exigem novo pareamento.

Falhas: somente `{"error":"denied"}`. 400 formato, 401 código ou prova
recusada (inclui aparelho pendente/negado/inexistente/revogado), 403 origem,
429 limite (não insistir). No transporte também 413 tamanho, 415 tipo, 421
Host. Limpar dados em qualquer erro ou lock. Servidor deve impor limites
globais antes do módulo, inclusive para ids descartáveis e entradas inválidas.
