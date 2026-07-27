import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  clearResultStorageForNewTest,
  parseRemoteResult,
  parseStoredResults,
  persistConfirmedRemoteResult,
  readPendingFinishRequest,
  resolveRemoteResult,
  RESULT_STORAGE_KEYS,
} from "../src/lib/public-result-client.ts";

const GIFT_IDS = [
  "pastoreio",
  "ensino",
  "sabedoria",
  "conhecimento",
  "exortacao",
  "discernimento",
  "contribuicao",
  "socorro_ajuda",
  "misericordia",
  "missionario_apostolado",
  "evangelismo",
  "hospitalidade",
  "fe",
  "lideranca",
  "administracao",
  "cura",
  "intercessao",
  "servico_pratico",
];

const scores = Object.fromEntries(
  GIFT_IDS.map((giftId, index) => [giftId, index]),
);
const answers = Object.fromEntries(
  Array.from({ length: 90 }, (_, index) => [
    String(index + 1),
    index % 4,
  ]),
);

class MemoryStorage {
  #values = new Map();

  constructor(initial = {}) {
    for (const [key, value] of Object.entries(initial)) {
      this.setItem(key, value);
    }
  }

  getItem(key) {
    return this.#values.get(key) ?? null;
  }

  setItem(key, value) {
    this.#values.set(key, String(value));
  }

  removeItem(key) {
    this.#values.delete(key);
  }
}

test("accepts a canonical remote result and rejects manipulated data", () => {
  const valid = parseRemoteResult(
    {
      scores,
      topGifts: GIFT_IDS,
      completedAt: "2026-07-16T12:00:00.000Z",
    },
    GIFT_IDS,
  );

  assert.ok(valid);
  assert.equal(
    parseRemoteResult(
      {
        scores: { ...scores, injected: 100 },
        topGifts: GIFT_IDS,
        completedAt: "2026-07-16T12:00:00.000Z",
      },
      GIFT_IDS,
    ),
    null,
  );
});

test("uses only a valid local cache as fallback", () => {
  assert.deepEqual(
    parseStoredResults(
      JSON.stringify({ scores, top_gifts: GIFT_IDS }),
      GIFT_IDS,
    ),
    {
      scores,
      top_gifts: GIFT_IDS,
      answers: undefined,
      completed_at: undefined,
    },
  );
  assert.equal(parseStoredResults("{invalid", GIFT_IDS), null);
  assert.equal(
    parseStoredResults(
      JSON.stringify({ scores, top_gifts: ["pastoreio"] }),
      GIFT_IDS,
    ),
    null,
  );
});

test("builds retry only for a complete pending payload", () => {
  const storage = new MemoryStorage({
    [RESULT_STORAGE_KEYS.syncStatus]: "pending",
    [RESULT_STORAGE_KEYS.participantId]:
      "10000000-0000-4000-8000-000000000001",
    [RESULT_STORAGE_KEYS.assessmentToken]:
      "20000000-0000-4000-8000-000000000002",
    [RESULT_STORAGE_KEYS.results]: JSON.stringify({
      scores,
      top_gifts: GIFT_IDS,
      answers,
    }),
  });

  assert.deepEqual(
    readPendingFinishRequest(storage, GIFT_IDS, 90),
    {
      participantId:
        "10000000-0000-4000-8000-000000000001",
      assessmentToken:
        "20000000-0000-4000-8000-000000000002",
      scores,
      topGifts: GIFT_IDS,
      answers,
    },
  );

  storage.setItem(RESULT_STORAGE_KEYS.syncStatus, "synchronized");
  assert.equal(
    readPendingFinishRequest(storage, GIFT_IDS, 90),
    null,
  );
});

test("remote confirmation removes browser tokens, PII and answers", () => {
  const storage = new MemoryStorage({
    [RESULT_STORAGE_KEYS.participantId]: "participant",
    [RESULT_STORAGE_KEYS.personId]: "person",
    [RESULT_STORAGE_KEYS.assessmentToken]: "secret-token",
    [RESULT_STORAGE_KEYS.participant]: JSON.stringify({
      name: "Sensitive Person",
      email: "sensitive@example.test",
    }),
    [RESULT_STORAGE_KEYS.answers]: JSON.stringify(answers),
    [RESULT_STORAGE_KEYS.resultId]: "result",
    [RESULT_STORAGE_KEYS.results]: JSON.stringify({
      scores,
      top_gifts: GIFT_IDS,
      answers,
    }),
  });

  persistConfirmedRemoteResult(storage, {
    scores,
    topGifts: GIFT_IDS,
    completedAt: "2026-07-16T12:00:00.000Z",
  });

  for (const key of [
    RESULT_STORAGE_KEYS.participantId,
    RESULT_STORAGE_KEYS.personId,
    RESULT_STORAGE_KEYS.assessmentToken,
    RESULT_STORAGE_KEYS.participant,
    RESULT_STORAGE_KEYS.answers,
    RESULT_STORAGE_KEYS.resultId,
  ]) {
    assert.equal(storage.getItem(key), null);
  }

  const cached = storage.getItem(RESULT_STORAGE_KEYS.results);
  assert.ok(cached);
  assert.equal(cached.includes("answers"), false);
  assert.equal(cached.includes("Sensitive Person"), false);
  assert.equal(cached.includes("secret-token"), false);
  assert.equal(
    storage.getItem(RESULT_STORAGE_KEYS.syncStatus),
    "synchronized",
  );
});

test("starting over clears all Phase 2C browser state", () => {
  const storage = new MemoryStorage(
    Object.fromEntries(
      Object.values(RESULT_STORAGE_KEYS).map((key) => [key, "value"]),
    ),
  );

  clearResultStorageForNewTest(storage);

  for (const key of Object.values(RESULT_STORAGE_KEYS)) {
    assert.equal(storage.getItem(key), null);
  }
});

test("dual-read prioritizes remote and retries a recoverable pending sync once", async () => {
  const calls = [];
  const remoteResult = {
    kind: "success",
    result: {
      scores,
      topGifts: GIFT_IDS,
      completedAt: "2026-07-16T12:00:00.000Z",
    },
  };
  let remoteReads = 0;

  const resolved = await resolveRemoteResult({
    hasPendingSync: true,
    readRemote: async () => {
      calls.push("read");
      remoteReads += 1;
      return remoteReads === 1
        ? { kind: "not-found" }
        : remoteResult;
    },
    retryPending: async () => {
      calls.push("retry");
      return true;
    },
  });

  assert.deepEqual(calls, ["read", "retry", "read"]);
  assert.deepEqual(resolved, remoteResult);
});

test("revocation or expiration never triggers a client retry", async () => {
  let retries = 0;
  const resolved = await resolveRemoteResult({
    hasPendingSync: true,
    readRemote: async () => ({ kind: "unauthorized" }),
    retryPending: async () => {
      retries += 1;
      return true;
    },
  });

  assert.deepEqual(resolved, { kind: "unauthorized" });
  assert.equal(retries, 0);
});

test("private result responses stay no-store and exclude public identifiers", async () => {
  const [resultRoute, privateResponse] = await Promise.all([
    readFile(
      new URL(
        "../src/app/api/public-test/result/route.ts",
        import.meta.url,
      ),
      "utf8",
    ),
    readFile(
      new URL(
        "../src/lib/private-api-response.ts",
        import.meta.url,
      ),
      "utf8",
    ),
  ]);

  assert.match(privateResponse, /Cache-Control", "no-store"/);
  assert.match(privateResponse, /Vary", "Cookie"/);
  assert.doesNotMatch(resultRoute, /resultId:/);
  assert.doesNotMatch(resultRoute, /participantId:/);
  assert.doesNotMatch(resultRoute, /assessmentToken:/);
});

test("public session cookie remains HttpOnly, scoped and production-secure", async () => {
  const sessionHelper = await readFile(
    new URL(
      "../src/lib/public-result-session.ts",
      import.meta.url,
    ),
    "utf8",
  );

  assert.match(sessionHelper, /httpOnly: true/);
  assert.match(sessionHelper, /sameSite: "lax"/);
  assert.match(sessionHelper, /path: "\/"/);
  assert.match(
    sessionHelper,
    /process\.env\.NODE_ENV === "production"/,
  );
  assert.match(sessionHelper, /maxAge: ABSOLUTE_DURATION_SECONDS/);
  assert.match(sessionHelper, /randomBytes\(TOKEN_BYTES\)/);
  assert.match(sessionHelper, /createHmac\(/);
});

test("secure API paths use session wrappers without logging request payloads", async () => {
  const routePaths = [
    "../src/app/api/public-test/start/route.ts",
    "../src/app/api/public-test/finish/route.ts",
    "../src/app/api/public-test/result/route.ts",
  ];
  const [startRoute, finishRoute, resultRoute] = await Promise.all(
    routePaths.map((routePath) =>
      readFile(new URL(routePath, import.meta.url), "utf8"),
    ),
  );
  const combinedRoutes = [startRoute, finishRoute, resultRoute].join("\n");

  assert.match(
    startRoute,
    /start_spiritual_gifts_assessment_with_session/,
  );
  assert.match(
    finishRoute,
    /complete_spiritual_gifts_assessment_with_session/,
  );
  assert.match(
    resultRoute,
    /get_latest_public_spiritual_gifts_result/,
  );
  assert.doesNotMatch(combinedRoutes, /console\.(?:log|error)\([^)]*body/s);
  assert.doesNotMatch(combinedRoutes, /console\.(?:log|error)\([^)]*token/s);
  assert.doesNotMatch(combinedRoutes, /console\.(?:log|error)\([^)]*answers/s);
});

test("cadastro persists through the server route without an unsafe local fallback", async () => {
  const [cadastroPage, startRoute] = await Promise.all([
    readFile(
      new URL(
        "../src/app/cadastro/page.tsx",
        import.meta.url,
      ),
      "utf8",
    ),
    readFile(
      new URL(
        "../src/app/api/public-test/start/route.ts",
        import.meta.url,
      ),
      "utf8",
    ),
  ]);

  assert.match(cadastroPage, /fetch\(\s*"\/api\/public-test\/start"/);
  assert.doesNotMatch(
    cadastroPage,
    /(?:createBrowserClient|createClient|\.from\(\s*["']participants["'])/,
  );
  assert.doesNotMatch(cadastroPage, /continue localmente/i);
  assert.doesNotMatch(cadastroPage, /error instanceof Error/);
  assert.match(
    cadastroPage,
    /Verifique sua conexão e tente novamente\./,
  );
  assert.match(startRoute, /process\.env\.PUBLIC_TEST_CHURCH_ID/);
  assert.match(startRoute, /start_spiritual_gifts_assessment/);
});
