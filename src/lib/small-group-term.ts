/**
 * small-group-term.ts
 *
 * Utilitário de nomenclatura de pequenos grupos por igreja.
 *
 * Contexto: cada igreja pode chamar seus grupos de "Life", "Célula",
 * "Grupo de Vida", "Pequeno Grupo", etc. O campo canônico no banco é
 * `churches.small_group_term` (singular, NOT NULL, DEFAULT 'Pequeno Grupo').
 *
 * Este módulo fornece:
 * - Resolução do termo singular a partir do banco de dados.
 * - Pluralização heurística em português (sem dependência externa).
 * - Fallback seguro quando o campo não estiver disponível.
 *
 * Regras de isolamento:
 * - Nenhuma lógica faz hardcode de "Life", "Célula" ou qualquer outro termo
 *   específico de iglesia.
 * - O identificador canônico interno (ex: 'lifes', 'small_groups') permanece
 *   inalterado — apenas o texto exibido muda.
 * - Compatível com Web (server e client), Android e iOS via contrato de API.
 *
 * Pacote 75.24 — Fase 3 — Personalização Multi-Igrejas
 */

/** Fallback seguro quando a configuração da igreja não estiver disponível. */
export const SMALL_GROUP_TERM_FALLBACK = "Pequeno Grupo";
export const SMALL_GROUP_TERM_PLURAL_FALLBACK = "Pequenos Grupos";

export const SMALL_GROUP_TERM_PRESETS = [
  "Pequeno Grupo",
  "Célula",
  "Life",
  "Grupo de Comunhão",
] as const;

export function normalizeSmallGroupTerm(rawTerm: string | null | undefined): string {
  if (typeof rawTerm !== "string") {
    return SMALL_GROUP_TERM_FALLBACK;
  }

  const collapsed = rawTerm.trim().replace(/\s+/g, " ").slice(0, 40);
  if (collapsed.length < 2) {
    return SMALL_GROUP_TERM_FALLBACK;
  }

  return collapsed;
}

export function isPazChurchJourneyModel(modelName?: string | null): boolean {
  if (typeof modelName !== "string") return false;
  return modelName.toLowerCase().includes("paz church");
}

export function resolveSmallGroupMilestoneName(
  milestone: {
    internal_key?: string | null;
    display_name: string;
    is_custom?: boolean;
  },
  smallGroupTerm?: string | null,
  modelName?: string | null,
): string {
  const term = normalizeSmallGroupTerm(smallGroupTerm);
  const rawName = milestone.display_name?.trim() || term;
  const key = milestone.internal_key?.trim().toLowerCase() ?? "";

  if (milestone.is_custom) {
    return rawName;
  }

  // Preserva "Life" exclusivamente no modelo Paz Church ou quando a própria igreja configurou "Life".
  if (isPazChurchJourneyModel(modelName) || term.toLowerCase() === "life") {
    return rawName;
  }

  const lowerName = rawName.toLowerCase();

  if (
    key === "community_life" &&
    (lowerName === "life" || lowerName === "pequeno grupo")
  ) {
    return term;
  }

  if (
    key === "integrado_life" &&
    (lowerName === "integração em life" || lowerName === "integração em pequeno grupo")
  ) {
    return `Integração em ${term}`;
  }

  if (
    key === "lider_life" &&
    (lowerName === "liderança de life" || lowerName === "liderança de pequeno grupo")
  ) {
    return `Liderança de ${term}`;
  }

  return rawName;
}

/**
 * Deriva o plural heurístico de um termo em português brasileiro.
 *
 * Regras aplicadas (conservadoras, sem dicionário externo):
 * - Termina em vogal → + 's' (Life → Lifes, Célula → Células)
 * - Termina em 'ão' → 'ões' (Missão → Missões)
 * - Termina em 'm' → 'ns' (Jovem → Jovens)
 * - Termina em 'r', 'z', 's' → + 'es' (Líder → Líderes)
 * - Demais → + 's'
 *
 * Para termos multi-palavra (ex: "Grupo de Vida"), pluraliza apenas o
 * primeiro token (palavra) e mantém o restante intacto.
 *
 * @param singular - Termo singular configurado pela igreja.
 * @returns Plural estimado, adequado para exibição em listas e cabeçalhos.
 */
export function pluralizeSmallGroupTerm(singular: string): string {
  if (!singular || singular.trim() === "") {
    return SMALL_GROUP_TERM_PLURAL_FALLBACK;
  }

  const trimmed = singular.trim();

  if (trimmed.toLowerCase() === "pequeno grupo") {
    return SMALL_GROUP_TERM_PLURAL_FALLBACK;
  }

  const words = trimmed.split(/\s+/);
  if (words.length > 1) {
    const hasPreposition = words.some((w) =>
      ["de", "do", "da", "dos", "das", "em", "para", "com"].includes(w.toLowerCase())
    );
    if (hasPreposition) {
      return [pluralizeSingleWord(words[0]), ...words.slice(1)].join(" ");
    }
    return words.map(pluralizeSingleWord).join(" ");
  }

  return pluralizeSingleWord(trimmed);
}

function pluralizeSingleWord(word: string): string {
  const lower = word.toLowerCase();

  if (lower.endsWith("ão")) {
    return word.slice(0, -2) + "ões";
  }
  if (lower.endsWith("m")) {
    return word.slice(0, -1) + "ns";
  }
  if (lower.endsWith("r") || lower.endsWith("z") || lower.endsWith("s")) {
    return word + "es";
  }
  // Vogais e demais
  return word + "s";
}

/**
 * Descrição legível de nomenclatura para títulos de tela.
 *
 * Ex: term = "Life" → "Lifes" (plural)
 *     term = "Célula" → "Células" (plural)
 *     term = "Grupo de Vida" → "Grupos de Vida" (plural do primeiro token)
 */
export function getSmallGroupTerms(rawTerm: string | null | undefined): {
  singular: string;
  plural: string;
} {
  const singular = rawTerm?.trim() || SMALL_GROUP_TERM_FALLBACK;
  const plural = pluralizeSmallGroupTerm(singular);
  return { singular, plural };
}

/**
 * Identifica se a primeira palavra (núcleo) do termo é feminina para concordância gramatical.
 * Ex: 'Célula' -> true, 'Grupo de Vida' -> false (núcleo 'Grupo' é masculino).
 */
export function isFeminineSmallGroupTerm(term: string): boolean {
  if (!term || term.trim() === "") return false;
  const firstWord = term.trim().split(/\s+/)[0].toLowerCase();
  return firstWord.endsWith("a") || firstWord.endsWith("ção") || firstWord.endsWith("são");
}

/**
 * Retorna os prefixos e sufixos adequados para mensagens de estado vazio:
 * Ex: Célula -> { prefix: 'Nenhuma', suffix: 'encontrada' }
 * Ex: Grupo de Vida -> { prefix: 'Nenhum', suffix: 'encontrado' }
 */
export function getEmptyStateSmallGroupGender(term: string): {
  prefix: string;
  suffix: string;
} {
  const isFeminine = isFeminineSmallGroupTerm(term);
  return {
    prefix: isFeminine ? "Nenhuma" : "Nenhum",
    suffix: isFeminine ? "encontrada" : "encontrado",
  };
}
