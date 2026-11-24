import test from "node:test";
import assert from "node:assert/strict";

import {
  createOwnerAuthLinkGenerator,
  type OwnerAuthAdminClientLike,
} from "../src/lib/platform/owner-auth-adapter";
import {
  createTeamInvitationToken,
} from "../src/lib/auth/team-invitation-token";
import {
  dispatchInitialOwnerInvitation,
  resendOwnerInvitation,
  type OwnerInvitationDispatchEmailProvider,
  type PlatformDispatchAdminClientLike,
  type PlatformOperator,
} from "../src/lib/platform/owner-invitation-dispatch";

const testOperator: PlatformOperator = {
  authUserId: "00000000-0000-4000-8000-000000000001",
  email: "operador@plataforma.local",
  status: "active",
};

test("1. adaptador padrao (modo blocked): rejeita conta nova com null sem invocar Auth", async () => {
  let generateLinkCalled = false;
  const mockAdmin: OwnerAuthAdminClientLike = {
    auth: {
      admin: {
        async generateLink() {
          generateLinkCalled = true;
          return { data: null, error: null };
        },
      },
    },
  };

  const generator = createOwnerAuthLinkGenerator({
    adminClient: mockAdmin,
    mode: "blocked",
  });

  const result = await generator({
    email: "novo.owner@igreja.local",
    requiresPassword: true,
    invitationToken: "a".repeat(64),
    origin: "https://meuchamado.org",
  });

  assert.equal(result, null);
  assert.equal(generateLinkCalled, false);
});

test("2. conta preexistente (requiresPassword=false): gera link direto do convite sem chamar Auth", async () => {
  let generateLinkCalled = false;
  const mockAdmin: OwnerAuthAdminClientLike = {
    auth: {
      admin: {
        async generateLink() {
          generateLinkCalled = true;
          return { data: null, error: null };
        },
      },
    },
  };

  const generator = createOwnerAuthLinkGenerator({
    adminClient: mockAdmin,
    mode: "verified_invite",
  });

  const token = "b".repeat(64);
  const result = await generator({
    email: "preexistente@igreja.local",
    requiresPassword: false,
    invitationToken: token,
    origin: "https://meuchamado.org",
  });

  assert.notEqual(result, null);
  assert.equal(generateLinkCalled, false);
  const url = new URL(result!.inviteUrl);
  assert.equal(url.origin, "https://meuchamado.org");
  assert.equal(url.pathname, "/auth/invite");
  assert.equal(url.searchParams.get("invitation_token"), token);
  assert.equal(url.searchParams.get("token_hash"), null);
});

test("3. conta nova em modo verified_invite: gera link com invitation_token, token_hash e type=invite", async () => {
  const expectedUserId = "00000000-0000-4000-8000-000000000010";
  const expectedHashedToken = "mock_hash_1234567890abcdef";
  const token = "c".repeat(64);

  let capturedParams: unknown = null;

  const mockAdmin: OwnerAuthAdminClientLike = {
    auth: {
      admin: {
        async generateLink(params) {
          capturedParams = params;
          return {
            data: {
              properties: {
                hashed_token: expectedHashedToken,
                verification_type: "invite",
                action_link: "https://auth.internal/verify?token=mock",
              },
              user: {
                id: expectedUserId,
                email: "novo.pastor@igreja.local",
              },
            },
            error: null,
          };
        },
      },
    },
  };

  const generator = createOwnerAuthLinkGenerator({
    adminClient: mockAdmin,
    mode: "verified_invite",
    expectedAuthUserId: expectedUserId,
  });

  const result = await generator({
    email: "novo.pastor@igreja.local",
    requiresPassword: true,
    invitationToken: token,
    origin: "https://meuchamado.org",
    expectedAuthUserId: expectedUserId,
  });

  assert.notEqual(result, null);
  assert.deepEqual(capturedParams, {
    type: "invite",
    email: "novo.pastor@igreja.local",
    options: {
      redirectTo: "https://meuchamado.org/auth/invite",
    },
  });

  const url = new URL(result!.inviteUrl);
  assert.equal(url.origin, "https://meuchamado.org");
  assert.equal(url.pathname, "/auth/invite");
  assert.equal(url.searchParams.get("invitation_token"), token);
  assert.equal(url.searchParams.get("token_hash"), expectedHashedToken);
  assert.equal(url.searchParams.get("type"), "invite");
});

test("4. conta nova em modo verified_magiclink: gera link com type=magiclink", async () => {
  const expectedUserId = "00000000-0000-4000-8000-000000000020";
  const expectedHashedToken = "mock_magic_hash_987654";
  const token = "d".repeat(64);

  const mockAdmin: OwnerAuthAdminClientLike = {
    auth: {
      admin: {
        async generateLink(params) {
          assert.equal(params.type, "magiclink");
          return {
            data: {
              properties: {
                hashed_token: expectedHashedToken,
                verification_type: "magiclink",
              },
              user: {
                id: expectedUserId,
                email: "pastor.magic@igreja.local",
              },
            },
            error: null,
          };
        },
      },
    },
  };

  const generator = createOwnerAuthLinkGenerator({
    adminClient: mockAdmin,
    mode: "verified_magiclink",
  });

  const result = await generator({
    email: "pastor.magic@igreja.local",
    requiresPassword: true,
    invitationToken: token,
    origin: "https://meuchamado.org",
    expectedAuthUserId: expectedUserId,
  });

  assert.notEqual(result, null);
  const url = new URL(result!.inviteUrl);
  assert.equal(url.searchParams.get("invitation_token"), token);
  assert.equal(url.searchParams.get("token_hash"), expectedHashedToken);
  assert.equal(url.searchParams.get("type"), "magiclink");
});

test("5. divergencia de identidade (user.id retornado != expectedAuthUserId): bloqueia com null", async () => {
  const expectedUserId = "00000000-0000-4000-8000-000000000010";
  const divergentUserId = "00000000-0000-4000-8000-000000000999";

  const mockAdmin: OwnerAuthAdminClientLike = {
    auth: {
      admin: {
        async generateLink() {
          return {
            data: {
              properties: {
                hashed_token: "mock_hash_diff",
                verification_type: "invite",
              },
              user: {
                id: divergentUserId, // Usuário divergente retornado pelo Auth!
                email: "destinatario@igreja.local",
              },
            },
            error: null,
          };
        },
      },
    },
  };

  const generator = createOwnerAuthLinkGenerator({
    adminClient: mockAdmin,
    mode: "verified_invite",
    expectedAuthUserId: expectedUserId,
  });

  const result = await generator({
    email: "destinatario@igreja.local",
    requiresPassword: true,
    invitationToken: "e".repeat(64),
    origin: "https://meuchamado.org",
    expectedAuthUserId: expectedUserId,
  });

  // Bloqueio estrito: não gera URL para identidade divergente
  assert.equal(result, null);
});

test("6. falhas do gerador GoTrue: erro do Auth ou resposta malformada retornam null", async () => {
  // Caso 6A: Erro da API Auth (ex: user_already_registered ou 422)
  {
    const mockAdmin: OwnerAuthAdminClientLike = {
      auth: {
        admin: {
          async generateLink() {
            return {
              data: null,
              error: {
                message: "A user with this email address has already been registered",
                code: "user_already_registered",
                status: 422,
              },
            };
          },
        },
      },
    };

    const generator = createOwnerAuthLinkGenerator({
      adminClient: mockAdmin,
      mode: "verified_invite",
    });

    const result = await generator({
      email: "conflito@igreja.local",
      requiresPassword: true,
      invitationToken: "f".repeat(64),
      origin: "https://meuchamado.org",
    });

    assert.equal(result, null);
  }

  // Caso 6B: Resposta malformada sem hashed_token
  {
    const mockAdmin: OwnerAuthAdminClientLike = {
      auth: {
        admin: {
          async generateLink() {
            return {
              data: {
                properties: {
                  verification_type: "invite",
                  // hashed_token ausente
                },
                user: { id: "00000000-0000-4000-8000-000000000010" },
              },
              error: null,
            };
          },
        },
      },
    };

    const generator = createOwnerAuthLinkGenerator({
      adminClient: mockAdmin,
      mode: "verified_invite",
    });

    const result = await generator({
      email: "malformado@igreja.local",
      requiresPassword: true,
      invitationToken: "f".repeat(64),
      origin: "https://meuchamado.org",
    });

    assert.equal(result, null);
  }

  // Caso 6C: Tipo de verificação não aceito pelo endpoint
  {
    const mockAdmin: OwnerAuthAdminClientLike = {
      auth: {
        admin: {
          async generateLink() {
            return {
              data: {
                properties: {
                  hashed_token: "hash_ok",
                  verification_type: "phone_change", // tipo incompatível
                },
                user: { id: "00000000-0000-4000-8000-000000000010" },
              },
              error: null,
            };
          },
        },
      },
    };

    const generator = createOwnerAuthLinkGenerator({
      adminClient: mockAdmin,
      mode: "verified_invite",
    });

    const result = await generator({
      email: "tipo.invalido@igreja.local",
      requiresPassword: true,
      invitationToken: "f".repeat(64),
      origin: "https://meuchamado.org",
    });

    assert.equal(result, null);
  }
});

test("7. ausencia de vazamento de dados sensiveis nos logs sanitizados", async () => {
  const originalError = console.error;
  const loggedLines: string[] = [];
  console.error = (...args: unknown[]) => {
    loggedLines.push(args.map((a) => JSON.stringify(a)).join(" "));
  };

  try {
    const sensitiveEmail = "pastor.secreto.123@igreja.local";
    const sensitiveToken = "token_bruto_super_secreto_1234567890abcdef1234567890abcdef";

    const mockAdmin: OwnerAuthAdminClientLike = {
      auth: {
        admin: {
          async generateLink() {
            return {
              data: null,
              error: {
                message: `User ${sensitiveEmail} error`,
                code: "auth_error",
                status: 400,
              },
            };
          },
        },
      },
    };

    const generator = createOwnerAuthLinkGenerator({
      adminClient: mockAdmin,
      mode: "verified_invite",
    });

    await generator({
      email: sensitiveEmail,
      requiresPassword: true,
      invitationToken: sensitiveToken,
      origin: "https://meuchamado.org",
    });

    const fullLog = loggedLines.join("\n");
    assert.doesNotMatch(fullLog, new RegExp(sensitiveEmail));
    assert.doesNotMatch(fullLog, new RegExp(sensitiveToken));
  } finally {
    console.error = originalError;
  }
});

test("8. integrado: dispatchInitialOwnerInvitation com createOwnerAuthLinkGenerator ativo entrega convite e finaliza", async () => {
  const expectedUserId = "00000000-0000-4000-8000-000000000010";
  const expectedHash = "hash_auth_integrado_777";
  const token = createTeamInvitationToken();

  let sentEmailUrl = "";

  const mockEmailProvider: OwnerInvitationDispatchEmailProvider = {
    async sendEmail({ inviteUrl }) {
      sentEmailUrl = inviteUrl;
      return {
        ok: true,
        providerMessageId: "msg_provider_777",
      };
    },
  };

  const mockAuthAdmin: OwnerAuthAdminClientLike = {
    auth: {
      admin: {
        async generateLink(params) {
          assert.equal(params.email, "integrado@igreja.local");
          return {
            data: {
              properties: {
                hashed_token: expectedHash,
                verification_type: "invite",
              },
              user: {
                id: expectedUserId,
                email: "integrado@igreja.local",
              },
            },
            error: null,
          };
        },
      },
    },
  };

  const authGenerator = createOwnerAuthLinkGenerator({
    adminClient: mockAuthAdmin,
    mode: "verified_invite",
    expectedAuthUserId: expectedUserId,
  });

  const mockDbAdmin: PlatformDispatchAdminClientLike = {
    async rpc(fn, params) {
      if (fn === "platform_acquire_initial_owner_invitation_dispatch") {
        return {
          data: [
            {
              attempt_id: "00000000-0000-4000-8000-000000000077",
              acquired: true,
              rejection_reason: null,
            },
          ],
          error: null,
        };
      }
      if (fn === "platform_mark_owner_invitation_dispatch_in_flight") {
        return {
          data: true,
          error: null,
        };
      }
      if (fn === "platform_finalize_owner_invitation_dispatch") {
        return {
          data: [
            {
              finalized: true,
              was_stale: false,
              rejection_reason: null,
            },
          ],
          error: null,
        };
      }
      return { data: null, error: null };
    },
  };

  const dispatchRes = await dispatchInitialOwnerInvitation(
    {
      operator: testOperator,
      churchId: "00000000-0000-4000-8000-000000000100",
      membershipId: "00000000-0000-4000-8000-000000000110",
      invitationId: "00000000-0000-4000-8000-000000000120",
      invitedEmail: "integrado@igreja.local",
      churchName: "Igreja Integrada",
      displayName: "Pastor Integrado",
      requiresPassword: true,
      idempotentReplay: false,
      invitationToken: token,
      invitedAuthUserId: expectedUserId,
    },
    {
      adminClient: mockDbAdmin,
      emailProvider: mockEmailProvider,
      authLinkGenerator: authGenerator,
    }
  );

  assert.equal(dispatchRes.ok, true);
  if (dispatchRes.ok) {
    assert.equal(dispatchRes.status, "accepted_by_provider");
    assert.equal(dispatchRes.providerMessageId, "msg_provider_777");
  }

  // O e-mail entregue deve conter o link canônico com invitation_token e token_hash
  const deliveredUrl = new URL(sentEmailUrl);
  assert.equal(deliveredUrl.origin, "https://www.meuchamado.org");
  assert.equal(deliveredUrl.pathname, "/auth/invite");
  assert.equal(deliveredUrl.searchParams.get("invitation_token"), token);
  assert.equal(deliveredUrl.searchParams.get("token_hash"), expectedHash);
  assert.equal(deliveredUrl.searchParams.get("type"), "invite");
});

test("9. integrado: resendOwnerInvitation com createOwnerAuthLinkGenerator ativo substitui e gera novo link", async () => {
  const expectedUserId = "00000000-0000-4000-8000-000000000010";
  const newHash = "hash_resend_new_888";

  let sentEmailUrl = "";

  const mockEmailProvider: OwnerInvitationDispatchEmailProvider = {
    async sendEmail({ inviteUrl }) {
      sentEmailUrl = inviteUrl;
      return {
        ok: true,
        providerMessageId: "msg_resend_888",
      };
    },
  };

  const mockAuthAdmin: OwnerAuthAdminClientLike = {
    auth: {
      admin: {
        async generateLink() {
          return {
            data: {
              properties: {
                hashed_token: newHash,
                verification_type: "invite",
              },
              user: {
                id: expectedUserId,
                email: "resend@igreja.local",
              },
            },
            error: null,
          };
        },
      },
    },
  };

  const authGenerator = createOwnerAuthLinkGenerator({
    adminClient: mockAuthAdmin,
    mode: "verified_invite",
    expectedAuthUserId: expectedUserId,
  });

  const mockDbAdmin: PlatformDispatchAdminClientLike = {
    async rpc(fn) {
      if (fn === "platform_replace_church_owner_invitation_with_dispatch") {
        return {
          data: [
            {
              invitation_id: "00000000-0000-4000-8000-000000000820",
              church_id: "00000000-0000-4000-8000-000000000800",
              membership_id: "00000000-0000-4000-8000-000000000810",
              expires_at: new Date(Date.now() + 86400000).toISOString(),
              requires_password: true,
              attempt_id: "00000000-0000-4000-8000-000000000888",
            },
          ],
          error: null,
        };
      }
      if (fn === "platform_mark_owner_invitation_dispatch_in_flight") {
        return {
          data: true,
          error: null,
        };
      }
      if (fn === "platform_finalize_owner_invitation_dispatch") {
        return {
          data: [{ finalized: true, was_stale: false, rejection_reason: null }],
          error: null,
        };
      }
      return { data: null, error: null };
    },
  };

  const resendRes = await resendOwnerInvitation(
    {
      operator: testOperator,
      churchId: "00000000-0000-4000-8000-000000000800",
      membershipId: "00000000-0000-4000-8000-000000000810",
      invitedEmail: "resend@igreja.local",
      churchName: "Igreja Resend",
      displayName: "Pastor Resend",
      requiresPassword: true,
      invitedAuthUserId: expectedUserId,
    },
    {
      adminClient: mockDbAdmin,
      emailProvider: mockEmailProvider,
      authLinkGenerator: authGenerator,
    }
  );

  assert.equal(resendRes.ok, true);
  const deliveredUrl = new URL(sentEmailUrl);
  assert.equal(deliveredUrl.searchParams.get("token_hash"), newHash);
  assert.equal(deliveredUrl.searchParams.get("type"), "invite");
});

test("10. fluxo ponta a ponta: link com token_hash -> verifyOtp -> definicao de senha -> confirmacao -> aceite -> login", async () => {
  const { handleAcceptInvite } = await import("../src/app/api/auth/accept-invite/logic");
  const { NextRequest } = await import("next/server");
  const { TEAM_INVITATION_COOKIE } = await import("../src/lib/auth/team-invitation-token");

  const expectedUserId = "00000000-0000-4000-8000-000000000010";
  const userEmail = "pastor.titular@igreja.local";
  const invitationToken = createTeamInvitationToken();
  const generatedHash = "hash_otp_valid_999";
  const initialPassword = "NovaSenhaForte@2026!";

  // 1. Gerar link via adaptador em modo verified_invite
  const mockAuthAdmin: OwnerAuthAdminClientLike = {
    auth: {
      admin: {
        async generateLink(params) {
          assert.equal(params.email, userEmail);
          return {
            data: {
              properties: {
                hashed_token: generatedHash,
                verification_type: "invite",
              },
              user: {
                id: expectedUserId,
                email: userEmail,
              },
            },
            error: null,
          };
        },
      },
    },
  };

  const authGenerator = createOwnerAuthLinkGenerator({
    adminClient: mockAuthAdmin,
    mode: "verified_invite",
    expectedAuthUserId: expectedUserId,
  });

  const linkResult = await authGenerator({
    email: userEmail,
    requiresPassword: true,
    invitationToken,
    origin: "https://meuchamado.org",
    expectedAuthUserId: expectedUserId,
  });

  assert.notEqual(linkResult, null);
  const inviteUrl = new URL(linkResult!.inviteUrl);
  const tokenFromUrl = inviteUrl.searchParams.get("invitation_token")!;
  const hashFromUrl = inviteUrl.searchParams.get("token_hash")!;
  const typeFromUrl = inviteUrl.searchParams.get("type")!;

  assert.equal(tokenFromUrl, invitationToken);
  assert.equal(hashFromUrl, generatedHash);
  assert.equal(typeFromUrl, "invite");

  // 2. Simular o callback /auth/invite configurando os cookies correspondentes
  const cookiesMap = new Map<string, { value: string }>();
  cookiesMap.set(TEAM_INVITATION_COOKIE, { value: tokenFromUrl });
  cookiesMap.set("_mc_otp_hash", { value: hashFromUrl });
  cookiesMap.set("_mc_otp_type", { value: typeFromUrl });

  // 3. Simular cliente Supabase do usuário (autenticação via verifyOtp + updateUser)
  let activeSessionUser: { id: string; email: string } | null = null;
  let userPasswordStored = "";
  let verifyOtpCalled = false;
  let updateUserCalled = false;

  const mockSupabaseClient = {
    auth: {
      async verifyOtp(params: { token_hash: string; type: string }) {
        if (params.token_hash === generatedHash && params.type === "invite") {
          verifyOtpCalled = true;
          activeSessionUser = { id: expectedUserId, email: userEmail };
          return { error: null };
        }
        return { error: { code: "otp_expired", message: "Token inválido" } };
      },
      async getUser() {
        return {
          data: { user: activeSessionUser },
          error: null,
        };
      },
      async updateUser(attrs: { password?: string }) {
        updateUserCalled = true;
        if (attrs.password) {
          userPasswordStored = attrs.password;
        }
        return { error: null };
      },
    },
  };

  // 4. Mock administrativo do banco para o aceite
  let acquireAttemptCalled = false;
  let confirmAttemptCalled = false;
  let acceptInvitationCalled = false;

  const mockAdminDb = {
    from() {
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        async maybeSingle() {
          return {
            data: { invited_auth_user_id: expectedUserId },
            error: null,
          };
        },
      };
    },
    async rpc(fn: string) {
      if (fn === "get_team_invitation_state") {
        return {
          data: [{ requires_password: true }],
          error: null,
        };
      }
      if (fn === "platform_get_team_invitation_resumption_state") {
        return {
          data: [
            {
              can_resume: true,
              is_already_accepted: false,
              requires_password: true,
              password_state: "not_started",
              membership_id: "00000000-0000-4000-8000-000000000002",
              church_id: "00000000-0000-4000-8000-000000000001",
              church_name: "Igreja Central",
            },
          ],
          error: null,
        };
      }
      if (fn === "platform_acquire_initial_password_attempt") {
        acquireAttemptCalled = true;
        return {
          data: [
            {
              allowed: true,
              attempt_id: "00000000-0000-4000-8000-000000000088",
              state: "in_progress",
              rejection_reason: null,
            },
          ],
          error: null,
        };
      }
      if (fn === "platform_confirm_initial_password_attempt") {
        confirmAttemptCalled = true;
        return {
          data: [{ confirmed: true, state: "confirmed", rejection_reason: null }],
          error: null,
        };
      }
      if (fn === "accept_team_invitation") {
        acceptInvitationCalled = true;
        return {
          data: [
            {
              accepted_membership_id: "00000000-0000-4000-8000-000000000002",
              accepted_church_id: "00000000-0000-4000-8000-000000000001",
            },
          ],
          error: null,
        };
      }
      return { data: null, error: null };
    },
  };

  const req = new NextRequest("https://meuchamado.org/api/auth/accept-invite", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      origin: "https://meuchamado.org",
      host: "meuchamado.org",
    },
    body: JSON.stringify({
      displayName: "Pastor Titular",
      password: initialPassword,
    }),
  });

  const response = await handleAcceptInvite(req, {
    cookieStore: {
      get(name) {
        return cookiesMap.get(name);
      },
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    supabaseClient: mockSupabaseClient as any,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    adminClient: mockAdminDb as any,
  });

  assert.equal(response.status, 200);
  assert.equal(verifyOtpCalled, true);
  assert.equal(updateUserCalled, true);
  assert.equal(acquireAttemptCalled, true);
  assert.equal(confirmAttemptCalled, true);
  assert.equal(acceptInvitationCalled, true);
  assert.equal(userPasswordStored, initialPassword);

  // 5. Simulação de login posterior com a senha definida
  const simulateLogin = async (emailAttempt: string, passAttempt: string) => {
    if (emailAttempt === userEmail && passAttempt === userPasswordStored) {
      return { ok: true, user: activeSessionUser };
    }
    return { ok: false, error: "Invalid credentials" };
  };

  const loginSuccess = await simulateLogin(userEmail, initialPassword);
  assert.equal(loginSuccess.ok, true);

  const loginFailure = await simulateLogin(userEmail, "SenhaErrada!999");
  assert.equal(loginFailure.ok, false);
});

test("11. fluxo com sessao divergente: autenticado com usuario B tenta aceitar convite de A -> bloqueado com 403", async () => {
  const { handleAcceptInvite } = await import("../src/app/api/auth/accept-invite/logic");
  const { NextRequest } = await import("next/server");
  const { TEAM_INVITATION_COOKIE } = await import("../src/lib/auth/team-invitation-token");

  const expectedOwnerId = "00000000-0000-4000-8000-000000000010";
  const intruderUserId = "00000000-0000-4000-8000-000000000999";
  const invitationToken = createTeamInvitationToken();

  const cookiesMap = new Map<string, { value: string }>();
  cookiesMap.set(TEAM_INVITATION_COOKIE, { value: invitationToken });

  let updateUserCalled = false;
  let acceptCalled = false;

  const mockSupabaseClient = {
    auth: {
      async verifyOtp() {
        return { error: null };
      },
      async getUser() {
        return {
          data: { user: { id: intruderUserId, email: "intruso@outro.local" } },
          error: null,
        };
      },
      async updateUser() {
        updateUserCalled = true;
        return { error: null };
      },
    },
  };

  const mockAdminDb = {
    from() {
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        async maybeSingle() {
          return {
            data: { invited_auth_user_id: expectedOwnerId },
            error: null,
          };
        },
      };
    },
    async rpc(fn: string) {
      if (fn === "get_team_invitation_state") {
        return {
          data: [{ requires_password: true }],
          error: null,
        };
      }
      if (fn === "accept_team_invitation") {
        acceptCalled = true;
        return { data: null, error: null };
      }
      return { data: null, error: null };
    },
  };

  const req = new NextRequest("https://meuchamado.org/api/auth/accept-invite", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      origin: "https://meuchamado.org",
      host: "meuchamado.org",
    },
    body: JSON.stringify({
      displayName: "Intruso",
      password: "SenhaInvalida@123",
    }),
  });

  const response = await handleAcceptInvite(req, {
    cookieStore: {
      get(name) {
        return cookiesMap.get(name);
      },
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    supabaseClient: mockSupabaseClient as any,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    adminClient: mockAdminDb as any,
  });

  // Rejeita com 403 e proíbe qualquer mutação de senha ou aceite
  assert.equal(response.status, 403);
  assert.equal(updateUserCalled, false);
  assert.equal(acceptCalled, false);
});
