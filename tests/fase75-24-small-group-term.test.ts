/**
 * fase75-24-small-group-term.test.ts
 * Testes unitários do utilitário de nomenclatura de pequenos grupos.
 * Pacote 75.24 — Fase 3 — Personalização Multi-Igrejas
 */

import { test, describe } from "node:test";
import assert from "node:assert/strict";

// Importar diretamente — compatível com tsx --test
import {
  pluralizeSmallGroupTerm,
  getSmallGroupTerms,
  SMALL_GROUP_TERM_FALLBACK,
  SMALL_GROUP_TERM_PLURAL_FALLBACK,
} from "../src/lib/small-group-term.js";

describe("pluralizeSmallGroupTerm — regras de pluralização em português", () => {
  test("Life → Lifes (termina em vogal)", () => {
    assert.equal(pluralizeSmallGroupTerm("Life"), "Lifes");
  });

  test("Célula → Células (termina em vogal)", () => {
    assert.equal(pluralizeSmallGroupTerm("Célula"), "Células");
  });

  test("Grupo de Vida → Grupos de Vida (multi-palavra: pluraliza primeiro token)", () => {
    assert.equal(pluralizeSmallGroupTerm("Grupo de Vida"), "Grupos de Vida");
  });

  test("Pequeno Grupo → Pequenos Grupos (ambos pluralizam)", () => {
    assert.equal(pluralizeSmallGroupTerm("Pequeno Grupo"), "Pequenos Grupos");
  });

  test("Missão → Missões (termina em ão)", () => {
    assert.equal(pluralizeSmallGroupTerm("Missão"), "Missões");
  });

  test("Jovem → Jovens (termina em m)", () => {
    assert.equal(pluralizeSmallGroupTerm("Jovem"), "Jovens");
  });

  test("Líder → Líderes (termina em r)", () => {
    assert.equal(pluralizeSmallGroupTerm("Líder"), "Líderes");
  });

  test("Clã → Clãs (termina em vogal/ditongo)", () => {
    assert.equal(pluralizeSmallGroupTerm("Clã"), "Clãs");
  });

  test("string vazia retorna fallback plural", () => {
    assert.equal(pluralizeSmallGroupTerm(""), SMALL_GROUP_TERM_PLURAL_FALLBACK);
  });

  test("string com apenas espaços retorna fallback plural", () => {
    assert.equal(pluralizeSmallGroupTerm("   "), SMALL_GROUP_TERM_PLURAL_FALLBACK);
  });
});

describe("getSmallGroupTerms — resolução com fallback", () => {
  test("null retorna fallbacks canônicos", () => {
    const terms = getSmallGroupTerms(null);
    assert.equal(terms.singular, SMALL_GROUP_TERM_FALLBACK);
    assert.equal(terms.plural, SMALL_GROUP_TERM_PLURAL_FALLBACK);
  });

  test("undefined retorna fallbacks canônicos", () => {
    const terms = getSmallGroupTerms(undefined);
    assert.equal(terms.singular, SMALL_GROUP_TERM_FALLBACK);
    assert.equal(terms.plural, SMALL_GROUP_TERM_PLURAL_FALLBACK);
  });

  test("'Life' retorna singular=Life e plural=Lifes", () => {
    const terms = getSmallGroupTerms("Life");
    assert.equal(terms.singular, "Life");
    assert.equal(terms.plural, "Lifes");
  });

  test("'Célula' retorna singular=Célula e plural=Células", () => {
    const terms = getSmallGroupTerms("Célula");
    assert.equal(terms.singular, "Célula");
    assert.equal(terms.plural, "Células");
  });

  test("'Grupo de Vida' retorna singular=Grupo de Vida e plural=Grupos de Vida", () => {
    const terms = getSmallGroupTerms("Grupo de Vida");
    assert.equal(terms.singular, "Grupo de Vida");
    assert.equal(terms.plural, "Grupos de Vida");
  });

  test("'Pequeno Grupo' (default da DB) retorna singular e plural corretos", () => {
    const terms = getSmallGroupTerms("Pequeno Grupo");
    assert.equal(terms.singular, "Pequeno Grupo");
    assert.equal(terms.plural, "Pequenos Grupos");
  });

  test("termo com espaços extras é normalizado (trim)", () => {
    const terms = getSmallGroupTerms("  Life  ");
    assert.equal(terms.singular, "Life");
    assert.equal(terms.plural, "Lifes");
  });

  // Verificações de isolamento multi-tenant
  test("Igreja Esperança Viva — Célula", () => {
    const terms = getSmallGroupTerms("Célula");
    assert.equal(terms.singular, "Célula");
    assert.equal(terms.plural, "Células");
  });

  test("Comunidade Caminho — Life", () => {
    const terms = getSmallGroupTerms("Life");
    assert.equal(terms.singular, "Life");
    assert.equal(terms.plural, "Lifes");
  });

  test("Igreja Nova Aliança — Grupo de Vida", () => {
    const terms = getSmallGroupTerms("Grupo de Vida");
    assert.equal(terms.singular, "Grupo de Vida");
    assert.equal(terms.plural, "Grupos de Vida");
  });

  test("Comunidade Fonte de Vida — Pequeno Grupo", () => {
    const terms = getSmallGroupTerms("Pequeno Grupo");
    assert.equal(terms.singular, "Pequeno Grupo");
    assert.equal(terms.plural, "Pequenos Grupos");
  });
});
