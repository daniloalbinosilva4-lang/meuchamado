import * as XLSX from "xlsx";
import {
  createEmptyOnboardingPayload,
  type OnboardingChurchData,
  type OnboardingDraftPayload,
  type OnboardingLifeRow,
  type OnboardingMinistryRow,
  type OnboardingPersonRow,
  type OnboardingValidationWarning,
} from "./types";
import {
  createClientRowId,
  normalizeLookupKey,
  normalizeRoleType,
  validateFlexibleOnboardingPayload,
} from "./validation";

export const ONBOARDING_EXCEL_SHEET_NAMES = {
  instructions: "Instruções",
  church: "Dados da Igreja",
  ministries: "Ministérios",
  lifes: "Pequenos Grupos (Lifes)",
  people: "Membros e Líderes",
} as const;

function parseExcelDateValue(value: unknown): string {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }

  if (typeof value === "number" && Number.isFinite(value)) {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      const mm = String(parsed.m).padStart(2, "0");
      const dd = String(parsed.d).padStart(2, "0");
      return `${parsed.y}-${mm}-${dd}`;
    }
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return "";
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
    const brMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (brMatch) {
      const dd = brMatch[1].padStart(2, "0");
      const mm = brMatch[2].padStart(2, "0");
      return `${brMatch[3]}-${mm}-${dd}`;
    }
  }

  return "";
}

function cellToString(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return parseExcelDateValue(value);
  return String(value).trim();
}

function pickField(
  row: Record<string, unknown>,
  aliases: string[],
): unknown {
  const entries = Object.entries(row);
  for (const alias of aliases) {
    const target = normalizeLookupKey(alias);
    for (const [key, value] of entries) {
      const normKey = normalizeLookupKey(key);
      if (normKey === target) {
        return value;
      }
    }
  }
  for (const alias of aliases) {
    const target = normalizeLookupKey(alias);
    for (const [key, value] of entries) {
      const normKey = normalizeLookupKey(key);
      if (normKey.includes(target)) {
        return value;
      }
    }
  }
  return "";
}

/**
 * Gera planilha Excel (.xlsx) modelo em PT-BR com instruções claras,
 * dados opcionais da igreja e exemplos práticos em 4 abas estruturadas.
 */
export function buildOnboardingTemplateWorkbook(
  currentPayload?: OnboardingDraftPayload,
): Uint8Array {
  const workbook = XLSX.utils.book_new();

  // 1. Aba de Instruções
  const instructionsRows = [
    ["MEU CHAMADO — MODELO DE IMPLANTAÇÃO DE NOVA IGREJA"],
    ["Como preencher esta planilha sem bloqueios:"],
    ["1. Preencha apenas o que já tiver em mãos. Linhas em branco ou opcionais são tratadas sem travar o restante."],
    ["2. Aba 'Dados da Igreja': opcional — preencha se desejar atualizar cidade, UF, termo para grupos (ex: Life Group, Célula, PG) ou telefone."],
    ["3. Aba 'Ministérios': informe ao menos o 'Nome do Ministério'. Descrição e critério de jornada são opcionais."],
    ["4. Aba 'Pequenos Grupos (Lifes)': informe nome do grupo, bairro, dia/horário e o nome ou e-mail do líder responsável."],
    ["5. Aba 'Membros e Líderes': use Tipo / Papel com valores como pastor, lider, coordenador, membro ou visitante."],
    ["6. Na coluna 'Ministérios (separados por vírgula)', separe múltiplos ministérios por vírgula ou ponto e vírgula (ex: Louvor, Recepção)."],
    ["7. Você pode editar os exemplos abaixo ou substituí-los pelos dados reais da igreja e subir este mesmo arquivo .xlsx na página."],
  ];
  const instructionsSheet = XLSX.utils.aoa_to_sheet(instructionsRows);
  instructionsSheet["!cols"] = [{ wch: 110 }];
  XLSX.utils.book_append_sheet(
    workbook,
    instructionsSheet,
    ONBOARDING_EXCEL_SHEET_NAMES.instructions,
  );

  // 2. Aba Dados da Igreja
  const church = currentPayload?.church;
  const churchSheetData = [
    {
      "Nome Oficial da Igreja": church?.name || "",
      "Nome Curto / Sigla": church?.shortName || "",
      "Termo para Pequenos Grupos": church?.smallGroupTerm || "Pequeno Grupo",
      Cidade: church?.city || "",
      UF: church?.state || "",
      "Telefone / WhatsApp": church?.phone || "",
      Observações: church?.notes || "",
    },
  ];
  const churchSheet = XLSX.utils.json_to_sheet(churchSheetData);
  churchSheet["!cols"] = [
    { wch: 32 },
    { wch: 20 },
    { wch: 24 },
    { wch: 22 },
    { wch: 6 },
    { wch: 20 },
    { wch: 36 },
  ];
  XLSX.utils.book_append_sheet(
    workbook,
    churchSheet,
    ONBOARDING_EXCEL_SHEET_NAMES.church,
  );

  // 3. Aba Ministérios
  const ministryRows =
    currentPayload && currentPayload.ministries.length > 0
      ? currentPayload.ministries.map((m) => ({
          "Nome do Ministério": m.name,
          Descrição: m.description,
          "Critério Jornada (Opcional)": m.journeyCriteria,
        }))
      : [
          {
            "Nome do Ministério": "Louvor e Adoração",
            Descrição: "Equipe musical, vocal, instrumental e ministração nos cultos.",
            "Critério Jornada (Opcional)": "Participar de pequeno grupo ativo",
          },
          {
            "Nome do Ministério": "Recepção e Acolhimento",
            Descrição: "Boas-vindas nos cultos, acolhimento de visitantes e informações.",
            "Critério Jornada (Opcional)": "Concluir integração inicial",
          },
          {
            "Nome do Ministério": "Infantil",
            Descrição: "Ensino bíblico e cuidado seguro para crianças.",
            "Critério Jornada (Opcional)": "Aprovação pela liderança",
          },
        ];
  const ministriesSheet = XLSX.utils.json_to_sheet(ministryRows);
  ministriesSheet["!cols"] = [{ wch: 28 }, { wch: 52 }, { wch: 34 }];
  XLSX.utils.book_append_sheet(
    workbook,
    ministriesSheet,
    ONBOARDING_EXCEL_SHEET_NAMES.ministries,
  );

  // 4. Aba Pequenos Grupos (Lifes)
  const lifeRows =
    currentPayload && currentPayload.lifes.length > 0
      ? currentPayload.lifes.map((l) => ({
          "Nome do Grupo": l.name,
          "Bairro / Região": l.neighborhood,
          "Dia do Encontro": l.meetingDay,
          Horário: l.meetingTime,
          "Nome do Líder": l.leaderName,
          "E-mail do Líder": l.leaderEmail,
          "Nome do Co-líder": l.coLeaderName,
          Anfitrião: l.hostName,
          Endereço: l.address,
        }))
      : [
          {
            "Nome do Grupo": "Grupo Esperança Centro",
            "Bairro / Região": "Centro",
            "Dia do Encontro": "quarta",
            Horário: "20:00",
            "Nome do Líder": "Lucas Andrade",
            "E-mail do Líder": "lucas.lider@exemplo.org",
            "Nome do Co-líder": "Mariana Andrade",
            Anfitrião: "Família Andrade",
            Endereço: "Rua das Flores, 120",
          },
          {
            "Nome do Grupo": "Grupo Jovens Conectados",
            "Bairro / Região": "Jardim Paulista",
            "Dia do Encontro": "sabado",
            Horário: "19:30",
            "Nome do Líder": "Camila Souza",
            "E-mail do Líder": "camila.souza@exemplo.org",
            "Nome do Co-líder": "",
            Anfitrião: "Casa da Camila",
            Endereço: "Av. Central, 450",
          },
        ];
  const lifesSheet = XLSX.utils.json_to_sheet(lifeRows);
  lifesSheet["!cols"] = [
    { wch: 26 },
    { wch: 20 },
    { wch: 16 },
    { wch: 10 },
    { wch: 24 },
    { wch: 28 },
    { wch: 22 },
    { wch: 20 },
    { wch: 30 },
  ];
  XLSX.utils.book_append_sheet(
    workbook,
    lifesSheet,
    ONBOARDING_EXCEL_SHEET_NAMES.lifes,
  );

  // 5. Aba Membros e Líderes
  const peopleRows =
    currentPayload && currentPayload.people.length > 0
      ? currentPayload.people.map((p) => ({
          "Nome Completo": p.fullName,
          "Nome Social / Apelido": p.preferredName,
          "Tipo / Papel": p.roleType,
          "E-mail": p.email,
          "Telefone / WhatsApp": p.phone,
          "Data de Nascimento": p.birthDate,
          Cidade: p.city,
          UF: p.state,
          "Grupo / Life": p.lifeName,
          "Ministérios (separados por vírgula)": p.ministryNames.join(", "),
          Observações: p.notes,
        }))
      : [
          {
            "Nome Completo": "Pr. Marcos Almeida",
            "Nome Social / Apelido": "Pr. Marcos",
            "Tipo / Papel": "pastor",
            "E-mail": "marcos.pastor@exemplo.org",
            "Telefone / WhatsApp": "(11) 99811-1001",
            "Data de Nascimento": "1982-04-12",
            Cidade: church?.city || "Mogi das Cruzes",
            UF: church?.state || "SP",
            "Grupo / Life": "",
            "Ministérios (separados por vírgula)": "Louvor e Adoração",
            Observações: "Pastor titular",
          },
          {
            "Nome Completo": "Lucas Andrade",
            "Nome Social / Apelido": "Lucas",
            "Tipo / Papel": "lider",
            "E-mail": "lucas.lider@exemplo.org",
            "Telefone / WhatsApp": "(11) 99811-1002",
            "Data de Nascimento": "1991-09-23",
            Cidade: church?.city || "Mogi das Cruzes",
            UF: church?.state || "SP",
            "Grupo / Life": "Grupo Esperança Centro",
            "Ministérios (separados por vírgula)": "Recepção e Acolhimento",
            Observações: "Líder de pequeno grupo",
          },
          {
            "Nome Completo": "Camila Souza",
            "Nome Social / Apelido": "Camila",
            "Tipo / Papel": "lider",
            "E-mail": "camila.souza@exemplo.org",
            "Telefone / WhatsApp": "(11) 99811-1003",
            "Data de Nascimento": "",
            Cidade: church?.city || "Mogi das Cruzes",
            UF: church?.state || "SP",
            "Grupo / Life": "Grupo Jovens Conectados",
            "Ministérios (separados por vírgula)": "Louvor e Adoração, Infantil",
            Observações: "",
          },
          {
            "Nome Completo": "Beatriz Martins",
            "Nome Social / Apelido": "Bia",
            "Tipo / Papel": "membro",
            "E-mail": "beatriz@exemplo.org",
            "Telefone / WhatsApp": "(11) 99811-1004",
            "Data de Nascimento": "",
            Cidade: church?.city || "Mogi das Cruzes",
            UF: church?.state || "SP",
            "Grupo / Life": "Grupo Esperança Centro",
            "Ministérios (separados por vírgula)": "Recepção e Acolhimento",
            Observações: "",
          },
        ];
  const peopleSheet = XLSX.utils.json_to_sheet(peopleRows);
  peopleSheet["!cols"] = [
    { wch: 28 },
    { wch: 20 },
    { wch: 16 },
    { wch: 28 },
    { wch: 20 },
    { wch: 18 },
    { wch: 20 },
    { wch: 6 },
    { wch: 24 },
    { wch: 34 },
    { wch: 30 },
  ];
  XLSX.utils.book_append_sheet(
    workbook,
    peopleSheet,
    ONBOARDING_EXCEL_SHEET_NAMES.people,
  );

  const output = XLSX.write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  return new Uint8Array(output);
}

export type ParsedOnboardingExcelResult = {
  payload: OnboardingDraftPayload;
  warnings: OnboardingValidationWarning[];
  detectedSheets: string[];
  stats: {
    ministriesRead: number;
    lifesRead: number;
    peopleRead: number;
    skippedEmptyRows: number;
  };
};

function findMatchingSheetName(
  sheetNames: string[],
  candidates: string[],
): string | null {
  for (const candidate of candidates) {
    const normCandidate = normalizeLookupKey(candidate);
    const exact = sheetNames.find((s) => normalizeLookupKey(s) === normCandidate);
    if (exact) return exact;
  }
  for (const candidate of candidates) {
    const normCandidate = normalizeLookupKey(candidate);
    const partial = sheetNames.find((s) =>
      normalizeLookupKey(s).includes(normCandidate),
    );
    if (partial) return partial;
  }
  return null;
}

/**
 * Lê arquivo .xlsx / .xls / .csv enviado na página de onboarding e converte
 * para rascunho estruturado + prévia com alertas não bloqueantes.
 */
export function parseOnboardingWorkbook(
  fileBuffer: ArrayBuffer | Uint8Array,
  fallbackChurch?: Partial<OnboardingChurchData>,
): ParsedOnboardingExcelResult {
  const bytes =
    fileBuffer instanceof Uint8Array ? fileBuffer : new Uint8Array(fileBuffer);
  const workbook = XLSX.read(bytes, { type: "array", cellDates: true });
  const sheetNames = workbook.SheetNames ?? [];
  const parseWarnings: OnboardingValidationWarning[] = [];
  const detectedSheets: string[] = [];

  if (sheetNames.length === 0) {
    return {
      payload: createEmptyOnboardingPayload(fallbackChurch),
      warnings: [
        {
          section: "excel",
          severity: "warning",
          message: "Nenhuma aba foi encontrada no arquivo enviado.",
        },
      ],
      detectedSheets,
      stats: {
        ministriesRead: 0,
        lifesRead: 0,
        peopleRead: 0,
        skippedEmptyRows: 0,
      },
    };
  }

  const draft = createEmptyOnboardingPayload(fallbackChurch);

  // 1. Dados da Igreja (opcional)
  const churchSheetName = findMatchingSheetName(sheetNames, [
    "Dados da Igreja",
    "Igreja",
    "Church",
  ]);
  if (churchSheetName) {
    detectedSheets.push(churchSheetName);
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
      workbook.Sheets[churchSheetName],
      { defval: "" },
    );
    const first = rows[0];
    if (first) {
      draft.church = {
        name:
          cellToString(pickField(first, ["Nome Oficial da Igreja", "Nome da Igreja", "Nome"])) ||
          draft.church.name,
        shortName:
          cellToString(pickField(first, ["Nome Curto", "Sigla"])) ||
          draft.church.shortName,
        smallGroupTerm:
          cellToString(pickField(first, ["Termo para Pequenos Grupos", "Termo", "Pequenos Grupos"])) ||
          draft.church.smallGroupTerm,
        city:
          cellToString(pickField(first, ["Cidade"])) || draft.church.city,
        state:
          cellToString(pickField(first, ["UF", "Estado"]))
            .toUpperCase()
            .slice(0, 2) || draft.church.state,
        phone:
          cellToString(pickField(first, ["Telefone", "WhatsApp"])) ||
          draft.church.phone,
        notes:
          cellToString(pickField(first, ["Observações", "Observacoes"])) ||
          draft.church.notes,
      };
    }
  }

  // 2. Ministérios
  const ministriesSheetName = findMatchingSheetName(sheetNames, [
    "Ministérios",
    "Ministerios",
    "Ministries",
  ]);
  if (ministriesSheetName) {
    detectedSheets.push(ministriesSheetName);
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
      workbook.Sheets[ministriesSheetName],
      { defval: "" },
    );
    draft.ministries = rows.map<OnboardingMinistryRow>((row, index) => ({
      id: createClientRowId("xls_min", index),
      name: cellToString(pickField(row, ["Nome do Ministério", "Ministério", "Ministerio", "Nome"])),
      description: cellToString(pickField(row, ["Descrição", "Descricao", "Detalhes"])),
      journeyCriteria: cellToString(
        pickField(row, ["Critério Jornada", "Criterio Jornada", "Critério", "Criterio"]),
      ),
    }));
  }

  // 3. Pequenos Grupos (Lifes)
  const lifesSheetName = findMatchingSheetName(sheetNames, [
    "Pequenos Grupos (Lifes)",
    "Pequenos Grupos",
    "Lifes",
    "Células",
    "Celulas",
    "PGs",
  ]);
  if (lifesSheetName) {
    detectedSheets.push(lifesSheetName);
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
      workbook.Sheets[lifesSheetName],
      { defval: "" },
    );
    draft.lifes = rows.map<OnboardingLifeRow>((row, index) => ({
      id: createClientRowId("xls_life", index),
      name: cellToString(pickField(row, ["Nome do Grupo", "Grupo", "Life", "Célula", "Celula", "Nome"])),
      neighborhood: cellToString(pickField(row, ["Bairro / Região", "Bairro", "Região", "Regiao"])),
      meetingDay: cellToString(pickField(row, ["Dia do Encontro", "Dia"])),
      meetingTime: cellToString(pickField(row, ["Horário", "Horario"])),
      leaderName: cellToString(pickField(row, ["Nome do Líder", "Líder", "Lider"])),
      leaderEmail: cellToString(pickField(row, ["E-mail do Líder", "Email do Lider"])).toLowerCase(),
      coLeaderName: cellToString(pickField(row, ["Nome do Co-líder", "Co-líder", "Co-lider", "Colider"])),
      hostName: cellToString(pickField(row, ["Anfitrião", "Anfitriao"])),
      address: cellToString(pickField(row, ["Endereço", "Endereco"])),
    }));
  }

  // 4. Membros e Líderes (ou primeira aba se usuário enviou planilha única CSV/XLSX sem nome padrão)
  let peopleSheetName = findMatchingSheetName(sheetNames, [
    "Membros e Líderes",
    "Membros e Lideres",
    "Pessoas",
    "Membros",
    "Líderes",
    "Lideres",
  ]);
  if (!peopleSheetName && detectedSheets.length === 0) {
    const firstNonInstruction = sheetNames.find(
      (s) => !normalizeLookupKey(s).includes("instruc"),
    );
    if (firstNonInstruction) {
      peopleSheetName = firstNonInstruction;
      parseWarnings.push({
        section: "excel",
        severity: "info",
        message: `Aba "${firstNonInstruction}" não tinha nome padrão e foi lida como lista de Membros e Líderes.`,
      });
    }
  }

  if (peopleSheetName) {
    detectedSheets.push(peopleSheetName);
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
      workbook.Sheets[peopleSheetName],
      { defval: "" },
    );
    draft.people = rows.map<OnboardingPersonRow>((row, index) => {
      const ministriesRaw = cellToString(
        pickField(row, ["Ministérios (separados por vírgula)", "Ministérios", "Ministerios"]),
      );
      return {
        id: createClientRowId("xls_per", index),
        fullName: cellToString(pickField(row, ["Nome Completo", "Nome"])),
        preferredName: cellToString(pickField(row, ["Nome Social / Apelido", "Apelido", "Nome Preferido"])),
        roleType: normalizeRoleType(pickField(row, ["Tipo / Papel", "Tipo", "Papel", "Função", "Funcao"])),
        email: cellToString(pickField(row, ["E-mail", "Email"])).toLowerCase(),
        phone: cellToString(pickField(row, ["Telefone / WhatsApp", "WhatsApp", "Telefone", "Celular"])),
        birthDate: parseExcelDateValue(
          pickField(row, ["Data de Nascimento", "Nascimento"]),
        ),
        city: cellToString(pickField(row, ["Cidade"])),
        state: cellToString(pickField(row, ["UF", "Estado"]))
          .toUpperCase()
          .slice(0, 2),
        lifeName: cellToString(pickField(row, ["Grupo / Life", "Life", "Pequeno Grupo", "Célula", "Celula", "PG"])),
        ministryNames: Array.from(
          new Set(
            ministriesRaw
              .split(/[;,]+/)
              .map((m) => m.trim())
              .filter(Boolean),
          ),
        ),
        notes: cellToString(pickField(row, ["Observações", "Observacoes"])),
      };
    });
  }

  const validation = validateFlexibleOnboardingPayload(draft, fallbackChurch);

  return {
    payload: validation.normalized,
    warnings: [...parseWarnings, ...validation.warnings],
    detectedSheets,
    stats: {
      ministriesRead: validation.normalized.ministries.length,
      lifesRead: validation.normalized.lifes.length,
      peopleRead: validation.normalized.people.length,
      skippedEmptyRows: validation.skippedEmptyRows,
    },
  };
}
