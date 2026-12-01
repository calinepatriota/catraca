// Gateway simulado: final do cartão -> { outcome, faixa de atraso em segundos }.
// GATEWAY_DELAY_SCALE (default 1) só é alterado em testes; o modo padrão segue o brief.
const SCALE = Number(process.env.GATEWAY_DELAY_SCALE ?? 1);
const RULES = {
  '0001': ['approved', 2, 5],
  '0002': ['declined', 2, 5],
  '0003': ['approved', 30, 40],
  '0004': ['declined', 30, 40],
};
export function simulateGateway(cardNumber) {
  const [outcome, lo, hi] = RULES[cardNumber.slice(-4)] || ['declined', 2, 5];
  const seconds = (lo + Math.random() * (hi - lo)) * SCALE;
  return { outcome, delayMs: Math.round(seconds * 1000) };
}
