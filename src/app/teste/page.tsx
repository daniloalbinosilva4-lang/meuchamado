"use client";

import {
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Save,
  Loader2,
  Compass,
} from "lucide-react";
import {
  QUESTIONS,
  GIFTS,
} from "@/data/giftsData";

type CalculatedResults = {
  scores: Record<string, number>;
  topGifts: string[];
};

type FinishTestResponse = {
  resultId: string;
  personId: string;
  synchronized: boolean;
};

type StoredTestSession = {
  participantId: string | null;
  assessmentToken: string | null;
  currentIdx: number;
  answers: Record<number, number>;
};

type LocalStorageSnapshot = {
  participantId: string | null;
  assessmentToken: string | null;
  currentQuestion: string | null;
  answers: string | null;
};

const serverStorageSnapshot: string | null = null;

function subscribeToLocalStorage(
  onStoreChange: () => void,
): () => void {
  window.addEventListener("storage", onStoreChange);

  return () => {
    window.removeEventListener(
      "storage",
      onStoreChange,
    );
  };
}

function getLocalStorageSnapshot(): string {
  return JSON.stringify({
    participantId: localStorage.getItem(
      "meuchamado_participant_id",
    ),
    assessmentToken: localStorage.getItem(
      "meuchamado_assessment_token",
    ),
    currentQuestion: localStorage.getItem(
      "meuchamado_current_question",
    ),
    answers: localStorage.getItem(
      "meuchamado_answers",
    ),
  } satisfies LocalStorageSnapshot);
}

function getServerStorageSnapshot(): string | null {
  return serverStorageSnapshot;
}

function parseStoredTestSession(
  snapshot: string,
): StoredTestSession {
  const stored = JSON.parse(
    snapshot,
  ) as LocalStorageSnapshot;

  let currentIdx = 0;

  if (stored.currentQuestion) {
    const parsedIndex = Number.parseInt(
      stored.currentQuestion,
      10,
    );

    if (
      parsedIndex >= 0 &&
      parsedIndex < QUESTIONS.length
    ) {
      currentIdx = parsedIndex;
    }
  }

  let answers: Record<number, number> = {};

  if (stored.answers) {
    try {
      const parsedAnswers: unknown = JSON.parse(
        stored.answers,
      );

      if (
        parsedAnswers &&
        typeof parsedAnswers === "object" &&
        !Array.isArray(parsedAnswers)
      ) {
        answers = parsedAnswers as Record<
          number,
          number
        >;
      }
    } catch (error) {
      console.error(
        "Erro ao recuperar respostas:",
        error,
      );
    }
  }

  return {
    participantId: stored.participantId,
    assessmentToken: stored.assessmentToken,
    currentIdx,
    answers,
  };
}

function calculateResults(
  answers: Record<number, number>,
): CalculatedResults {
  const giftScores: Record<string, number> = {};

  GIFTS.forEach((gift) => {
    giftScores[gift.id] = 0;
  });

  QUESTIONS.forEach((question) => {
    const answerValue =
      answers[question.id] ?? 0;

    giftScores[question.giftId] +=
      answerValue;
  });

  const percentages: Record<string, number> =
    {};

  Object.keys(giftScores).forEach((giftId) => {
    percentages[giftId] = Math.round(
      (giftScores[giftId] / 15) * 100,
    );
  });

  const topGifts = [...GIFTS]
    .sort(
      (first, second) =>
        (percentages[second.id] ?? 0) -
        (percentages[first.id] ?? 0),
    )
    .map((gift) => gift.id);

  return {
    scores: percentages,
    topGifts,
  };
}

function TestInitializationPlaceholder() {
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-2xl flex-1 items-center justify-center px-4 py-6 sm:px-6">
      <Loader2
        className="h-6 w-6 animate-spin text-amber-600"
        aria-label="Carregando teste"
      />
    </div>
  );
}

function RegistrationRedirect() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/cadastro");
  }, [router]);

  return <TestInitializationPlaceholder />;
}

export default function Teste() {
  const storageSnapshot = useSyncExternalStore(
    subscribeToLocalStorage,
    getLocalStorageSnapshot,
    getServerStorageSnapshot,
  );

  if (storageSnapshot === null) {
    return <TestInitializationPlaceholder />;
  }

  const initialSession = parseStoredTestSession(
    storageSnapshot,
  );

  if (
    !initialSession.participantId ||
    !initialSession.assessmentToken
  ) {
    return <RegistrationRedirect />;
  }

  return (
    <TestContent
      key={storageSnapshot}
      initialSession={{
        ...initialSession,
        participantId: initialSession.participantId,
        assessmentToken:
          initialSession.assessmentToken,
      }}
    />
  );
}

function TestContent({
  initialSession,
}: {
  initialSession: StoredTestSession & {
    participantId: string;
    assessmentToken: string;
  };
}) {
  const router = useRouter();

  const [loading, setLoading] =
    useState(false);

  const { participantId, assessmentToken } =
    initialSession;

  const [currentIdx, setCurrentIdx] =
    useState(initialSession.currentIdx);

  const [answers, setAnswers] = useState<
    Record<number, number>
  >(initialSession.answers);

  useEffect(() => {
    if (!participantId) {
      return;
    }

    localStorage.setItem(
      "meuchamado_current_question",
      currentIdx.toString(),
    );

    localStorage.setItem(
      "meuchamado_answers",
      JSON.stringify(answers),
    );
  }, [currentIdx, answers, participantId]);

  function handleSelectOption(score: number) {
    const questionId =
      QUESTIONS[currentIdx].id;

    setAnswers((current) => ({
      ...current,
      [questionId]: score,
    }));
  }

  function handleBack() {
    if (currentIdx > 0) {
      setCurrentIdx(
        (current) => current - 1,
      );
    }
  }

  function handleNext() {
    const questionId =
      QUESTIONS[currentIdx].id;

    if (answers[questionId] === undefined) {
      alert(
        "Selecione uma opção antes de avançar.",
      );
      return;
    }

    if (
      currentIdx <
      QUESTIONS.length - 1
    ) {
      setCurrentIdx(
        (current) => current + 1,
      );
      return;
    }

    void handleFinish();
  }

  async function handleFinish() {
    if (
      !participantId ||
      !assessmentToken
    ) {
      router.replace("/cadastro");
      return;
    }

    const unansweredQuestions =
      QUESTIONS.filter(
        (question) =>
          answers[question.id] === undefined,
      );

    if (unansweredQuestions.length > 0) {
      alert(
        `Ainda existem ${unansweredQuestions.length} perguntas sem resposta.`,
      );
      return;
    }

    setLoading(true);

    const calculated =
      calculateResults(answers);

    localStorage.setItem(
      "meuchamado_results",
      JSON.stringify({
        scores: calculated.scores,
        top_gifts: calculated.topGifts,
        answers,
      }),
    );

    try {
      const response = await fetch(
        "/api/public-test/finish",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            participantId,
            assessmentToken,
            answers,
            scores: calculated.scores,
            topGifts: calculated.topGifts,
          }),
        },
      );

      const result = (await response.json()) as
        | FinishTestResponse
        | { message?: string };

      if (
        !response.ok ||
        !("resultId" in result)
      ) {
        throw new Error(
          "message" in result && result.message
            ? result.message
            : "Não foi possível sincronizar o resultado.",
        );
      }

      localStorage.setItem(
        "meuchamado_result_id",
        result.resultId,
      );

      localStorage.setItem(
        "meuchamado_sync_status",
        "synchronized",
      );
    } catch (error: unknown) {
      console.error(
        "Erro ao sincronizar o resultado:",
        error,
      );

      localStorage.setItem(
        "meuchamado_sync_status",
        "pending",
      );

      alert(
        "Seu resultado foi calculado e preservado neste dispositivo, mas não foi possível sincronizá-lo com a plataforma. Tente novamente mais tarde.",
      );
    } finally {
      localStorage.removeItem(
        "meuchamado_current_question",
      );

      localStorage.removeItem(
        "meuchamado_answers",
      );

      setLoading(false);
      router.push("/resultado");
    }
  }

  const progressPercent = Math.round(
    ((currentIdx + 1) /
      QUESTIONS.length) *
      100,
  );

  const currentQuestion =
    QUESTIONS[currentIdx];

  const selectedAnswer =
    answers[currentQuestion.id];

  const options = [
    {
      score: 3,
      label: "Muito",
      description:
        "Identifica-me perfeitamente / Ocorre frequentemente",
    },
    {
      score: 2,
      label: "Algum",
      description:
        "Ocorre algumas vezes / Aplica-se de forma parcial",
    },
    {
      score: 1,
      label: "Pouco",
      description:
        "Ocorre raramente / Aplica-se muito pouco",
    },
    {
      score: 0,
      label: "Nada",
      description:
        "Não se identifica / Nunca ocorre em minha vida",
    },
  ];

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-2xl flex-1 flex-col justify-between px-4 py-6 sm:px-6">
      <header className="flex items-center justify-between border-b border-slate-200 pb-4">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-amber-400">
            <Compass className="h-5 w-5" />
          </div>

          <span className="text-sm font-extrabold text-slate-900">
            Meu Chamado
          </span>
        </div>

        <div className="text-right">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Progresso
          </span>

          <p className="text-sm font-black text-slate-900">
            Pergunta {currentIdx + 1} de{" "}
            {QUESTIONS.length}
          </p>
        </div>
      </header>

      <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-slate-200">
        <div
          className="h-full rounded-full bg-gradient-to-r from-amber-500 to-amber-600 transition-all duration-300"
          style={{
            width: `${progressPercent}%`,
          }}
        />
      </div>

      <main className="my-auto py-8">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm transition-all duration-300 sm:p-10">
          <div className="mb-8 text-center sm:text-left">
            <span className="text-xs font-bold uppercase tracking-wider text-amber-600">
              Declaração
            </span>

            <h2 className="mt-2 text-xl font-black leading-snug text-slate-900 sm:text-2xl">
              {currentQuestion.text}
            </h2>
          </div>

          <div className="space-y-3">
            {options.map((option) => {
              const isSelected =
                selectedAnswer === option.score;

              return (
                <button
                  key={option.score}
                  type="button"
                  onClick={() =>
                    handleSelectOption(
                      option.score,
                    )
                  }
                  className={`group flex w-full items-center justify-between rounded-xl border-2 p-4 text-left transition-all ${
                    isSelected
                      ? "border-amber-500 bg-amber-50/50 shadow-sm"
                      : "border-slate-200 hover:border-slate-300 hover:bg-slate-50/50"
                  }`}
                >
                  <div className="flex flex-col pr-4">
                    <span
                      className={`text-base font-bold transition-colors ${
                        isSelected
                          ? "text-slate-900"
                          : "text-slate-700"
                      }`}
                    >
                      {option.label}
                    </span>

                    <span className="mt-0.5 text-xs text-slate-400 transition-colors group-hover:text-slate-500">
                      {option.description}
                    </span>
                  </div>

                  <div
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 text-xs font-bold transition-colors ${
                      isSelected
                        ? "border-amber-500 bg-amber-500 text-slate-950"
                        : "border-slate-300 group-hover:border-slate-400"
                    }`}
                  >
                    {isSelected && "✓"}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </main>

      <footer className="flex items-center justify-between gap-4 border-t border-slate-200 pt-6">
        <button
          type="button"
          onClick={handleBack}
          disabled={
            currentIdx === 0 || loading
          }
          className="flex items-center gap-2 rounded-xl border border-slate-300 px-5 py-3 text-sm font-bold text-slate-700 transition-all hover:bg-slate-100 disabled:opacity-50 disabled:hover:bg-transparent"
        >
          <ArrowLeft className="h-4 w-4" />
          Voltar
        </button>

        <button
          type="button"
          onClick={handleNext}
          disabled={
            selectedAnswer === undefined ||
            loading
          }
          className="flex items-center gap-2 rounded-xl bg-slate-900 px-6 py-3 text-sm font-bold text-white shadow-sm transition-all hover:bg-slate-800 disabled:opacity-50"
        >
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Processando...
            </>
          ) : currentIdx ===
            QUESTIONS.length - 1 ? (
            <>
              <Save className="h-4 w-4" />
              Finalizar Teste
            </>
          ) : (
            <>
              Próxima
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </button>
      </footer>
    </div>
  );
}
