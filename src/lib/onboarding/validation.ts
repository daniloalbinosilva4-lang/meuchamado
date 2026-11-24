import {
  createEmptyOnboardingPayload,
  type OnboardingChurchData,
  type OnboardingDraftPayload,
  type OnboardingLifeRow,
  type OnboardingMinistryRow,
  type OnboardingPersonRow,
  type OnboardingRoleType,
  type OnboardingValidationWarning,
} from "./types";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeLookupKey(value: string | null | undefined): string {
  if (!value) return "";
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
}

export function normalizePhoneDigits(value: string | null | undefined): string {
  if (!value) return "";
  return value.replace(/\D/g, "");
}

export function isValidEmailFormat(value: string | null | undefined): boolean {
  if (!value) return false;
  return EMAIL_REGEX.test(value.trim().toLowerCase());
}

export function normalizeRoleType(raw: unknown): OnboardingRoleType {
  const key = normalizeLookupKey(typeof raw === "string" ? raw : "");
  if (
    key.includes("pastor") ||
    key.includes("pr.") ||
    key.includes("pra.") ||
    key === "owner"
  ) {
    return "pastor";
  }
  if (
    key.includes("coordenad") ||
    key.includes("supervisor") ||
    key === "coordinator"
  ) {
    return "coordinator";
  }
  if (
    key.includes("lider") ||
    key.includes("leader") ||
    key.includes("anfitri") ||
    key.includes("co-lider")
  ) {
    return "leader";
  }
  if (key.includes("visit")) {
    return "visitor";
  }
  return "member";
}

export function createClientRowId(prefix: string, index: number): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now()}_${index}`;
}

function asTrimmedString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function sanitizeDraftPayload(
  raw: unknown,
  fallbackChurch?: Partial<OnboardingChurchData>,
): OnboardingDraftPayload {
  const base = createEmptyOnboardingPayload(fallbackChurch);
  if (!raw || typeof raw !== "object") {
    return base;
  }

  const input = raw as Record<string, unknown>;
  const churchInput =
    input.church && typeof input.church === "object"
      ? (input.church as Record<string, unknown>)
      : {};

  const church: OnboardingChurchData = {
    name: asTrimmedString(churchInput.name) || base.church.name,
    shortName: asTrimmedString(churchInput.shortName) || base.church.shortName,
    city: asTrimmedString(churchInput.city) || base.church.city,
    state: (asTrimmedString(churchInput.state) || base.church.state).toUpperCase().slice(0, 2),
    smallGroupTerm:
      asTrimmedString(churchInput.smallGroupTerm) ||
      base.church.smallGroupTerm ||
      "Pequeno Grupo",
    phone: asTrimmedString(churchInput.phone) || base.church.phone,
    notes: asTrimmedString(churchInput.notes) || base.church.notes,
  };

  const rawMinistries = Array.isArray(input.ministries) ? input.ministries : [];
  const ministries: OnboardingMinistryRow[] = rawMinistries
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .map((item, idx) => ({
      id: asTrimmedString(item.id) || createClientRowId("min", idx),
      name: asTrimmedString(item.name),
      description: asTrimmedString(item.description),
      journeyCriteria: asTrimmedString(item.journeyCriteria),
    }));

  const rawLifes = Array.isArray(input.lifes) ? input.lifes : [];
  const lifes: OnboardingLifeRow[] = rawLifes
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .map((item, idx) => ({
      id: asTrimmedString(item.id) || createClientRowId("life", idx),
      name: asTrimmedString(item.name),
      neighborhood: asTrimmedString(item.neighborhood),
      meetingDay: asTrimmedString(item.meetingDay),
      meetingTime: asTrimmedString(item.meetingTime),
      leaderName: asTrimmedString(item.leaderName),
      leaderEmail: asTrimmedString(item.leaderEmail).toLowerCase(),
      coLeaderName: asTrimmedString(item.coLeaderName),
      hostName: asTrimmedString(item.hostName),
      address: asTrimmedString(item.address),
    }));

  const rawPeople = Array.isArray(input.people) ? input.people : [];
  const people: OnboardingPersonRow[] = rawPeople
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .map((item, idx) => {
      const rawMinNames = Array.isArray(item.ministryNames)
        ? item.ministryNames.filter((m): m is string => typeof m === "string")
        : typeof item.ministryNames === "string"
          ? item.ministryNames.split(/[;,]+/)
          : [];
      return {
        id: asTrimmedString(item.id) || createClientRowId("per", idx),
        fullName: asTrimmedString(item.fullName),
        preferredName: asTrimmedString(item.preferredName),
        roleType: normalizeRoleType(item.roleType),
        email: asTrimmedString(item.email).toLowerCase(),
        phone: asTrimmedString(item.phone),
        birthDate: asTrimmedString(item.birthDate),
        city: asTrimmedString(item.city),
        state: asTrimmedString(item.state).toUpperCase().slice(0, 2),
        lifeName: asTrimmedString(item.lifeName),
        ministryNames: Array.from(
          new Set(rawMinNames.map((m) => m.trim()).filter(Boolean)),
        ),
        notes: asTrimmedString(item.notes),
      };
    });

  return { church, ministries, lifes, people };
}

export type FlexibleValidationOutcome = {
  normalized: OnboardingDraftPayload;
  warnings: OnboardingValidationWarning[];
  skippedEmptyRows: number;
  hasAnyImportableData: boolean;
};

/**
 * Valida e normaliza todos os blocos sem bloquear o preenchimento quando
 * houver linhas ou campos opcionais incompletos.
 */
export function validateFlexibleOnboardingPayload(
  raw: unknown,
  fallbackChurch?: Partial<OnboardingChurchData>,
): FlexibleValidationOutcome {
  const sanitized = sanitizeDraftPayload(raw, fallbackChurch);
  const warnings: OnboardingValidationWarning[] = [];
  let skippedEmptyRows = 0;

  if (!sanitized.church.name || sanitized.church.name.length < 2) {
    warnings.push({
      section: "church",
      field: "name",
      severity: "warning",
      message: "Nome oficial da igreja está vazio ou muito curto; o nome atual no cadastro será preservado.",
    });
  }

  if (!sanitized.church.city || !sanitized.church.state) {
    warnings.push({
      section: "church",
      field: "city",
      severity: "info",
      message: "Cidade ou UF da igreja ainda não foi informada (você pode completar agora ou depois).",
    });
  }

  // Deduplicar e validar Ministérios
  const seenMinistries = new Map<string, OnboardingMinistryRow>();
  sanitized.ministries.forEach((row, index) => {
    const isCompletelyBlank =
      !row.name && !row.description && !row.journeyCriteria;
    if (isCompletelyBlank) {
      skippedEmptyRows += 1;
      return;
    }

    if (!row.name) {
      skippedEmptyRows += 1;
      warnings.push({
        section: "ministries",
        rowIndex: index + 1,
        field: "name",
        severity: "warning",
        message: `Linha ${index + 1} de Ministérios está sem nome e será ignorada na importação.`,
      });
      return;
    }

    const key = normalizeLookupKey(row.name);
    const existing = seenMinistries.get(key);
    if (existing) {
      warnings.push({
        section: "ministries",
        rowIndex: index + 1,
        field: "name",
        severity: "info",
        message: `Ministério "${row.name}" apareceu duplicado e foi mesclado automaticamente.`,
      });
      seenMinistries.set(key, {
        ...existing,
        description: existing.description || row.description,
        journeyCriteria: existing.journeyCriteria || row.journeyCriteria,
      });
      return;
    }

    seenMinistries.set(key, row);
  });

  // Deduplicar e validar Pessoas primeiro para conferir referências de líderes
  const seenPeople = new Map<string, OnboardingPersonRow>();
  const peopleByEmail = new Set<string>();
  const peopleByName = new Set<string>();

  sanitized.people.forEach((row, index) => {
    const isCompletelyBlank =
      !row.fullName &&
      !row.email &&
      !row.phone &&
      !row.lifeName &&
      row.ministryNames.length === 0;
    if (isCompletelyBlank) {
      skippedEmptyRows += 1;
      return;
    }

    if (!row.fullName || row.fullName.length < 2) {
      skippedEmptyRows += 1;
      warnings.push({
        section: "people",
        rowIndex: index + 1,
        field: "fullName",
        severity: "warning",
        message: `Linha ${index + 1} de Líderes e Membros está sem nome completo e será ignorada na importação.`,
      });
      return;
    }

    let validEmail = row.email;
    if (row.email && !isValidEmailFormat(row.email)) {
      warnings.push({
        section: "people",
        rowIndex: index + 1,
        field: "email",
        severity: "warning",
        message: `Pessoa "${row.fullName}" possui e-mail inválido ("${row.email}"); o registro será importado sem este e-mail.`,
      });
      validEmail = "";
    }

    const phoneDigits = normalizePhoneDigits(row.phone);
    if (row.phone && phoneDigits.length < 8) {
      warnings.push({
        section: "people",
        rowIndex: index + 1,
        field: "phone",
        severity: "info",
        message: `Pessoa "${row.fullName}" tem telefone curto ("${row.phone}"); mantido apenas como texto informativo.`,
      });
    }

    const dedupeKey =
      (validEmail ? `email:${validEmail}` : "") ||
      (phoneDigits.length >= 8 ? `phone:${phoneDigits}` : "") ||
      `name:${normalizeLookupKey(row.fullName)}`;

    const normalizedPerson: OnboardingPersonRow = {
      ...row,
      email: validEmail,
    };

    const existing = seenPeople.get(dedupeKey);
    if (existing) {
      warnings.push({
        section: "people",
        rowIndex: index + 1,
        severity: "info",
        message: `Cadastro duplicado de "${row.fullName}" mesclado automaticamente.`,
      });
      seenPeople.set(dedupeKey, {
        ...existing,
        preferredName: existing.preferredName || normalizedPerson.preferredName,
        email: existing.email || normalizedPerson.email,
        phone: existing.phone || normalizedPerson.phone,
        birthDate: existing.birthDate || normalizedPerson.birthDate,
        city: existing.city || normalizedPerson.city,
        state: existing.state || normalizedPerson.state,
        lifeName: existing.lifeName || normalizedPerson.lifeName,
        ministryNames: Array.from(
          new Set([...existing.ministryNames, ...normalizedPerson.ministryNames]),
        ),
        notes: existing.notes || normalizedPerson.notes,
      });
    } else {
      seenPeople.set(dedupeKey, normalizedPerson);
    }

    if (validEmail) peopleByEmail.add(validEmail);
    peopleByName.add(normalizeLookupKey(row.fullName));
  });

  // Deduplicar e validar Pequenos Grupos (Lifes)
  const seenLifes = new Map<string, OnboardingLifeRow>();
  sanitized.lifes.forEach((row, index) => {
    const isCompletelyBlank =
      !row.name &&
      !row.neighborhood &&
      !row.leaderName &&
      !row.leaderEmail &&
      !row.address;
    if (isCompletelyBlank) {
      skippedEmptyRows += 1;
      return;
    }

    if (!row.name) {
      skippedEmptyRows += 1;
      warnings.push({
        section: "lifes",
        rowIndex: index + 1,
        field: "name",
        severity: "warning",
        message: `Linha ${index + 1} de Pequenos Grupos (Lifes) está sem nome e será ignorada na importação.`,
      });
      return;
    }

    const leaderMatched =
      (row.leaderEmail && peopleByEmail.has(row.leaderEmail.toLowerCase())) ||
      (row.leaderName && peopleByName.has(normalizeLookupKey(row.leaderName)));

    if ((row.leaderName || row.leaderEmail) && !leaderMatched) {
      warnings.push({
        section: "lifes",
        rowIndex: index + 1,
        field: "leaderName",
        severity: "info",
        message: `Grupo "${row.name}" cita o líder "${row.leaderName || row.leaderEmail}", que ainda não está na lista de Pessoas (será criado normalmente e o vínculo poderá ser ajustado depois).`,
      });
    }

    const key = normalizeLookupKey(row.name);
    const existing = seenLifes.get(key);
    if (existing) {
      warnings.push({
        section: "lifes",
        rowIndex: index + 1,
        field: "name",
        severity: "info",
        message: `Grupo "${row.name}" apareceu duplicado e foi mesclado automaticamente.`,
      });
      seenLifes.set(key, {
        ...existing,
        neighborhood: existing.neighborhood || row.neighborhood,
        meetingDay: existing.meetingDay || row.meetingDay,
        meetingTime: existing.meetingTime || row.meetingTime,
        leaderName: existing.leaderName || row.leaderName,
        leaderEmail: existing.leaderEmail || row.leaderEmail,
        coLeaderName: existing.coLeaderName || row.coLeaderName,
        hostName: existing.hostName || row.hostName,
        address: existing.address || row.address,
      });
      return;
    }

    seenLifes.set(key, row);
  });

  // Alertar se alguma pessoa referencia grupo ou ministério que ainda não está listado
  const finalMinistries = Array.from(seenMinistries.values());
  const finalLifes = Array.from(seenLifes.values());
  const finalPeople = Array.from(seenPeople.values());

  const ministryKeySet = new Set(finalMinistries.map((m) => normalizeLookupKey(m.name)));
  const lifeKeySet = new Set(finalLifes.map((l) => normalizeLookupKey(l.name)));

  finalPeople.forEach((person, index) => {
    if (person.lifeName && !lifeKeySet.has(normalizeLookupKey(person.lifeName))) {
      warnings.push({
        section: "people",
        rowIndex: index + 1,
        field: "lifeName",
        severity: "info",
        message: `Pessoa "${person.fullName}" referencia o grupo "${person.lifeName}" ainda não listado na aba Grupos (ele será criado automaticamente na importação).`,
      });
    }

    for (const minName of person.ministryNames) {
      if (!ministryKeySet.has(normalizeLookupKey(minName))) {
        warnings.push({
          section: "people",
          rowIndex: index + 1,
          field: "ministryNames",
          severity: "info",
          message: `Pessoa "${person.fullName}" referencia o ministério "${minName}" ainda não listado na aba Ministérios (ele será criado automaticamente na importação).`,
        });
      }
    }
  });

  const hasAnyImportableData =
    Boolean(sanitized.church.name) ||
    finalMinistries.length > 0 ||
    finalLifes.length > 0 ||
    finalPeople.length > 0;

  return {
    normalized: {
      church: sanitized.church,
      ministries: finalMinistries,
      lifes: finalLifes,
      people: finalPeople,
    },
    warnings,
    skippedEmptyRows,
    hasAnyImportableData,
  };
}

export function mergeOnboardingPayloads(
  current: OnboardingDraftPayload,
  incoming: OnboardingDraftPayload,
  mode: "merge" | "replace",
): OnboardingDraftPayload {
  if (mode === "replace") {
    return {
      church: {
        name: incoming.church.name || current.church.name,
        shortName: incoming.church.shortName || current.church.shortName,
        city: incoming.church.city || current.church.city,
        state: incoming.church.state || current.church.state,
        smallGroupTerm: incoming.church.smallGroupTerm || current.church.smallGroupTerm,
        phone: incoming.church.phone || current.church.phone,
        notes: incoming.church.notes || current.church.notes,
      },
      ministries: incoming.ministries,
      lifes: incoming.lifes,
      people: incoming.people,
    };
  }

  const ministriesMap = new Map<string, OnboardingMinistryRow>();
  for (const m of current.ministries) {
    const key = normalizeLookupKey(m.name) || m.id;
    ministriesMap.set(key, m);
  }
  for (const m of incoming.ministries) {
    const key = normalizeLookupKey(m.name) || m.id;
    const prev = ministriesMap.get(key);
    ministriesMap.set(key, prev ? { ...prev, ...m, id: prev.id } : m);
  }

  const lifesMap = new Map<string, OnboardingLifeRow>();
  for (const l of current.lifes) {
    const key = normalizeLookupKey(l.name) || l.id;
    lifesMap.set(key, l);
  }
  for (const l of incoming.lifes) {
    const key = normalizeLookupKey(l.name) || l.id;
    const prev = lifesMap.get(key);
    lifesMap.set(key, prev ? { ...prev, ...l, id: prev.id } : l);
  }

  const peopleMap = new Map<string, OnboardingPersonRow>();
  const getPersonKey = (p: OnboardingPersonRow) =>
    (p.email ? `email:${p.email.toLowerCase()}` : "") ||
    (normalizePhoneDigits(p.phone).length >= 8
      ? `phone:${normalizePhoneDigits(p.phone)}`
      : "") ||
    (p.fullName ? `name:${normalizeLookupKey(p.fullName)}` : p.id);

  for (const p of current.people) {
    peopleMap.set(getPersonKey(p), p);
  }
  for (const p of incoming.people) {
    const key = getPersonKey(p);
    const prev = peopleMap.get(key);
    if (prev) {
      peopleMap.set(key, {
        ...prev,
        ...p,
        id: prev.id,
        ministryNames: Array.from(
          new Set([...prev.ministryNames, ...p.ministryNames]),
        ),
      });
    } else {
      peopleMap.set(key, p);
    }
  }

  return {
    church: {
      name: incoming.church.name || current.church.name,
      shortName: incoming.church.shortName || current.church.shortName,
      city: incoming.church.city || current.church.city,
      state: incoming.church.state || current.church.state,
      smallGroupTerm: incoming.church.smallGroupTerm || current.church.smallGroupTerm,
      phone: incoming.church.phone || current.church.phone,
      notes: incoming.church.notes || current.church.notes,
    },
    ministries: Array.from(ministriesMap.values()),
    lifes: Array.from(lifesMap.values()),
    people: Array.from(peopleMap.values()),
  };
}
