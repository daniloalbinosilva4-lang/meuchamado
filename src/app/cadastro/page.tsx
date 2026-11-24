"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  User,
  Phone,
  Mail,
  Home,
  MapPin,
  CheckSquare,
  Square,
  Loader2,
} from "lucide-react";

type StartTestResponse = {
  participantId: string;
  personId: string;
  assessmentToken: string;
  reusedExistingPerson: boolean;
  identityReviewRequired: boolean;
};

type StartTestErrorResponse = {
  message?: string;
};

const START_TEST_ERROR_MESSAGE =
  "Não foi possível iniciar o teste. Verifique sua conexão e tente novamente.";

export default function Cadastro() {
  const router = useRouter();

  const [loading, setLoading] = useState(false);
  const [lgpdChecked, setLgpdChecked] =
    useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const [formData, setFormData] = useState({
    name: "",
    whatsapp: "",
    email: "",
    church: "",
    city: "",
  });

  function handleChange(
    event: React.ChangeEvent<HTMLInputElement>,
  ) {
    const { name, value } = event.target;

    setFormData((current) => ({
      ...current,
      [name]: value,
    }));
  }

  async function handleSubmit(
    event: React.FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();
    setErrorMsg("");

    if (
      !formData.name.trim() ||
      !formData.whatsapp.trim() ||
      !formData.email.trim()
    ) {
      setErrorMsg(
        "Preencha os campos obrigatórios: Nome, WhatsApp e E-mail.",
      );
      return;
    }

    if (!lgpdChecked) {
      setErrorMsg(
        "Você deve concordar com o uso dos dados para prosseguir.",
      );
      return;
    }

    setLoading(true);
    let failureMessage = START_TEST_ERROR_MESSAGE;

    try {
      const response = await fetch(
        "/api/public-test/start",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            name: formData.name.trim(),
            whatsapp: formData.whatsapp.trim(),
            email: formData.email
              .trim()
              .toLowerCase(),
            church:
              formData.church.trim() || null,
            city: formData.city.trim() || null,
          }),
        },
      );

      let result:
        | StartTestResponse
        | StartTestErrorResponse
        | null = null;

      try {
        result = (await response.json()) as
          | StartTestResponse
          | StartTestErrorResponse;
      } catch {
        // Gateways may return non-JSON errors. Keep the public message generic.
      }

      if (
        !response.ok ||
        !result ||
        !("participantId" in result)
      ) {
        if (
          result &&
          "message" in result &&
          result.message
        ) {
          failureMessage = result.message;
        }

        throw new Error("START_TEST_FAILED");
      }

      localStorage.removeItem(
        "meuchamado_current_question",
      );
      localStorage.removeItem(
        "meuchamado_answers",
      );
      localStorage.removeItem(
        "meuchamado_results",
      );
      localStorage.removeItem(
        "meuchamado_result_id",
      );
      localStorage.removeItem(
        "meuchamado_sync_status",
      );

      localStorage.setItem(
        "meuchamado_participant_id",
        result.participantId,
      );

      localStorage.setItem(
        "meuchamado_person_id",
        result.personId,
      );

      localStorage.setItem(
        "meuchamado_assessment_token",
        result.assessmentToken,
      );

      localStorage.setItem(
        "meuchamado_participant",
        JSON.stringify({
          id: result.participantId,
          person_id: result.personId,
          name: formData.name.trim(),
          whatsapp: formData.whatsapp.trim(),
          email: formData.email
            .trim()
            .toLowerCase(),
          church:
            formData.church.trim() || null,
          city: formData.city.trim() || null,
          created_at: new Date().toISOString(),
        }),
      );

      router.push("/teste");
    } catch {
      console.error(
        "Nao foi possivel iniciar o Teste de Dons.",
      );

      setErrorMsg(failureMessage);

      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-1 flex-col justify-center overflow-x-hidden bg-[#F7F2E8] px-4 py-10 text-[#0B1B32] sm:px-6 lg:px-8">
      <div className="mx-auto mb-6 w-full max-w-md">
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-sm font-semibold text-[#0B1B32]/70 transition-colors hover:text-[#0B1B32]"
        >
          <ArrowLeft className="h-4 w-4 text-[#C89B3C]" />
          Voltar para o início
        </Link>
      </div>

      <div className="mx-auto w-full max-w-md rounded-2xl border border-[#0B1B32]/12 bg-[#FFFCF7] p-6 shadow-sm sm:p-8">
        <div className="mb-8 text-center">
          <span className="inline-flex items-center rounded-full border border-[#C89B3C]/35 bg-[#F7F2E8] px-3 py-1 text-[11px] font-extrabold uppercase tracking-[0.16em] text-[#8B6A24]">
            Teste de Dons Espirituais
          </span>
          <h2 className="mt-3 text-2xl font-black text-[#0B1B32]">
            Identifique-se
          </h2>

          <p className="mt-2 text-sm text-[#0B1B32]/70">
            Preencha seus dados para gerarmos seu
            relatório personalizado de dons.
          </p>
        </div>

        {errorMsg && (
          <div className="mb-6 rounded-r-lg border-l-4 border-red-500 bg-red-50 p-4 text-sm font-medium text-red-700">
            {errorMsg}
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          className="space-y-5"
        >
          <div>
            <label
              htmlFor="name"
              className="mb-2 block text-xs font-bold uppercase tracking-wider text-[#0B1B32]/75"
            >
              Nome Completo{" "}
              <span className="text-red-500">*</span>
            </label>

            <div className="relative">
              <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-[#0B1B32]/45">
                <User className="h-5 w-5" />
              </div>

              <input
                id="name"
                name="name"
                type="text"
                required
                maxLength={150}
                value={formData.name}
                onChange={handleChange}
                placeholder="Ex: João Silva"
                className="block w-full rounded-xl border border-[#0B1B32]/20 bg-white py-3 pl-10 pr-3 text-sm text-[#0B1B32] outline-none transition-all placeholder:text-[#0B1B32]/40 focus:border-[#C89B3C] focus:ring-2 focus:ring-[#C89B3C]/40"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="whatsapp"
              className="mb-2 block text-xs font-bold uppercase tracking-wider text-[#0B1B32]/75"
            >
              WhatsApp{" "}
              <span className="text-red-500">*</span>
            </label>

            <div className="relative">
              <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-[#0B1B32]/45">
                <Phone className="h-5 w-5" />
              </div>

              <input
                id="whatsapp"
                name="whatsapp"
                type="tel"
                required
                maxLength={30}
                value={formData.whatsapp}
                onChange={handleChange}
                placeholder="Ex: (11) 99999-9999"
                className="block w-full rounded-xl border border-[#0B1B32]/20 bg-white py-3 pl-10 pr-3 text-sm text-[#0B1B32] outline-none transition-all placeholder:text-[#0B1B32]/40 focus:border-[#C89B3C] focus:ring-2 focus:ring-[#C89B3C]/40"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="email"
              className="mb-2 block text-xs font-bold uppercase tracking-wider text-[#0B1B32]/75"
            >
              E-mail{" "}
              <span className="text-red-500">*</span>
            </label>

            <div className="relative">
              <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-[#0B1B32]/45">
                <Mail className="h-5 w-5" />
              </div>

              <input
                id="email"
                name="email"
                type="email"
                required
                maxLength={254}
                value={formData.email}
                onChange={handleChange}
                placeholder="seu.email@exemplo.com"
                className="block w-full rounded-xl border border-[#0B1B32]/20 bg-white py-3 pl-10 pr-3 text-sm text-[#0B1B32] outline-none transition-all placeholder:text-[#0B1B32]/40 focus:border-[#C89B3C] focus:ring-2 focus:ring-[#C89B3C]/40"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="church"
              className="mb-2 block text-xs font-bold uppercase tracking-wider text-[#0B1B32]/75"
            >
              Igreja ou Comunidade{" "}
              <span className="font-normal text-[#0B1B32]/50">
                (Opcional)
              </span>
            </label>

            <div className="relative">
              <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-[#0B1B32]/45">
                <Home className="h-5 w-5" />
              </div>

              <input
                id="church"
                name="church"
                type="text"
                maxLength={150}
                value={formData.church}
                onChange={handleChange}
                placeholder="Ex: Comunidade Local"
                className="block w-full rounded-xl border border-[#0B1B32]/20 bg-white py-3 pl-10 pr-3 text-sm text-[#0B1B32] outline-none transition-all placeholder:text-[#0B1B32]/40 focus:border-[#C89B3C] focus:ring-2 focus:ring-[#C89B3C]/40"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="city"
              className="mb-2 block text-xs font-bold uppercase tracking-wider text-[#0B1B32]/75"
            >
              Cidade / Estado{" "}
              <span className="font-normal text-[#0B1B32]/50">
                (Opcional)
              </span>
            </label>

            <div className="relative">
              <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-[#0B1B32]/45">
                <MapPin className="h-5 w-5" />
              </div>

              <input
                id="city"
                name="city"
                type="text"
                maxLength={150}
                value={formData.city}
                onChange={handleChange}
                placeholder="Ex: São Paulo - SP"
                className="block w-full rounded-xl border border-[#0B1B32]/20 bg-white py-3 pl-10 pr-3 text-sm text-[#0B1B32] outline-none transition-all placeholder:text-[#0B1B32]/40 focus:border-[#C89B3C] focus:ring-2 focus:ring-[#C89B3C]/40"
              />
            </div>
          </div>

          <div className="space-y-3 border-t border-[#0B1B32]/10 pt-3">
            <p className="text-[11px] leading-relaxed text-[#0B1B32]/65">
              Seus dados serão utilizados para registrar
              o resultado e permitir acompanhamento
              ministerial, quando aplicável. Veja nossa{" "}
              <Link href="/privacidade" className="font-bold text-[#8B6A24] underline hover:text-[#0B1B32]">
                Política de Privacidade
              </Link>
              .
            </p>

            <button
              type="button"
              onClick={() =>
                setLgpdChecked((current) => !current)
              }
              className="group flex select-none items-start gap-3 text-left text-xs font-medium text-[#0B1B32] outline-none"
            >
              <div className="mt-0.5 shrink-0 text-[#C89B3C]">
                {lgpdChecked ? (
                  <CheckSquare className="h-5 w-5" />
                ) : (
                  <Square className="h-5 w-5 transition-colors group-hover:text-[#0B1B32]" />
                )}
              </div>

              <span className="leading-tight">
                Concordo com o uso dos meus dados para
                geração e armazenamento do resultado.
              </span>
            </button>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#0B1B32] px-6 py-4 text-sm font-extrabold text-white shadow-md shadow-[#0B1B32]/15 transition-all hover:bg-[#13294B] disabled:cursor-not-allowed disabled:opacity-75"
          >
            {loading ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" />
                Processando...
              </>
            ) : (
              "Prosseguir para o Teste"
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
