"use client";

import {
  type FormEvent,
  useRef,
  useState,
} from "react";
import {
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  CircleAlert,
  LoaderCircle,
  Route,
  ShieldCheck,
  UserRoundCheck,
} from "lucide-react";
import {
  getEligibleNextStepTemplates,
  type NextStepTemplate,
} from "@/lib/next-step-templates";
import { normalizeSmallGroupTerm } from "@/lib/small-group-term";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";

type LeaderOption = {
  personId: string;
  name: string;
  role: string;
};

type NextStepFormProps = {
  personId: string;
  personName: string;
  suggestedTemplateIds: string[];
  leaders: LeaderOption[];
  defaultResponsiblePersonId:
    | string
    | null;
  smallGroupTerm?: string | null;
};

type CreateNextStepResponse = {
  nextStepId: string;
  personId: string;
  created: boolean;
};

function getRoleLabel(role: string, smallGroupTerm?: string | null): string {
  const groupTerm = normalizeSmallGroupTerm(smallGroupTerm);
  const labels: Record<string, string> = {
    owner: "Proprietário",
    administrator: "Administrador",
    pastor: "Pastor",
    leader: "Líder",
    discipler: "Discipulador",
    cell_leader: `Líder de ${groupTerm}`,
    caregiver: "Cuidador Aprovado",
  };

  return labels[role] ?? role;
}

function createRequestId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }

  const bytes = new Uint8Array(16);

  crypto.getRandomValues(bytes);

  bytes[6] =
    (bytes[6] & 0x0f) | 0x40;

  bytes[8] =
    (bytes[8] & 0x3f) | 0x80;

  const hexadecimal = Array.from(bytes)
    .map((value) =>
      value.toString(16).padStart(2, "0"),
    )
    .join("");

  return [
    hexadecimal.slice(0, 8),
    hexadecimal.slice(8, 12),
    hexadecimal.slice(12, 16),
    hexadecimal.slice(16, 20),
    hexadecimal.slice(20),
  ].join("-");
}

export function NextStepForm({
  personId,
  personName,
  suggestedTemplateIds,
  leaders,
  defaultResponsiblePersonId,
  smallGroupTerm,
}: NextStepFormProps) {
  const requestIdRef =
    useRef<string | null>(null);

  const [stepMode, setStepMode] = useState<"select_template" | "form">("select_template");

  const [title, setTitle] =
    useState("");

  const [reason, setReason] =
    useState("");

  const [description, setDescription] =
    useState("");

  const [priority, setPriority] =
    useState("medium");

  const [dueAt, setDueAt] =
    useState("");

  const [
    responsiblePersonId,
    setResponsiblePersonId,
  ] = useState(
    defaultResponsiblePersonId ?? "",
  );

  const [isSubmitting, setIsSubmitting] =
    useState(false);

  const [errorMessage, setErrorMessage] =
    useState<string | null>(null);

  const [createdNextStepId, setCreatedNextStepId] =
    useState<string | null>(null);

  function handleSelectTemplate(template: NextStepTemplate | null) {
    if (template) {
      setTitle(template.title);
      setReason(template.reason);
      setDescription(template.description);
      setPriority(template.priority);
    } else {
      setTitle("");
      setReason("");
      setDescription("");
      setPriority("medium");
    }
    setStepMode("form");
  }

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    setErrorMessage(null);

    const cleanTitle = title.trim();

    if (cleanTitle.length < 3) {
      setErrorMessage(
        "Informe um título com pelo menos 3 caracteres.",
      );
      return;
    }

    let dueAtIso: string | null = null;

    if (dueAt) {
      const dueDate = new Date(dueAt);

      if (
        Number.isNaN(dueDate.getTime()) ||
        dueDate.getTime() <= Date.now()
      ) {
        setErrorMessage(
          "Informe um prazo futuro.",
        );
        return;
      }

      dueAtIso = dueDate.toISOString();
    }

    if (!requestIdRef.current) {
      requestIdRef.current =
        createRequestId();
    }

    setIsSubmitting(true);

    try {
      const response = await fetch(
        "/api/next-steps",
        {
          method: "POST",
          headers: {
            "Content-Type":
              "application/json",
          },
          body: JSON.stringify({
            personId,
            title: cleanTitle,
            reason: reason.trim() || null,
            description:
              description.trim() || null,
            priority,
            dueAt: dueAtIso,
            responsiblePersonId:
              responsiblePersonId || null,
            clientRequestId:
              requestIdRef.current,
          }),
        },
      );

      const result = (await response.json()) as
        | CreateNextStepResponse
        | { message?: string };

      if (
        !response.ok ||
        !("nextStepId" in result)
      ) {
        throw new Error(
          "message" in result &&
            result.message
            ? result.message
            : "Não foi possível criar o próximo passo.",
        );
      }

      setCreatedNextStepId(
        result.nextStepId,
      );
    } catch (error: unknown) {
      console.error(
        "Erro ao criar próximo passo:",
        error,
      );

      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Não foi possível criar o próximo passo.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleCreateAnother() {
    requestIdRef.current = null;

    setCreatedNextStepId(null);
    setTitle("");
    setReason("");
    setDescription("");
    setPriority("medium");
    setDueAt("");
    setResponsiblePersonId(
      defaultResponsiblePersonId ?? "",
    );
    setErrorMessage(null);
    setStepMode("select_template");
  }

  if (createdNextStepId) {
    return (
      <Card className="py-10 text-center">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
          <CheckCircle2 className="h-8 w-8" />
        </div>

        <p className="mt-7 text-xs font-extrabold uppercase tracking-[0.18em] text-[#9B7C39]">
          Próximo passo registrado
        </p>

        <h2 className="mt-3 text-3xl font-black text-[#0B1D36]">
          A ação foi criada com sucesso.
        </h2>

        <p className="mx-auto mt-4 max-w-xl leading-7 text-[#122B4A]/65">
          O próximo passo de {personName} já
          aparecerá na Jornada da Pessoa e na
          Central Pastoral.
        </p>

        <div className="mx-auto mt-8 grid max-w-md gap-3 sm:grid-cols-2">
          <Button
            href={`/pessoas/${personId}`}
            fullWidth
          >
            Voltar à jornada
          </Button>

          <Button
            type="button"
            variant="outline"
            fullWidth
            onClick={handleCreateAnother}
          >
            Criar outro
          </Button>
        </div>
      </Card>
    );
  }

  const allTemplates = getEligibleNextStepTemplates([], undefined, smallGroupTerm);

  if (stepMode === "select_template") {
    const suggestedTemplates = suggestedTemplateIds
      .map(id => allTemplates.find(t => t.id === id))
      .filter((t): t is NextStepTemplate => Boolean(t));

    const otherTemplates = allTemplates.filter(t => !suggestedTemplateIds.includes(t.id));

    return (
      <div className="space-y-6">
        <Card>
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#122B4A] text-white">
              <Route className="h-6 w-6" />
            </div>
            <div>
              <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#9B7C39]">
                Nova ação para
              </p>
              <h2 className="mt-2 text-2xl font-black text-[#0B1D36]">
                {personName}
              </h2>
              <p className="mt-2 text-sm leading-6 text-[#122B4A]/60">
                Selecione uma das ações sugeridas para este momento, ou crie uma ação personalizada.
              </p>
            </div>
          </div>
        </Card>

        {suggestedTemplates.length > 0 && (
          <div className="space-y-3">
            <h3 className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#0B1D36] px-2">
              Ações sugeridas para este momento
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              {suggestedTemplates.slice(0, 3).map(template => (
                <button
                  key={template.id}
                  type="button"
                  onClick={() => handleSelectTemplate(template)}
                  className="text-left bg-[#FFFCF7] border-2 border-[#C4A35A]/30 rounded-2xl p-5 transition-all hover:border-[#C4A35A] hover:bg-[#F6F2E9] hover:shadow-sm focus:outline-none focus:ring-2 focus:ring-[#C4A35A]/20"
                >
                  <h4 className="font-black text-[#0B1D36] text-sm">{template.title}</h4>
                  <p className="mt-1.5 text-xs text-[#122B4A]/60 leading-5">{template.description}</p>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-3">
          <h3 className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#0B1D36] px-2 mt-4">
            Outras ações
          </h3>
          <div className="grid gap-3 sm:grid-cols-2">
            {otherTemplates.map(template => (
              <button
                key={template.id}
                type="button"
                onClick={() => handleSelectTemplate(template)}
                className="text-left bg-white border border-[#122B4A]/10 rounded-2xl p-5 transition-all hover:border-[#122B4A]/30 focus:outline-none focus:ring-2 focus:ring-[#C4A35A]/20"
              >
                <h4 className="font-black text-[#0B1D36] text-sm">{template.title}</h4>
                <p className="mt-1.5 text-xs text-[#122B4A]/60 leading-5 line-clamp-2">{template.description}</p>
              </button>
            ))}

            <button
              type="button"
              onClick={() => handleSelectTemplate(null)}
              className="text-left bg-[#F6F2E9] border border-[#122B4A]/10 rounded-2xl p-5 transition-all hover:border-[#122B4A]/30 focus:outline-none focus:ring-2 focus:ring-[#C4A35A]/20"
            >
              <h4 className="font-black text-[#0B1D36] text-sm">Criar outra ação</h4>
              <p className="mt-1.5 text-xs text-[#122B4A]/60 leading-5">Preencher manualmente o título e os detalhes de um próximo passo customizado.</p>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-6"
    >
      <Card>
        <div className="flex items-start gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#122B4A] text-white">
            <Route className="h-6 w-6" />
          </div>

          <div className="flex-1">
            <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#9B7C39]">
              Pessoa acompanhada
            </p>

            <h2 className="mt-2 text-2xl font-black text-[#0B1D36]">
              {personName}
            </h2>

            <div className="mt-4 flex items-center justify-between gap-4 flex-wrap">
              <p className="text-sm leading-6 text-[#122B4A]/60">
                Configure os detalhes da ação antes de salvar.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setStepMode("select_template")}
              >
                Mudar ação
              </Button>
            </div>
          </div>
        </div>
      </Card>

      <Card>
        <div>
          <label
            htmlFor="template-select"
            className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.13em] text-[#122B4A]/55"
          >
            <ClipboardCheck className="h-4 w-4 text-[#9B7C39]" />
            Ação Pastoral (Lista Padronizada)
          </label>

          <select
            id="template-select"
            value={allTemplates.find((t) => t.title === title)?.id ?? (title ? "custom" : "")}
            onChange={(event) => {
              const selectedId = event.target.value;
              if (selectedId === "custom") {
                setTitle("");
                setReason("");
                setDescription("");
                setPriority("medium");
              } else {
                const found = allTemplates.find((t) => t.id === selectedId);
                if (found) {
                  setTitle(found.title);
                  setReason(found.reason);
                  setDescription(found.description);
                  setPriority(found.priority);
                }
              }
            }}
            className="mt-2 min-h-12 w-full rounded-xl border border-[#122B4A]/15 bg-white px-4 text-sm font-semibold text-[#0B1D36] outline-none transition focus:border-[#C4A35A] focus:ring-2 focus:ring-[#C4A35A]/20"
          >
            <option value="" disabled>Selecione uma ação padronizada...</option>
            {allTemplates.map((tmpl) => (
              <option key={tmpl.id} value={tmpl.id}>
                {tmpl.title}
              </option>
            ))}
            <option value="custom">Outro (personalizado)...</option>
          </select>

          {(!allTemplates.some((t) => t.title === title) || title === "") && (
            <div className="mt-4">
              <label
                htmlFor="title"
                className="block text-xs font-bold text-[#122B4A]/70 mb-1"
              >
                Título personalizado da ação *
              </label>
              <input
                id="title"
                name="title"
                type="text"
                required
                maxLength={180}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="Ex: Convidar para conhecer um ministério"
                className="min-h-12 w-full rounded-xl border border-[#122B4A]/15 bg-white px-4 text-sm font-semibold text-[#0B1D36] outline-none transition focus:border-[#C4A35A] focus:ring-2 focus:ring-[#C4A35A]/20"
              />
            </div>
          )}
        </div>

        <div className="mt-6">
          <label
            htmlFor="reason"
            className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.13em] text-[#122B4A]/55"
          >
            <Route className="h-4 w-4 text-[#9B7C39]" />
            Motivo
          </label>

          <textarea
            id="reason"
            name="reason"
            maxLength={1500}
            rows={4}
            value={reason}
            onChange={(event) =>
              setReason(event.target.value)
            }
            placeholder="Explique por que essa ação é recomendada."
            className="mt-2 w-full resize-y rounded-xl border border-[#122B4A]/15 bg-white px-4 py-3 text-sm font-semibold leading-6 text-[#0B1D36] outline-none transition focus:border-[#C4A35A] focus:ring-2 focus:ring-[#C4A35A]/20"
          />
        </div>

        <div className="mt-6">
          <label
            htmlFor="description"
            className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.13em] text-[#122B4A]/55"
          >
            <FileText className="h-4 w-4 text-[#9B7C39]" />
            Orientações adicionais
          </label>

          <textarea
            id="description"
            name="description"
            maxLength={2000}
            rows={4}
            value={description}
            onChange={(event) =>
              setDescription(event.target.value)
            }
            placeholder="Inclua informações que ajudarão na execução da ação."
            className="mt-2 w-full resize-y rounded-xl border border-[#122B4A]/15 bg-white px-4 py-3 text-sm font-semibold leading-6 text-[#0B1D36] outline-none transition focus:border-[#C4A35A] focus:ring-2 focus:ring-[#C4A35A]/20"
          />
        </div>

        <div className="mt-6 grid gap-5 md:grid-cols-2">
          <div>
            <label
              htmlFor="priority"
              className="text-xs font-extrabold uppercase tracking-[0.13em] text-[#122B4A]/55"
            >
              Prioridade
            </label>

            <select
              id="priority"
              name="priority"
              value={priority}
              onChange={(event) =>
                setPriority(event.target.value)
              }
              className="mt-2 min-h-12 w-full rounded-xl border border-[#122B4A]/15 bg-white px-4 text-sm font-semibold text-[#0B1D36] outline-none transition focus:border-[#C4A35A] focus:ring-2 focus:ring-[#C4A35A]/20"
            >
              <option value="low">Baixa</option>
              <option value="medium">Média</option>
              <option value="high">Alta</option>
              <option value="urgent">
                Urgente
              </option>
            </select>
          </div>

          <div>
            <label
              htmlFor="dueAt"
              className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.13em] text-[#122B4A]/55"
            >
              <CalendarDays className="h-4 w-4 text-[#9B7C39]" />
              Prazo
            </label>

            <input
              id="dueAt"
              name="dueAt"
              type="datetime-local"
              value={dueAt}
              onChange={(event) =>
                setDueAt(event.target.value)
              }
              className="mt-2 min-h-12 w-full rounded-xl border border-[#122B4A]/15 bg-white px-4 text-sm font-semibold text-[#0B1D36] outline-none transition focus:border-[#C4A35A] focus:ring-2 focus:ring-[#C4A35A]/20"
            />
          </div>
        </div>

        <div className="mt-6 rounded-2xl bg-[#F6F2E9] p-5">
          <label
            htmlFor="responsiblePersonId"
            className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.13em] text-[#122B4A]/45"
          >
            <UserRoundCheck className="h-4 w-4 text-[#9B7C39]" />
            Responsável pela ação
          </label>

          <select
            id="responsiblePersonId"
            name="responsiblePersonId"
            value={responsiblePersonId}
            onChange={(event) =>
              setResponsiblePersonId(
                event.target.value,
              )
            }
            disabled={leaders.length === 0}
            className="mt-3 min-h-12 w-full rounded-xl border border-[#122B4A]/15 bg-white px-4 text-sm font-semibold text-[#0B1D36] outline-none transition focus:border-[#C4A35A] focus:ring-2 focus:ring-[#C4A35A]/20 disabled:cursor-not-allowed disabled:bg-[#122B4A]/5 disabled:text-[#122B4A]/40"
          >
            <option value="">
              A definir
            </option>

            {leaders.map((leader) => (
              <option
                key={leader.personId}
                value={leader.personId}
              >
                {leader.name} —{" "}
                {getRoleLabel(leader.role, smallGroupTerm)}
              </option>
            ))}
          </select>

          {defaultResponsiblePersonId && (
            <p className="mt-2 text-xs leading-5 text-[#122B4A]/55">
              O líder responsável pela Jornada foi
              selecionado automaticamente. Você pode
              escolher outro responsável para esta
              ação.
            </p>
          )}

          {leaders.length === 0 && (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
              <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />

              <p className="text-xs leading-5 text-amber-900/75">
                Nenhum usuário interno ativo está
                disponível. A ação será criada como
                “A definir”.
              </p>
            </div>
          )}
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="mt-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700"
          >
            {errorMessage}
          </div>
        )}

        <Button
          type="submit"
          fullWidth
          size="lg"
          disabled={isSubmitting}
          className="mt-7"
        >
          {isSubmitting ? (
            <>
              <LoaderCircle className="h-5 w-5 animate-spin" />
              Criando próximo passo...
            </>
          ) : (
            <>
              <ClipboardCheck className="h-5 w-5" />
              Criar próximo passo
            </>
          )}
        </Button>

        <div className="mt-5 flex items-start gap-3 rounded-xl border border-[#122B4A]/10 bg-[#FFFCF7] px-4 py-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#9B7C39]" />

          <p className="text-xs leading-5 text-[#122B4A]/60">
            A ação será vinculada à pessoa, à igreja,
            à Jornada atual e ao usuário que realizou
            o registro.
          </p>
        </div>
      </Card>
    </form>
  );
}
