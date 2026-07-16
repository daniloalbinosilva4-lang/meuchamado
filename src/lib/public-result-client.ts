export type BrowserStorage = Pick<
  Storage,
  "getItem" | "setItem" | "removeItem"
>;

export type StoredParticipant = {
  name?: string;
  created_at?: string;
};

export type StoredResults = {
  scores: Record<string, number>;
  top_gifts?: string[];
  answers?: Record<string, number>;
  completed_at?: string;
};

export type RemoteResult = {
  scores: Record<string, number>;
  topGifts: string[];
  completedAt: string;
};

export type RemoteRead =
  | { kind: "success"; result: RemoteResult }
  | {
      kind:
        | "unauthorized"
        | "not-found"
        | "unavailable";
    };

export type PendingFinishRequest = {
  participantId: string;
  assessmentToken: string;
  answers: Record<string, number>;
  scores: Record<string, number>;
  topGifts: string[];
};

export const RESULT_STORAGE_KEYS = {
  participantId: "meuchamado_participant_id",
  personId: "meuchamado_person_id",
  assessmentToken: "meuchamado_assessment_token",
  participant: "meuchamado_participant",
  currentQuestion: "meuchamado_current_question",
  answers: "meuchamado_answers",
  results: "meuchamado_results",
  resultId: "meuchamado_result_id",
  syncStatus: "meuchamado_sync_status",
} as const;

const SENSITIVE_RESULT_STORAGE_KEYS = [
  RESULT_STORAGE_KEYS.participantId,
  RESULT_STORAGE_KEYS.personId,
  RESULT_STORAGE_KEYS.assessmentToken,
  RESULT_STORAGE_KEYS.participant,
  RESULT_STORAGE_KEYS.currentQuestion,
  RESULT_STORAGE_KEYS.answers,
  RESULT_STORAGE_KEYS.resultId,
] as const;

function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    Boolean(value) &&
    typeof value === "object" &&
    !Array.isArray(value)
  );
}

function isValidUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}

function hasValidScores(
  value: unknown,
  giftIds: readonly string[],
): value is Record<string, number> {
  if (!isRecord(value)) {
    return false;
  }

  const expectedIds = new Set(giftIds);
  const entries = Object.entries(value);

  return (
    entries.length === giftIds.length &&
    entries.every(
      ([giftId, score]) =>
        expectedIds.has(giftId) &&
        typeof score === "number" &&
        Number.isInteger(score) &&
        score >= 0 &&
        score <= 100,
    )
  );
}

function hasValidGiftOrder(
  value: unknown,
  giftIds: readonly string[],
): value is string[] {
  if (!Array.isArray(value) || value.length !== giftIds.length) {
    return false;
  }

  const expectedIds = new Set(giftIds);

  return (
    value.every(
      (giftId) =>
        typeof giftId === "string" &&
        expectedIds.has(giftId),
    ) && new Set(value).size === value.length
  );
}

function hasValidAnswers(
  value: unknown,
  expectedAnswerCount: number,
): value is Record<string, number> {
  if (!isRecord(value)) {
    return false;
  }

  const entries = Object.entries(value);

  return (
    entries.length === expectedAnswerCount &&
    entries.every(
      ([questionId, answer]) =>
        /^\d+$/.test(questionId) &&
        typeof answer === "number" &&
        Number.isInteger(answer) &&
        answer >= 0 &&
        answer <= 3,
    )
  );
}

export function parseStoredParticipant(
  serialized: string | null,
): StoredParticipant | null {
  if (!serialized) {
    return null;
  }

  try {
    const value: unknown = JSON.parse(serialized);

    if (!isRecord(value)) {
      return null;
    }

    return {
      name:
        typeof value.name === "string"
          ? value.name
          : undefined,
      created_at:
        typeof value.created_at === "string" &&
        !Number.isNaN(Date.parse(value.created_at))
          ? value.created_at
          : undefined,
    };
  } catch {
    return null;
  }
}

export function parseStoredResults(
  serialized: string | null,
  giftIds: readonly string[],
): StoredResults | null {
  if (!serialized) {
    return null;
  }

  try {
    const value: unknown = JSON.parse(serialized);

    if (!isRecord(value) || !hasValidScores(value.scores, giftIds)) {
      return null;
    }

    if (
      value.top_gifts !== undefined &&
      !hasValidGiftOrder(value.top_gifts, giftIds)
    ) {
      return null;
    }

    return {
      scores: value.scores,
      top_gifts: value.top_gifts,
      answers: isRecord(value.answers)
        ? (value.answers as Record<string, number>)
        : undefined,
      completed_at:
        typeof value.completed_at === "string" &&
        !Number.isNaN(Date.parse(value.completed_at))
          ? value.completed_at
          : undefined,
    };
  } catch {
    return null;
  }
}

export function parseRemoteResult(
  value: unknown,
  giftIds: readonly string[],
): RemoteResult | null {
  if (
    !isRecord(value) ||
    !hasValidScores(value.scores, giftIds) ||
    !hasValidGiftOrder(value.topGifts, giftIds) ||
    typeof value.completedAt !== "string" ||
    Number.isNaN(Date.parse(value.completedAt))
  ) {
    return null;
  }

  return {
    scores: value.scores,
    topGifts: value.topGifts,
    completedAt: value.completedAt,
  };
}

export function readPendingFinishRequest(
  storage: BrowserStorage,
  giftIds: readonly string[],
  expectedAnswerCount: number,
): PendingFinishRequest | null {
  if (
    storage.getItem(RESULT_STORAGE_KEYS.syncStatus) !== "pending"
  ) {
    return null;
  }

  const participantId =
    storage.getItem(RESULT_STORAGE_KEYS.participantId) ?? "";
  const assessmentToken =
    storage.getItem(RESULT_STORAGE_KEYS.assessmentToken) ?? "";
  const results = parseStoredResults(
    storage.getItem(RESULT_STORAGE_KEYS.results),
    giftIds,
  );

  if (
    !isValidUuid(participantId) ||
    !isValidUuid(assessmentToken) ||
    !results?.top_gifts ||
    !hasValidAnswers(results.answers, expectedAnswerCount)
  ) {
    return null;
  }

  return {
    participantId,
    assessmentToken,
    answers: results.answers,
    scores: results.scores,
    topGifts: results.top_gifts,
  };
}

export function persistConfirmedRemoteResult(
  storage: BrowserStorage,
  result: RemoteResult,
): void {
  storage.setItem(
    RESULT_STORAGE_KEYS.results,
    JSON.stringify({
      scores: result.scores,
      top_gifts: result.topGifts,
      completed_at: result.completedAt,
    }),
  );
  storage.setItem(
    RESULT_STORAGE_KEYS.syncStatus,
    "synchronized",
  );

  for (const key of SENSITIVE_RESULT_STORAGE_KEYS) {
    storage.removeItem(key);
  }
}

export function clearResultStorageForNewTest(
  storage: BrowserStorage,
): void {
  for (const key of Object.values(RESULT_STORAGE_KEYS)) {
    storage.removeItem(key);
  }
}

export async function resolveRemoteResult({
  hasPendingSync,
  readRemote,
  retryPending,
}: {
  hasPendingSync: boolean;
  readRemote: () => Promise<RemoteRead>;
  retryPending: () => Promise<boolean>;
}): Promise<RemoteRead> {
  const initialRead = await readRemote();

  if (
    initialRead.kind === "success" ||
    initialRead.kind === "unauthorized" ||
    !hasPendingSync
  ) {
    return initialRead;
  }

  const synchronized = await retryPending();

  return synchronized ? readRemote() : initialRead;
}
