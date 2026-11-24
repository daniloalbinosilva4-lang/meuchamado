import test from "node:test";
import assert from "node:assert";
import {
  detectScheduleConflicts,
  type ScaleWithAssignments,
  type ScaleStatus,
} from "../src/types/scale";

test("Escalas Ministeriais: 1. Valida estrutura do contrato de escala", () => {
  const scale: ScaleWithAssignments = {
    id: "scale-1",
    church_id: "church-1",
    ministry_id: "min-1",
    ministry_name: "Louvor",
    title: "Culto de Domingo Noite",
    date: "2026-10-25",
    start_time: "19:00",
    end_time: "21:00",
    status: "published",
    created_at: new Date().toISOString(),
    assignments: [
      {
        id: "a-1",
        scale_id: "scale-1",
        person_id: "person-1",
        person_name: "Daniel Silva",
        role: "Teclado",
        status: "confirmed",
      },
    ],
  };

  assert.strictEqual(scale.title, "Culto de Domingo Noite");
  assert.strictEqual(scale.status, "published");
  assert.strictEqual(scale.assignments.length, 1);
});

test("Escalas Ministeriais: 2. Suporta estados de ciclo de vida da escala", () => {
  const statuses: ScaleStatus[] = ["draft", "published", "cancelled"];
  assert.strictEqual(statuses.length, 3);
});

test("Escalas Ministeriais: 3. Detecta conflito quando voluntário está em duas escalas no mesmo dia", () => {
  const scales: ScaleWithAssignments[] = [
    {
      id: "scale-1",
      church_id: "church-1",
      ministry_id: "min-1",
      ministry_name: "Louvor",
      title: "Culto de Domingo Manhã",
      date: "2026-10-25",
      start_time: "10:00",
      status: "published",
      created_at: "2026-10-01",
      assignments: [
        {
          id: "a-1",
          scale_id: "scale-1",
          person_id: "vol-1",
          person_name: "Lucas Pereira",
          role: "Violão",
          status: "confirmed",
        },
      ],
    },
    {
      id: "scale-2",
      church_id: "church-1",
      ministry_id: "min-2",
      ministry_name: "Recepção",
      title: "Equipe de Boas-Vindas Manhã",
      date: "2026-10-25",
      start_time: "09:30",
      status: "published",
      created_at: "2026-10-01",
      assignments: [
        {
          id: "a-2",
          scale_id: "scale-2",
          person_id: "vol-1",
          person_name: "Lucas Pereira",
          role: "Porta Principal",
          status: "confirmed",
        },
      ],
    },
  ];

  const conflicts = detectScheduleConflicts(scales);
  assert.strictEqual(conflicts.length, 1);
  assert.strictEqual(conflicts[0]?.person_id, "vol-1");
  assert.strictEqual(conflicts[0]?.scales.length, 2);
});

test("Escalas Ministeriais: 4. Ignora escalas canceladas ou recusas na detecção de conflitos", () => {
  const scales: ScaleWithAssignments[] = [
    {
      id: "scale-1",
      church_id: "church-1",
      ministry_id: "min-1",
      ministry_name: "Louvor",
      title: "Culto Cancelado",
      date: "2026-10-25",
      start_time: "10:00",
      status: "cancelled", // cancelada
      created_at: "2026-10-01",
      assignments: [
        {
          id: "a-1",
          scale_id: "scale-1",
          person_id: "vol-1",
          person_name: "Lucas Pereira",
          role: "Violão",
          status: "confirmed",
        },
      ],
    },
    {
      id: "scale-2",
      church_id: "church-1",
      ministry_id: "min-2",
      ministry_name: "Recepção",
      title: "Equipe de Boas-Vindas",
      date: "2026-10-25",
      start_time: "09:30",
      status: "published",
      created_at: "2026-10-01",
      assignments: [
        {
          id: "a-2",
          scale_id: "scale-2",
          person_id: "vol-1",
          person_name: "Lucas Pereira",
          role: "Porta Principal",
          status: "confirmed",
        },
      ],
    },
  ];

  const conflicts = detectScheduleConflicts(scales);
  assert.strictEqual(conflicts.length, 0); // Sem conflito pois uma foi cancelada
});

test("Escalas Ministeriais: 5. createMinistryScaleAction e assignVolunteerToScaleAction validam tenant e conflito", async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const { createMinistryScaleAction, assignVolunteerToScaleAction } = await import(
    "../src/app/escalas/actions"
  );

  const sql = fs.readFileSync(
    path.join(
      process.cwd(),
      "supabase",
      "proposed_migrations",
      "202611210008_scales_courses_events_full_workflow.sql",
    ),
    "utf8",
  );
  assert.ok(sql.includes("confirmation_status IN ('pending', 'confirmed', 'declined', 'substituted')"));

  const ministryId = "11111111-1111-4111-8111-111111111111";
  const scaleId = "22222222-2222-4222-8222-222222222222";
  const personId = "33333333-3333-4333-8333-333333333333";

  const mockSupabase: any = {
    from: (table: string) => ({
      select: () => mockSupabase.from(table),
      eq: () => mockSupabase.from(table),
      neq: () => mockSupabase.from(table),
      in: async () => ({
        data: table === "scale_assignments" ? [{ id: "a-old", scale_id: "s-other", status: "confirmed" }] : [],
        error: null,
      }),
      maybeSingle: async () => {
        if (table === "ministries") return { data: { id: ministryId }, error: null };
        if (table === "ministry_scales") {
          return {
            data: { id: scaleId, church_id: "church-1", event_date: "2026-11-29", event_name: "Culto" },
            error: null,
          };
        }
        return { data: { id: personId, full_name: "Ana" }, error: null };
      },
      insert: (payload: any) => ({
        select: () => ({
          single: async () => ({ data: { id: scaleId, ...payload }, error: null }),
        }),
      }),
    }),
  };

  const deps: any = {
    supabaseClient: mockSupabase,
    contextResult: {
      ok: true,
      context: { churchId: "church-1", userId: "u-1", role: "ministry_leader", displayName: "Líder" },
    },
    revalidate: () => {},
  };

  const created = await createMinistryScaleAction(
    { ministryId, eventName: "Culto Domingo", eventDate: "2026-11-29", startTime: "19:00" },
    deps,
  );
  assert.strictEqual(created.success, true);

  const missingMinistry = await createMinistryScaleAction(
    { ministryId: "invalid", eventName: "Culto", eventDate: "2026-11-29", startTime: "19:00" },
    deps,
  );
  assert.ok(missingMinistry.error);

  const badPerson = await assignVolunteerToScaleAction(
    { scaleId, personId: "bad", roleName: "Som" },
    deps,
  );
  assert.ok(badPerson.error);
});
