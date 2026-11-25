/**
 * Regra Crítica P0: Identificação unificada de marcos vinculados ao Teste de Dons Espirituais
 * (incluindo "Descoberta do Chamado" e variações de chave/nome nos templates das igrejas).
 *
 * Este módulo é isomórfico (sem dependências de servidor) para ser reutilizado tanto
 * em Client Components quanto em Route Handlers, Server Actions e fallbacks.
 */

export const SPIRITUAL_GIFTS_AUTO_COMPLETION_NOTICE =
  "Esta etapa é concluída automaticamente quando o membro finaliza o Teste de Dons Espirituais.";

export const SPIRITUAL_GIFTS_MANUAL_BLOCK_MESSAGE =
  "Esta etapa é concluída automaticamente quando o membro finaliza o Teste de Dons Espirituais. O marco Teste de Dons NÃO pode ser concluído manualmente.";

export const SPIRITUAL_GIFTS_MANUAL_START_BLOCK_MESSAGE =
  "Esta etapa é concluída automaticamente quando o membro finaliza o Teste de Dons Espirituais e não pode ser iniciada manualmente. Direcione o membro para responder ao questionário oficial.";

const SPIRITUAL_GIFTS_KEYS = new Set<string>([
  "spiritual_gifts_test",
  "spiritual_gifts",
  "gifts_test",
  "descobrir_dons",
  "descoberta_de_dons",
  "descoberta_dons",
  "teste_de_dons",
  "teste_dons",
  "dons",
  "dons_espirituais",
  "dons_ministeriais",
  "calling_discovery",
  "descoberta_do_chamado",
  "descoberta_chamado",
  "descobrir_chamado",
  "chamado",
]);

const SPIRITUAL_GIFTS_NAME_PATTERNS = [
  "descoberta do chamado",
  "descoberta de chamado",
  "descobrir chamado",
  "teste de dons",
  "descoberta de dons",
  "descobrir dons",
  "dons espirituais",
  "dons ministeriais",
];

function normalizeToken(value: string | null | undefined): string {
  if (typeof value !== "string") {
    return "";
  }

  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

export type SpiritualGiftsMilestoneCandidate = {
  internal_key?: string | null;
  internalKey?: string | null;
  completion_type?: string | null;
  completionType?: string | null;
  display_name?: string | null;
  displayName?: string | null;
  name?: string | null;
};

/**
 * Retorna true quando a etapa representa o marco de Teste de Dons Espirituais
 * ou "Descoberta do Chamado" — sujeito à Regra P0 (conclusão exclusivamente automática).
 */
export function isSpiritualGiftsMilestone(
  milestone: SpiritualGiftsMilestoneCandidate | null | undefined,
): boolean {
  if (!milestone) {
    return false;
  }

  const completionType = normalizeToken(
    milestone.completion_type ?? milestone.completionType,
  );
  if (
    completionType === "spiritual_gifts_test" ||
    completionType === "gifts_test"
  ) {
    return true;
  }

  const rawKey = normalizeToken(milestone.internal_key ?? milestone.internalKey);
  if (rawKey) {
    const normalizedKey = rawKey.replace(/[-\s]+/g, "_");
    if (SPIRITUAL_GIFTS_KEYS.has(normalizedKey)) {
      return true;
    }
  }

  const normalizedName = normalizeToken(
    milestone.display_name ?? milestone.displayName ?? milestone.name,
  ).replace(/[-_]+/g, " ");

  if (
    normalizedName &&
    SPIRITUAL_GIFTS_NAME_PATTERNS.some((pattern) =>
      normalizedName.includes(pattern),
    )
  ) {
    return true;
  }

  return false;
}
