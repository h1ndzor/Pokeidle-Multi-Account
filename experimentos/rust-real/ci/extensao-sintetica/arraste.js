'use strict';
// Metade de cima: item da própria página. Metade de baixo: aceita qualquer coisa que o navegador deixe chegar.
let lido;
globalThis.zerarArraste = () => { lido = { soltou: 0, arquivos: 0, texto: '' }; return true; };
globalThis.lerArraste = () => lido;
zerarArraste();
document.getElementById('item').addEventListener('dragstart', e => { e.dataTransfer.effectAllowed = 'copy'; e.dataTransfer.setData('text/plain', 'interno'); });
document.addEventListener('dragover', e => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
document.addEventListener('drop', e => {
  e.preventDefault();
  lido.soltou++;
  lido.arquivos += e.dataTransfer.files.length;
  lido.texto = e.dataTransfer.getData('text/plain');
});
