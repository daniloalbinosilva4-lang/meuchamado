import "server-only";

import { GIFTS } from "@/data/giftsData";

const CANONICAL_GIFT_IDS = GIFTS.map(
  (gift) => gift.id,
);
const CANONICAL_GIFT_ID_SET = new Set(
  CANONICAL_GIFT_IDS,
);

export type SpiritualGiftScores = Record<
  string,
  number
>;

function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    Boolean(value) &&
    typeof value === "object" &&
    !Array.isArray(value)
  );
}

export function areValidSpiritualGiftScores(
  value: unknown,
): value is SpiritualGiftScores {
  if (!isRecord(value)) {
    return false;
  }

  const entries = Object.entries(value);

  return (
    entries.length ===
      CANONICAL_GIFT_IDS.length &&
    entries.every(
      ([giftId, score]) =>
        CANONICAL_GIFT_ID_SET.has(giftId) &&
        typeof score === "number" &&
        Number.isInteger(score) &&
        score >= 0 &&
        score <= 100,
    )
  );
}

export function areValidSpiritualGiftIds(
  value: unknown,
): value is string[] {
  if (
    !Array.isArray(value) ||
    value.length !== CANONICAL_GIFT_IDS.length
  ) {
    return false;
  }

  const uniqueGiftIds = new Set<string>();

  for (const giftId of value) {
    if (
      typeof giftId !== "string" ||
      !CANONICAL_GIFT_ID_SET.has(giftId) ||
      uniqueGiftIds.has(giftId)
    ) {
      return false;
    }

    uniqueGiftIds.add(giftId);
  }

  return (
    uniqueGiftIds.size ===
    CANONICAL_GIFT_IDS.length
  );
}
