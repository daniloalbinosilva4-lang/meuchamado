import assert from "node:assert";
import test from "node:test";
import {
  sendTeamInvitationEmail,
  TeamInvitationEmailError,
} from "../src/lib/email/teamInvitation";

const invitation = [
  "qa-existing@example.test",
  "Pessoa QA",
  "Igreja QA",
  "https://example.test/auth/invite?invitation_token=opaque",
] as const;

function configureResendForTest() {
  process.env.RESEND_API_KEY = "test-key";
  process.env.RESEND_FROM_EMAIL = "noreply@example.test";
}

test("fails closed when Resend configuration is absent", async () => {
  delete process.env.RESEND_API_KEY;
  delete process.env.RESEND_FROM_EMAIL;

  await assert.rejects(
    () => sendTeamInvitationEmail(...invitation),
    TeamInvitationEmailError,
  );
});

test("sanitizes a provider failure", async () => {
  configureResendForTest();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(null, { status: 503 });

  try {
    await assert.rejects(
      () => sendTeamInvitationEmail(...invitation),
      TeamInvitationEmailError,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("succeeds only after the provider accepts the invitation email", async () => {
  configureResendForTest();
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async (input, init) => {
    calls += 1;
    assert.equal(input, "https://api.resend.com/emails");
    assert.equal(init?.method, "POST");
    return new Response(null, { status: 202 });
  };

  try {
    await assert.doesNotReject(() => sendTeamInvitationEmail(...invitation));
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
