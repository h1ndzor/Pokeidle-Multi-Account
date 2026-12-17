'use strict';

// Preferência local da máquina. Não habilitar por coerção de dados antigos.
function normalize(value) {
  return value === true;
}

// O foco não importa: uma janela visível em segundo plano mantém o layout.
function shouldHide(enabled, win) {
  return normalize(enabled) && (!win.isVisible() || win.isMinimized());
}

// Só a camada visual. O throttling de timers pertence ao modo econômico antigo.
// Recalcular pelo plano atual, não por uma cópia anterior à minimização.
function apply(view, plannedVisible, hide) {
  view.setVisible(plannedVisible && !hide);
}

module.exports = { normalize, shouldHide, apply };
