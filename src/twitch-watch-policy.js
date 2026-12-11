'use strict';
const { validChannel } = require('./twitch-farm');

const MAX_CHANNELS = 2;

// Retorna só destinos da sessão Twitch compartilhada, nunca atribui o bônus a um treinador.
// O primeiro canal elegível tem prioridade; não abre janelas, não agenda resgates.
function planWatch({ acceptedRisk, enabled, choices } = {}) {
  if (acceptedRisk !== true || enabled !== true || !Array.isArray(choices)) return [];
  const channels = new Set();
  for (const choice of choices) {
    if (choice?.enabled !== true || !Number.isInteger(choice.account) || choice.account < 0 || choice.account > 3) continue;
    const channel = validChannel(choice.channel);
    if (channel) channels.add(channel);
    if (channels.size === MAX_CHANNELS) break;
  }
  return [...channels];
}

module.exports = { MAX_CHANNELS, planWatch };
