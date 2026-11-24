"use client";

import React, { useState, useTransition, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  Plus,
  ArrowUp,
  ArrowDown,
  Edit3,
  Archive,
  RefreshCw,
  Lock,
  Sparkles,
  ShieldAlert,
  Layers,
  CheckCircle2,
  AlertCircle,
  HelpCircle,
  Info,
  X,
  Loader2,
  Calendar,
  Compass,
} from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import {
  JourneyIcon,
  AVAILABLE_JOURNEY_ICONS,
  AVAILABLE_JOURNEY_COLORS,
} from "@/components/journey/JourneyIcon";
import type {
  JourneyMilestoneCompletionType,
  JourneyModel,
  JourneyMilestone,
  JourneyTemplateKey,
} from "@/types/journey";
import {
  createChurchJourneyMilestoneAction,
  updateChurchJourneyMilestoneAction,
  reorderChurchJourneyMilestonesAction,
  archiveChurchJourneyMilestoneAction,
  restoreChurchJourneyMilestoneAction,
  applyJourneyModelTemplateAction,
  updateChurchSmallGroupTermAction,
} from "./actions";

interface QuickStageSuggestion {
  key: string;
  category: "essential" | "complementary";
  displayName: string;
  description: string;
  iconName: string;
  colorHex: string;
  isRequired: boolean;
  completionType: JourneyMilestoneCompletionType;
  estimatedDays: number;
}

function buildQuickStageSuggestions(smallGroupTerm: string): QuickStageSuggestion[] {
  return [
    {
      key: "primeiro_contato",
      category: "essential",
      displayName: "Primeiro Contato / Acolhimento",
      description: "Recepção inicial de visitantes e novos convertidos com registro de cuidado pastoral.",
      iconName: "user-plus",
      colorHex: "#2563EB",
      isRequired: true,
      completionType: "manual",
      estimatedDays: 7,
    },
    {
      key: "integrado_life",
      category: "essential",
      displayName: `Integração em ${smallGroupTerm}`,
      description: `Acompanhamento de entrada e participação ativa em um(a) ${smallGroupTerm}.`,
      iconName: "users",
      colorHex: "#0D9488",
      isRequired: true,
      completionType: "manual",
      estimatedDays: 14,
    },
    {
      key: "batismo",
      category: "essential",
      displayName: "Batismo nas Águas",
      description: "Preparação doutrinária e celebração pública do batismo nas águas.",
      iconName: "droplet",
      colorHex: "#0284C7",
      isRequired: true,
      completionType: "manual",
      estimatedDays: 45,
    },
    {
      key: "discipulado",
      category: "essential",
      displayName: "Discipulado / Crescimento",
      description: "Ciclo de fundamentos da fé, Palavra e consolidação espiritual em comunidade.",
      iconName: "book-open",
      colorHex: "#D97706",
      isRequired: true,
      completionType: "manual",
      estimatedDays: 60,
    },
    {
      key: "spiritual_gifts_test",
      category: "essential",
      displayName: "Teste de Dons / Descoberta do Chamado",
      description: "Concluída automaticamente ao realizar a avaliação real de dons espirituais e vocação.",
      iconName: "sparkles",
      colorHex: "#9333EA",
      isRequired: true,
      completionType: "spiritual_gifts_test",
      estimatedDays: 21,
    },
    {
      key: "servico_ministerial",
      category: "essential",
      displayName: "Serviço em Ministério",
      description: "Engajamento prático servindo com seus dons em uma equipe ou ministério da igreja.",
      iconName: "hand-metal",
      colorHex: "#059669",
      isRequired: true,
      completionType: "manual",
      estimatedDays: 30,
    },
    {
      key: "formacao_lideres",
      category: "complementary",
      displayName: "Formação de Líderes",
      description: "Capacitação para cuidar de pessoas, coordenar equipes e liderar com maturidade.",
      iconName: "graduation-cap",
      colorHex: "#4F46E5",
      isRequired: false,
      completionType: "manual",
      estimatedDays: 90,
    },
    {
      key: "multiplicacao",
      category: "complementary",
      displayName: "Multiplicação",
      description: `Envio, abertura de novos grupos (${smallGroupTerm}) e formação de novos discipuladores.`,
      iconName: "layers",
      colorHex: "#EA580C",
      isRequired: false,
      completionType: "manual",
      estimatedDays: 120,
    },
    {
      key: "encontro_retiro",
      category: "complementary",
      displayName: "Encontro / Retiro",
      description: "Imersão espiritual, renovação e cura interior para fortalecer a caminhada.",
      iconName: "sun",
      colorHex: "#7C3AED",
      isRequired: false,
      completionType: "manual",
      estimatedDays: 45,
    },
    {
      key: "membresia_oficial",
      category: "complementary",
      displayName: "Membresia Oficial",
      description: "Aliança formal de membresia, visão ministerial e integração plena na igreja.",
      iconName: "award",
      colorHex: "#475569",
      isRequired: false,
      completionType: "manual",
      estimatedDays: 30,
    },
  ];
}
import {
  normalizeSmallGroupTerm,
  SMALL_GROUP_TERM_PRESETS,
} from "@/lib/small-group-term";

interface JourneyManagementClientProps {
  churchId: string;
  churchName: string;
  userRole: string;
  initialSmallGroupTerm: string;
  model: JourneyModel | null;
  activeMilestones: JourneyMilestone[];
  archivedMilestones: JourneyMilestone[];
}

export function JourneyManagementClient({
  churchId,
  churchName,
  userRole,
  initialSmallGroupTerm,
  model,
  activeMilestones: initialActive,
  archivedMilestones: initialArchived,
}: JourneyManagementClientProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [activeMilestones, setActiveMilestones] = useState<JourneyMilestone[]>(initialActive);
  const [archivedMilestones, setArchivedMilestones] = useState<JourneyMilestone[]>(initialArchived);
  const [activeTab, setActiveTab] = useState<"active" | "archived">("active");
  const normalizedInitialTerm = normalizeSmallGroupTerm(initialSmallGroupTerm);
  const isInitialPreset = SMALL_GROUP_TERM_PRESETS.some(
    (preset) => preset.toLowerCase() === normalizedInitialTerm.toLowerCase(),
  );
  const [smallGroupOption, setSmallGroupOption] = useState<string>(
    isInitialPreset ? normalizedInitialTerm : "custom",
  );
  const [customSmallGroupTerm, setCustomSmallGroupTerm] = useState<string>(
    isInitialPreset ? "" : normalizedInitialTerm,
  );
  const [savedSmallGroupTerm, setSavedSmallGroupTerm] = useState<string>(normalizedInitialTerm);

  async function handleSaveSmallGroupTerm(e: React.FormEvent) {
    e.preventDefault();
    if (!canManageJourney || isPending) return;

    const candidate =
      smallGroupOption === "custom" ? customSmallGroupTerm.trim() : smallGroupOption;
    if (candidate.length < 2 || candidate.length > 40) {
      showError("Informe como sua igreja chama os pequenos grupos (2 a 40 caracteres).");
      return;
    }

    startTransition(async () => {
      const res = await updateChurchSmallGroupTermAction({
        churchId,
        smallGroupTerm: candidate,
      });

      if (!res.success || !res.data) {
        showError(res.error || "Não foi possível salvar a nomenclatura.");
      } else {
        const saved = res.data.smallGroupTerm;
        setSavedSmallGroupTerm(saved);
        showSuccess(`Nomenclatura atualizada para "${saved}" em toda a igreja.`);
        setActiveMilestones((prev) =>
          prev.map((m) => {
            if (m.is_custom) return m;
            if (m.internal_key === "community_life") {
              return { ...m, display_name: saved };
            }
            if (m.internal_key === "integrado_life") {
              return { ...m, display_name: `Integração em ${saved}` };
            }
            if (m.internal_key === "lider_life") {
              return { ...m, display_name: `Liderança de ${saved}` };
            }
            return m;
          }),
        );
        router.refresh();
      }
    });
  }

  // Sincronizar estado local com atualizações de props originadas de revalidatePath e router.refresh()
  useEffect(() => {
    setActiveMilestones(initialActive);
  }, [initialActive]);

  useEffect(() => {
    setArchivedMilestones(initialArchived);
  }, [initialArchived]);

  // Alertas e mensagens
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Estados de Modais
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingMilestone, setEditingMilestone] = useState<JourneyMilestone | null>(null);
  const [archivingMilestone, setArchivingMilestone] = useState<JourneyMilestone | null>(null);
  const [isTemplateModalOpen, setIsTemplateModalOpen] = useState(false);

  // Formulário: Adicionar Etapa
  const [addName, setAddName] = useState("");
  const [addDescription, setAddDescription] = useState("");
  const [addIsRequired, setAddIsRequired] = useState(true);
  const [addPosition, setAddPosition] = useState<number>(activeMilestones.length + 1);
  const [addIconName, setAddIconName] = useState("check-circle");
  const [addColorHex, setAddColorHex] = useState("#0D9488");
  const [addEstimatedDays, setAddEstimatedDays] = useState<string>("");
  const [addInternalKey, setAddInternalKey] = useState<string | null>(null);
  const [addCompletionType, setAddCompletionType] = useState<JourneyMilestoneCompletionType>("manual");
  const [addingSuggestionKey, setAddingSuggestionKey] = useState<string | null>(null);

  // Formulário: Editar Etapa
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editIsRequired, setEditIsRequired] = useState(true);
  const [editIconName, setEditIconName] = useState("check-circle");
  const [editColorHex, setEditColorHex] = useState("#0D9488");
  const [editEstimatedDays, setEditEstimatedDays] = useState<string>("");

  // Formulário: Arquivar Etapa
  const [archiveReason, setArchiveReason] = useState("");

  // Formulário: Aplicar Template
  const [selectedTemplate, setSelectedTemplate] = useState<JourneyTemplateKey>("padrao_nacional");
  const [templateConfirmed, setTemplateConfirmed] = useState(false);

  const isSeniorAdmin = ["owner", "administrator"].includes(userRole);
  const canManageJourney = ["owner", "administrator", "pastor"].includes(userRole);

  const totalRequired = activeMilestones.filter((m) => m.is_required).length;
  const totalOptional = activeMilestones.length - totalRequired;

  function showSuccess(msg: string) {
    setSuccessMessage(msg);
    setErrorMessage(null);
    setTimeout(() => setSuccessMessage(null), 5000);
  }

  function showError(msg: string) {
    setErrorMessage(msg);
    setSuccessMessage(null);
  }

  // ---------------------------------------------------------------------------
  // AÇÕES: Reordenação (Subir / Descer)
  // ---------------------------------------------------------------------------
  async function handleMove(index: number, direction: "up" | "down") {
    if (!model || !canManageJourney || isPending) return;
    const targetIndex = direction === "up" ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= activeMilestones.length) return;

    const newMilestones = [...activeMilestones];
    const [moved] = newMilestones.splice(index, 1);
    newMilestones.splice(targetIndex, 0, moved);

    // Atualização otimista
    setActiveMilestones(newMilestones);

    startTransition(async () => {
      const milestoneIds = newMilestones.map((m) => m.id);
      const res = await reorderChurchJourneyMilestonesAction({
        churchId,
        modelId: model.id,
        milestoneIds,
      });

      if (!res.success) {
        showError(res.error || "Erro ao reordenar as etapas.");
        // Reverte para o estado anterior
        setActiveMilestones(activeMilestones);
      } else {
        showSuccess("Ordem da jornada ministerial atualizada com sucesso.");
        router.refresh();
      }
    });
  }

  // ---------------------------------------------------------------------------
  // AÇÕES: Criar Etapa & Sugestões Rápidas
  // ---------------------------------------------------------------------------
  const quickSuggestions = buildQuickStageSuggestions(savedSmallGroupTerm);

  function isSuggestionAlreadyActive(suggestion: QuickStageSuggestion): boolean {
    const targetKey = suggestion.key.toLowerCase();
    const targetName = suggestion.displayName.trim().toLowerCase();
    return activeMilestones.some((m) => {
      const mKey = (m.internal_key || "").trim().toLowerCase();
      const mName = (m.display_name || "").trim().toLowerCase();
      return (
        mKey === targetKey ||
        mName === targetName ||
        (suggestion.key === "spiritual_gifts_test" &&
          (m.completion_type === "spiritual_gifts_test" || mKey === "spiritual_gifts_test"))
      );
    });
  }

  function applySuggestionToAddForm(suggestion: QuickStageSuggestion) {
    setAddName(suggestion.displayName);
    setAddDescription(suggestion.description);
    setAddIsRequired(suggestion.isRequired);
    setAddIconName(suggestion.iconName);
    setAddColorHex(suggestion.colorHex);
    setAddEstimatedDays(suggestion.estimatedDays ? String(suggestion.estimatedDays) : "");
    setAddInternalKey(
      isSuggestionAlreadyActive(suggestion) && suggestion.key !== "spiritual_gifts_test"
        ? null
        : suggestion.key,
    );
    setAddCompletionType(suggestion.completionType);
  }

  function openAddModal() {
    setAddPosition(activeMilestones.length + 1);
    setAddName("");
    setAddDescription("");
    setAddIsRequired(true);
    setAddIconName("check-circle");
    setAddColorHex("#0D9488");
    setAddEstimatedDays("");
    setAddInternalKey(null);
    setAddCompletionType("manual");
    setIsAddModalOpen(true);
  }

  function openAddModalWithSuggestion(suggestion: QuickStageSuggestion) {
    setAddPosition(activeMilestones.length + 1);
    applySuggestionToAddForm(suggestion);
    setIsAddModalOpen(true);
  }

  async function handleQuickAddSuggestion(suggestion: QuickStageSuggestion) {
    if (!canManageJourney || isPending) return;
    if (isSuggestionAlreadyActive(suggestion)) {
      showError(`A etapa "${suggestion.displayName}" já faz parte da trilha ativa.`);
      return;
    }

    setAddingSuggestionKey(suggestion.key);
    startTransition(async () => {
      try {
        const res = await createChurchJourneyMilestoneAction({
          churchId,
          displayName: suggestion.displayName,
          description: suggestion.description,
          isRequired: suggestion.isRequired,
          position: activeMilestones.length + 1,
          internalKey: suggestion.key,
          iconName: suggestion.iconName,
          colorHex: suggestion.colorHex,
          completionType: suggestion.completionType,
          estimatedDays: suggestion.estimatedDays,
        });

        if (!res.success) {
          showError(res.error || "Não foi possível adicionar a etapa sugerida.");
          return;
        }

        const createdId =
          (res.data as { milestone_id?: string })?.milestone_id || `temp-${Date.now()}`;
        const createdMilestone: JourneyMilestone = {
          id: createdId,
          journey_model_id: model?.id || "",
          internal_key: suggestion.key,
          display_name: suggestion.displayName,
          description: suggestion.description,
          position: activeMilestones.length + 1,
          icon_name: suggestion.iconName,
          color_hex: suggestion.colorHex,
          is_required: suggestion.isRequired,
          is_active: true,
          is_archived: false,
          is_custom: suggestion.key !== "spiritual_gifts_test",
          completion_type: suggestion.completionType,
          estimated_days: suggestion.estimatedDays,
          archived_at: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        setActiveMilestones((prev) => [...prev, createdMilestone]);
        showSuccess(`Etapa "${suggestion.displayName}" adicionada à jornada!`);
        router.refresh();
      } finally {
        setAddingSuggestionKey(null);
      }
    });
  }

  async function handleCreateMilestone(e: React.FormEvent) {
    e.preventDefault();
    if (!canManageJourney || isPending) return;

    if (!addName.trim() || addName.trim().length < 2) {
      showError("O nome da etapa deve ter no mínimo 2 caracteres.");
      return;
    }

    const activeKeys = new Set(
      activeMilestones.map((m) => (m.internal_key || "").trim().toLowerCase()).filter(Boolean),
    );
    const resolvedInternalKey =
      addInternalKey && !activeKeys.has(addInternalKey.toLowerCase()) ? addInternalKey : null;
    const resolvedCompletionType: JourneyMilestoneCompletionType =
      resolvedInternalKey === "spiritual_gifts_test" || addCompletionType === "spiritual_gifts_test"
        ? "spiritual_gifts_test"
        : "manual";

    startTransition(async () => {
      const res = await createChurchJourneyMilestoneAction({
        churchId,
        displayName: addName.trim(),
        description: addDescription.trim() || null,
        isRequired: addIsRequired,
        position: addPosition,
        internalKey: resolvedInternalKey,
        iconName: addIconName,
        colorHex: addColorHex,
        completionType: resolvedCompletionType,
        estimatedDays: addEstimatedDays ? parseInt(addEstimatedDays, 10) : null,
      });

      if (!res.success) {
        showError(res.error || "Não foi possível criar a etapa.");
      } else {
        showSuccess(`Etapa "${addName.trim()}" adicionada à jornada!`);
        setIsAddModalOpen(false);

        // Adição local imediata
        const createdId = (res.data as { milestone_id?: string })?.milestone_id || `temp-${Date.now()}`;
        const createdMilestone: JourneyMilestone = {
          id: createdId,
          journey_model_id: model?.id || "",
          internal_key: resolvedInternalKey || `custom_${Date.now()}`,
          display_name: addName.trim(),
          description: addDescription.trim() || null,
          position: activeMilestones.length + 1,
          icon_name: addIconName,
          color_hex: addColorHex,
          is_required: addIsRequired,
          is_active: true,
          is_archived: false,
          is_custom: resolvedInternalKey !== "spiritual_gifts_test",
          completion_type: resolvedCompletionType,
          estimated_days: addEstimatedDays ? parseInt(addEstimatedDays, 10) : null,
          archived_at: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        setActiveMilestones((prev) => [...prev, createdMilestone]);

        router.refresh();
      }
    });
  }

  // ---------------------------------------------------------------------------
  // AÇÕES: Editar Etapa
  // ---------------------------------------------------------------------------
  function openEditModal(milestone: JourneyMilestone) {
    setEditingMilestone(milestone);
    setEditName(milestone.display_name);
    setEditDescription(milestone.description || "");
    setEditIsRequired(milestone.is_required);
    setEditIconName(milestone.icon_name || "check-circle");
    setEditColorHex(milestone.color_hex || "#0D9488");
    setEditEstimatedDays(milestone.estimated_days ? milestone.estimated_days.toString() : "");
  }

  async function handleUpdateMilestone(e: React.FormEvent) {
    e.preventDefault();
    if (!editingMilestone || !canManageJourney || isPending) return;

    if (!editName.trim() || editName.trim().length < 2) {
      showError("O nome da etapa deve ter no mínimo 2 caracteres.");
      return;
    }

    startTransition(async () => {
      const res = await updateChurchJourneyMilestoneAction({
        churchId,
        milestoneId: editingMilestone.id,
        displayName: editName.trim(),
        description: editDescription.trim() || null,
        isRequired: editIsRequired,
        iconName: editIconName,
        colorHex: editColorHex,
        estimatedDays: editEstimatedDays ? parseInt(editEstimatedDays, 10) : null,
      });

      if (!res.success) {
        showError(res.error || "Não foi possível atualizar a etapa.");
      } else {
        showSuccess(`Etapa "${editName.trim()}" atualizada com sucesso.`);
        // Atualização local imediata
        setActiveMilestones((prev) =>
          prev.map((m) =>
            m.id === editingMilestone.id
              ? {
                  ...m,
                  display_name: editName.trim(),
                  description: editDescription.trim() || null,
                  is_required: editIsRequired,
                  icon_name: editIconName,
                  color_hex: editColorHex,
                  estimated_days: editEstimatedDays ? parseInt(editEstimatedDays, 10) : null,
                  updated_at: new Date().toISOString(),
                }
              : m
          )
        );
        setEditingMilestone(null);
        router.refresh();
      }
    });
  }

  // ---------------------------------------------------------------------------
  // AÇÕES: Arquivar Etapa (Soft Archive)
  // ---------------------------------------------------------------------------
  function openArchiveModal(milestone: JourneyMilestone) {
    setArchivingMilestone(milestone);
    setArchiveReason("");
  }

  async function handleArchiveMilestone() {
    if (!archivingMilestone || !canManageJourney || isPending) return;

    if (activeMilestones.length <= 1) {
      showError("Não é permitido arquivar a única etapa ativa da jornada da igreja.");
      return;
    }

    startTransition(async () => {
      const res = await archiveChurchJourneyMilestoneAction({
        churchId,
        milestoneId: archivingMilestone.id,
        reason: archiveReason.trim() || null,
      });

      if (!res.success) {
        showError(res.error || "Não foi possível arquivar a etapa.");
      } else {
        showSuccess(`Etapa "${archivingMilestone.display_name}" arquivada com sucesso. O histórico dos membros foi preservado.`);
        // Atualização local imediata: remove de ativas e adiciona em arquivadas
        const archivedItem: JourneyMilestone = {
          ...archivingMilestone,
          is_archived: true,
          is_active: false,
          position: 0,
          archived_at: new Date().toISOString(),
        };
        setActiveMilestones((prev) => prev.filter((m) => m.id !== archivingMilestone.id));
        setArchivedMilestones((prev) => [archivedItem, ...prev]);
        setArchivingMilestone(null);
        router.refresh();
      }
    });
  }

  // ---------------------------------------------------------------------------
  // AÇÕES: Restaurar Etapa
  // ---------------------------------------------------------------------------
  async function handleRestoreMilestone(milestone: JourneyMilestone) {
    if (!canManageJourney || isPending) return;

    startTransition(async () => {
      const res = await restoreChurchJourneyMilestoneAction({
        churchId,
        milestoneId: milestone.id,
      });

      if (!res.success) {
        showError(res.error || "Não foi possível restaurar a etapa.");
      } else {
        showSuccess(`Etapa "${milestone.display_name}" restaurada e colocada ao final da trilha ativa.`);
        // Atualização local imediata: remove de arquivadas e adiciona ao final de ativas
        const restoredItem: JourneyMilestone = {
          ...milestone,
          is_archived: false,
          is_active: true,
          position: activeMilestones.length + 1,
          archived_at: null,
        };
        setArchivedMilestones((prev) => prev.filter((m) => m.id !== milestone.id));
        setActiveMilestones((prev) => [...prev, restoredItem]);
        router.refresh();
      }
    });
  }

  // ---------------------------------------------------------------------------
  // AÇÕES: Aplicar Template
  // ---------------------------------------------------------------------------
  async function handleApplyTemplate(e: React.FormEvent) {
    e.preventDefault();
    if (!isSeniorAdmin || !templateConfirmed || isPending) return;

    startTransition(async () => {
      const res = await applyJourneyModelTemplateAction({
        churchId,
        templateKey: selectedTemplate,
      });

      if (!res.success) {
        showError(res.error || "Não foi possível aplicar o modelo.");
      } else {
        showSuccess("Novo modelo de jornada ministerial aplicado com sucesso! As etapas anteriores foram arquivadas em segurança.");
        setIsTemplateModalOpen(false);
        setTemplateConfirmed(false);
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-6">
      {/* Alertas de Notificação */}
      {errorMessage && (
        <div className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-rose-900 shadow-sm" role="alert">
          <AlertCircle className="h-5 w-5 shrink-0 text-rose-600 mt-0.5" />
          <div className="flex-1 text-sm font-medium leading-relaxed">{errorMessage}</div>
          <button
            onClick={() => setErrorMessage(null)}
            className="text-rose-500 hover:text-rose-700"
            aria-label="Fechar alerta"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {successMessage && (
        <div className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900 shadow-sm" role="status">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600 mt-0.5" />
          <div className="flex-1 text-sm font-medium leading-relaxed">{successMessage}</div>
          <button
            onClick={() => setSuccessMessage(null)}
            className="text-emerald-500 hover:text-emerald-700"
            aria-label="Fechar alerta"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Resumo da Trilha da Igreja */}
      <Card>
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className="rounded-md bg-teal-100 px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider text-teal-800">
                Modelo Ativo v{model?.version || 1}
              </span>
              <span className="text-xs font-semibold text-[#122B4A]/50">
                {activeMilestones.length} etapas ativas ({totalRequired} obrigatórias, {totalOptional} opcionais)
              </span>
            </div>
            <h2 className="mt-2 text-2xl font-black text-[#0B1D36]">
              {model?.name || "Trilha de Crescimento Espiritual"}
            </h2>
            <p className="mt-1 text-sm text-[#122B4A]/65">
              Personalize a sequência de passos que os membros da sua congregação percorrem no Meu Chamado.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {isSeniorAdmin && (
              <Button
                variant="outline"
                onClick={() => setIsTemplateModalOpen(true)}
                disabled={isPending}
              >
                <Layers className="mr-2 h-4 w-4 text-[#122B4A]/60" />
                Modelos de Referência
              </Button>
            )}

            {canManageJourney && (
              <Button
                variant="primary"
                onClick={openAddModal}
                disabled={isPending}
              >
                <Plus className="mr-2 h-4 w-4" />
                Adicionar Etapa
              </Button>
            )}
          </div>
        </div>

        {/* Box Explicativo da Fórmula de Progresso */}
        <div className="mt-6 flex items-start gap-3 rounded-xl border border-sky-100 bg-sky-50/70 p-4 text-sky-950">
          <Info className="h-5 w-5 shrink-0 text-sky-600 mt-0.5" />
          <div className="text-xs leading-relaxed text-[#122B4A]/80">
            <span className="font-bold text-[#0B1D36]">Como funciona o progresso:</span> O percentual individual de cada membro é calculado exclusivamente com base nas etapas obrigatórias ativas (concluídas / total de obrigatórias). Etapas opcionais representam marcos formativos de destaque no Perfil 360°, mas não penalizam o percentual de quem não as realizou.
          </div>
        </div>

        {/* Nomenclatura de Pequenos Grupos */}
        <form
          onSubmit={handleSaveSmallGroupTerm}
          className="mt-5 rounded-xl border border-[#122B4A]/10 bg-slate-50/80 p-4"
        >
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="space-y-2 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-extrabold uppercase tracking-wider text-[#0B1D36]">
                  Nomenclatura de Pequenos Grupos
                </span>
                <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold text-[#122B4A] border border-[#122B4A]/15">
                  Atual: {savedSmallGroupTerm}
                </span>
              </div>
              <p className="text-xs text-[#122B4A]/70">
                Defina como a sua congregação chama seus grupos. &ldquo;Life&rdquo; é aplicado apenas no modelo Paz Church ou quando selecionado explicitamente.
              </p>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {SMALL_GROUP_TERM_PRESETS.map((preset) => {
                  const selected = smallGroupOption === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      disabled={!canManageJourney || isPending}
                      onClick={() => setSmallGroupOption(preset)}
                      className={`rounded-full border px-3 py-1.5 text-xs font-bold transition ${
                        selected
                          ? "border-[#0B1D36] bg-[#0B1D36] text-white shadow-xs"
                          : "border-[#122B4A]/20 bg-white text-[#122B4A]/80 hover:border-[#0B1D36]"
                      }`}
                    >
                      {preset}
                    </button>
                  );
                })}
                <button
                  type="button"
                  disabled={!canManageJourney || isPending}
                  onClick={() => setSmallGroupOption("custom")}
                  className={`rounded-full border px-3 py-1.5 text-xs font-bold transition ${
                    smallGroupOption === "custom"
                      ? "border-[#0B1D36] bg-[#0B1D36] text-white shadow-xs"
                      : "border-[#122B4A]/20 bg-white text-[#122B4A]/80 hover:border-[#0B1D36]"
                  }`}
                >
                  Personalizado
                </button>

                {smallGroupOption === "custom" && (
                  <input
                    type="text"
                    maxLength={40}
                    value={customSmallGroupTerm}
                    onChange={(e) => setCustomSmallGroupTerm(e.target.value)}
                    placeholder="Ex: Grupo Familiar, PG..."
                    className="h-8 rounded-lg border border-[#122B4A]/25 bg-white px-3 text-xs font-semibold text-[#0B1D36] outline-none focus:border-[#0B1D36]"
                  />
                )}
              </div>
            </div>

            {canManageJourney && (
              <Button
                type="submit"
                variant="outline"
                disabled={isPending}
                className="shrink-0 bg-white"
              >
                {isPending ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : null}
                Salvar nomenclatura
              </Button>
            )}
          </div>
        </form>
      </Card>

      {/* Navegação por Abas */}
      <div className="flex border-b border-[#122B4A]/10">
        <button
          onClick={() => setActiveTab("active")}
          className={`flex items-center gap-2 border-b-2 px-6 py-3 text-sm font-bold transition-colors ${
            activeTab === "active"
              ? "border-teal-700 text-teal-800"
              : "border-transparent text-[#122B4A]/60 hover:text-[#122B4A]"
          }`}
        >
          <Compass className="h-4 w-4" />
          Etapas Ativas ({activeMilestones.length})
        </button>

        <button
          onClick={() => setActiveTab("archived")}
          className={`flex items-center gap-2 border-b-2 px-6 py-3 text-sm font-bold transition-colors ${
            activeTab === "archived"
              ? "border-teal-700 text-teal-800"
              : "border-transparent text-[#122B4A]/60 hover:text-[#122B4A]"
          }`}
        >
          <Archive className="h-4 w-4" />
          Etapas Arquivadas ({archivedMilestones.length})
        </button>
      </div>

      {/* ABA 1: ETAPAS ATIVAS */}
      {activeTab === "active" && (
        <div className="space-y-3">
          {activeMilestones.length === 0 ? (
            <Card>
              <div className="py-10 text-center">
                <Compass className="mx-auto h-12 w-12 text-[#122B4A]/30" />
                <h3 className="mt-4 text-lg font-bold text-[#0B1D36]">Nenhuma etapa ativa</h3>
                <p className="mt-2 text-sm text-[#122B4A]/60 max-w-lg mx-auto">
                  Sua igreja ainda não possui etapas ativas configuradas. Adicione uma nova etapa personalizada, escolha sugestões rápidas abaixo ou selecione um modelo pronto para começar.
                </p>
                {canManageJourney && (
                  <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                    <Button variant="primary" onClick={openAddModal}>
                      <Plus className="mr-2 h-4 w-4" />
                      Adicionar Primeira Etapa
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => setIsTemplateModalOpen(true)}
                      disabled={isPending}
                    >
                      <Layers className="mr-2 h-4 w-4" />
                      Aplicar Modelo Pronto
                    </Button>
                  </div>
                )}

                {canManageJourney && (
                  <div className="mt-8 border-t border-[#122B4A]/10 pt-6 text-left">
                    <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <h4 className="text-sm font-black uppercase tracking-wider text-[#0B1D36]">
                          Sugestões Rápidas para Montar a Trilha
                        </h4>
                        <p className="text-xs text-[#122B4A]/60">
                          Adicione em 1 clique ou personalize cada etapa antes de salvar.
                        </p>
                      </div>
                      <span className="text-[11px] font-bold text-teal-800 bg-teal-50 border border-teal-200 rounded-full px-3 py-1 w-fit">
                        Total liberdade para etapas personalizadas
                      </span>
                    </div>

                    <div className="mt-4 space-y-5">
                      <div>
                        <p className="text-xs font-extrabold uppercase tracking-wider text-[#122B4A]/70 mb-2.5">
                          Etapas Essenciais Sugeridas
                        </p>
                        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                          {quickSuggestions
                            .filter((s) => s.category === "essential")
                            .map((suggestion) => {
                              const isAddingThis = addingSuggestionKey === suggestion.key;
                              return (
                                <div
                                  key={suggestion.key}
                                  className="flex flex-col justify-between gap-3 rounded-2xl border border-[#122B4A]/10 bg-[#F8FAFC] p-4 transition hover:border-teal-500/40"
                                >
                                  <div className="flex items-start gap-3">
                                    <div
                                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white shadow-xs"
                                      style={{ backgroundColor: suggestion.colorHex }}
                                    >
                                      <JourneyIcon name={suggestion.iconName} className="h-5 w-5" />
                                    </div>
                                    <div className="min-w-0">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="text-sm font-bold text-[#0B1D36]">
                                          {suggestion.displayName}
                                        </span>
                                        {suggestion.completionType === "spiritual_gifts_test" && (
                                          <span className="rounded bg-purple-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-purple-800">
                                            Automática via Teste de Dons
                                          </span>
                                        )}
                                      </div>
                                      <p className="mt-1 text-xs text-[#122B4A]/65 leading-relaxed">
                                        {suggestion.description}
                                      </p>
                                    </div>
                                  </div>
                                  <div className="flex items-center justify-end gap-2">
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      disabled={isPending}
                                      onClick={() => openAddModalWithSuggestion(suggestion)}
                                    >
                                      Personalizar
                                    </Button>
                                    <Button
                                      type="button"
                                      variant="primary"
                                      size="sm"
                                      disabled={isPending}
                                      onClick={() => handleQuickAddSuggestion(suggestion)}
                                    >
                                      {isAddingThis ? (
                                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                      ) : (
                                        <Plus className="mr-1.5 h-3.5 w-3.5" />
                                      )}
                                      Adicionar
                                    </Button>
                                  </div>
                                </div>
                              );
                            })}
                        </div>
                      </div>

                      <div>
                        <p className="text-xs font-extrabold uppercase tracking-wider text-[#122B4A]/70 mb-2.5">
                          Etapas Complementares e Avançadas (Opcional)
                        </p>
                        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                          {quickSuggestions
                            .filter((s) => s.category === "complementary")
                            .map((suggestion) => {
                              const isAddingThis = addingSuggestionKey === suggestion.key;
                              return (
                                <div
                                  key={suggestion.key}
                                  className="flex flex-col justify-between gap-3 rounded-2xl border border-[#122B4A]/10 bg-white p-4 transition hover:border-teal-500/40"
                                >
                                  <div className="flex items-start gap-3">
                                    <div
                                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white shadow-xs"
                                      style={{ backgroundColor: suggestion.colorHex }}
                                    >
                                      <JourneyIcon name={suggestion.iconName} className="h-5 w-5" />
                                    </div>
                                    <div className="min-w-0">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="text-sm font-bold text-[#0B1D36]">
                                          {suggestion.displayName}
                                        </span>
                                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-700">
                                          Complementar
                                        </span>
                                      </div>
                                      <p className="mt-1 text-xs text-[#122B4A]/65 leading-relaxed">
                                        {suggestion.description}
                                      </p>
                                    </div>
                                  </div>
                                  <div className="flex items-center justify-end gap-2">
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      disabled={isPending}
                                      onClick={() => openAddModalWithSuggestion(suggestion)}
                                    >
                                      Personalizar
                                    </Button>
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      disabled={isPending}
                                      onClick={() => handleQuickAddSuggestion(suggestion)}
                                    >
                                      {isAddingThis ? (
                                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                      ) : (
                                        <Plus className="mr-1.5 h-3.5 w-3.5" />
                                      )}
                                      Adicionar
                                    </Button>
                                  </div>
                                </div>
                              );
                            })}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </Card>
          ) : (
            activeMilestones.map((milestone, index) => {
              const isProtectedGifts =
                milestone.completion_type === "spiritual_gifts_test" ||
                milestone.internal_key === "spiritual_gifts_test" ||
                milestone.internal_key === "spiritual_gifts";

              return (
                <div
                  key={milestone.id}
                  className="group relative flex flex-col gap-4 rounded-2xl border border-[#122B4A]/10 bg-white p-4 shadow-sm transition-all hover:border-[#122B4A]/25 sm:flex-row sm:items-center sm:justify-between sm:p-5"
                >
                  <div className="flex items-start gap-4">
                    {/* Controles de Reordenação Acessíveis */}
                    <div className="flex flex-col items-center justify-center rounded-xl bg-[#F6F2E9] p-1 text-[#122B4A]/60">
                      <button
                        onClick={() => handleMove(index, "up")}
                        disabled={index === 0 || isPending || !canManageJourney}
                        className="rounded p-1 hover:bg-white hover:text-[#0B1D36] disabled:opacity-30 disabled:hover:bg-transparent"
                        title="Mover para cima"
                        aria-label={`Mover etapa ${milestone.display_name} para cima`}
                      >
                        <ArrowUp className="h-4 w-4" />
                      </button>
                      <span className="my-0.5 text-xs font-black text-[#0B1D36]">
                        #{index + 1}
                      </span>
                      <button
                        onClick={() => handleMove(index, "down")}
                        disabled={
                          index === activeMilestones.length - 1 ||
                          isPending ||
                          !canManageJourney
                        }
                        className="rounded p-1 hover:bg-white hover:text-[#0B1D36] disabled:opacity-30 disabled:hover:bg-transparent"
                        title="Mover para baixo"
                        aria-label={`Mover etapa ${milestone.display_name} para baixo`}
                      >
                        <ArrowDown className="h-4 w-4" />
                      </button>
                    </div>

                    {/* Ícone e Nome */}
                    <div
                      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-white shadow-sm"
                      style={{ backgroundColor: milestone.color_hex || "#0D9488" }}
                    >
                      <JourneyIcon name={milestone.icon_name} className="h-6 w-6" />
                    </div>

                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="text-base font-bold text-[#0B1D36]">
                          {milestone.display_name}
                        </h4>

                        {milestone.is_required ? (
                          <span className="rounded-md bg-teal-50 px-2 py-0.5 text-xs font-bold text-teal-800 border border-teal-200">
                            Obrigatória
                          </span>
                        ) : (
                          <span className="rounded-md bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-800 border border-amber-200">
                            Opcional
                          </span>
                        )}

                        {milestone.is_custom && (
                          <span className="rounded-md bg-purple-50 px-2 py-0.5 text-xs font-bold text-purple-800 border border-purple-200">
                            Personalizada
                          </span>
                        )}

                        {isProtectedGifts && (
                          <span
                            className="inline-flex items-center gap-1 rounded-md bg-violet-50 px-2 py-0.5 text-xs font-bold text-violet-800 border border-violet-200"
                            title="Esta etapa é concluída exclusivamente através do preenchimento do questionário oficial de 90 perguntas."
                          >
                            <Lock className="h-3 w-3" />
                            Protegida (Dons)
                          </span>
                        )}
                      </div>

                      {milestone.description && (
                        <p className="mt-1 text-sm text-[#122B4A]/70 line-clamp-2">
                          {milestone.description}
                        </p>
                      )}

                      {milestone.estimated_days && (
                        <p className="mt-1.5 flex items-center gap-1 text-xs text-[#122B4A]/50">
                          <Calendar className="h-3.5 w-3.5" />
                          Prazo estimado: {milestone.estimated_days} dias
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Ações da Etapa */}
                  {canManageJourney && (
                    <div className="flex items-center justify-end gap-2 border-t border-[#122B4A]/10 pt-3 sm:border-0 sm:pt-0">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => openEditModal(milestone)}
                        disabled={isPending}
                        title="Editar nome, descrição ou configurações da etapa"
                      >
                        <Edit3 className="mr-1.5 h-3.5 w-3.5" />
                        Editar
                      </Button>

                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => openArchiveModal(milestone)}
                        disabled={isPending || activeMilestones.length <= 1}
                        className="text-amber-700 hover:bg-amber-50 hover:text-amber-800"
                        title={
                          activeMilestones.length <= 1
                            ? "Não é permitido arquivar a única etapa ativa"
                            : "Arquivar etapa preservando históricos"
                        }
                      >
                        <Archive className="mr-1.5 h-3.5 w-3.5" />
                        Arquivar
                      </Button>
                    </div>
                  )}
                </div>
              );
            })
          )}

          {canManageJourney && activeMilestones.length > 0 && (
            <Card className="mt-6 border border-[#122B4A]/10 bg-[#F8FAFC]/80">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h4 className="text-sm font-black uppercase tracking-wider text-[#0B1D36]">
                    Sugestões de Etapas Complementares e Faltantes
                  </h4>
                  <p className="mt-0.5 text-xs text-[#122B4A]/65">
                    Expanda sua trilha com marcos complementares em 1 clique ou crie uma etapa totalmente personalizada.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isPending}
                  onClick={openAddModal}
                >
                  <Plus className="mr-1.5 h-3.5 w-3.5" />
                  Criar etapa personalizada
                </Button>
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                {quickSuggestions.map((suggestion) => {
                  const alreadyAdded = isSuggestionAlreadyActive(suggestion);
                  const isAddingThis = addingSuggestionKey === suggestion.key;
                  return (
                    <div
                      key={suggestion.key}
                      className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-bold transition ${
                        alreadyAdded
                          ? "border-emerald-200 bg-emerald-50/70 text-emerald-800"
                          : "border-[#122B4A]/15 bg-white text-[#0B1D36] hover:border-teal-600/40"
                      }`}
                    >
                      <span
                        className="inline-block h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: suggestion.colorHex }}
                      />
                      <span>{suggestion.displayName}</span>
                      {suggestion.category === "complementary" && !alreadyAdded && (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                          Complementar
                        </span>
                      )}
                      {alreadyAdded ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase text-emerald-700">
                          <CheckCircle2 className="h-3 w-3" />
                          Na trilha
                        </span>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => openAddModalWithSuggestion(suggestion)}
                            className="rounded px-1.5 py-0.5 text-[11px] font-semibold text-[#122B4A]/70 hover:bg-slate-100 hover:text-[#0B1D36]"
                            title="Abrir no formulário para personalizar antes de salvar"
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => handleQuickAddSuggestion(suggestion)}
                            className="inline-flex items-center gap-1 rounded-full bg-[#0B1D36] px-2.5 py-0.5 text-[11px] font-bold text-white hover:bg-[#122B4A]"
                          >
                            {isAddingThis ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Plus className="h-3 w-3" />
                            )}
                            Adicionar
                          </button>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </Card>
          )}
        </div>
      )}

      {/* ABA 2: ETAPAS ARQUIVADAS */}
      {activeTab === "archived" && (
        <div className="space-y-4">
          <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 text-amber-900 text-xs leading-relaxed">
            <span className="font-bold">Histórico Preservado:</span> Etapas arquivadas são retiradas da trilha ativa da igreja e não entram no cálculo de novos membros. Porém, todas as pessoas que já concluíram essas etapas no passado continuam com seus registros preservados em sua linha do tempo e perfil.
          </div>

          {archivedMilestones.length === 0 ? (
            <Card>
              <div className="py-12 text-center text-[#122B4A]/50">
                <Archive className="mx-auto h-12 w-12 text-[#122B4A]/25" />
                <h3 className="mt-3 text-base font-bold text-[#0B1D36]">Nenhuma etapa arquivada</h3>
                <p className="mt-1 text-sm">
                  Quando uma etapa for arquivada, ela aparecerá aqui para consulta ou restauração futura.
                </p>
              </div>
            </Card>
          ) : (
            archivedMilestones.map((milestone) => (
              <div
                key={milestone.id}
                className="flex flex-col gap-4 rounded-2xl border border-dashed border-[#122B4A]/20 bg-[#F6F2E9]/40 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-center gap-3">
                  <div
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gray-300 text-gray-700 opacity-60"
                  >
                    <JourneyIcon name={milestone.icon_name} className="h-5 w-5" />
                  </div>

                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-[#0B1D36]/80 line-through">
                        {milestone.display_name}
                      </span>
                      <span className="rounded bg-gray-200 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-gray-700">
                        Arquivada
                      </span>
                    </div>

                    {milestone.archived_at && (
                      <p className="text-xs text-[#122B4A]/50">
                        Arquivada em {new Date(milestone.archived_at).toLocaleDateString("pt-BR")}
                      </p>
                    )}
                  </div>
                </div>

                {canManageJourney && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleRestoreMilestone(milestone)}
                    disabled={isPending}
                    className="text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800"
                  >
                    <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                    Restaurar Etapa
                  </Button>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 1: ADICIONAR ETAPA                                             */}
      {/* ===================================================================== */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl animate-in fade-in zoom-in-95 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#122B4A]/10 pb-4">
              <h3 className="text-xl font-black text-[#0B1D36]">Adicionar Nova Etapa</h3>
              <button
                onClick={() => setIsAddModalOpen(false)}
                className="rounded-lg p-1 text-[#122B4A]/40 hover:bg-gray-100 hover:text-[#122B4A]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateMilestone} className="mt-5 space-y-4">
              <div className="rounded-2xl border border-[#122B4A]/10 bg-[#F8FAFC] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-black uppercase tracking-wider text-[#0B1D36]">
                    Preenchimento rápido por sugestão (opcional)
                  </span>
                  {addInternalKey && (
                    <button
                      type="button"
                      onClick={() => {
                        setAddInternalKey(null);
                        setAddCompletionType("manual");
                        setAddName("");
                        setAddDescription("");
                      }}
                      className="text-[11px] font-bold text-teal-700 hover:underline"
                    >
                      Limpar para criar do zero
                    </button>
                  )}
                </div>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {quickSuggestions.map((suggestion) => {
                    const alreadyAdded = isSuggestionAlreadyActive(suggestion);
                    const isPicked = addInternalKey === suggestion.key;
                    const disabledProtected =
                      alreadyAdded && suggestion.key === "spiritual_gifts_test";
                    return (
                      <button
                        type="button"
                        key={suggestion.key}
                        disabled={disabledProtected}
                        onClick={() => applySuggestionToAddForm(suggestion)}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold transition ${
                          isPicked
                            ? "border-teal-600 bg-teal-600 text-white"
                            : disabledProtected
                            ? "border-gray-200 bg-gray-100 text-gray-400 cursor-not-allowed"
                            : "border-[#122B4A]/15 bg-white text-[#0B1D36] hover:border-teal-600/50"
                        }`}
                      >
                        <span>{suggestion.displayName}</span>
                        {suggestion.category === "complementary" && (
                          <span className={isPicked ? "text-teal-100" : "text-[#122B4A]/50"}>
                            · Opcional
                          </span>
                        )}
                        {alreadyAdded && (
                          <span className={isPicked ? "text-teal-100" : "text-emerald-700"}>
                            ✓
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                {addCompletionType === "spiritual_gifts_test" && (
                  <p className="mt-2 flex items-center gap-1.5 text-[11px] font-semibold text-purple-800">
                    <Lock className="h-3.5 w-3.5 shrink-0" />
                    Esta etapa será concluída exclusivamente pela realização real do Teste de Dons Espirituais.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70">
                  Nome da Etapa *
                </label>
                <input
                  type="text"
                  required
                  value={addName}
                  onChange={(e) => setAddName(e.target.value)}
                  placeholder="Ex: Encontro de Novos Membros, Batismo, etc."
                  className="mt-1 w-full rounded-xl border border-[#122B4A]/20 px-4 py-2.5 text-sm text-[#0B1D36] focus:border-teal-600 focus:outline-none focus:ring-1 focus:ring-teal-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70">
                  Descrição Pastoral (Opcional)
                </label>
                <textarea
                  rows={2}
                  value={addDescription}
                  onChange={(e) => setAddDescription(e.target.value)}
                  placeholder="Orientações e o significado desta etapa para o membro..."
                  className="mt-1 w-full rounded-xl border border-[#122B4A]/20 px-4 py-2 text-sm text-[#0B1D36] focus:border-teal-600 focus:outline-none focus:ring-1 focus:ring-teal-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70">
                    Posição na Trilha
                  </label>
                  <select
                    value={addPosition}
                    onChange={(e) => setAddPosition(parseInt(e.target.value, 10))}
                    className="mt-1 w-full rounded-xl border border-[#122B4A]/20 px-3 py-2 text-sm text-[#0B1D36] focus:border-teal-600 focus:outline-none focus:ring-1 focus:ring-teal-600"
                  >
                    {activeMilestones.map((_, i) => (
                      <option key={i + 1} value={i + 1}>
                        Posição #{i + 1}
                      </option>
                    ))}
                    <option value={activeMilestones.length + 1}>
                      Ao Final (#{activeMilestones.length + 1})
                    </option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70">
                    Prazo Estimado (Dias)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="3650"
                    value={addEstimatedDays}
                    onChange={(e) => setAddEstimatedDays(e.target.value)}
                    placeholder="Ex: 30"
                    className="mt-1 w-full rounded-xl border border-[#122B4A]/20 px-3 py-2 text-sm text-[#0B1D36] focus:border-teal-600 focus:outline-none focus:ring-1 focus:ring-teal-600"
                  />
                </div>
              </div>

              {/* Seletor de Ícone */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70">
                  Ícone Representativo
                </label>
                <div className="mt-2 grid grid-cols-6 gap-2">
                  {Object.entries(AVAILABLE_JOURNEY_ICONS).map(([key, entry]) => {
                    const isSelected = addIconName === key;
                    const IconComponent = entry.component;
                    return (
                      <button
                        type="button"
                        key={key}
                        onClick={() => setAddIconName(key)}
                        title={entry.label}
                        className={`flex h-10 items-center justify-center rounded-xl border transition-all ${
                          isSelected
                            ? "border-teal-600 bg-teal-50 text-teal-800 shadow-sm"
                            : "border-gray-200 text-gray-600 hover:border-gray-300 hover:bg-gray-50"
                        }`}
                      >
                        <IconComponent className="h-5 w-5" />
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Seletor de Cor */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70">
                  Cor de Destaque
                </label>
                <div className="mt-2 flex flex-wrap gap-2">
                  {AVAILABLE_JOURNEY_COLORS.map((color) => {
                    const isSelected = addColorHex.toLowerCase() === color.hex.toLowerCase();
                    return (
                      <button
                        type="button"
                        key={color.hex}
                        onClick={() => setAddColorHex(color.hex)}
                        title={color.label}
                        className={`h-7 w-7 rounded-full border-2 transition-transform ${
                          isSelected ? "scale-125 border-gray-900 shadow-md" : "border-white hover:scale-110"
                        }`}
                        style={{ backgroundColor: color.hex }}
                      />
                    );
                  })}
                </div>
              </div>

              {/* Obrigatoriedade */}
              <div className="rounded-xl border border-[#122B4A]/10 bg-[#F6F2E9]/40 p-4">
                <label className="flex items-center gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={addIsRequired}
                    onChange={(e) => setAddIsRequired(e.target.checked)}
                    className="h-4 w-4 rounded border-gray-300 text-teal-600 focus:ring-teal-500"
                  />
                  <div>
                    <span className="text-sm font-bold text-[#0B1D36]">
                      Etapa Obrigatória para a Jornada
                    </span>
                    <p className="text-xs text-[#122B4A]/60">
                      Etapas obrigatórias entram no denominador do cálculo de conclusão. Se desmarcado, será marco opcional.
                    </p>
                  </div>
                </label>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsAddModalOpen(false)}
                  disabled={isPending}
                >
                  Cancelar
                </Button>
                <Button type="submit" variant="primary" disabled={isPending}>
                  {isPending ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Salvando...
                    </>
                  ) : (
                    "Adicionar Etapa"
                  )}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 2: EDITAR ETAPA                                                */}
      {/* ===================================================================== */}
      {editingMilestone && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl animate-in fade-in zoom-in-95 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#122B4A]/10 pb-4">
              <h3 className="text-xl font-black text-[#0B1D36]">Editar Etapa</h3>
              <button
                onClick={() => setEditingMilestone(null)}
                className="rounded-lg p-1 text-[#122B4A]/40 hover:bg-gray-100 hover:text-[#122B4A]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleUpdateMilestone} className="mt-5 space-y-4">
              {/* Alerta de Etapa Protegida de Dons */}
              {(editingMilestone.completion_type === "spiritual_gifts_test" ||
                editingMilestone.internal_key === "spiritual_gifts_test" ||
                editingMilestone.internal_key === "spiritual_gifts") && (
                <div className="flex items-start gap-3 rounded-xl border border-violet-200 bg-violet-50 p-3.5 text-xs text-violet-900">
                  <Lock className="h-4 w-4 shrink-0 text-violet-700 mt-0.5" />
                  <div>
                    <span className="font-bold">Etapa Protegida do Teste de Dons:</span> O ciclo de conclusão deste marco é automatizado via preenchimento oficial do questionário (90 respostas e 18 dons). A conclusão manual por líderes não é permitida pelas regras da plataforma.
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70">
                  Nome da Etapa *
                </label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#122B4A]/20 px-4 py-2.5 text-sm text-[#0B1D36] focus:border-teal-600 focus:outline-none focus:ring-1 focus:ring-teal-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70">
                  Descrição Pastoral
                </label>
                <textarea
                  rows={2}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#122B4A]/20 px-4 py-2 text-sm text-[#0B1D36] focus:border-teal-600 focus:outline-none focus:ring-1 focus:ring-teal-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70">
                  Prazo Estimado (Dias)
                </label>
                <input
                  type="number"
                  min="1"
                  max="3650"
                  value={editEstimatedDays}
                  onChange={(e) => setEditEstimatedDays(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#122B4A]/20 px-3 py-2 text-sm text-[#0B1D36] focus:border-teal-600 focus:outline-none focus:ring-1 focus:ring-teal-600"
                />
              </div>

              {/* Seletor de Ícone */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70">
                  Ícone Representativo
                </label>
                <div className="mt-2 grid grid-cols-6 gap-2">
                  {Object.entries(AVAILABLE_JOURNEY_ICONS).map(([key, entry]) => {
                    const isSelected = editIconName === key;
                    const IconComponent = entry.component;
                    return (
                      <button
                        type="button"
                        key={key}
                        onClick={() => setEditIconName(key)}
                        title={entry.label}
                        className={`flex h-10 items-center justify-center rounded-xl border transition-all ${
                          isSelected
                            ? "border-teal-600 bg-teal-50 text-teal-800 shadow-sm"
                            : "border-gray-200 text-gray-600 hover:border-gray-300 hover:bg-gray-50"
                        }`}
                      >
                        <IconComponent className="h-5 w-5" />
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Seletor de Cor */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70">
                  Cor de Destaque
                </label>
                <div className="mt-2 flex flex-wrap gap-2">
                  {AVAILABLE_JOURNEY_COLORS.map((color) => {
                    const isSelected = editColorHex.toLowerCase() === color.hex.toLowerCase();
                    return (
                      <button
                        type="button"
                        key={color.hex}
                        onClick={() => setEditColorHex(color.hex)}
                        title={color.label}
                        className={`h-7 w-7 rounded-full border-2 transition-transform ${
                          isSelected ? "scale-125 border-gray-900 shadow-md" : "border-white hover:scale-110"
                        }`}
                        style={{ backgroundColor: color.hex }}
                      />
                    );
                  })}
                </div>
              </div>

              {/* Obrigatoriedade com aviso de impacto */}
              <div className="rounded-xl border border-[#122B4A]/10 bg-[#F6F2E9]/40 p-4">
                <label className="flex items-center gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editIsRequired}
                    onChange={(e) => setEditIsRequired(e.target.checked)}
                    className="h-4 w-4 rounded border-gray-300 text-teal-600 focus:ring-teal-500"
                  />
                  <div>
                    <span className="text-sm font-bold text-[#0B1D36]">
                      Etapa Obrigatória
                    </span>
                    <p className="text-xs text-[#122B4A]/60">
                      Alterar a obrigatoriedade recalculará o progresso acumulado das pessoas ativas na igreja.
                    </p>
                  </div>
                </label>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setEditingMilestone(null)}
                  disabled={isPending}
                >
                  Cancelar
                </Button>
                <Button type="submit" variant="primary" disabled={isPending}>
                  {isPending ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Salvando...
                    </>
                  ) : (
                    "Salvar Alterações"
                  )}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 3: CONFIRMAR ARQUIVAMENTO (SOFT ARCHIVE)                       */}
      {/* ===================================================================== */}
      {archivingMilestone && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl animate-in fade-in zoom-in-95">
            <div className="flex items-center gap-3 text-amber-700">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50">
                <Archive className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-lg font-black text-[#0B1D36]">Arquivar Etapa</h3>
                <p className="text-xs text-[#122B4A]/60">{archivingMilestone.display_name}</p>
              </div>
            </div>

            <div className="mt-4 space-y-3 text-sm text-[#122B4A]/80">
              <p>
                Tem certeza de que deseja arquivar a etapa <span className="font-bold text-[#0B1D36]">"{archivingMilestone.display_name}"</span>?
              </p>
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs leading-relaxed text-amber-900">
                <span className="font-bold">O que acontece ao arquivar:</span>
                <ul className="mt-1 list-disc pl-4 space-y-1">
                  <li>A etapa é retirada da trilha ativa da igreja.</li>
                  <li><strong>Nenhum histórico de membro é apagado.</strong></li>
                  <li>O progresso de membros ativos será recalculado sobre as etapas restantes.</li>
                  <li>A etapa poderá ser restaurada a qualquer momento na aba de arquivadas.</li>
                </ul>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70">
                  Motivo do arquivamento (Opcional)
                </label>
                <input
                  type="text"
                  value={archiveReason}
                  onChange={(e) => setArchiveReason(e.target.value)}
                  placeholder="Ex: Mudança de trilha ministerial 2027"
                  className="mt-1 w-full rounded-xl border border-[#122B4A]/20 px-3 py-2 text-xs text-[#0B1D36] focus:border-amber-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-6 flex items-center justify-end gap-3">
              <Button
                type="button"
                variant="outline"
                onClick={() => setArchivingMilestone(null)}
                disabled={isPending}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                variant="primary"
                onClick={handleArchiveMilestone}
                disabled={isPending}
                className="bg-amber-600 hover:bg-amber-700 text-white"
              >
                {isPending ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Arquivando...
                  </>
                ) : (
                  "Confirmar Arquivamento"
                )}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 4: MODELOS DE REFERÊNCIA (TEMPLATES)                           */}
      {/* ===================================================================== */}
      {isTemplateModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xl rounded-3xl bg-white p-6 shadow-2xl animate-in fade-in zoom-in-95 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#122B4A]/10 pb-4">
              <div className="flex items-center gap-2">
                <Layers className="h-5 w-5 text-purple-700" />
                <h3 className="text-xl font-black text-[#0B1D36]">Modelos de Referência</h3>
              </div>
              <button
                onClick={() => setIsTemplateModalOpen(false)}
                className="rounded-lg p-1 text-[#122B4A]/40 hover:bg-gray-100 hover:text-[#122B4A]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleApplyTemplate} className="mt-5 space-y-4">
              <p className="text-sm text-[#122B4A]/70">
                Selecione um modelo de referência para aplicar à congregação. As etapas ativas anteriores serão <strong>arquivadas com segurança</strong>, garantindo a preservação integral do histórico dos membros.
              </p>

              <div className="space-y-3">
                {/* Opção 1: Padrão Nacional */}
                <label
                  className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-4 transition-all ${
                    selectedTemplate === "padrao_nacional"
                      ? "border-teal-600 bg-teal-50/50 shadow-sm"
                      : "border-gray-200 hover:border-gray-300"
                  }`}
                >
                  <input
                    type="radio"
                    name="template"
                    value="padrao_nacional"
                    checked={selectedTemplate === "padrao_nacional"}
                    onChange={() => setSelectedTemplate("padrao_nacional")}
                    className="mt-1 h-4 w-4 text-teal-600 focus:ring-teal-500"
                  />
                  <div>
                    <span className="text-sm font-bold text-[#0B1D36]">
                      Jornada Meu Chamado (Padrão Nacional — 10 Etapas)
                    </span>
                    <p className="mt-1 text-xs text-[#122B4A]/65">
                      Primeira Visita, Decisão por Jesus, Pequeno Grupo, Discipulado, Batismo, Membro Oficial, Teste de Dons, Voluntariado, Escola de Líderes, Liderança de Grupo.
                    </p>
                  </div>
                </label>

                {/* Opção 2: Paz Church */}
                <label
                  className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-4 transition-all ${
                    selectedTemplate === "paz_church"
                      ? "border-teal-600 bg-teal-50/50 shadow-sm"
                      : "border-gray-200 hover:border-gray-300"
                  }`}
                >
                  <input
                    type="radio"
                    name="template"
                    value="paz_church"
                    checked={selectedTemplate === "paz_church"}
                    onChange={() => setSelectedTemplate("paz_church")}
                    className="mt-1 h-4 w-4 text-teal-600 focus:ring-teal-500"
                  />
                  <div>
                    <span className="text-sm font-bold text-[#0B1D36]">
                      Modelo de Referência Paz Church (9 Etapas)
                    </span>
                    <p className="mt-1 text-xs text-[#122B4A]/65">
                      Visitante, Participante de Life, Decisão por Cristo, Encontro com Deus, Batismo, Escola da Vida, Teste de Dons, Líder em Treinamento, Líder de Life Ativo.
                    </p>
                  </div>
                </label>

                {/* Opção 3: Quadrangular */}
                <label
                  className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-4 transition-all ${
                    selectedTemplate === "quadrangular"
                      ? "border-teal-600 bg-teal-50/50 shadow-sm"
                      : "border-gray-200 hover:border-gray-300"
                  }`}
                >
                  <input
                    type="radio"
                    name="template"
                    value="quadrangular"
                    checked={selectedTemplate === "quadrangular"}
                    onChange={() => setSelectedTemplate("quadrangular")}
                    className="mt-1 h-4 w-4 text-teal-600 focus:ring-teal-500"
                  />
                  <div>
                    <span className="text-sm font-bold text-[#0B1D36]">
                      Modelo de Referência Quadrangular (9 Etapas)
                    </span>
                    <p className="mt-1 text-xs text-[#122B4A]/65">
                      Visitante, Jesus Salva (Decisão), Batismo nas Águas, Discipulado de Crescimento, Comunhão no Grupo, Descobrir Dons, Serviço Cristão, ITQ / Liderança, Liderança Ativa.
                    </p>
                  </div>
                </label>
              </div>

              {/* Confirmação explícita */}
              <div className="rounded-xl border border-purple-200 bg-purple-50/60 p-4">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={templateConfirmed}
                    onChange={(e) => setTemplateConfirmed(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-gray-300 text-purple-600 focus:ring-purple-500"
                  />
                  <div className="text-xs text-[#122B4A]/80">
                    <span className="font-bold text-[#0B1D36]">
                      Compreendo e confirmo a alteração da trilha:
                    </span>{" "}
                    As etapas atuais da igreja serão arquivadas e substituídas pelo modelo escolhido. O histórico de membros que já concluíram etapas passadas continuará 100% preservado.
                  </div>
                </label>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsTemplateModalOpen(false)}
                  disabled={isPending}
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  disabled={!templateConfirmed || isPending}
                  className="bg-purple-700 hover:bg-purple-800 text-white disabled:opacity-40"
                >
                  {isPending ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Aplicando...
                    </>
                  ) : (
                    "Aplicar Modelo"
                  )}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
