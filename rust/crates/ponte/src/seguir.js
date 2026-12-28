// Leitura automática do botão Seguir e da lista lateral REMOVIDA. Os seletores antigos eram
// genéricos (botão de cabeçalho e barra lateral inteira) e podiam marcar outro canal, ou um
// botão que não era o do canal, como seguido ou "não segue". Sem o HTML real de cada site não há
// sinal seguro; então a função não consulta nada e devolve "desconhecido" com lista vazia.
// Nada aqui clica, usa credencial, armazenamento do navegador ou pedido de rede.
function followState() {
  return { button: 'desconhecido', lista: [] };
}
