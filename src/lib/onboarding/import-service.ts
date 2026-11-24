import {
  createEmptyOnboardingPayload,
  type OnboardingDraftPayload,
  type OnboardingImportSummary,
  type OnboardingPersonRow,
  type OnboardingRoleType,
} from "./types";
import {
  isValidEmailFormat,
  normalizeLookupKey,
  normalizePhoneDigits,
  sanitizeDraftPayload,
  validateFlexibleOnboardingPayload,
} from "./validation";

export type OnboardingAdminQueryBuilder = {
  select: (columns?: string) => OnboardingAdminQueryBuilder;
  insert: (values: unknown) => OnboardingAdminQueryBuilder;
  update: (values: Record<string, unknown>) => OnboardingAdminQueryBuilder;
  eq: (column: string, value: unknown) => OnboardingAdminQueryBuilder;
  neq: (column: string, value: unknown) => OnboardingAdminQueryBuilder;
  in: (column: string, values: unknown[]) => OnboardingAdminQueryBuilder;
  order: (
    column: string,
    options?: { ascending?: boolean },
  ) => OnboardingAdminQueryBuilder;
  limit: (count: number) => OnboardingAdminQueryBuilder;
  maybeSingle: () => PromiseLike<{
    data?: unknown;
    error?: { message?: string; code?: string } | null;
  }>;
  single: () => PromiseLike<{
    data?: unknown;
    error?: { message?: string; code?: string } | null;
  }>;
  then: <TResult1 = { data?: unknown; error?: { message?: string; code?: string } | null }>(
    onfulfilled?:
      | ((value: {
          data?: unknown;
          error?: { message?: string; code?: string } | null;
        }) => TResult1 | PromiseLike<TResult1>)
      | null,
  ) => PromiseLike<TResult1>;
};

export type OnboardingAdminClientLike = {
  from: (table: string) => OnboardingAdminQueryBuilder;
};

type DbChurchRow = {
  id: string;
  name: string;
  short_name?: string | null;
  city?: string | null;
  state?: string | null;
  small_group_term?: string | null;
  settings?: Record<string, unknown> | null;
};

type DbMinistryRow = {
  id: string;
  name: string;
  description?: string | null;
  is_active?: boolean;
};

type DbLifeRow = {
  id: string;
  name: string;
  neighborhood?: string | null;
  meeting_day?: string | null;
  meeting_time?: string | null;
  leader_person_id?: string | null;
  co_leader_person_id?: string | null;
  host_name?: string | null;
  address?: string | null;
  is_active?: boolean;
};

type DbPersonRow = {
  id: string;
  full_name: string;
  preferred_name?: string | null;
  email?: string | null;
  phone?: string | null;
  birth_date?: string | null;
  city?: string | null;
  state?: string | null;
  situation?: string | null;
  origin?: string | null;
  email_normalized?: string | null;
  phone_normalized?: string | null;
  metadata?: Record<string, unknown> | null;
};

function mapRoleToSituationAndOrigin(roleType: OnboardingRoleType): {
  situation: "active" | "member" | "visitor";
  origin: "manual" | "visitor";
} {
  if (roleType === "visitor") {
    return { situation: "visitor", origin: "visitor" };
  }
  if (roleType === "pastor" || roleType === "leader" || roleType === "coordinator") {
    return { situation: "active", origin: "manual" };
  }
  return { situation: "member", origin: "manual" };
}

function mapPersonMetadataRoleToOnboardingRole(
  person: DbPersonRow,
): OnboardingRoleType {
  const metaRole = person.metadata?.onboarding_role;
  if (
    metaRole === "pastor" ||
    metaRole === "leader" ||
    metaRole === "coordinator" ||
    metaRole === "member" ||
    metaRole === "visitor"
  ) {
    return metaRole;
  }
  if (person.situation === "visitor") return "visitor";
  if (person.situation === "active") return "leader";
  return "member";
}

/**
 * Carrega o rascunho salvo no link ou monta estado inicial a partir dos dados já
 * cadastrados da igreja no banco (sem duplicar).
 */
export async function loadInitialOnboardingPayloadForChurch(
  admin: OnboardingAdminClientLike,
  churchId: string,
  savedDraftPayload: unknown,
): Promise<OnboardingDraftPayload> {
  const { data: churchData } = await admin
    .from("churches")
    .select("id, name, short_name, city, state, small_group_term, settings")
    .eq("id", churchId)
    .maybeSingle();

  const church = (churchData as DbChurchRow | null) ?? null;
  const settings =
    church?.settings && typeof church.settings === "object" ? church.settings : {};

  const fallbackChurch = {
    name: church?.name ?? "",
    shortName: church?.short_name ?? "",
    city: church?.city ?? "",
    state: church?.state ?? "",
    smallGroupTerm: church?.small_group_term ?? "Pequeno Grupo",
    phone:
      typeof settings.onboarding_phone === "string"
        ? settings.onboarding_phone
        : "",
    notes:
      typeof settings.onboarding_notes === "string"
        ? settings.onboarding_notes
        : "",
  };

  if (
    savedDraftPayload &&
    typeof savedDraftPayload === "object" &&
    Object.keys(savedDraftPayload as Record<string, unknown>).length > 0
  ) {
    return sanitizeDraftPayload(savedDraftPayload, fallbackChurch);
  }

  const [ministriesRes, lifesRes, peopleRes] = await Promise.all([
    admin
      .from("ministries")
      .select("id, name, description, is_active")
      .eq("church_id", churchId)
      .order("name", { ascending: true }),
    admin
      .from("lifes")
      .select("id, name, neighborhood, meeting_day, meeting_time, leader_person_id, co_leader_person_id, host_name, address, is_active")
      .eq("church_id", churchId)
      .order("name", { ascending: true }),
    admin
      .from("people")
      .select("id, full_name, preferred_name, email, phone, birth_date, city, state, situation, origin, metadata")
      .eq("church_id", churchId)
      .neq("situation", "archived")
      .order("created_at", { ascending: true })
      .limit(300),
  ]);

  const dbMinistries = ((ministriesRes.data as DbMinistryRow[] | null) ?? []).filter(
    (m) => m.is_active !== false,
  );
  const dbLifes = ((lifesRes.data as DbLifeRow[] | null) ?? []).filter(
    (l) => l.is_active !== false,
  );
  const dbPeople = (peopleRes.data as DbPersonRow[] | null) ?? [];

  const personById = new Map(dbPeople.map((p) => [p.id, p]));
  const lifeById = new Map(dbLifes.map((l) => [l.id, l]));
  const ministryById = new Map(dbMinistries.map((m) => [m.id, m]));

  // Carregar vínculos existentes de life_members e ministry_memberships
  const lifeIds = dbLifes.map((l) => l.id);
  const [lifeMembersRes, ministryMembersRes] = await Promise.all([
    lifeIds.length > 0
      ? admin
          .from("life_members")
          .select("life_id, person_id")
          .in("life_id", lifeIds)
      : Promise.resolve({ data: [] }),
    admin
      .from("ministry_memberships")
      .select("ministry_id, person_id")
      .eq("church_id", churchId)
      .eq("status", "active"),
  ]);

  const lifeNameByPerson = new Map<string, string>();
  for (const row of (lifeMembersRes.data as Array<{ life_id: string; person_id: string }> | null) ?? []) {
    const life = lifeById.get(row.life_id);
    if (life && !lifeNameByPerson.has(row.person_id)) {
      lifeNameByPerson.set(row.person_id, life.name);
    }
  }

  const ministriesByPerson = new Map<string, string[]>();
  for (const row of (ministryMembersRes.data as Array<{ ministry_id: string; person_id: string }> | null) ?? []) {
    const min = ministryById.get(row.ministry_id);
    if (!min) continue;
    const list = ministriesByPerson.get(row.person_id) ?? [];
    if (!list.includes(min.name)) list.push(min.name);
    ministriesByPerson.set(row.person_id, list);
  }

  const base = createEmptyOnboardingPayload(fallbackChurch);
  base.ministries = dbMinistries.map((m) => ({
    id: m.id,
    name: m.name,
    description: m.description ?? "",
    journeyCriteria: "",
  }));
  base.lifes = dbLifes.map((l) => {
    const leader = l.leader_person_id ? personById.get(l.leader_person_id) : null;
    const coLeader = l.co_leader_person_id ? personById.get(l.co_leader_person_id) : null;
    return {
      id: l.id,
      name: l.name,
      neighborhood: l.neighborhood ?? "",
      meetingDay: l.meeting_day ?? "",
      meetingTime: l.meeting_time ?? "",
      leaderName: leader?.full_name ?? "",
      leaderEmail: leader?.email ?? "",
      coLeaderName: coLeader?.full_name ?? "",
      hostName: l.host_name ?? "",
      address: l.address ?? "",
    };
  });
  base.people = dbPeople.map<OnboardingPersonRow>((p) => ({
    id: p.id,
    fullName: p.full_name,
    preferredName: p.preferred_name ?? "",
    roleType: mapPersonMetadataRoleToOnboardingRole(p),
    email: p.email ?? "",
    phone: p.phone ?? "",
    birthDate: p.birth_date ?? "",
    city: p.city ?? "",
    state: p.state ?? "",
    lifeName: lifeNameByPerson.get(p.id) ?? "",
    ministryNames: ministriesByPerson.get(p.id) ?? [],
    notes:
      typeof p.metadata?.onboarding_notes === "string"
        ? p.metadata.onboarding_notes
        : "",
  }));

  return base;
}

/**
 * Executa importação idempotente de Igreja, Ministérios, Lifes, Pessoas e Vínculos
 * estritamente isolada no `churchId` autorizado pelo token.
 */
export async function executeIdempotentChurchOnboardingImport(
  admin: OnboardingAdminClientLike,
  churchId: string,
  rawPayload: unknown,
): Promise<{
  summary: OnboardingImportSummary;
  normalizedPayload: OnboardingDraftPayload;
}> {
  const { data: churchData, error: churchFetchError } = await admin
    .from("churches")
    .select("id, name, short_name, city, state, small_group_term, settings")
    .eq("id", churchId)
    .maybeSingle();

  if (churchFetchError || !churchData) {
    throw new Error("Igreja vinculada ao link de onboarding não encontrada.");
  }

  const currentChurch = churchData as DbChurchRow;
  const validation = validateFlexibleOnboardingPayload(rawPayload, {
    name: currentChurch.name,
    shortName: currentChurch.short_name ?? "",
    city: currentChurch.city ?? "",
    state: currentChurch.state ?? "",
    smallGroupTerm: currentChurch.small_group_term ?? "Pequeno Grupo",
  });
  const payload = validation.normalized;
  const nowIso = new Date().toISOString();

  // 1. Atualizar dados da Igreja preservando settings anteriores
  const nextSettings: Record<string, unknown> = {
    ...(currentChurch.settings && typeof currentChurch.settings === "object"
      ? currentChurch.settings
      : {}),
    last_onboarded_at: nowIso,
  };
  if (payload.church.phone) {
    nextSettings.onboarding_phone = payload.church.phone;
  }
  if (payload.church.notes) {
    nextSettings.onboarding_notes = payload.church.notes;
  }

  const { error: churchUpdateError } = await admin
    .from("churches")
    .update({
      name: payload.church.name.length >= 2 ? payload.church.name : currentChurch.name,
      short_name: payload.church.shortName || currentChurch.short_name || null,
      city: payload.church.city || currentChurch.city || null,
      state: payload.church.state || currentChurch.state || null,
      small_group_term:
        payload.church.smallGroupTerm ||
        currentChurch.small_group_term ||
        "Pequeno Grupo",
      settings: nextSettings,
      updated_at: nowIso,
    })
    .eq("id", churchId);

  if (churchUpdateError) {
    throw new Error(
      churchUpdateError.message || "Falha ao atualizar os dados da igreja.",
    );
  }

  // 2. Garantir todos os Ministérios (incluindo os referenciados por pessoas)
  const ministryRowsToEnsure = [...payload.ministries];
  const ministryKeys = new Set(
    ministryRowsToEnsure.map((m) => normalizeLookupKey(m.name)),
  );
  for (const person of payload.people) {
    for (const minName of person.ministryNames) {
      const key = normalizeLookupKey(minName);
      if (key && !ministryKeys.has(key)) {
        ministryKeys.add(key);
        ministryRowsToEnsure.push({
          id: `auto_min_${key}`,
          name: minName,
          description: "",
          journeyCriteria: "",
        });
      }
    }
  }

  const { data: existingMinistriesRaw } = await admin
    .from("ministries")
    .select("id, name, description, is_active")
    .eq("church_id", churchId);

  const existingMinistries = (existingMinistriesRaw as DbMinistryRow[] | null) ?? [];
  const ministryByLower = new Map<string, DbMinistryRow>();
  const ministryByNorm = new Map<string, DbMinistryRow>();
  for (const m of existingMinistries) {
    ministryByLower.set(m.name.trim().toLowerCase(), m);
    ministryByNorm.set(normalizeLookupKey(m.name), m);
  }

  let ministriesCreated = 0;
  let ministriesUpdated = 0;

  for (const row of ministryRowsToEnsure) {
    const trimmedName = row.name.trim();
    if (!trimmedName) continue;
    const match =
      ministryByLower.get(trimmedName.toLowerCase()) ??
      ministryByNorm.get(normalizeLookupKey(trimmedName));

    if (match) {
      const nextDesc = row.description || match.description || null;
      await admin
        .from("ministries")
        .update({
          description: nextDesc,
          is_active: true,
          updated_at: nowIso,
        })
        .eq("id", match.id)
        .eq("church_id", churchId);
      ministriesUpdated += 1;
    } else {
      const { data: insertedMinistry, error: minInsertErr } = await admin
        .from("ministries")
        .insert({
          church_id: churchId,
          name: trimmedName,
          description: row.description || null,
          is_active: true,
          created_at: nowIso,
          updated_at: nowIso,
        })
        .select("id, name, description, is_active")
        .single();

      if (!minInsertErr && insertedMinistry) {
        const created = insertedMinistry as DbMinistryRow;
        ministryByLower.set(created.name.trim().toLowerCase(), created);
        ministryByNorm.set(normalizeLookupKey(created.name), created);
        ministriesCreated += 1;
      }
    }
  }

  // 3. Garantir Pessoas (idempotente por e-mail normalizado -> telefone -> nome completo)
  const { data: existingPeopleRaw } = await admin
    .from("people")
    .select("id, full_name, preferred_name, email, phone, birth_date, city, state, situation, origin, email_normalized, phone_normalized, metadata")
    .eq("church_id", churchId)
    .neq("situation", "archived");

  const existingPeople = (existingPeopleRaw as DbPersonRow[] | null) ?? [];
  const peopleByEmail = new Map<string, DbPersonRow>();
  const peopleByPhone = new Map<string, DbPersonRow>();
  const peopleByName = new Map<string, DbPersonRow>();

  const indexPerson = (p: DbPersonRow) => {
    const emailKey =
      (p.email_normalized ?? (p.email ? p.email.trim().toLowerCase() : "")) || "";
    const phoneKey =
      (p.phone_normalized ?? normalizePhoneDigits(p.phone)) || "";
    const nameKey = normalizeLookupKey(p.full_name);

    if (emailKey) peopleByEmail.set(emailKey, p);
    if (phoneKey.length >= 8) peopleByPhone.set(phoneKey, p);
    if (nameKey) peopleByName.set(nameKey, p);
  };

  existingPeople.forEach(indexPerson);

  let peopleCreated = 0;
  let peopleUpdated = 0;
  const resolvedPersonIdByInputId = new Map<string, string>();

  for (const person of payload.people) {
    const cleanEmail = isValidEmailFormat(person.email)
      ? person.email.trim().toLowerCase()
      : "";
    const phoneDigits = normalizePhoneDigits(person.phone);
    const nameKey = normalizeLookupKey(person.fullName);

    const existingMatch =
      (cleanEmail ? peopleByEmail.get(cleanEmail) : undefined) ??
      (phoneDigits.length >= 8 ? peopleByPhone.get(phoneDigits) : undefined) ??
      (nameKey ? peopleByName.get(nameKey) : undefined);

    const mapped = mapRoleToSituationAndOrigin(person.roleType);
    const nextMeta = {
      ...(existingMatch?.metadata && typeof existingMatch.metadata === "object"
        ? existingMatch.metadata
        : {}),
      onboarding_role: person.roleType,
      ...(person.notes ? { onboarding_notes: person.notes } : {}),
      seeded_via_onboarding: true,
      onboarded_at: nowIso,
    };

    if (existingMatch) {
      const updateFields: Record<string, unknown> = {
        preferred_name:
          person.preferredName || existingMatch.preferred_name || null,
        email: cleanEmail || existingMatch.email || null,
        phone: person.phone || existingMatch.phone || null,
        birth_date: person.birthDate || existingMatch.birth_date || null,
        city: person.city || existingMatch.city || payload.church.city || null,
        state:
          person.state || existingMatch.state || payload.church.state || null,
        metadata: nextMeta,
        updated_at: nowIso,
      };

      const { data: updatedRow } = await admin
        .from("people")
        .update(updateFields)
        .eq("id", existingMatch.id)
        .eq("church_id", churchId)
        .select("id, full_name, preferred_name, email, phone, birth_date, city, state, situation, origin, email_normalized, phone_normalized, metadata")
        .maybeSingle();

      const resolved = (updatedRow as DbPersonRow | null) ?? existingMatch;
      indexPerson(resolved);
      resolvedPersonIdByInputId.set(person.id, resolved.id);
      peopleUpdated += 1;
    } else {
      const { data: insertedRow, error: personInsertError } = await admin
        .from("people")
        .insert({
          church_id: churchId,
          full_name: person.fullName,
          preferred_name: person.preferredName || null,
          email: cleanEmail || null,
          phone: person.phone || null,
          birth_date: person.birthDate || null,
          city: person.city || payload.church.city || null,
          state: person.state || payload.church.state || null,
          origin: mapped.origin,
          situation: mapped.situation,
          metadata: nextMeta,
          created_at: nowIso,
          updated_at: nowIso,
        })
        .select("id, full_name, preferred_name, email, phone, birth_date, city, state, situation, origin, email_normalized, phone_normalized, metadata")
        .single();

      if (!personInsertError && insertedRow) {
        const created = insertedRow as DbPersonRow;
        indexPerson(created);
        resolvedPersonIdByInputId.set(person.id, created.id);
        peopleCreated += 1;
      }
    }
  }

  // 4. Garantir Pequenos Grupos (Lifes) incluindo grupos referenciados por pessoas
  const lifeRowsToEnsure = [...payload.lifes];
  const lifeKeys = new Set(lifeRowsToEnsure.map((l) => normalizeLookupKey(l.name)));
  for (const person of payload.people) {
    if (person.lifeName) {
      const key = normalizeLookupKey(person.lifeName);
      if (key && !lifeKeys.has(key)) {
        lifeKeys.add(key);
        lifeRowsToEnsure.push({
          id: `auto_life_${key}`,
          name: person.lifeName,
          neighborhood: "",
          meetingDay: "",
          meetingTime: "",
          leaderName: "",
          leaderEmail: "",
          coLeaderName: "",
          hostName: "",
          address: "",
        });
      }
    }
  }

  const { data: existingLifesRaw } = await admin
    .from("lifes")
    .select("id, name, neighborhood, meeting_day, meeting_time, leader_person_id, co_leader_person_id, host_name, address, is_active")
    .eq("church_id", churchId);

  const existingLifes = (existingLifesRaw as DbLifeRow[] | null) ?? [];
  const lifeByNorm = new Map<string, DbLifeRow>();
  for (const l of existingLifes) {
    lifeByNorm.set(normalizeLookupKey(l.name), l);
  }

  let lifesCreated = 0;
  let lifesUpdated = 0;

  for (const row of lifeRowsToEnsure) {
    const trimmedName = row.name.trim();
    if (!trimmedName) continue;
    const normKey = normalizeLookupKey(trimmedName);
    const match = lifeByNorm.get(normKey);

    const resolvedLeader =
      (row.leaderEmail
        ? peopleByEmail.get(row.leaderEmail.toLowerCase())?.id
        : undefined) ??
      (row.leaderName
        ? peopleByName.get(normalizeLookupKey(row.leaderName))?.id
        : undefined) ??
      match?.leader_person_id ??
      null;

    const resolvedCoLeader =
      (row.coLeaderName
        ? peopleByName.get(normalizeLookupKey(row.coLeaderName))?.id
        : undefined) ??
      match?.co_leader_person_id ??
      null;

    if (match) {
      const { data: updatedLife } = await admin
        .from("lifes")
        .update({
          neighborhood: row.neighborhood || match.neighborhood || null,
          meeting_day: row.meetingDay || match.meeting_day || null,
          meeting_time: row.meetingTime || match.meeting_time || null,
          leader_person_id: resolvedLeader,
          co_leader_person_id:
            resolvedCoLeader && resolvedCoLeader !== resolvedLeader
              ? resolvedCoLeader
              : null,
          host_name: row.hostName || match.host_name || null,
          address: row.address || match.address || null,
          is_active: true,
          updated_at: nowIso,
        })
        .eq("id", match.id)
        .eq("church_id", churchId)
        .select("id, name, neighborhood, meeting_day, meeting_time, leader_person_id, co_leader_person_id, host_name, address, is_active")
        .maybeSingle();

      if (updatedLife) {
        lifeByNorm.set(normKey, updatedLife as DbLifeRow);
      }
      lifesUpdated += 1;
    } else {
      const { data: insertedLife, error: lifeInsertErr } = await admin
        .from("lifes")
        .insert({
          church_id: churchId,
          name: trimmedName,
          neighborhood: row.neighborhood || null,
          meeting_day: row.meetingDay || null,
          meeting_time: row.meetingTime || null,
          leader_person_id: resolvedLeader,
          co_leader_person_id:
            resolvedCoLeader && resolvedCoLeader !== resolvedLeader
              ? resolvedCoLeader
              : null,
          host_name: row.hostName || null,
          address: row.address || null,
          is_active: true,
          metadata: { seeded_via_onboarding: true },
          created_at: nowIso,
          updated_at: nowIso,
        })
        .select("id, name, neighborhood, meeting_day, meeting_time, leader_person_id, co_leader_person_id, host_name, address, is_active")
        .single();

      if (!lifeInsertErr && insertedLife) {
        lifeByNorm.set(normKey, insertedLife as DbLifeRow);
        lifesCreated += 1;
      }
    }
  }

  // 5. Vincular life_members e ministry_memberships sem duplicar
  const allLifeIds = Array.from(lifeByNorm.values()).map((l) => l.id);
  const existingLifeMembersSet = new Set<string>();
  if (allLifeIds.length > 0) {
    const { data: lmRows } = await admin
      .from("life_members")
      .select("life_id, person_id")
      .in("life_id", allLifeIds);
    for (const r of (lmRows as Array<{ life_id: string; person_id: string }> | null) ?? []) {
      existingLifeMembersSet.add(`${r.life_id}:${r.person_id}`);
    }
  }

  let lifeMembershipsLinked = 0;
  const linkLifeMemberIfMissing = async (
    lifeId: string,
    personId: string,
    role: string,
  ) => {
    const key = `${lifeId}:${personId}`;
    if (existingLifeMembersSet.has(key)) return;
    const { error } = await admin.from("life_members").insert({
      life_id: lifeId,
      person_id: personId,
      role,
      joined_at: nowIso,
    });
    if (!error) {
      existingLifeMembersSet.add(key);
      lifeMembershipsLinked += 1;
    }
  };

  for (const life of lifeByNorm.values()) {
    if (life.leader_person_id) {
      await linkLifeMemberIfMissing(life.id, life.leader_person_id, "leader");
    }
    if (life.co_leader_person_id && life.co_leader_person_id !== life.leader_person_id) {
      await linkLifeMemberIfMissing(life.id, life.co_leader_person_id, "co_leader");
    }
  }

  const { data: existingMinMemRaw } = await admin
    .from("ministry_memberships")
    .select("ministry_id, person_id")
    .eq("church_id", churchId)
    .eq("status", "active");

  const existingMinMemSet = new Set<string>();
  for (const r of (existingMinMemRaw as Array<{ ministry_id: string; person_id: string }> | null) ?? []) {
    existingMinMemSet.add(`${r.ministry_id}:${r.person_id}`);
  }

  let ministryMembershipsLinked = 0;

  for (const person of payload.people) {
    const personId = resolvedPersonIdByInputId.get(person.id);
    if (!personId) continue;

    if (person.lifeName) {
      const life = lifeByNorm.get(normalizeLookupKey(person.lifeName));
      if (life) {
        const lifeRole =
          life.leader_person_id === personId
            ? "leader"
            : life.co_leader_person_id === personId
              ? "co_leader"
              : person.roleType === "visitor"
                ? "visitor"
                : "member";
        await linkLifeMemberIfMissing(life.id, personId, lifeRole);
      }
    }

    const ministryRole: "leader" | "member" =
      person.roleType === "leader" ||
      person.roleType === "pastor" ||
      person.roleType === "coordinator"
        ? "leader"
        : "member";

    for (const minName of person.ministryNames) {
      const min =
        ministryByLower.get(minName.trim().toLowerCase()) ??
        ministryByNorm.get(normalizeLookupKey(minName));
      if (!min) continue;

      const key = `${min.id}:${personId}`;
      if (existingMinMemSet.has(key)) continue;

      const { error } = await admin.from("ministry_memberships").insert({
        church_id: churchId,
        ministry_id: min.id,
        person_id: personId,
        role: ministryRole,
        status: "active",
        joined_at: nowIso,
        created_at: nowIso,
        updated_at: nowIso,
      });

      if (!error) {
        existingMinMemSet.add(key);
        ministryMembershipsLinked += 1;
      }
    }
  }

  return {
    summary: {
      importedAt: nowIso,
      churchUpdated: true,
      ministriesCreated,
      ministriesUpdated,
      lifesCreated,
      lifesUpdated,
      peopleCreated,
      peopleUpdated,
      lifeMembershipsLinked,
      ministryMembershipsLinked,
      skippedEmptyRows: validation.skippedEmptyRows,
      warningsCount: validation.warnings.length,
    },
    normalizedPayload: payload,
  };
}
