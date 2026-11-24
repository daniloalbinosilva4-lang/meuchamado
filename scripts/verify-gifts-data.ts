import { QUESTIONS, GIFTS } from "../src/data/giftsData";

console.log("=== AUDITORIA DE INTEGRIDADE DOS DONS ESPIRITUAIS E PERGUNTAS ===");
console.log("Total de perguntas:", QUESTIONS.length);
console.log("Total de dons:", GIFTS.length);

const giftIds = new Set(GIFTS.map((g) => g.id));
console.log("Dons únicos:", giftIds.size);

const questionsPerGift: Record<string, number> = {};
for (const q of QUESTIONS) {
  questionsPerGift[q.giftId] = (questionsPerGift[q.giftId] || 0) + 1;
}

console.log("\nDistribuição de perguntas por dom (deve ser 5 por dom = 18 * 5 = 90):");
let allBalanced = true;
for (const gift of GIFTS) {
  const count = questionsPerGift[gift.id] || 0;
  console.log(` - ${gift.id.padEnd(20)} (${gift.name}): ${count} perguntas`);
  if (count !== 5) allBalanced = false;
}

console.log("\nPerguntas com IDs sequenciais de 1 a 90:");
const ids = QUESTIONS.map((q) => q.id);
const uniqueIds = new Set(ids);
const sequential = ids.every((id, idx) => id === idx + 1);

console.log("IDs únicos:", uniqueIds.size);
console.log("Sequencial 1 a 90:", sequential);
console.log("Balanceamento perfeito (5 por dom):", allBalanced);

if (QUESTIONS.length === 90 && GIFTS.length === 18 && allBalanced && sequential) {
  console.log("\n✓ QUESTIONÁRIO DE 90 PERGUNTAS E 18 DONS 100% ÍNTEGROS!");
} else {
  console.error("\n✗ FALHA NA INTEGRIDADE DOS DONS!");
  process.exit(1);
}
