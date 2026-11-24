import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { createClient } from "@supabase/supabase-js";

const ROOT = path.resolve(__dirname, "..");
const AUTH_FILE = path.join(ROOT, ".vercel", ".preview-auth.json");

let authConfig: Record<string, string> = {};
if (fs.existsSync(AUTH_FILE)) {
  try {
    authConfig = JSON.parse(fs.readFileSync(AUTH_FILE, "utf-8"));
  } catch (err: unknown) {
    console.error("Aviso:", (err as Error).message);
  }
}

const STAGING_URL = process.env.STAGING_SUPABASE_URL || authConfig.stagingUrl || "https://shdtswqrwrqyzrcvwcgu.supabase.co";
const STAGING_ANON_KEY = process.env.STAGING_SUPABASE_ANON_KEY || authConfig.stagingAnonKey || "";

const supabase = createClient(STAGING_URL, STAGING_ANON_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const churchId = "91b66075-0300-461f-a731-4f2f337f8332"; // Teste Church
const personId = "9c9aa311-4612-4186-899b-8321857f0f05"; // Leonardo Casagrande

async function benchmark() {
  console.log("=== MEDIÇÃO OTIMIZADA DE DESEMPENHO REAL ===");

  // Listagem de Pessoas (/pessoas) Otimizada
  console.log("\n--- 2. Listagem de Pessoas (/pessoas) ---");
  const t0_pessoas_opt = performance.now();
  
  // Fase 1: People
  const { data: peopleData } = await supabase
    .from("people")
    .select("id, full_name, email, phone, situation, city, created_at, photo_url")
    .eq("church_id", churchId)
    .neq("situation", "archived")
    .order("full_name", { ascending: true });
  const pIds = (peopleData || []).map((p) => p.id);

  // Fase 2: Paralelização total (Journeys, Events, NextSteps, Milestones, EventTypes, Results)
  const pathsToSign = Array.from(new Set((peopleData || []).map(p => p.photo_url).filter((url): url is string => Boolean(url))));
  
  await Promise.all([
    // Storage signing (se houver)
    pathsToSign.length > 0
      ? supabase.storage.from("profile-photos").createSignedUrls(pathsToSign, 3600)
      : Promise.resolve({ data: [] }),
    // Jornadas
    supabase
      .from("person_journeys")
      .select("person_id, current_milestone_id, responsible_person_id, status")
      .eq("church_id", churchId)
      .in("person_id", pIds)
      .in("status", ["not_started", "active", "paused"]),
    // Eventos
    supabase
      .from("journey_events")
      .select("person_id, title, occurred_at, event_type_id")
      .eq("church_id", churchId)
      .in("person_id", pIds)
      .eq("status", "valid")
      .order("occurred_at", { ascending: false }),
    // Próximos Passos
    supabase
      .from("next_steps")
      .select("person_id, title, priority, created_at, responsible_person_id")
      .eq("church_id", churchId)
      .in("person_id", pIds)
      .in("status", ["pending", "in_progress"])
      .order("created_at", { ascending: false }),
    // Marcos ativos
    supabase
      .from("journey_milestones")
      .select("id, display_name")
      .eq("is_active", true),
    // Tipos de evento
    supabase
      .from("journey_event_types")
      .select("id, internal_key")
      .eq("is_active", true),
    // Resultados de dons
    supabase
      .from("results")
      .select("person_id")
      .eq("church_id", churchId)
      .in("person_id", pIds),
  ]);

  const t1_pessoas_opt = performance.now();
  console.log(`Pessoas (Otimizado em 2 fases paralelas + Resultados): ${(t1_pessoas_opt - t0_pessoas_opt).toFixed(2)} ms`);

  // Detalhe de Pessoa (/pessoas/[id]) Otimizado em 2 fases paralelas
  console.log("\n--- 3. Detalhe de Pessoa (/pessoas/[id]) Otimizado ---");
  const t0_detail = performance.now();

  // Stage 1: Parallel
  const [personRes, _churchRes, journeyRes, _eventsRes, _nextStepsRes, _resultsRes, _ministriesRes, leaderMembershipsRes] = await Promise.all([
    supabase.from("people").select("id, church_id, full_name, email, phone, city, state, situation, created_at, photo_url").eq("id", personId).eq("church_id", churchId).maybeSingle(),
    supabase.from("churches").select("name").eq("id", churchId).maybeSingle(),
    supabase.from("person_journeys").select("id, journey_model_id, current_milestone_id, responsible_person_id, status, progress_percent").eq("church_id", churchId).eq("person_id", personId).in("status", ["not_started", "active", "paused", "completed"]).limit(1).maybeSingle(),
    supabase.from("journey_events").select("id, title, description, occurred_at, event_type_id, metadata").eq("church_id", churchId).eq("person_id", personId).eq("status", "valid").order("occurred_at", { ascending: false }),
    supabase.from("next_steps").select("id, title, description, reason, priority, due_at, status, created_at, started_at, completed_at, cancelled_at, cancellation_reason, responsible_person_id").eq("church_id", churchId).eq("person_id", personId).order("created_at", { ascending: false }),
    supabase.from("results").select("scores, top_gifts, created_at").eq("person_id", personId).eq("church_id", churchId).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("ministry_memberships").select("id, ministry_id, role, joined_at, ministries(name, is_active)").eq("person_id", personId).eq("church_id", churchId).eq("status", "active").order("joined_at", { ascending: false }),
    supabase.from("church_memberships").select("id, person_id, role").eq("church_id", churchId).eq("status", "active").not("accepted_at", "is", null).not("person_id", "is", null).in("role", ["owner", "administrator", "pastor", "leader", "discipler", "cell_leader"]),
  ]);

  const pData = personRes.data;
  const jData = journeyRes.data;
  const lMemberships = (leaderMembershipsRes.data || []) as Array<{ person_id: string }>;
  const lPersonIds = jData ? Array.from(new Set(lMemberships.map(m => m.person_id))) : [];

  // Stage 2: Parallel
  await Promise.all([
    pData?.photo_url ? supabase.storage.from("profile-photos").createSignedUrl(pData.photo_url, 3600) : Promise.resolve({ data: null }),
    lPersonIds.length > 0 ? supabase.from("people").select("id, full_name, preferred_name, situation").eq("church_id", churchId).in("id", lPersonIds).neq("situation", "archived") : Promise.resolve({ data: [] }),
    jData ? supabase.from("journey_milestones").select("id, display_name, position, internal_key, is_active").eq("journey_model_id", jData.journey_model_id).eq("is_active", true).order("position", { ascending: true }) : Promise.resolve({ data: [] }),
    jData ? supabase.from("person_journey_milestones").select("milestone_id, status, started_at, completed_at").eq("person_journey_id", jData.id) : Promise.resolve({ data: [] }),
  ]);

  const t1_detail = performance.now();
  console.log(`Detalhe de Pessoa (Otimizado em 2 fases): ${(t1_detail - t0_detail).toFixed(2)} ms`);
}

benchmark().catch(console.error);
