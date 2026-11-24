import test from "node:test";
import assert from "node:assert";
import { renderNotificationTemplate } from "../src/lib/notifications/templates";
import {
  calculateNotificationIdempotencyKey,
  dispatchTransactionalNotification,
} from "../src/lib/notifications/service";
import type { NotificationPayload } from "../src/lib/notifications/types";

test("Notificações: 1. Renderiza template de boas-vindas com nome e igreja", () => {
  const payload: NotificationPayload = {
    churchId: "c-1",
    churchName: "Igreja Central",
    type: "visitor_welcome",
    channel: "email",
    recipient: {
      name: "Lucas Pereira",
      email: "lucas@example.com",
    },
    data: {},
  };

  const rendered = renderNotificationTemplate(payload);
  assert.ok(rendered.subject.includes("Igreja Central"));
  assert.ok(rendered.text.includes("Lucas Pereira"));
  assert.ok(rendered.html.includes("Igreja Central"));
});

test("Notificações: 2. Renderiza lembrete de escala com dados do ministério", () => {
  const payload: NotificationPayload = {
    churchId: "c-1",
    churchName: "Igreja Monte Sião",
    type: "scale_reminder",
    channel: "email",
    recipient: {
      name: "Mariana Santos",
      email: "mariana@example.com",
    },
    data: {
      ministryName: "Louvor",
      eventDate: "2026-10-25",
      eventTime: "19:00",
    },
  };

  const rendered = renderNotificationTemplate(payload);
  assert.ok(rendered.subject.includes("Louvor"));
  assert.ok(rendered.text.includes("19:00"));
  assert.ok(rendered.html.includes("Mariana Santos"));
});

test("Notificações: 3. Chave de idempotência é determinística e imutável para mesmo payload", () => {
  const payload: NotificationPayload = {
    churchId: "c-1",
    churchName: "Igreja Vida",
    type: "next_step_assigned",
    channel: "email",
    recipient: {
      name: "Carlos",
      email: "carlos@example.com",
    },
    data: {
      stepTitle: "Participar do Curso de Batismo",
    },
  };

  const key1 = calculateNotificationIdempotencyKey(payload);
  const key2 = calculateNotificationIdempotencyKey(payload);
  assert.strictEqual(key1, key2);
  assert.strictEqual(key1.length, 32);
});

test("Notificações: 4. Rejeita disparo com e-mail inválido", async () => {
  const payload: NotificationPayload = {
    churchId: "c-1",
    churchName: "Igreja Graça",
    type: "visitor_welcome",
    channel: "email",
    recipient: {
      name: "Sem Email",
      email: "invalid-email-address",
    },
    data: {},
  };

  const result = await dispatchTransactionalNotification(payload);
  assert.strictEqual(result.success, false);
  assert.ok(result.error?.includes("e-mail"));
});

test("Notificações: 5. Modo dry-run executa com sucesso sem chamadas de rede", async () => {
  const payload: NotificationPayload = {
    churchId: "c-1",
    churchName: "Igreja Aliança",
    type: "visitor_welcome",
    channel: "email",
    recipient: {
      name: "Aline",
      email: "aline@example.com",
    },
    data: {},
  };

  const result = await dispatchTransactionalNotification(payload, { isDryRun: true });
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.recipientEmail, "aline@example.com");
  assert.ok(result.idempotencyKey);
});

test("Notificações: 6. Modo live sem chaves de API falha graciosamente com erro sanitizado", async () => {
  const payload: NotificationPayload = {
    churchId: "c-1",
    churchName: "Igreja Aliança",
    type: "visitor_welcome",
    channel: "email",
    recipient: {
      name: "Aline",
      email: "aline@example.com",
    },
    data: {},
  };

  // Sem passar apiKey
  const result = await dispatchTransactionalNotification(payload, {
    isDryRun: false,
    apiKey: "",
    fromEmail: "",
  });
  assert.strictEqual(result.success, false);
  assert.ok(result.error?.includes("Credenciais"));
});

test("Notificações: 7. Comunicados segmentados filtram apenas visitantes consentidos e registram dry-run", async () => {
  const { sendSegmentedCommunicationAction } = await import("../src/app/comunicacao/actions");

  const logged: any[] = [];
  const mockSupabase: any = {
    from: (table: string) => {
      if (table === "person_contact_consents") {
        return {
          select: () => ({
            eq: () => ({
              eq: async () => ({
                data: [{ person_id: "p-consented", status: "granted" }],
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "people") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                in: async () => ({
                  data: [
                    {
                      id: "p-consented",
                      full_name: "Visitante Autorizado",
                      email: "visitante@example.com",
                    },
                  ],
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (table === "churches") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { name: "Paz Mogi" }, error: null }),
            }),
          }),
        };
      }
      if (table === "notification_logs") {
        return {
          insert: async (payload: any) => {
            logged.push(payload);
            return { error: null };
          },
        };
      }
      return {};
    },
  };

  const res = await sendSegmentedCommunicationAction(
    {
      segment: "consented_visitors",
      subject: "Culto Especial de Boas-Vindas",
      message: "Será uma alegria receber você neste domingo às 18h.",
    },
    {
      supabaseClient: mockSupabase,
      contextResult: {
        ok: true,
        context: {
          churchId: "church-1",
          authUserId: "u-1",
          personId: "p-admin",
          role: "pastor",
          displayName: "Pastor",
          email: "pastor@example.com",
          membershipId: "m-1",
        },
      },
      revalidate: () => {},
      isDryRun: true,
    },
  );

  assert.strictEqual(res.success, true);
  assert.strictEqual(res.sentCount, 1);
  assert.strictEqual(logged.length, 1);
  assert.strictEqual(logged[0]?.status, "queued");
});
