"use client";

import { FormEvent, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ArrowLeft, Sparkles, LoaderCircle, LockKeyhole, Mail, User, Building, Users } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { Button } from "@/components/ui/Button";
import { normalizeSmallGroupTerm } from "@/lib/small-group-term";

const emptySubscribe = () => () => {};
const REGISTRATION_GROUP_PRESETS = ["Pequeno Grupo", "Célula", "Life"] as const;

export default function RegisterChurchPage() {
  const [churchName, setChurchName] = useState("");
  const [smallGroupOption, setSmallGroupOption] = useState<string>("Pequeno Grupo");
  const [customSmallGroupTerm, setCustomSmallGroupTerm] = useState("");
  const [responsibleName, setResponsibleName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [isSubmitting, setIsSubmitting] = useState(false);
  
  const isMounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setErrorMessage(null);
    setSuccessMessage(null);

    const cleanChurchName = churchName.trim();
    const cleanResponsibleName = responsibleName.trim();
    const cleanEmail = email.trim();
    const rawSmallGroupTerm =
      smallGroupOption === "custom" ? customSmallGroupTerm.trim() : smallGroupOption;

    if (!cleanChurchName || !cleanResponsibleName || !cleanEmail || !password || !confirmPassword) {
      setErrorMessage("Por favor, preencha todos os campos.");
      return;
    }

    if (smallGroupOption === "custom" && rawSmallGroupTerm.length < 2) {
      setErrorMessage("Informe como sua igreja chama os pequenos grupos (mínimo de 2 caracteres).");
      return;
    }

    const resolvedSmallGroupTerm = normalizeSmallGroupTerm(rawSmallGroupTerm);

    if (password !== confirmPassword) {
      setErrorMessage("As senhas não coincidem. Verifique e tente novamente.");
      return;
    }

    if (password.length < 6) {
      setErrorMessage("A senha deve ter pelo menos 6 caracteres.");
      return;
    }

    setIsSubmitting(true);

    try {
      const response = await fetch("/api/auth/register-church", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          churchName: cleanChurchName,
          userName: cleanResponsibleName,
          email: cleanEmail,
          password,
          smallGroupTerm: resolvedSmallGroupTerm,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        setErrorMessage(data.error || "Não foi possível concluir o cadastro. Tente novamente.");
      } else {
        if (data.autoConfirmed) {
          setSuccessMessage(
            "Sua igreja foi cadastrada com sucesso! Seu acesso de homologação já está liberado. Você pode entrar agora mesmo com seu e-mail e senha.",
          );
        } else {
          setSuccessMessage(
            "Sua igreja foi cadastrada! Enviamos um e-mail para confirmar sua conta. Após confirmar, você poderá entrar no Meu Chamado.",
          );
        }
        setChurchName("");
        setSmallGroupOption("Pequeno Grupo");
        setCustomSmallGroupTerm("");
        setResponsibleName("");
        setEmail("");
        setPassword("");
        setConfirmPassword("");
      }
    } catch {
      setErrorMessage("Não foi possível concluir o cadastro. Verifique sua conexão e tente novamente.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen overflow-x-hidden bg-[#F7F2E8] text-[#0B1B32]">
      <div className="grid min-h-screen lg:grid-cols-[0.95fr_1.05fr]">
        <section className="flex items-center justify-center px-5 py-12 sm:px-8">
          <div className="w-full max-w-[470px]">
            <Link
              href="/"
              className="inline-flex items-center gap-2 text-sm font-bold text-[#0B1B32]/70 transition hover:text-[#0B1B32]"
            >
              <ArrowLeft className="h-4 w-4 text-[#C89B3C]" />
              Voltar para o site
            </Link>

            <div className="mt-10 rounded-[28px] border border-[#0B1B32]/12 bg-[#FFFCF7] p-6 shadow-[0_25px_70px_rgba(11,27,50,0.10)] sm:p-9">
              <Logo showTagline />

              <div className="mt-9">
                <p className="text-xs font-extrabold uppercase tracking-[0.18em] text-[#8B6A24]">
                  Nova Igreja
                </p>

                <h1 className="mt-3 text-3xl font-black tracking-tight text-[#0B1B32] sm:text-4xl">
                  Cadastre sua igreja.
                </h1>

                <p className="mt-4 leading-7 text-[#0B1B32]/75">
                  Crie o ambiente da sua igreja no Meu Chamado e comece a acompanhar jornadas.
                </p>
              </div>

              {successMessage ? (
                <div className="mt-8 rounded-xl border border-green-200 bg-green-50 px-4 py-6 text-center">
                  <h3 className="text-lg font-bold text-green-800 mb-2">Tudo certo!</h3>
                  <div className="mt-6">
                    <Link
                      href="/entrar"
                      className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-[#0B1B32] px-6 py-3 text-sm font-bold text-white transition hover:bg-[#13294B] shadow-md"
                    >
                      Entrar na plataforma
                    </Link>
                  </div>
                </div>
              ) : (
                <form method="POST" onSubmit={handleSubmit} className="mt-8 space-y-5">
                  <div>
                    <label
                      htmlFor="churchName"
                      className="text-xs font-extrabold uppercase tracking-[0.13em] text-[#0B1B32]/70"
                    >
                      Nome da Igreja
                    </label>

                    <div className="relative mt-2">
                      <Building className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#0B1B32]/40" />
                      <input
                        id="churchName"
                        name="churchName"
                        type="text"
                        required
                        value={churchName}
                        onChange={(event) => setChurchName(event.target.value)}
                        placeholder="Nome da sua igreja"
                        className="min-h-12 w-full rounded-xl border border-[#0B1B32]/20 bg-white pl-12 pr-4 text-sm font-semibold text-[#0B1B32] outline-none transition focus:border-[#C89B3C] focus:ring-2 focus:ring-[#C89B3C]/25"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="smallGroupTerm"
                      className="text-xs font-extrabold uppercase tracking-[0.13em] text-[#0B1B32]/70"
                    >
                      Como sua igreja denomina os pequenos grupos?
                    </label>
                    <p className="mt-1 text-xs text-[#0B1B32]/65">
                      O Meu Chamado adapta toda a trilha e o painel para o nome usado pela sua igreja.
                    </p>

                    <div className="mt-2.5 flex flex-wrap gap-2">
                      {REGISTRATION_GROUP_PRESETS.map((preset) => {
                        const selected = smallGroupOption === preset;
                        return (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setSmallGroupOption(preset)}
                            className={`rounded-full border px-3.5 py-1.5 text-xs font-bold transition ${
                              selected
                                ? "border-[#0B1B32] bg-[#0B1B32] text-white shadow-xs"
                                : "border-[#0B1B32]/20 bg-white text-[#0B1B32]/80 hover:border-[#C89B3C]"
                            }`}
                          >
                            {preset}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => setSmallGroupOption("custom")}
                        className={`rounded-full border px-3.5 py-1.5 text-xs font-bold transition ${
                          smallGroupOption === "custom"
                            ? "border-[#0B1B32] bg-[#0B1B32] text-white shadow-xs"
                            : "border-[#0B1B32]/20 bg-white text-[#0B1B32]/80 hover:border-[#C89B3C]"
                        }`}
                      >
                        Outro nome
                      </button>
                    </div>

                    {smallGroupOption === "custom" && (
                      <div className="relative mt-2.5">
                        <Users className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#0B1B32]/40" />
                        <input
                          id="smallGroupTerm"
                          name="smallGroupTerm"
                          type="text"
                          required
                          maxLength={40}
                          value={customSmallGroupTerm}
                          onChange={(event) => setCustomSmallGroupTerm(event.target.value)}
                          placeholder="Ex: Grupo Familiar, PG, Rede..."
                          className="min-h-11 w-full rounded-xl border border-[#0B1B32]/20 bg-white pl-11 pr-4 text-sm font-semibold text-[#0B1B32] outline-none transition focus:border-[#C89B3C] focus:ring-2 focus:ring-[#C89B3C]/25"
                        />
                      </div>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="responsibleName"
                      className="text-xs font-extrabold uppercase tracking-[0.13em] text-[#0B1B32]/70"
                    >
                      Seu Nome
                    </label>

                    <div className="relative mt-2">
                      <User className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#0B1B32]/40" />
                      <input
                        id="responsibleName"
                        name="responsibleName"
                        type="text"
                        required
                        value={responsibleName}
                        onChange={(event) => setResponsibleName(event.target.value)}
                        placeholder="Nome do líder responsável"
                        className="min-h-12 w-full rounded-xl border border-[#0B1B32]/20 bg-white pl-12 pr-4 text-sm font-semibold text-[#0B1B32] outline-none transition focus:border-[#C89B3C] focus:ring-2 focus:ring-[#C89B3C]/25"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="email"
                      className="text-xs font-extrabold uppercase tracking-[0.13em] text-[#0B1B32]/70"
                    >
                      E-mail de Acesso
                    </label>

                    <div className="relative mt-2">
                      <Mail className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#0B1B32]/40" />
                      <input
                        id="email"
                        name="email"
                        type="email"
                        autoComplete="email"
                        required
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        placeholder="seu.email@igreja.com"
                        className="min-h-12 w-full rounded-xl border border-[#0B1B32]/20 bg-white pl-12 pr-4 text-sm font-semibold text-[#0B1B32] outline-none transition focus:border-[#C89B3C] focus:ring-2 focus:ring-[#C89B3C]/25"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="password"
                        className="text-xs font-extrabold uppercase tracking-[0.13em] text-[#0B1B32]/70"
                      >
                        Senha
                      </label>

                      <div className="relative mt-2">
                        <LockKeyhole className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#0B1B32]/40" />
                        <input
                          id="password"
                          name="password"
                          type="password"
                          required
                          value={password}
                          onChange={(event) => setPassword(event.target.value)}
                          placeholder="Crie uma senha"
                          className="min-h-12 w-full rounded-xl border border-[#0B1B32]/20 bg-white pl-12 pr-4 text-sm font-semibold text-[#0B1B32] outline-none transition focus:border-[#C89B3C] focus:ring-2 focus:ring-[#C89B3C]/25"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="confirmPassword"
                        className="text-xs font-extrabold uppercase tracking-[0.13em] text-[#0B1B32]/70 truncate block"
                      >
                        Confirmar
                      </label>

                      <div className="relative mt-2">
                        <LockKeyhole className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#0B1B32]/40" />
                        <input
                          id="confirmPassword"
                          name="confirmPassword"
                          type="password"
                          required
                          value={confirmPassword}
                          onChange={(event) => setConfirmPassword(event.target.value)}
                          placeholder="Repita a senha"
                          className="min-h-12 w-full rounded-xl border border-[#0B1B32]/20 bg-white pl-12 pr-4 text-sm font-semibold text-[#0B1B32] outline-none transition focus:border-[#C89B3C] focus:ring-2 focus:ring-[#C89B3C]/25"
                        />
                      </div>
                    </div>
                  </div>

                  {errorMessage && (
                    <div
                      role="alert"
                      className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700"
                    >
                      {errorMessage}
                    </div>
                  )}

                  <Button
                    type="submit"
                    fullWidth
                    size="lg"
                    disabled={!isMounted || isSubmitting}
                  >
                    {isSubmitting ? (
                      <>
                        <LoaderCircle className="h-5 w-5 animate-spin" />
                        Cadastrando...
                      </>
                    ) : (
                      "Cadastrar Igreja"
                    )}
                  </Button>
                  
                  <div className="text-center mt-4">
                    <p className="text-sm font-medium text-[#0B1B32]/70">
                      Já possui uma conta?{" "}
                      <Link href="/entrar" className="text-[#8B6A24] hover:text-[#0B1B32] font-bold transition">
                        Fazer login
                      </Link>
                    </p>
                  </div>
                </form>
              )}
            </div>
          </div>
        </section>

        <section className="relative hidden overflow-hidden bg-[#0B1B32] p-12 text-white lg:flex lg:items-center">
          <div
            aria-hidden="true"
            className="absolute -right-40 -top-40 h-[520px] w-[520px] rounded-full bg-[#C89B3C]/18 blur-3xl"
          />

          <div
            aria-hidden="true"
            className="absolute -bottom-40 -left-40 h-[480px] w-[480px] rounded-full bg-white/5 blur-3xl"
          />

          <div className="relative mx-auto max-w-xl">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/12 bg-white/[0.06] px-4 py-2 text-xs font-extrabold uppercase tracking-[0.16em] text-[#C89B3C]">
              <Sparkles className="h-4 w-4" />
              Onboarding Simples
            </span>

            <h2 className="mt-8 text-5xl font-black leading-[1.08] tracking-tight">
              Tudo pronto para sua igreja.
            </h2>

            <p className="mt-6 text-xl leading-9 text-white/75">
              O Meu Chamado ajuda líderes a conectarem propósito com ação prática, acompanhando cada membro individualmente.
            </p>

            <div className="mt-10 grid gap-4">
              {[
                "Espaço seguro e independente.",
                "Visão completa do desenvolvimento ministerial.",
                "Autonomia total para o líder da igreja.",
              ].map((message) => (
                <div
                  key={message}
                  className="rounded-2xl border border-white/12 bg-white/[0.06] px-5 py-4 font-semibold text-white/90"
                >
                  {message}
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
