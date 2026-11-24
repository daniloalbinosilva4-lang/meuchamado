"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Info,
  LoaderCircle,
  Plus,
  Save,
  Trash2,
  Upload,
  Users,
  Layers,
  Sparkles,
} from "lucide-react";
import {
  buildOnboardingTemplateWorkbook,
  parseOnboardingWorkbook,
  type ParsedOnboardingExcelResult,
} from "@/lib/onboarding/excel";
import type {
  OnboardingDraftPayload,
  OnboardingImportSummary,
  OnboardingLifeRow,
  OnboardingMinistryRow,
  OnboardingPersonRow,
  OnboardingRoleType,
  OnboardingSessionView,
} from "@/lib/onboarding/types";
import {
  createClientRowId,
  mergeOnboardingPayloads,
  sanitizeDraftPayload,
  validateFlexibleOnboardingPayload,
} from "@/lib/onboarding/validation";

const SMALL_GROUP_TERM_PRESETS = [
  "Life Group",
  "Célula",
  "Pequeno Grupo",
  "PG",
  "Grupo Familiar",
];

const ROLE_OPTIONS: Array<{ value: OnboardingRoleType; label: string }> = [
  { value: "pastor", label: "Pastor(a)" },
  { value: "coordinator", label: "Coordenador(a)" },
  { value: "leader", label: "Líder" },
  { value: "member", label: "Membro" },
  { value: "visitor", label: "Visitante" },
];

type Props = {
  token: string;
  initialSession: OnboardingSessionView;
};

export function OnboardingWorkspaceClient({ token, initialSession }: Props) {
  const storageKey = `mc_onboarding_draft_${token}`;
  const [payload, setPayload] = useState<OnboardingDraftPayload>(initialSession.payload);
  const [localSavedAt, setLocalSavedAt] = useState<string | null>(null);
  const [serverSavedAt, setServerSavedAt] = useState<string | null>(
    initialSession.lastDraftSavedAt,
  );
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [lastSummary, setLastSummary] = useState<OnboardingImportSummary | null>(
    initialSession.lastImportSummary,
  );
  const [feedback, setFeedback] = useState<{
    type: "success" | "error" | "info";
    message: string;
  } | null>(null);

  const [excelPreview, setExcelPreview] = useState<ParsedOnboardingExcelResult | null>(null);
  const [excelFileName, setExcelFileName] = useState<string | null>(null);
  const [peopleFilter, setPeopleFilter] = useState<string>("all");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const hasMountedRef = useRef(false);

  // Restaurar rascunho local mais recente após hidratação
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const raw = window.localStorage.getItem(storageKey);
        if (!raw) return;
        const parsed = JSON.parse(raw) as {
          updatedAt?: string;
          payload?: unknown;
        };
        if (!parsed?.payload) return;

        const serverMs = initialSession.lastDraftSavedAt
          ? Date.parse(initialSession.lastDraftSavedAt)
          : 0;
        const localMs = parsed.updatedAt ? Date.parse(parsed.updatedAt) : 0;

        if (localMs > serverMs) {
          setPayload(sanitizeDraftPayload(parsed.payload, initialSession.payload.church));
          setLocalSavedAt(parsed.updatedAt ?? null);
          setFeedback({
            type: "info",
            message: "Rascunho automático restaurado deste navegador.",
          });
        }
      } catch {
        // Ignorar localStorage corrompido
      }
    }, 0);

    return () => window.clearTimeout(timer);
  }, [initialSession.lastDraftSavedAt, initialSession.payload.church, storageKey]);

  // Salvar rascunho automático no localStorage sempre que o usuário editar o formulário
  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      return;
    }
    const nowIso = new Date().toISOString();
    try {
      window.localStorage.setItem(
        storageKey,
        JSON.stringify({ updatedAt: nowIso, payload }),
      );
      const timer = window.setTimeout(() => setLocalSavedAt(nowIso), 0);
      return () => window.clearTimeout(timer);
    } catch {
      // Quota de navegador excedida não deve travar o formulário
      return undefined;
    }
  }, [payload, storageKey]);

  const liveValidation = useMemo(
    () => validateFlexibleOnboardingPayload(payload, initialSession.payload.church),
    [initialSession.payload.church, payload],
  );

  const filteredPeople = useMemo(() => {
    if (peopleFilter === "all") return payload.people;
    if (peopleFilter === "leadership") {
      return payload.people.filter(
        (p) =>
          p.roleType === "pastor" ||
          p.roleType === "leader" ||
          p.roleType === "coordinator",
      );
    }
    return payload.people.filter((p) => p.roleType === peopleFilter);
  }, [payload.people, peopleFilter]);

  async function handleSaveServerDraft() {
    if (isSavingDraft) return;
    setIsSavingDraft(true);
    setFeedback(null);
    try {
      const response = await fetch(`/api/onboarding/${encodeURIComponent(token)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payload }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; lastDraftSavedAt?: string; error?: string }
        | null;
      if (!response.ok || !data?.ok) {
        setFeedback({
          type: "error",
          message: data?.error || "Não foi possível salvar o rascunho no servidor.",
        });
        return;
      }
      setServerSavedAt(data.lastDraftSavedAt ?? new Date().toISOString());
      setFeedback({
        type: "success",
        message: "Rascunho salvo no servidor. Você pode retomar de qualquer dispositivo usando este mesmo link.",
      });
    } catch {
      setFeedback({
        type: "error",
        message: "Erro de conexão ao salvar rascunho no servidor.",
      });
    } finally {
      setIsSavingDraft(false);
    }
  }

  async function handleConfirmImport() {
    if (isImporting) return;
    setIsImporting(true);
    setFeedback(null);
    try {
      const response = await fetch(`/api/onboarding/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payload }),
      });
      const data = (await response.json().catch(() => null)) as
        | {
            ok?: boolean;
            summary?: OnboardingImportSummary;
            payload?: OnboardingDraftPayload;
            error?: string;
          }
        | null;

      if (!response.ok || !data?.ok || !data.summary) {
        setFeedback({
          type: "error",
          message: data?.error || "Falha ao confirmar a importação no banco.",
        });
        return;
      }

      if (data.payload) {
        setPayload(data.payload);
        try {
          window.localStorage.setItem(
            storageKey,
            JSON.stringify({ updatedAt: data.summary.importedAt, payload: data.payload }),
          );
        } catch {
          // noop
        }
      }
      setLastSummary(data.summary);
      setServerSavedAt(data.summary.importedAt);
      setExcelPreview(null);
      setFeedback({
        type: "success",
        message:
          "Importação concluída de forma idempotente! Você pode revisar, completar dados faltantes ou reenviar sem duplicar registros.",
      });
    } catch {
      setFeedback({
        type: "error",
        message: "Erro de rede ao importar dados. Seu rascunho continua salvo localmente.",
      });
    } finally {
      setIsImporting(false);
    }
  }

  function handleDownloadTemplate() {
    const bytes = buildOnboardingTemplateWorkbook(payload);
    const bufferCopy = new Uint8Array(bytes).buffer;
    const blob = new Blob([bufferCopy], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    const slugName = (payload.church.shortName || payload.church.name || "igreja")
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, "-")
      .replace(/^-|-$/g, "");
    anchor.href = url;
    anchor.download = `modelo-onboarding-${slugName || "meu-chamado"}.xlsx`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  async function handleExcelFileSelected(file: File | null) {
    if (!file) return;
    try {
      const buffer = await file.arrayBuffer();
      const parsed = parseOnboardingWorkbook(buffer, payload.church);
      setExcelFileName(file.name);
      setExcelPreview(parsed);
      setFeedback({
        type: "info",
        message: `Planilha "${file.name}" lida com sucesso. Confira a prévia abaixo e escolha Mesclar ou Substituir no formulário.`,
      });
    } catch {
      setFeedback({
        type: "error",
        message: "Não foi possível ler este arquivo. Verifique se é uma planilha .xlsx, .xls ou .csv válida.",
      });
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }

  function applyExcelPreview(mode: "merge" | "replace") {
    if (!excelPreview) return;
    setPayload((prev) => mergeOnboardingPayloads(prev, excelPreview.payload, mode));
    setExcelPreview(null);
    setFeedback({
      type: "success",
      message:
        mode === "merge"
          ? `Planilha "${excelFileName || ""}" mesclada ao formulário! Revise abaixo e clique em Confirmar Importação.`
          : `Listas substituídas pela planilha "${excelFileName || ""}"! Revise abaixo e clique em Confirmar Importação.`,
    });
  }

  // Helpers de edição inline
  const addMinistry = () =>
    setPayload((prev) => ({
      ...prev,
      ministries: [
        ...prev.ministries,
        {
          id: createClientRowId("min", prev.ministries.length),
          name: "",
          description: "",
          journeyCriteria: "",
        },
      ],
    }));

  const updateMinistry = (id: string, patch: Partial<OnboardingMinistryRow>) =>
    setPayload((prev) => ({
      ...prev,
      ministries: prev.ministries.map((m) => (m.id === id ? { ...m, ...patch } : m)),
    }));

  const removeMinistry = (id: string) =>
    setPayload((prev) => ({
      ...prev,
      ministries: prev.ministries.filter((m) => m.id !== id),
    }));

  const addLife = () =>
    setPayload((prev) => ({
      ...prev,
      lifes: [
        ...prev.lifes,
        {
          id: createClientRowId("life", prev.lifes.length),
          name: "",
          neighborhood: "",
          meetingDay: "",
          meetingTime: "",
          leaderName: "",
          leaderEmail: "",
          coLeaderName: "",
          hostName: "",
          address: "",
        },
      ],
    }));

  const updateLife = (id: string, patch: Partial<OnboardingLifeRow>) =>
    setPayload((prev) => ({
      ...prev,
      lifes: prev.lifes.map((l) => (l.id === id ? { ...l, ...patch } : l)),
    }));

  const removeLife = (id: string) =>
    setPayload((prev) => ({
      ...prev,
      lifes: prev.lifes.filter((l) => l.id !== id),
    }));

  const addPerson = () =>
    setPayload((prev) => ({
      ...prev,
      people: [
        ...prev.people,
        {
          id: createClientRowId("per", prev.people.length),
          fullName: "",
          preferredName: "",
          roleType: "member",
          email: "",
          phone: "",
          birthDate: "",
          city: prev.church.city,
          state: prev.church.state,
          lifeName: "",
          ministryNames: [],
          notes: "",
        },
      ],
    }));

  const updatePerson = (id: string, patch: Partial<OnboardingPersonRow>) =>
    setPayload((prev) => ({
      ...prev,
      people: prev.people.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    }));

  const removePerson = (id: string) =>
    setPayload((prev) => ({
      ...prev,
      people: prev.people.filter((p) => p.id !== id),
    }));

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#F7F2E8] text-[#0B1B32]">
      {/* Cabeçalho fixo / Barra de ações */}
      <header className="sticky top-0 z-30 border-b border-[#0B1B32]/12 bg-[#F7F2E8]/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-4 lg:flex-row lg:items-center lg:justify-between lg:px-6">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-[#0B1B32] px-3 py-0.5 text-[11px] font-bold uppercase tracking-wider text-[#C89B3C]">
                Meu Chamado — Onboarding Único
              </span>
              {initialSession.label && (
                <span className="rounded-full border border-[#0B1B32]/15 bg-[#FFFCF7] px-2.5 py-0.5 text-xs font-semibold text-[#0B1B32]/75">
                  {initialSession.label}
                </span>
              )}
              <span className="text-xs text-[#0B1B32]/65">
                Válido até{" "}
                {new Date(initialSession.expiresAt).toLocaleDateString("pt-BR")}
              </span>
            </div>
            <h1 className="mt-1 text-xl font-extrabold text-[#0B1B32] sm:text-2xl">
              {payload.church.name || "Implantação de Nova Igreja"}
            </h1>
            <p className="text-xs text-[#0B1B32]/65">
              Rascunho local: {localSavedAt ? new Date(localSavedAt).toLocaleTimeString("pt-BR") : "pronto"}
              {" • "}
              Servidor: {serverSavedAt ? new Date(serverSavedAt).toLocaleString("pt-BR") : "ainda não enviado"}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-[#0B1B32]/20 bg-[#FFFCF7] px-3.5 py-2 text-xs font-bold text-[#0B1B32] transition hover:bg-white"
            >
              <Download className="h-4 w-4 text-[#C89B3C]" />
              Baixar Planilha Modelo (.xlsx)
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-[#C89B3C]/50 bg-[#C89B3C]/12 px-3.5 py-2 text-xs font-bold text-[#0B1B32] transition hover:bg-[#C89B3C]/22"
            >
              <Upload className="h-4 w-4 text-[#8B6A24]" />
              Subir Planilha (.xlsx)
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => void handleExcelFileSelected(e.target.files?.[0] ?? null)}
            />
            <button
              type="button"
              disabled={isSavingDraft}
              onClick={() => void handleSaveServerDraft()}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-[#0B1B32]/20 bg-[#FFFCF7] px-3.5 py-2 text-xs font-bold text-[#0B1B32] transition hover:bg-white disabled:opacity-50"
            >
              {isSavingDraft ? (
                <LoaderCircle className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              Salvar Rascunho
            </button>
            <button
              type="button"
              disabled={isImporting}
              onClick={() => void handleConfirmImport()}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#0B1B32] px-4 py-2 text-xs font-extrabold text-white shadow-sm transition hover:bg-[#13294B] disabled:opacity-50"
            >
              {isImporting ? (
                <LoaderCircle className="h-4 w-4 animate-spin text-[#C89B3C]" />
              ) : (
                <CheckCircle2 className="h-4 w-4 text-[#C89B3C]" />
              )}
              {isImporting ? "Importando..." : "Confirmar Importação"}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 lg:px-6">
        {/* Feedback Global */}
        {feedback && (
          <div
            role="status"
            className={`rounded-2xl border p-4 text-sm font-medium ${
              feedback.type === "success"
                ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                : feedback.type === "error"
                  ? "border-rose-300 bg-rose-50 text-rose-900"
                  : "border-amber-300 bg-amber-50 text-amber-900"
            }`}
          >
            {feedback.message}
          </div>
        )}

        {/* Resumo da última importação */}
        {lastSummary && (
          <section className="rounded-2xl border border-emerald-200 bg-[#FFFCF7] p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-emerald-800">
                <CheckCircle2 className="h-5 w-5" />
                <h2 className="text-sm font-extrabold uppercase tracking-wide">
                  Última Importação Aplicada ao Banco
                </h2>
              </div>
              <span className="text-xs text-[#0B1B32]/65">
                {new Date(lastSummary.importedAt).toLocaleString("pt-BR")} • Idempotente (reenvio seguro)
              </span>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <div className="rounded-xl bg-[#F7F2E8] p-3">
                <div className="text-[11px] font-semibold text-[#0B1B32]/65">Ministérios</div>
                <div className="mt-1 text-lg font-extrabold text-[#0B1B32]">
                  +{lastSummary.ministriesCreated} / {lastSummary.ministriesUpdated} atualiz.
                </div>
              </div>
              <div className="rounded-xl bg-[#F7F2E8] p-3">
                <div className="text-[11px] font-semibold text-[#0B1B32]/65">Grupos (Lifes)</div>
                <div className="mt-1 text-lg font-extrabold text-[#0B1B32]">
                  +{lastSummary.lifesCreated} / {lastSummary.lifesUpdated} atualiz.
                </div>
              </div>
              <div className="rounded-xl bg-[#F7F2E8] p-3">
                <div className="text-[11px] font-semibold text-[#0B1B32]/65">Pessoas</div>
                <div className="mt-1 text-lg font-extrabold text-[#0B1B32]">
                  +{lastSummary.peopleCreated} / {lastSummary.peopleUpdated} atualiz.
                </div>
              </div>
              <div className="rounded-xl bg-[#F7F2E8] p-3">
                <div className="text-[11px] font-semibold text-[#0B1B32]/65">Vínculos em Grupos</div>
                <div className="mt-1 text-lg font-extrabold text-[#0B1B32]">
                  {lastSummary.lifeMembershipsLinked}
                </div>
              </div>
              <div className="rounded-xl bg-[#F7F2E8] p-3">
                <div className="text-[11px] font-semibold text-[#0B1B32]/65">Vínculos Ministeriais</div>
                <div className="mt-1 text-lg font-extrabold text-[#0B1B32]">
                  {lastSummary.ministryMembershipsLinked}
                </div>
              </div>
              <div className="rounded-xl bg-[#F7F2E8] p-3">
                <div className="text-[11px] font-semibold text-[#0B1B32]/65">Linhas Vazias Ignoradas</div>
                <div className="mt-1 text-lg font-extrabold text-[#0B1B32]">
                  {lastSummary.skippedEmptyRows}
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Cards de Contadores & Navegação Rápida */}
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <a
            href="#sec-igreja"
            className="rounded-2xl border border-[#0B1B32]/12 bg-[#FFFCF7] p-4 shadow-sm transition hover:border-[#C89B3C]"
          >
            <div className="flex items-center justify-between text-xs font-bold uppercase text-[#0B1B32]/65">
              <span>1. Igreja</span>
              <Building2 className="h-4 w-4 text-[#0B1B32]" />
            </div>
            <div className="mt-2 truncate text-base font-extrabold text-[#0B1B32]">
              {payload.church.name || "Sem nome"}
            </div>
            <div className="text-xs text-[#0B1B32]/60">
              Termo: {payload.church.smallGroupTerm || "Pequeno Grupo"}
            </div>
          </a>

          <a
            href="#sec-ministerios"
            className="rounded-2xl border border-[#0B1B32]/12 bg-[#FFFCF7] p-4 shadow-sm transition hover:border-[#C89B3C]"
          >
            <div className="flex items-center justify-between text-xs font-bold uppercase text-[#0B1B32]/65">
              <span>2. Ministérios</span>
              <Sparkles className="h-4 w-4 text-[#C89B3C]" />
            </div>
            <div className="mt-2 text-2xl font-extrabold text-[#0B1B32]">
              {payload.ministries.length}
            </div>
            <div className="text-xs text-[#0B1B32]/60">Equipes e áreas de serviço</div>
          </a>

          <a
            href="#sec-grupos"
            className="rounded-2xl border border-[#0B1B32]/12 bg-[#FFFCF7] p-4 shadow-sm transition hover:border-[#C89B3C]"
          >
            <div className="flex items-center justify-between text-xs font-bold uppercase text-[#0B1B32]/65">
              <span>3. Pequenos Grupos</span>
              <Layers className="h-4 w-4 text-[#0B1B32]" />
            </div>
            <div className="mt-2 text-2xl font-extrabold text-[#0B1B32]">
              {payload.lifes.length}
            </div>
            <div className="text-xs text-[#0B1B32]/60">Lifes, células ou PGs</div>
          </a>

          <a
            href="#sec-pessoas"
            className="rounded-2xl border border-[#0B1B32]/12 bg-[#FFFCF7] p-4 shadow-sm transition hover:border-[#C89B3C]"
          >
            <div className="flex items-center justify-between text-xs font-bold uppercase text-[#0B1B32]/65">
              <span>4. Líderes e Membros</span>
              <Users className="h-4 w-4 text-[#0B1B32]" />
            </div>
            <div className="mt-2 text-2xl font-extrabold text-[#0B1B32]">
              {payload.people.length}
            </div>
            <div className="text-xs text-[#0B1B32]/60">
              {liveValidation.warnings.length} aviso(s) não bloqueante(s)
            </div>
          </a>
        </section>

        {/* Bloco Excel: Download + Upload + Prévia */}
        <section className="rounded-2xl border border-[#0B1B32]/12 bg-[#FFFCF7] p-5 shadow-sm">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="flex items-start gap-3">
              <div className="rounded-xl bg-[#0B1B32] p-2.5 text-[#C89B3C]">
                <FileSpreadsheet className="h-6 w-6" />
              </div>
              <div>
                <h2 className="text-base font-extrabold text-[#0B1B32]">
                  Importação Rápida por Planilha Excel (.xlsx)
                </h2>
                <p className="mt-0.5 text-xs text-[#0B1B32]/70">
                  Baixe o modelo com instruções e exemplos, preencha no Excel/Google Sheets e envie aqui mesmo para preencher todas as abas automaticamente com prévia antes de gravar no banco.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleDownloadTemplate}
                className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-[#0B1B32]/20 bg-white px-4 py-2 text-xs font-bold text-[#0B1B32] hover:bg-[#F7F2E8]"
              >
                <Download className="h-4 w-4 text-[#C89B3C]" />
                Baixar Modelo (.xlsx)
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#C89B3C] px-4 py-2 text-xs font-extrabold text-[#0B1B32] hover:bg-[#d8ad50]"
              >
                <Upload className="h-4 w-4" />
                Selecionar Arquivo .xlsx
              </button>
            </div>
          </div>

          {excelPreview && (
            <div className="mt-5 rounded-xl border border-[#C89B3C]/50 bg-[#C89B3C]/12 p-4 space-y-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-sm font-extrabold text-[#0B1B32]">
                    Prévia da Planilha: {excelFileName}
                  </h3>
                  <p className="text-xs text-[#0B1B32]/80">
                    Abas lidas: {excelPreview.detectedSheets.join(", ") || "nenhuma"} •{" "}
                    <strong>{excelPreview.stats.ministriesRead}</strong> ministérios,{" "}
                    <strong>{excelPreview.stats.lifesRead}</strong> grupos,{" "}
                    <strong>{excelPreview.stats.peopleRead}</strong> pessoas{" "}
                    ({excelPreview.stats.skippedEmptyRows} linhas vazias ignoradas)
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => applyExcelPreview("merge")}
                    className="rounded-lg bg-[#0B1B32] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#13294B]"
                  >
                    Mesclar com Rascunho Atual
                  </button>
                  <button
                    type="button"
                    onClick={() => applyExcelPreview("replace")}
                    className="rounded-lg border border-[#0B1B32]/25 bg-white px-3 py-1.5 text-xs font-bold text-[#0B1B32] hover:bg-[#F7F2E8]"
                  >
                    Substituir Listas na Tela
                  </button>
                  <button
                    type="button"
                    onClick={() => setExcelPreview(null)}
                    className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[#0B1B32]/70 hover:bg-white/60"
                  >
                    Descartar Prévia
                  </button>
                </div>
              </div>

              {excelPreview.warnings.length > 0 && (
                <div className="max-h-40 overflow-y-auto rounded-lg border border-[#C89B3C]/35 bg-white p-3 space-y-1">
                  {excelPreview.warnings.map((w, idx) => (
                    <div key={idx} className="flex items-start gap-2 text-xs text-[#0B1B32]/85">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#C89B3C]" />
                      <span>{w.message}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Painel de Validação Flexível (não bloqueante) */}
        {liveValidation.warnings.length > 0 && (
          <section className="rounded-2xl border border-[#C89B3C]/40 bg-[#C89B3C]/12 p-4">
            <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[#8B6A24]">
              <Info className="h-4 w-4" />
              Pendências e Avisos Flexíveis ({liveValidation.warnings.length}) — Não bloqueiam a importação
            </div>
            <ul className="mt-2 max-h-44 space-y-1 overflow-y-auto text-xs text-[#0B1B32]/85">
              {liveValidation.warnings.map((w, idx) => (
                <li key={idx} className="flex items-start gap-1.5">
                  <span className="font-bold">•</span>
                  <span>{w.message}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* 1. Dados da Igreja */}
        <section
          id="sec-igreja"
          className="rounded-2xl border border-[#0B1B32]/12 bg-[#FFFCF7] p-6 shadow-sm space-y-4"
        >
          <div>
            <h2 className="text-lg font-extrabold text-[#0B1B32]">
              1. Dados da Igreja
            </h2>
            <p className="text-xs text-[#0B1B32]/65">
              Ajuste o nome, localização e como a igreja chama seus pequenos grupos.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="block text-xs font-bold text-[#0B1B32]">
                Nome Oficial da Igreja
              </label>
              <input
                type="text"
                value={payload.church.name}
                onChange={(e) =>
                  setPayload((prev) => ({
                    ...prev,
                    church: { ...prev.church, name: e.target.value },
                  }))
                }
                placeholder="Ex.: Paz Church Mogi das Cruzes"
                className="mt-1 w-full rounded-xl border border-[#0B1B32]/20 bg-white px-3 py-2 text-sm text-[#0B1B32] outline-none focus:border-[#C89B3C] focus:ring-2 focus:ring-[#C89B3C]/30"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#0B1B32]">
                Nome Curto / Sigla
              </label>
              <input
                type="text"
                value={payload.church.shortName}
                onChange={(e) =>
                  setPayload((prev) => ({
                    ...prev,
                    church: { ...prev.church, shortName: e.target.value },
                  }))
                }
                placeholder="Ex.: Paz Mogi"
                className="mt-1 w-full rounded-xl border border-[#0B1B32]/20 bg-white px-3 py-2 text-sm text-[#0B1B32] outline-none focus:border-[#C89B3C] focus:ring-2 focus:ring-[#C89B3C]/30"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#0B1B32]">
                Nomenclatura dos Pequenos Grupos
              </label>
              <input
                type="text"
                value={payload.church.smallGroupTerm}
                onChange={(e) =>
                  setPayload((prev) => ({
                    ...prev,
                    church: { ...prev.church, smallGroupTerm: e.target.value },
                  }))
                }
                placeholder="Ex.: Life Group, Célula, PG"
                className="mt-1 w-full rounded-xl border border-[#0B1B32]/20 bg-white px-3 py-2 text-sm text-[#0B1B32] outline-none focus:border-[#C89B3C] focus:ring-2 focus:ring-[#C89B3C]/30"
              />
              <div className="mt-1.5 flex flex-wrap gap-1">
                {SMALL_GROUP_TERM_PRESETS.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() =>
                      setPayload((prev) => ({
                        ...prev,
                        church: { ...prev.church, smallGroupTerm: term },
                      }))
                    }
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold transition ${
                      payload.church.smallGroupTerm === term
                        ? "bg-[#0B1B32] text-[#C89B3C]"
                        : "bg-[#F7F2E8] text-[#0B1B32]/75 hover:bg-[#0B1B32]/10"
                    }`}
                  >
                    {term}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#0B1B32]">Cidade</label>
              <input
                type="text"
                value={payload.church.city}
                onChange={(e) =>
                  setPayload((prev) => ({
                    ...prev,
                    church: { ...prev.church, city: e.target.value },
                  }))
                }
                placeholder="Ex.: Mogi das Cruzes"
                className="mt-1 w-full rounded-xl border border-[#0B1B32]/20 bg-white px-3 py-2 text-sm text-[#0B1B32] outline-none focus:border-[#C89B3C] focus:ring-2 focus:ring-[#C89B3C]/30"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#0B1B32]">UF</label>
              <input
                type="text"
                maxLength={2}
                value={payload.church.state}
                onChange={(e) =>
                  setPayload((prev) => ({
                    ...prev,
                    church: { ...prev.church, state: e.target.value.toUpperCase() },
                  }))
                }
                placeholder="SP"
                className="mt-1 w-full rounded-xl border border-[#0B1B32]/20 bg-white px-3 py-2 text-sm uppercase text-[#0B1B32] outline-none focus:border-[#C89B3C] focus:ring-2 focus:ring-[#C89B3C]/30"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#0B1B32]">
                Telefone / WhatsApp de Contato
              </label>
              <input
                type="text"
                value={payload.church.phone}
                onChange={(e) =>
                  setPayload((prev) => ({
                    ...prev,
                    church: { ...prev.church, phone: e.target.value },
                  }))
                }
                placeholder="(11) 99999-9999"
                className="mt-1 w-full rounded-xl border border-[#0B1B32]/20 bg-white px-3 py-2 text-sm text-[#0B1B32] outline-none focus:border-[#C89B3C] focus:ring-2 focus:ring-[#C89B3C]/30"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-[#0B1B32]">
              Observações Gerais de Implantação (Opcional)
            </label>
            <textarea
              rows={2}
              value={payload.church.notes}
              onChange={(e) =>
                setPayload((prev) => ({
                  ...prev,
                  church: { ...prev.church, notes: e.target.value },
                }))
              }
              placeholder="Informações úteis sobre horários de culto, unidades ou particularidades da igreja..."
              className="mt-1 w-full rounded-xl border border-[#0B1B32]/20 bg-white px-3 py-2 text-sm text-[#0B1B32] outline-none focus:border-[#C89B3C] focus:ring-2 focus:ring-[#C89B3C]/30"
            />
          </div>
        </section>

        {/* 2. Ministérios */}
        <section
          id="sec-ministerios"
          className="rounded-2xl border border-[#0B1B32]/12 bg-[#FFFCF7] p-6 shadow-sm space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-extrabold text-[#0B1B32]">
                2. Ministérios ({payload.ministries.length})
              </h2>
              <p className="text-xs text-[#0B1B32]/65">
                Cadastre os ministérios e equipes de serviço da igreja.
              </p>
            </div>
            <button
              type="button"
              onClick={addMinistry}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1B32] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#13294B]"
            >
              <Plus className="h-4 w-4 text-[#C89B3C]" />
              Adicionar Ministério
            </button>
          </div>

          {payload.ministries.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#0B1B32]/25 bg-[#F7F2E8]/60 p-6 text-center text-xs text-[#0B1B32]/65">
              Nenhum ministério adicionado ainda. Adicione manualmente acima ou envie a planilha Excel.
            </div>
          ) : (
            <div className="space-y-3">
              {payload.ministries.map((min, idx) => (
                <div
                  key={min.id}
                  className="grid grid-cols-1 gap-3 rounded-xl border border-[#0B1B32]/12 bg-[#F7F2E8]/55 p-3 sm:grid-cols-12 sm:items-center"
                >
                  <div className="sm:col-span-4">
                    <label className="text-[11px] font-bold text-[#0B1B32]/75">
                      Nome #{idx + 1}
                    </label>
                    <input
                      type="text"
                      value={min.name}
                      onChange={(e) => updateMinistry(min.id, { name: e.target.value })}
                      placeholder="Ex.: Louvor e Adoração"
                      className="mt-0.5 w-full rounded-lg border border-[#0B1B32]/20 bg-white px-2.5 py-1.5 text-sm text-[#0B1B32] outline-none focus:border-[#C89B3C]"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label className="text-[11px] font-bold text-[#0B1B32]/75">
                      Descrição (Opcional)
                    </label>
                    <input
                      type="text"
                      value={min.description}
                      onChange={(e) =>
                        updateMinistry(min.id, { description: e.target.value })
                      }
                      placeholder="Finalidade e atuação do ministério"
                      className="mt-0.5 w-full rounded-lg border border-[#0B1B32]/20 bg-white px-2.5 py-1.5 text-sm text-[#0B1B32] outline-none focus:border-[#C89B3C]"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="text-[11px] font-bold text-[#0B1B32]/75">
                      Critério Jornada (Opcional)
                    </label>
                    <input
                      type="text"
                      value={min.journeyCriteria}
                      onChange={(e) =>
                        updateMinistry(min.id, { journeyCriteria: e.target.value })
                      }
                      placeholder="Ex.: Participar de grupo"
                      className="mt-0.5 w-full rounded-lg border border-[#0B1B32]/20 bg-white px-2.5 py-1.5 text-sm text-[#0B1B32] outline-none focus:border-[#C89B3C]"
                    />
                  </div>
                  <div className="flex justify-end sm:col-span-1 sm:pt-4">
                    <button
                      type="button"
                      onClick={() => removeMinistry(min.id)}
                      aria-label={`Remover ministério ${min.name || idx + 1}`}
                      className="rounded-lg p-2 text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 3. Pequenos Grupos (Lifes) */}
        <section
          id="sec-grupos"
          className="rounded-2xl border border-[#0B1B32]/12 bg-[#FFFCF7] p-6 shadow-sm space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-extrabold text-[#0B1B32]">
                3. Pequenos Grupos / {payload.church.smallGroupTerm || "Lifes"} (
                {payload.lifes.length})
              </h2>
              <p className="text-xs text-[#0B1B32]/65">
                Cadastre os grupos, bairros, dias, horários e líderes responsáveis.
              </p>
            </div>
            <button
              type="button"
              onClick={addLife}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1B32] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#13294B]"
            >
              <Plus className="h-4 w-4 text-[#C89B3C]" />
              Adicionar Grupo
            </button>
          </div>

          {payload.lifes.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#0B1B32]/25 bg-[#F7F2E8]/60 p-6 text-center text-xs text-[#0B1B32]/65">
              Nenhum grupo cadastrado ainda. Adicione manualmente ou importe via planilha Excel.
            </div>
          ) : (
            <div className="space-y-3">
              {payload.lifes.map((life, idx) => (
                <div
                  key={life.id}
                  className="rounded-xl border border-[#0B1B32]/12 bg-[#F7F2E8]/55 p-3 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-[#0B1B32]">
                      Grupo #{idx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeLife(life.id)}
                      aria-label={`Remover grupo ${life.name || idx + 1}`}
                      className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <input
                      type="text"
                      value={life.name}
                      onChange={(e) => updateLife(life.id, { name: e.target.value })}
                      placeholder="Nome do Grupo *"
                      className="rounded-lg border border-[#0B1B32]/20 bg-white px-2.5 py-1.5 text-sm text-[#0B1B32] outline-none focus:border-[#C89B3C]"
                    />
                    <input
                      type="text"
                      value={life.neighborhood}
                      onChange={(e) =>
                        updateLife(life.id, { neighborhood: e.target.value })
                      }
                      placeholder="Bairro / Região"
                      className="rounded-lg border border-[#0B1B32]/20 bg-white px-2.5 py-1.5 text-sm text-[#0B1B32] outline-none focus:border-[#C89B3C]"
                    />
                    <input
                      type="text"
                      value={life.meetingDay}
                      onChange={(e) =>
                        updateLife(life.id, { meetingDay: e.target.value })
                      }
                      placeholder="Dia (ex.: quarta)"
                      className="rounded-lg border border-[#0B1B32]/20 bg-white px-2.5 py-1.5 text-sm text-[#0B1B32] outline-none focus:border-[#C89B3C]"
                    />
                    <input
                      type="text"
                      value={life.meetingTime}
                      onChange={(e) =>
                        updateLife(life.id, { meetingTime: e.target.value })
                      }
                      placeholder="Horário (ex.: 20:00)"
                      className="rounded-lg border border-[#0B1B32]/20 bg-white px-2.5 py-1.5 text-sm text-[#0B1B32] outline-none focus:border-[#C89B3C]"
                    />
                    <input
                      type="text"
                      value={life.leaderName}
                      onChange={(e) =>
                        updateLife(life.id, { leaderName: e.target.value })
                      }
                      placeholder="Nome do Líder"
                      className="rounded-lg border border-[#0B1B32]/20 bg-white px-2.5 py-1.5 text-sm text-[#0B1B32] outline-none focus:border-[#C89B3C]"
                    />
                    <input
                      type="email"
                      value={life.leaderEmail}
                      onChange={(e) =>
                        updateLife(life.id, { leaderEmail: e.target.value })
                      }
                      placeholder="E-mail do Líder"
                      className="rounded-lg border border-[#0B1B32]/20 bg-white px-2.5 py-1.5 text-sm text-[#0B1B32] outline-none focus:border-[#C89B3C]"
                    />
                    <input
                      type="text"
                      value={life.coLeaderName}
                      onChange={(e) =>
                        updateLife(life.id, { coLeaderName: e.target.value })
                      }
                      placeholder="Nome do Co-líder"
                      className="rounded-lg border border-[#0B1B32]/20 bg-white px-2.5 py-1.5 text-sm text-[#0B1B32] outline-none focus:border-[#C89B3C]"
                    />
                    <input
                      type="text"
                      value={life.address}
                      onChange={(e) => updateLife(life.id, { address: e.target.value })}
                      placeholder="Endereço / Anfitrião"
                      className="rounded-lg border border-[#0B1B32]/20 bg-white px-2.5 py-1.5 text-sm text-[#0B1B32] outline-none focus:border-[#C89B3C]"
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 4. Líderes e Membros */}
        <section
          id="sec-pessoas"
          className="rounded-2xl border border-[#0B1B32]/12 bg-[#FFFCF7] p-6 shadow-sm space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-extrabold text-[#0B1B32]">
                4. Líderes e Membros ({payload.people.length})
              </h2>
              <p className="text-xs text-[#0B1B32]/65">
                Informe pastores, coordenadores, líderes, membros e visitantes com seus grupos e ministérios.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={peopleFilter}
                onChange={(e) => setPeopleFilter(e.target.value)}
                aria-label="Filtrar pessoas por papel"
                className="rounded-xl border border-[#0B1B32]/20 bg-white px-3 py-2 text-xs font-bold text-[#0B1B32]"
              >
                <option value="all">Todos ({payload.people.length})</option>
                <option value="leadership">Liderança</option>
                <option value="member">Membros</option>
                <option value="visitor">Visitantes</option>
              </select>
              <button
                type="button"
                onClick={addPerson}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1B32] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#13294B]"
              >
                <Plus className="h-4 w-4 text-[#C89B3C]" />
                Adicionar Pessoa
              </button>
            </div>
          </div>

          {filteredPeople.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#0B1B32]/25 bg-[#F7F2E8]/60 p-6 text-center text-xs text-[#0B1B32]/65">
              Nenhuma pessoa nesta visualização. Adicione manualmente ou suba sua planilha Excel (.xlsx).
            </div>
          ) : (
            <div className="space-y-3">
              {filteredPeople.map((person, idx) => (
                <div
                  key={person.id}
                  className="rounded-xl border border-[#0B1B32]/12 bg-[#F7F2E8]/55 p-3 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-[#0B1B32]">
                      Pessoa #{idx + 1} {person.fullName ? `— ${person.fullName}` : ""}
                    </span>
                    <button
                      type="button"
                      onClick={() => removePerson(person.id)}
                      aria-label={`Remover pessoa ${person.fullName || idx + 1}`}
                      className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <input
                      type="text"
                      value={person.fullName}
                      onChange={(e) =>
                        updatePerson(person.id, { fullName: e.target.value })
                      }
                      placeholder="Nome Completo *"
                      className="rounded-lg border border-[#0B1B32]/20 bg-white px-2.5 py-1.5 text-sm text-[#0B1B32] outline-none focus:border-[#C89B3C]"
                    />
                    <select
                      value={person.roleType}
                      onChange={(e) =>
                        updatePerson(person.id, {
                          roleType: e.target.value as OnboardingRoleType,
                        })
                      }
                      aria-label="Papel da pessoa"
                      className="rounded-lg border border-[#0B1B32]/20 bg-white px-2.5 py-1.5 text-sm text-[#0B1B32] outline-none focus:border-[#C89B3C]"
                    >
                      {ROLE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="email"
                      value={person.email}
                      onChange={(e) => updatePerson(person.id, { email: e.target.value })}
                      placeholder="E-mail"
                      className="rounded-lg border border-[#0B1B32]/20 bg-white px-2.5 py-1.5 text-sm text-[#0B1B32] outline-none focus:border-[#C89B3C]"
                    />
                    <input
                      type="text"
                      value={person.phone}
                      onChange={(e) => updatePerson(person.id, { phone: e.target.value })}
                      placeholder="Telefone / WhatsApp"
                      className="rounded-lg border border-[#0B1B32]/20 bg-white px-2.5 py-1.5 text-sm text-[#0B1B32] outline-none focus:border-[#C89B3C]"
                    />
                    <input
                      type="text"
                      value={person.lifeName}
                      onChange={(e) =>
                        updatePerson(person.id, { lifeName: e.target.value })
                      }
                      placeholder={`Grupo / ${payload.church.smallGroupTerm || "Life"}`}
                      className="rounded-lg border border-[#0B1B32]/20 bg-white px-2.5 py-1.5 text-sm text-[#0B1B32] outline-none focus:border-[#C89B3C]"
                    />
                    <input
                      type="text"
                      value={person.ministryNames.join(", ")}
                      onChange={(e) =>
                        updatePerson(person.id, {
                          ministryNames: e.target.value
                            .split(/[;,]+/)
                            .map((s) => s.trim())
                            .filter(Boolean),
                        })
                      }
                      placeholder="Ministérios (separados por vírgula)"
                      className="rounded-lg border border-[#0B1B32]/20 bg-white px-2.5 py-1.5 text-sm text-[#0B1B32] outline-none focus:border-[#C89B3C]"
                    />
                    <input
                      type="text"
                      value={person.preferredName}
                      onChange={(e) =>
                        updatePerson(person.id, { preferredName: e.target.value })
                      }
                      placeholder="Apelido / Como prefere ser chamado"
                      className="rounded-lg border border-[#0B1B32]/20 bg-white px-2.5 py-1.5 text-sm text-[#0B1B32] outline-none focus:border-[#C89B3C]"
                    />
                    <input
                      type="text"
                      value={person.notes}
                      onChange={(e) => updatePerson(person.id, { notes: e.target.value })}
                      placeholder="Observações operacionais"
                      className="rounded-lg border border-[#0B1B32]/20 bg-white px-2.5 py-1.5 text-sm text-[#0B1B32] outline-none focus:border-[#C89B3C]"
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Rodapé de confirmação */}
        <footer className="flex flex-col items-center justify-between gap-4 rounded-2xl border border-[#0B1B32]/12 bg-[#FFFCF7] p-5 shadow-sm sm:flex-row">
          <div className="text-xs text-[#0B1B32]/75">
            <strong className="text-[#0B1B32]">Importação Idempotente:</strong>{" "}
            Reenviar este formulário ou subir outra planilha atualizada não duplica ministérios, grupos nem pessoas já importadas.
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={isSavingDraft}
              onClick={() => void handleSaveServerDraft()}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#0B1B32]/20 bg-white px-4 py-2 text-xs font-bold text-[#0B1B32] hover:bg-[#F7F2E8] disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              Salvar Rascunho
            </button>
            <button
              type="button"
              disabled={isImporting}
              onClick={() => void handleConfirmImport()}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#0B1B32] px-5 py-2 text-sm font-extrabold text-white hover:bg-[#13294B] disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4 text-[#C89B3C]" />
              {isImporting ? "Importando..." : "Confirmar Importação no Meu Chamado"}
            </button>
          </div>
        </footer>
      </main>
    </div>
  );
}
