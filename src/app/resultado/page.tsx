"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Activity,
  BookOpen,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Coins,
  Compass,
  Crown,
  Eye,
  Flame,
  Globe,
  Hammer,
  Heart,
  HeartHandshake,
  HelpingHand,
  Home,
  Lightbulb,
  Megaphone,
  MessageCircle,
  Printer,
  RotateCcw,
  Search,
  Share2,
  Sparkles,
  Target,
  Users,
} from "lucide-react";
import { GIFTS, Gift } from "@/data/giftsData";
import { isSupabaseConfigured } from "@/lib/supabase";
import {
  clearResultStorageForNewTest,
  parseRemoteResult,
  parseStoredParticipant,
  parseStoredResults,
  persistConfirmedRemoteResult,
  readPendingFinishRequest,
  resolveRemoteResult,
  RESULT_STORAGE_KEYS,
  type RemoteRead,
  type RemoteResult,
  type StoredParticipant,
  type StoredResults,
} from "@/lib/public-result-client";
import GiftsChart from "@/components/GiftsChart";

type GiftResult = Gift & { percentage: number };

type SyncStatus = "pending" | "synchronized" | null;

type PremiumContent = {
  verse: string;
  reference: string;
  focus: string;
  development: string[];
};

const giftIcons: Record<string, React.ComponentType<{ className?: string }>> = {
  pastoreio: Heart,
  ensino: BookOpen,
  sabedoria: Brain,
  conhecimento: Search,
  exortacao: MessageCircle,
  discernimento: Eye,
  contribuicao: Coins,
  socorro_ajuda: HelpingHand,
  misericordia: HeartHandshake,
  missionario_apostolado: Globe,
  evangelismo: Megaphone,
  hospitalidade: Home,
  fe: Sparkles,
  lideranca: Crown,
  administracao: ClipboardList,
  cura: Activity,
  intercessao: Flame,
  servico_pratico: Hammer,
};

const premiumContent: Record<string, PremiumContent> = {
  pastoreio: {
    verse: "Pastoreiem o rebanho de Deus que está aos seus cuidados.",
    reference: "1 Pedro 5:2",
    focus: "Cuidado, discipulado e acompanhamento espiritual de pessoas.",
    development: [
      "Acompanhe intencionalmente uma pessoa em sua caminhada cristã.",
      "Sirva em um pequeno grupo, discipulado ou equipe de cuidado.",
      "Aprenda a estabelecer limites saudáveis enquanto cuida de pessoas.",
    ],
  },
  ensino: {
    verse: "Se é ensinar, haja dedicação ao ensino.",
    reference: "Romanos 12:7",
    focus: "Compreensão, organização e transmissão clara das Escrituras.",
    development: [
      "Prepare e compartilhe um estudo bíblico simples.",
      "Busque formação bíblica e pratique uma comunicação acessível.",
      "Peça retorno sobre a clareza e a aplicação prática do seu ensino.",
    ],
  },
  sabedoria: {
    verse: "Se algum de vocês tem falta de sabedoria, peça-a a Deus.",
    reference: "Tiago 1:5",
    focus: "Aplicação equilibrada da verdade bíblica em situações reais.",
    development: [
      "Pratique ouvir antes de oferecer uma solução.",
      "Compare decisões importantes com princípios bíblicos.",
      "Busque conselhos maduros antes de orientar outras pessoas.",
    ],
  },
  conhecimento: {
    verse: "O coração do que tem discernimento adquire conhecimento.",
    reference: "Provérbios 18:15",
    focus: "Pesquisa, aprofundamento e organização do conhecimento bíblico.",
    development: [
      "Estabeleça uma rotina de estudo bíblico com anotações.",
      "Transforme o que aprende em materiais úteis para outras pessoas.",
      "Equilibre estudo, comunhão e serviço prático.",
    ],
  },
  exortacao: {
    verse: "Encorajem-se uns aos outros e edifiquem-se mutuamente.",
    reference: "1 Tessalonicenses 5:11",
    focus: "Encorajamento, aconselhamento e motivação para o crescimento.",
    development: [
      "Pratique encorajar com verdade, empatia e paciência.",
      "Aprenda princípios básicos de aconselhamento e escuta.",
      "Acompanhe o progresso das pessoas sem pressioná-las excessivamente.",
    ],
  },
  discernimento: {
    verse: "Ponham à prova todas as coisas e fiquem com o que é bom.",
    reference: "1 Tessalonicenses 5:21",
    focus: "Percepção espiritual, avaliação de mensagens e proteção da comunidade.",
    development: [
      "Confirme suas percepções com a Bíblia e com líderes maduros.",
      "Diferencie fatos, impressões pessoais e direção espiritual.",
      "Pratique misericórdia ao corrigir erros.",
    ],
  },
  contribuicao: {
    verse: "Deus ama quem dá com alegria.",
    reference: "2 Coríntios 9:7",
    focus: "Generosidade, captação e administração de recursos para o Reino.",
    development: [
      "Defina uma prática regular e consciente de generosidade.",
      "Apoie projetos com prestação de contas e objetivos claros.",
      "Use também seu tempo, influência e experiência para servir.",
    ],
  },
  socorro_ajuda: {
    verse: "Sirvam uns aos outros, cada um conforme o dom que recebeu.",
    reference: "1 Pedro 4:10",
    focus: "Apoio prático e operacional para fortalecer pessoas e ministérios.",
    development: [
      "Escolha uma necessidade prática concreta para atender.",
      "Sirva com constância, sem assumir responsabilidades em excesso.",
      "Comunique limites e expectativas com clareza.",
    ],
  },
  misericordia: {
    verse: "Se é exercer misericórdia, faça-o com alegria.",
    reference: "Romanos 12:8",
    focus: "Compaixão, acolhimento e cuidado de pessoas em sofrimento.",
    development: [
      "Participe de uma ação de cuidado, visitação ou assistência.",
      "Aprenda a ajudar sem criar dependência emocional.",
      "Cuide também da sua saúde emocional e espiritual.",
    ],
  },
  missionario_apostolado: {
    verse: "Vão e façam discípulos de todas as nações.",
    reference: "Mateus 28:19",
    focus: "Expansão do Reino, adaptação cultural e abertura de novas frentes.",
    development: [
      "Conheça projetos missionários locais e transculturais.",
      "Desenvolva sensibilidade cultural e capacidade de adaptação.",
      "Participe de uma experiência missionária de curto prazo.",
    ],
  },
  evangelismo: {
    verse: "Façam sempre a defesa da esperança que vocês têm.",
    reference: "1 Pedro 3:15",
    focus: "Comunicação clara do evangelho e aproximação de quem ainda não conhece Jesus.",
    development: [
      "Prepare seu testemunho pessoal em poucos minutos.",
      "Pratique explicar o evangelho de forma simples e respeitosa.",
      "Ajude novos convertidos a iniciarem um processo de discipulado.",
    ],
  },
  hospitalidade: {
    verse: "Pratiquem a hospitalidade uns para com os outros.",
    reference: "1 Pedro 4:9",
    focus: "Acolhimento, integração e criação de ambientes seguros e calorosos.",
    development: [
      "Receba alguém novo com atenção e interesse genuíno.",
      "Sirva em recepção, integração ou como anfitrião de pequenos grupos.",
      "Compartilhe responsabilidades para não sobrecarregar sua família.",
    ],
  },
  fe: {
    verse: "A fé é a certeza daquilo que esperamos.",
    reference: "Hebreus 11:1",
    focus: "Confiança em Deus, coragem e esperança diante de grandes desafios.",
    development: [
      "Registre respostas de oração e testemunhos da fidelidade de Deus.",
      "Associe fé a planejamento responsável e prestação de contas.",
      "Encoraje pessoas sem desvalorizar seus receios e processos.",
    ],
  },
  lideranca: {
    verse: "Se é exercer liderança, que a exerça com zelo.",
    reference: "Romanos 12:8",
    focus: "Visão, mobilização de pessoas e condução de equipes.",
    development: [
      "Defina objetivos claros, responsáveis e prazos realistas.",
      "Delegue com acompanhamento e dê crédito à equipe.",
      "Peça feedback e desenvolva uma liderança servidora.",
    ],
  },
  administracao: {
    verse: "Tudo seja feito com decência e ordem.",
    reference: "1 Coríntios 14:40",
    focus: "Organização de pessoas, processos, recursos e projetos.",
    development: [
      "Organize um pequeno projeto com objetivo, prazo e responsáveis.",
      "Simplifique processos e documente somente o necessário.",
      "Mantenha espaço para pessoas, oração e flexibilidade.",
    ],
  },
  cura: {
    verse: "Orem uns pelos outros para serem curados.",
    reference: "Tiago 5:16",
    focus: "Intercessão e cuidado voltados à restauração física, emocional e espiritual.",
    development: [
      "Ore com humildade, deixando os resultados nas mãos de Deus.",
      "Sirva em visitação e cuidado sob liderança responsável.",
      "Nunca substitua acompanhamento médico ou psicológico por práticas espirituais.",
    ],
  },
  intercessao: {
    verse: "Orem no Espírito em todas as ocasiões.",
    reference: "Efésios 6:18",
    focus: "Oração perseverante por pessoas, causas e desafios espirituais.",
    development: [
      "Crie uma lista objetiva de oração e acompanhe os pedidos.",
      "Participe de uma equipe de oração com liderança e equilíbrio.",
      "Una intercessão a atitudes práticas de cuidado.",
    ],
  },
  servico_pratico: {
    verse: "Tudo o que fizerem, façam de todo o coração.",
    reference: "Colossenses 3:23",
    focus: "Execução de tarefas concretas, logística e solução de necessidades.",
    development: [
      "Escolha uma área prática em que possa servir com regularidade.",
      "Aprenda novas habilidades técnicas úteis à comunidade.",
      "Equilibre execução, comunhão e crescimento espiritual.",
    ],
  },
};

function getPremium(giftId: string): PremiumContent {
  return (
    premiumContent[giftId] ?? {
      verse: "Sirvam uns aos outros, cada um conforme o dom que recebeu.",
      reference: "1 Pedro 4:10",
      focus: "Serviço cristão realizado com amor, maturidade e responsabilidade.",
      development: [
        "Converse com sua liderança sobre oportunidades de serviço.",
        "Experimente servir por um período e observe onde há bons frutos.",
        "Continue desenvolvendo caráter, conhecimento e maturidade espiritual.",
      ],
    }
  );
}

function getProfileSummary(topFive: GiftResult[]): string {
  if (topFive.length === 0) {
    return "Seu resultado aponta diferentes possibilidades de serviço e desenvolvimento cristão.";
  }

  const names = topFive.slice(0, 3).map((gift) => gift.name);
  const joined =
    names.length === 1
      ? names[0]
      : `${names.slice(0, -1).join(", ")} e ${names[names.length - 1]}`;

  return `Seu perfil combina ${joined}. Essa combinação sugere uma forma particular de servir. Seus dons se fortalecem quando são desenvolvidos em comunidade, confirmados pela liderança e colocados em prática com humildade.`;
}

const GIFT_IDS = GIFTS.map((gift) => gift.id);
const EXPECTED_ANSWER_COUNT = 90;

async function readRemoteResult(): Promise<RemoteRead> {
  try {
    const response = await fetch("/api/public-test/result", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        Accept: "application/json",
      },
    });

    if (response.status === 401) {
      return { kind: "unauthorized" };
    }

    if (response.status === 404) {
      return { kind: "not-found" };
    }

    if (!response.ok) {
      return { kind: "unavailable" };
    }

    const result = parseRemoteResult(
      (await response.json()) as unknown,
      GIFT_IDS,
    );

    return result
      ? { kind: "success", result }
      : { kind: "unavailable" };
  } catch {
    return { kind: "unavailable" };
  }
}

async function retryPendingFinish(): Promise<boolean> {
  const request = readPendingFinishRequest(
    localStorage,
    GIFT_IDS,
    EXPECTED_ANSWER_COUNT,
  );

  if (!request) {
    return false;
  }

  try {
    const response = await fetch("/api/public-test/finish", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(request),
    });

    if (!response.ok) {
      return false;
    }

    const body: unknown = await response.json();

    if (
      !body ||
      typeof body !== "object" ||
      !("resultId" in body) ||
      typeof body.resultId !== "string"
    ) {
      return false;
    }

    localStorage.setItem(
      RESULT_STORAGE_KEYS.resultId,
      body.resultId,
    );
    localStorage.setItem(
      RESULT_STORAGE_KEYS.syncStatus,
      "synchronized",
    );

    return true;
  } catch {
    return false;
  }
}

export default function Resultado() {
  const router = useRouter();
  const [participant, setParticipant] = useState<StoredParticipant | null>(null);
  const [results, setResults] = useState<StoredResults | null>(null);
  const [storageChecked, setStorageChecked] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(null);
  const [completedAt, setCompletedAt] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [expandedGift, setExpandedGift] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const initializationStarted = useRef(false);
  const supabaseActive = isSupabaseConfigured();

  const applyRemoteResult = useCallback((remoteResult: RemoteResult) => {
    persistConfirmedRemoteResult(localStorage, remoteResult);
    setParticipant(null);
    setResults({
      scores: remoteResult.scores,
      top_gifts: remoteResult.topGifts,
    });
    setCompletedAt(remoteResult.completedAt);
    setSyncStatus("synchronized");
  }, []);

  const handleRetry = useCallback(async () => {
    if (retrying) {
      return;
    }

    setRetrying(true);

    try {
      const synchronized = await retryPendingFinish();

      if (!synchronized) {
        setSyncStatus("pending");
        return;
      }

      const remote = await readRemoteResult();

      if (remote.kind === "success") {
        applyRemoteResult(remote.result);
        return;
      }

      setSyncStatus("synchronized");
    } finally {
      setRetrying(false);
    }
  }, [applyRemoteResult, retrying]);

  useEffect(() => {
    if (typeof window === "undefined" || initializationStarted.current) {
      return;
    }

    initializationStarted.current = true;
    let cancelled = false;

    const frameId = window.requestAnimationFrame(() => {
      void (async () => {
        const localParticipant = parseStoredParticipant(
          localStorage.getItem(RESULT_STORAGE_KEYS.participant),
        );
        const localResults = parseStoredResults(
          localStorage.getItem(RESULT_STORAGE_KEYS.results),
          GIFT_IDS,
        );
        const savedSyncStatus = localStorage.getItem(
          RESULT_STORAGE_KEYS.syncStatus,
        );
        const remote = await resolveRemoteResult({
          hasPendingSync: savedSyncStatus === "pending",
          readRemote: readRemoteResult,
          retryPending: retryPendingFinish,
        });

        if (cancelled) {
          return;
        }

        if (remote.kind === "success") {
          applyRemoteResult(remote.result);
        } else {
          const currentSyncStatus = localStorage.getItem(
            RESULT_STORAGE_KEYS.syncStatus,
          );

          setParticipant(localParticipant);
          setResults(localResults);
          setCompletedAt(localResults?.completed_at ?? null);
          setSyncStatus(
            currentSyncStatus === "pending" ||
              currentSyncStatus === "synchronized"
              ? currentSyncStatus
              : null,
          );
        }

        setStorageChecked(true);
      })();
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frameId);
    };
  }, [applyRemoteResult]);

  const calculatedData = useMemo(() => {
    if (!results) return null;

    const scores = results.scores ?? {};
    const orderedIds: string[] =
      Array.isArray(results.top_gifts) && results.top_gifts.length > 0
        ? results.top_gifts
        : GIFTS.map((gift) => gift.id).sort(
            (a, b) => (scores[b] ?? 0) - (scores[a] ?? 0)
          );

    const allSortedGifts = orderedIds
      .map((giftId) => {
        const gift = GIFTS.find((item) => item.id === giftId);
        if (!gift) return null;
        return { ...gift, percentage: scores[giftId] ?? 0 };
      })
      .filter((gift): gift is GiftResult => Boolean(gift));

    const topFiveGifts = allSortedGifts.slice(0, 5);

    return {
      allSortedGifts,
      topFiveGifts,
      chartData: allSortedGifts.map((gift) => ({
        name: gift.name,
        percentage: gift.percentage,
      })),
      profileSummary: getProfileSummary(topFiveGifts),
    };
  }, [results]);

  if (!storageChecked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F7F2E8]">
        <p className="font-semibold text-[#0B1B32]/75">Buscando resultados...</p>
      </div>
    );
  }

  if (!results || !calculatedData) {
    return (
      <div className="flex min-h-screen flex-col overflow-x-hidden bg-[#F7F2E8] text-[#0B1B32]">
        <header className="border-b border-[#0B1B32]/10 bg-[#F7F2E8]/95 backdrop-blur">
          <div className="mx-auto flex w-full max-w-6xl items-center px-4 py-4">
            <Link href="/" className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0B1B32] text-[#C89B3C]">
                <Flame className="h-5 w-5" />
              </div>
              <div>
                <span className="block text-lg font-extrabold tracking-tight text-[#0B1B32]">
                  Meu Chamado
                </span>
                <span className="block text-[10px] uppercase tracking-[0.2em] text-[#0B1B32]/55">
                  Descubra · Desenvolva · Sirva
                </span>
              </div>
            </Link>
          </div>
        </header>

        <main className="flex flex-1 items-center justify-center px-4 py-12 sm:py-20">
          <section className="w-full max-w-xl rounded-3xl border border-[#0B1B32]/12 bg-[#FFFCF7] p-7 text-center shadow-sm sm:p-10">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#C89B3C]/18 text-[#8B6A24]">
              <Compass className="h-7 w-7" />
            </div>

            <span className="mt-6 block text-[10px] font-extrabold uppercase tracking-[0.2em] text-[#8B6A24]">
              Resultado individual
            </span>
            <h1 className="mt-2 text-3xl font-black text-[#0B1B32]">
              Resultado não encontrado
            </h1>
            <p className="mx-auto mt-4 max-w-md leading-relaxed text-[#0B1B32]/75">
              Não existe um resultado disponível neste navegador. Faça o teste
              para gerar seu relatório de dons espirituais.
            </p>

            <Link
              href="/cadastro"
              className="mt-7 inline-flex min-h-12 items-center justify-center rounded-xl bg-[#0B1B32] px-6 py-3 text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#13294B]"
            >
              Fazer o teste
            </Link>
          </section>
        </main>
      </div>
    );
  }

  const { allSortedGifts, topFiveGifts, chartData, profileSummary } =
    calculatedData;
  const primaryGift = topFiveGifts[0];
  const primaryPremium = primaryGift ? getPremium(primaryGift.id) : null;

  const handleShare = async () => {
    const names = topFiveGifts.map((gift) => gift.name).join(", ");
    const text = `Fiz o teste de dons espirituais "Meu Chamado". Meus principais dons foram: ${names}.`;

    if (navigator.share) {
      try {
        await navigator.share({
          title: "Meu Chamado - Dons Espirituais",
          text,
          url: window.location.origin,
        });
        return;
      } catch {
        console.error("Nao foi possivel compartilhar o resultado.");
      }
    }

    try {
      await navigator.clipboard.writeText(`${text} ${window.location.origin}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch {
      console.error("Nao foi possivel copiar o link do resultado.");
    }
  };

  const handleRestart = () => {
    if (
      !window.confirm(
        "Deseja realmente refazer o teste? Isso apagará o resultado atual neste dispositivo."
      )
    ) {
      return;
    }

    clearResultStorageForNewTest(localStorage);
    router.push("/cadastro");
  };

  const resultDate = completedAt ?? participant?.created_at;
  const participantDate = resultDate
    ? new Date(resultDate).toLocaleDateString("pt-BR")
    : "Não informada";

  return (
    <div className="flex-1 flex flex-col overflow-x-hidden bg-[#F7F2E8] text-[#0B1B32]">
      <style jsx global>{`
        @media print {
          @page {
            size: A4;
            margin: 12mm;
          }

          html,
          body {
            background: white !important;
            color: #0b1b32 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }

          header,
          footer,
          .no-print,
          .screen-only {
            display: none !important;
          }

          .print-container {
            width: 100% !important;
            max-width: 100% !important;
            padding: 0 !important;
            margin: 0 !important;
          }

          .print-page {
            break-after: page;
            page-break-after: always;
          }

          .print-avoid,
          .premium-gift-card {
            break-inside: avoid;
            page-break-inside: avoid;
          }

          .print-chart {
            break-inside: avoid;
            page-break-inside: avoid;
          }

          .premium-gift-card:nth-child(2n) {
            break-after: page;
            page-break-after: always;
          }

          .final-page {
            break-before: page;
            page-break-before: always;
          }
        }
      `}</style>

      <header className="border-b border-[#0B1B32]/10 bg-[#F7F2E8]/95 backdrop-blur sticky top-0 z-50 no-print">
        <div className="max-w-6xl mx-auto px-4 py-4 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#0B1B32] flex items-center justify-center text-[#C89B3C]">
              <Flame className="w-5 h-5" />
            </div>
            <div>
              <span className="block font-extrabold text-lg tracking-tight text-[#0B1B32]">
                Meu Chamado
              </span>
              <span className="block text-[10px] uppercase tracking-[0.2em] text-[#0B1B32]/55">
                Descubra · Desenvolva · Sirva
              </span>
            </div>
          </Link>

          <button
            onClick={handleRestart}
            className="flex items-center gap-1.5 text-xs font-bold text-[#0B1B32]/75 hover:text-[#0B1B32] py-2 px-3 rounded-lg hover:bg-[#0B1B32]/5 transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
            Refazer
          </button>
        </div>
      </header>

      {!supabaseActive && (
        <div className="bg-[#C89B3C]/12 border-b border-[#C89B3C]/30 py-2.5 text-center text-xs font-medium text-[#0B1B32] no-print flex items-center justify-center gap-2 px-4">
          <Compass className="w-4 h-4 text-[#8B6A24]" />
          <span>
            Você está no <strong>Modo de Demonstração</strong>. Os resultados
            estão salvos somente neste dispositivo.
          </span>
        </div>
      )}

      {syncStatus === "pending" && (
        <div className="no-print flex items-center justify-center gap-2 border-b border-[#C89B3C]/35 bg-[#C89B3C]/12 px-4 py-2.5 text-center text-xs font-medium text-[#0B1B32]">
          <Compass className="h-4 w-4 shrink-0 text-[#8B6A24]" />
          <span>
            Este relatório está disponível neste dispositivo, mas a
            sincronização ainda não foi concluída.
          </span>
          <button
            type="button"
            onClick={() => void handleRetry()}
            disabled={retrying}
            className="shrink-0 rounded-lg border border-[#0B1B32]/20 bg-white px-3 py-1.5 font-bold text-[#0B1B32] transition-colors hover:bg-[#F7F2E8] disabled:cursor-wait disabled:opacity-60"
          >
            {retrying ? "Sincronizando..." : "Tentar novamente"}
          </button>
        </div>
      )}

      <main className="max-w-6xl mx-auto px-4 py-8 sm:py-12 w-full print-container">
        <section className="bg-[#0B1B32] text-white rounded-3xl overflow-hidden shadow-xl mb-8 print-page print-avoid">
          <div className="relative p-6 sm:p-10">
            <div className="absolute inset-0 opacity-20 bg-[radial-gradient(circle_at_top_right,_#C89B3C,_transparent_38%)]" />

            <div className="relative grid lg:grid-cols-[1.3fr_0.7fr] gap-8 items-center">
              <div>
                <span className="inline-flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-[0.22em] text-[#C89B3C]">
                  <Sparkles className="w-4 h-4" />
                  Resultado individual
                </span>

                <h1 className="text-3xl sm:text-5xl font-black mt-4 leading-tight">
                  Meu Perfil de
                  <span className="block text-[#C89B3C]">
                    Dons Espirituais
                  </span>
                </h1>

                <p className="text-white/75 mt-4 max-w-2xl leading-relaxed">
                  Este relatório é uma ferramenta de orientação. Ele não limita
                  o que Deus pode fazer por meio de você e deve ser confirmado
                  pela oração, pela Palavra, pelos frutos e pela comunidade
                  cristã.
                </p>

                <div className="mt-7 grid sm:grid-cols-2 gap-3 text-sm">
                  <div className="rounded-2xl bg-white/10 border border-white/10 p-4">
                    <span className="block text-white/60 text-xs uppercase tracking-wider">
                      Participante
                    </span>
                    <strong className="block mt-1">
                      {participant?.name || "Não informado"}
                    </strong>
                  </div>

                  <div className="rounded-2xl bg-white/10 border border-white/10 p-4">
                    <span className="block text-white/60 text-xs uppercase tracking-wider">
                      Data do relatório
                    </span>
                    <strong className="block mt-1">{participantDate}</strong>
                  </div>
                </div>
              </div>

              {primaryGift && primaryPremium && (
                <div className="bg-[#FFFCF7] text-[#0B1B32] rounded-3xl p-6 shadow-2xl">
                  <span className="text-[10px] font-extrabold uppercase tracking-[0.2em] text-[#8B6A24]">
                    Dom de maior destaque
                  </span>

                  <div className="mt-5 flex items-center gap-4">
                    <div className="w-14 h-14 rounded-2xl bg-[#C89B3C]/20 text-[#8B6A24] flex items-center justify-center">
                      {(() => {
                        const PrimaryIcon =
                          giftIcons[primaryGift.id] || Compass;
                        return <PrimaryIcon className="w-7 h-7" />;
                      })()}
                    </div>

                    <div>
                      <h2 className="text-2xl font-black text-[#0B1B32]">
                        {primaryGift.name}
                      </h2>
                      <p className="text-4xl font-black text-[#C89B3C] mt-1">
                        {primaryGift.percentage}%
                      </p>
                    </div>
                  </div>

                  <p className="text-sm text-[#0B1B32]/75 leading-relaxed mt-5">
                    {primaryPremium.focus}
                  </p>

                  <div className="mt-5 rounded-2xl bg-[#F7F2E8] border border-[#0B1B32]/12 p-4">
                    <p className="text-sm italic text-[#0B1B32]/85">
                      “{primaryPremium.verse}”
                    </p>
                    <strong className="block text-xs text-[#8B6A24] mt-2">
                      {primaryPremium.reference}
                    </strong>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        <div className="flex flex-wrap gap-2 mb-8 no-print">
          <button
            onClick={() => window.print()}
            className="flex items-center gap-2 py-3 px-5 bg-[#FFFCF7] border border-[#0B1B32]/20 hover:bg-white text-[#0B1B32] font-bold text-sm rounded-xl transition-all shadow-sm"
          >
            <Printer className="w-4 h-4" />
            Baixar PDF / Imprimir
          </button>

          <button
            onClick={handleShare}
            className="flex items-center gap-2 py-3 px-5 bg-[#0B1B32] hover:bg-[#13294B] text-white font-bold text-sm rounded-xl transition-all shadow-sm"
          >
            <Share2 className="w-4 h-4 text-[#C89B3C]" />
            {copied ? "Link copiado!" : "Compartilhar"}
          </button>
        </div>

        <section className="grid lg:grid-cols-[0.9fr_1.1fr] gap-6 mb-8 print-page">
          <div className="bg-[#FFFCF7] rounded-3xl border border-[#0B1B32]/12 p-6 sm:p-8 shadow-sm print-avoid">
            <div className="flex items-center gap-3 mb-5">
              <div className="w-10 h-10 rounded-xl bg-[#0B1B32] text-[#C89B3C] flex items-center justify-center">
                <Users className="w-5 h-5" />
              </div>
              <div>
                <span className="text-[10px] font-extrabold uppercase tracking-[0.2em] text-[#8B6A24]">
                  Resumo executivo
                </span>
                <h2 className="text-xl font-black text-[#0B1B32]">
                  Seu perfil ministerial
                </h2>
              </div>
            </div>

            <p className="text-[#0B1B32]/75 leading-relaxed">{profileSummary}</p>

            <div className="mt-6 rounded-2xl bg-[#C89B3C]/12 border border-[#C89B3C]/30 p-5">
              <h3 className="font-black text-[#0B1B32] flex items-center gap-2">
                <Lightbulb className="w-5 h-5 text-[#8B6A24]" />
                Como interpretar
              </h3>
              <p className="text-sm text-[#0B1B32]/80 leading-relaxed mt-2">
                As porcentagens indicam afinidade com as respostas do teste, não
                uma medida absoluta de espiritualidade ou maturidade. Dons
                semelhantes podem aparecer empatados e se complementar.
              </p>
            </div>
          </div>

          <div className="bg-[#FFFCF7] rounded-3xl border border-[#0B1B32]/12 p-6 sm:p-8 shadow-sm print-avoid">
            <h2 className="text-xl font-black text-[#0B1B32] flex items-center gap-2 mb-6">
              <Crown className="w-5 h-5 text-[#C89B3C]" />
              Cinco maiores destaques
            </h2>

            <div className="space-y-3">
              {topFiveGifts.map((gift, index) => {
                const Icon = giftIcons[gift.id] || Compass;

                return (
                  <div
                    key={gift.id}
                    className={`rounded-2xl border p-4 flex items-center gap-4 ${
                      index === 0
                        ? "bg-[#C89B3C]/14 border-[#C89B3C]/50"
                        : "bg-[#F7F2E8]/70 border-[#0B1B32]/10"
                    }`}
                  >
                    <div
                      className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                        index === 0
                          ? "bg-[#0B1B32] text-[#C89B3C]"
                          : "bg-white text-[#0B1B32] border border-[#0B1B32]/12"
                      }`}
                    >
                      <Icon className="w-5 h-5" />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-extrabold text-[#0B1B32] truncate">
                          {gift.name}
                        </h3>
                        <span className="font-black text-[#0B1B32]">
                          {gift.percentage}%
                        </span>
                      </div>

                      <div className="h-1.5 bg-[#0B1B32]/12 rounded-full mt-2 overflow-hidden">
                        <div
                          className={
                            index === 0
                              ? "h-full bg-[#C89B3C] rounded-full"
                              : "h-full bg-[#0B1B32] rounded-full"
                          }
                          style={{ width: `${gift.percentage}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section className="bg-[#FFFCF7] rounded-3xl border border-[#0B1B32]/12 p-6 sm:p-8 mb-8 shadow-sm print-chart print-page">
          <h2 className="text-xl font-black text-[#0B1B32] mb-6 flex items-center gap-2">
            <Activity className="w-5 h-5 text-[#C89B3C]" />
            Visão geral de todos os dons
          </h2>
          <GiftsChart data={chartData} />
        </section>

        <section className="mb-8">
          <div className="mb-6">
            <span className="text-[10px] font-extrabold uppercase tracking-[0.2em] text-[#8B6A24]">
              Desenvolvimento pessoal
            </span>
            <h2 className="text-2xl font-black text-[#0B1B32] mt-1">
              Entenda seus cinco principais dons
            </h2>
          </div>

          <div className="space-y-5">
            {topFiveGifts.map((gift, index) => {
              const Icon = giftIcons[gift.id] || Compass;
              const premium = getPremium(gift.id);

              return (
                <article
                  key={gift.id}
                  className="premium-gift-card bg-[#FFFCF7] rounded-3xl border border-[#0B1B32]/12 overflow-hidden shadow-sm"
                >
                  <div className="p-5 sm:p-6 bg-gradient-to-r from-[#C89B3C]/12 to-[#FFFCF7] border-b border-[#0B1B32]/10">
                    <div className="flex items-center justify-between gap-4">
                      <div className="flex items-center gap-4 min-w-0">
                        <div className="w-12 h-12 rounded-2xl bg-[#0B1B32] text-[#C89B3C] flex items-center justify-center shrink-0">
                          <Icon className="w-6 h-6" />
                        </div>

                        <div className="min-w-0">
                          <span className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-[#8B6A24]">
                            Destaque {index + 1}
                          </span>
                          <h3 className="text-xl font-black text-[#0B1B32] truncate">
                            {gift.name}
                          </h3>
                        </div>
                      </div>

                      <span className="text-3xl font-black text-[#0B1B32]">
                        {gift.percentage}%
                      </span>
                    </div>
                  </div>

                  <div className="p-5 sm:p-6 space-y-5">
                    <div>
                      <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#0B1B32]/60">
                        Definição
                      </h4>
                      <p className="text-sm text-[#0B1B32]/85 leading-relaxed mt-2">
                        {gift.description}
                      </p>
                    </div>

                    <div className="grid md:grid-cols-2 gap-4">
                      <div className="rounded-2xl bg-emerald-50 border border-emerald-200/80 p-4">
                        <h4 className="text-xs font-extrabold uppercase tracking-wider text-emerald-900">
                          Pontos fortes
                        </h4>
                        <ul className="mt-3 space-y-2">
                          {gift.strengths.map((item) => (
                            <li
                              key={item}
                              className="text-xs text-[#0B1B32]/85 flex gap-2"
                            >
                              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="rounded-2xl bg-rose-50 border border-rose-200/80 p-4">
                        <h4 className="text-xs font-extrabold uppercase tracking-wider text-rose-900">
                          Pontos de atenção
                        </h4>
                        <ul className="mt-3 space-y-2 list-disc pl-4">
                          {gift.warnings.map((item) => (
                            <li key={item} className="text-xs text-[#0B1B32]/85">
                              {item}
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    <div className="grid md:grid-cols-3 gap-4">
                      <div className="rounded-2xl bg-[#F7F2E8] border border-[#0B1B32]/12 p-4">
                        <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#0B1B32]">
                          Onde servir
                        </h4>
                        <ul className="mt-3 space-y-2 list-disc pl-4">
                          {gift.ministrySuggestions.map((item) => (
                            <li key={item} className="text-xs text-[#0B1B32]/80">
                              {item}
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="rounded-2xl bg-[#0B1B32]/5 border border-[#0B1B32]/12 p-4">
                        <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#0B1B32]">
                          Como desenvolver
                        </h4>
                        <ul className="mt-3 space-y-2">
                          {premium.development.map((item) => (
                            <li
                              key={item}
                              className="text-xs text-[#0B1B32]/80 flex gap-2"
                            >
                              <Target className="w-4 h-4 text-[#C89B3C] shrink-0 mt-0.5" />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="rounded-2xl bg-[#C89B3C]/12 border border-[#C89B3C]/30 p-4">
                        <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#8B6A24]">
                          Versículo-chave
                        </h4>
                        <p className="text-sm italic text-[#0B1B32]/85 mt-3">
                          “{premium.verse}”
                        </p>
                        <strong className="block text-xs text-[#8B6A24] mt-3">
                          {premium.reference}
                        </strong>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        <section className="screen-only mb-8">
          <div className="mb-6">
            <span className="text-[10px] font-extrabold uppercase tracking-[0.2em] text-[#8B6A24]">
              Consulta completa
            </span>
            <h2 className="text-2xl font-black text-[#0B1B32] mt-1">
              Todos os 18 dons
            </h2>
          </div>

          <div className="space-y-3">
            {allSortedGifts.map((gift, index) => {
              const Icon = giftIcons[gift.id] || Compass;
              const isExpanded = expandedGift === gift.id;
              const isTopFive = index < 5;

              return (
                <div
                  key={gift.id}
                  className={`bg-[#FFFCF7] rounded-2xl border overflow-hidden ${
                    isTopFive ? "border-[#C89B3C]/45" : "border-[#0B1B32]/12"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedGift(isExpanded ? null : gift.id)
                    }
                    className="w-full p-5 flex items-center justify-between gap-4 text-left"
                  >
                    <div className="flex items-center gap-4 min-w-0">
                      <div
                        className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                          isTopFive
                            ? "bg-[#0B1B32] text-[#C89B3C]"
                            : "bg-[#F7F2E8] text-[#0B1B32]"
                        }`}
                      >
                        <Icon className="w-5 h-5" />
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <h3 className="font-black text-[#0B1B32] truncate">
                            {gift.name}
                          </h3>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#F7F2E8] text-[#0B1B32]/75">
                            {isTopFive
                              ? `Top ${index + 1}`
                              : `Posição ${index + 1}`}
                          </span>
                        </div>
                        <p className="text-xs text-[#0B1B32]/65 mt-1 truncate max-w-xl">
                          {gift.description}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-black text-[#0B1B32]">
                        {gift.percentage}%
                      </span>
                      {isExpanded ? (
                        <ChevronUp className="w-5 h-5 text-[#0B1B32]/50" />
                      ) : (
                        <ChevronDown className="w-5 h-5 text-[#0B1B32]/50" />
                      )}
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="border-t border-[#0B1B32]/10 p-5 bg-[#F7F2E8]/60">
                      <div className="grid md:grid-cols-3 gap-4 text-sm">
                        <div>
                          <h4 className="font-extrabold text-[#0B1B32]">
                            Pontos fortes
                          </h4>
                          <ul className="list-disc pl-5 mt-2 space-y-1 text-[#0B1B32]/75">
                            {gift.strengths.map((item) => (
                              <li key={item}>{item}</li>
                            ))}
                          </ul>
                        </div>

                        <div>
                          <h4 className="font-extrabold text-[#0B1B32]">
                            Pontos de atenção
                          </h4>
                          <ul className="list-disc pl-5 mt-2 space-y-1 text-[#0B1B32]/75">
                            {gift.warnings.map((item) => (
                              <li key={item}>{item}</li>
                            ))}
                          </ul>
                        </div>

                        <div>
                          <h4 className="font-extrabold text-[#0B1B32]">
                            Sugestões práticas
                          </h4>
                          <ul className="list-disc pl-5 mt-2 space-y-1 text-[#0B1B32]/75">
                            {gift.ministrySuggestions.map((item) => (
                              <li key={item}>{item}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        <section className="final-page bg-[#0B1B32] text-white rounded-3xl p-7 sm:p-10 print-avoid">
          <div className="max-w-3xl mx-auto text-center">
            <div className="w-14 h-14 rounded-2xl bg-[#C89B3C] text-[#0B1B32] flex items-center justify-center mx-auto">
              <Target className="w-7 h-7" />
            </div>

            <span className="block text-[10px] font-extrabold uppercase tracking-[0.22em] text-[#C89B3C] mt-6">
              Próximos passos
            </span>

            <h2 className="text-3xl font-black mt-2">
              Transforme descoberta em serviço
            </h2>

            <p className="text-white/75 leading-relaxed mt-4">
              Dons se desenvolvem quando são praticados com amor, caráter,
              treinamento e acompanhamento. Use este relatório como ponto de
              partida, não como uma definição final.
            </p>

            <div className="grid sm:grid-cols-2 gap-3 text-left mt-8">
              {[
                "Converse sobre o resultado com uma liderança de confiança.",
                "Escolha uma área de serviço relacionada aos seus principais dons.",
                "Sirva por um período e observe onde existem bons frutos.",
                "Busque treinamento, feedback e crescimento espiritual contínuo.",
              ].map((item) => (
                <div
                  key={item}
                  className="rounded-2xl bg-white/10 border border-white/10 p-4 flex gap-3"
                >
                  <CheckCircle2 className="w-5 h-5 text-[#C89B3C] shrink-0 mt-0.5" />
                  <span className="text-sm text-white/90">{item}</span>
                </div>
              ))}
            </div>

            <div className="mt-8 pt-7 border-t border-white/10">
              <p className="text-lg italic text-white/90">
                “Há diversidade de dons, mas o Espírito é o mesmo.”
              </p>
              <strong className="block text-sm text-[#C89B3C] mt-2">
                1 Coríntios 12:4
              </strong>
            </div>

            <div className="mt-8">
              <strong className="block text-2xl">Meu Chamado</strong>
              <span className="block text-xs uppercase tracking-[0.25em] text-white/60 mt-2">
                Descubra · Desenvolva · Sirva
              </span>
            </div>
          </div>
        </section>

        <div className="mt-8 bg-[#FFFCF7] rounded-2xl border border-[#0B1B32]/12 p-8 text-center shadow-sm no-print">
          <h3 className="font-extrabold text-[#0B1B32] text-lg">
            Deseja realizar o teste novamente?
          </h3>
          <p className="text-[#0B1B32]/70 text-sm mt-1 mb-5">
            Ao refazer, o resultado atual será apagado deste dispositivo.
          </p>
          <button
            onClick={handleRestart}
            className="inline-flex items-center gap-2 py-3 px-6 bg-[#F7F2E8] border border-[#0B1B32]/15 hover:bg-white text-[#0B1B32] font-bold text-sm rounded-xl transition-all"
          >
            <RotateCcw className="w-4 h-4" />
            Limpar e refazer teste
          </button>
        </div>
      </main>

      <footer className="mt-auto border-t border-[#0B1B32]/10 bg-[#FFFCF7] py-8 text-center text-[#0B1B32]/65 text-xs no-print">
        <p>
          © {new Date().getFullYear()} Meu Chamado. Todos os direitos
          reservados.
        </p>
      </footer>
    </div>
  );
}
