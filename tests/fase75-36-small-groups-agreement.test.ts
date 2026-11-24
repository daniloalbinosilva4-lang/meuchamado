import test from "node:test";
import assert from "node:assert/strict";
import {
  getSmallGroupTerms,
  isFeminineSmallGroupTerm,
  getEmptyStateSmallGroupGender,
} from "../src/lib/small-group-term";

test("Pacote 75.36 — 1. Igreja Esperança Viva utiliza 'Célula' e plural 'Células'", () => {
  const terms = getSmallGroupTerms("Célula");
  assert.equal(terms.singular, "Célula");
  assert.equal(terms.plural, "Células");
});

test("Pacote 75.36 — 2. Comunidade Caminho utiliza 'Life' e plural 'Lifes'", () => {
  const terms = getSmallGroupTerms("Life");
  assert.equal(terms.singular, "Life");
  assert.equal(terms.plural, "Lifes");
});

test("Pacote 75.36 — 3. Igreja Nova Aliança utiliza 'Grupo de Vida' e plural 'Grupos de Vida'", () => {
  const terms = getSmallGroupTerms("Grupo de Vida");
  assert.equal(terms.singular, "Grupo de Vida");
  assert.equal(terms.plural, "Grupos de Vida");
});

test("Pacote 75.36 — 4. Comunidade Fonte de Vida utiliza fallback 'Pequeno Grupo' e 'Pequenos Grupos'", () => {
  const terms = getSmallGroupTerms(null);
  assert.equal(terms.singular, "Pequeno Grupo");
  assert.equal(terms.plural, "Pequenos Grupos");
});

test("Pacote 75.36 — 5. Identificação correta de gênero gramatical pelo núcleo do termo", () => {
  assert.equal(isFeminineSmallGroupTerm("Célula"), true);
  assert.equal(isFeminineSmallGroupTerm("Grupo de Vida"), false);
  assert.equal(isFeminineSmallGroupTerm("Life"), false);
  assert.equal(isFeminineSmallGroupTerm("Pequeno Grupo"), false);
});

test("Pacote 75.36 — 6. Concordância gramatical perfeita para mensagens de estado vazio", () => {
  function formatEmptyMessage(term: string) {
    const { prefix, suffix } = getEmptyStateSmallGroupGender(term);
    return `${prefix} ${term} ${suffix}`;
  }

  assert.equal(formatEmptyMessage("Célula"), "Nenhuma Célula encontrada");
  assert.equal(formatEmptyMessage("Life"), "Nenhum Life encontrado");
  assert.equal(formatEmptyMessage("Grupo de Vida"), "Nenhum Grupo de Vida encontrado");
  assert.equal(formatEmptyMessage("Pequeno Grupo"), "Nenhum Pequeno Grupo encontrado");
});
