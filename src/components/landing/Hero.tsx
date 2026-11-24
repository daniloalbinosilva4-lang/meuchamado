import { ArrowRight, BellRing, HeartHandshake, Sparkles, Users } from "lucide-react";
import { Button } from "@/components/ui/Button";

export function Hero() {
  return (
    <section className="relative overflow-hidden bg-[#0B1D36] text-white">
      <div
        aria-hidden="true"
        className="absolute -right-40 -top-40 h-[540px] w-[540px] rounded-full bg-[#D4AF37]/15 blur-3xl"
      />

      <div
        aria-hidden="true"
        className="absolute -bottom-48 -left-40 h-[480px] w-[480px] rounded-full bg-[#122B4A]/70 blur-3xl"
      />

      <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-4 py-16 sm:px-6 sm:py-20 lg:min-h-[680px] lg:grid-cols-[1.08fr_0.92fr] lg:px-8 lg:py-24">
        <div className="max-w-3xl">
          <span className="inline-flex items-center gap-2 rounded-full border border-[#D4AF37]/35 bg-[#122B4A] px-4 py-2 text-[11px] font-extrabold uppercase tracking-[0.16em] text-[#D4AF37] sm:text-xs">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#D4AF37]" />
            CUIDADO 360° PARA IGREJAS · TODOS SENDO CUIDADOS
          </span>

          <h1 className="font-display mt-7 text-4xl font-extrabold tracking-[-0.03em] text-white sm:text-5xl lg:text-[60px] lg:leading-[1.07]">
            A igreja cresce, mas ninguém fica invisível na caminhada.
          </h1>

          <p className="mt-6 max-w-2xl text-lg leading-8 text-white/80 sm:text-xl">
            Acompanhe cada pessoa com intencionalidade pastoral — desde a
            primeira visita no culto ou pequeno grupo até o discipulado, a
            entrada nos ministérios e o cuidado contínuo de membros antigos e
            líderes.
          </p>

          <div className="mt-9 flex flex-col gap-3 sm:flex-row">
            <Button
              href="/cadastro-igreja"
              variant="secondary"
              size="lg"
              className="shadow-[0_14px_30px_-10px_rgba(212,175,55,0.45)]"
            >
              Começar agora
              <ArrowRight className="h-4 w-4" />
            </Button>

            <Button href="/teste-de-dons" variant="outline-light" size="lg">
              Fazer Teste de Dons
            </Button>
          </div>
        </div>

        {/* Card Lateral Direito — Painel Cuidado 360° */}
        <div className="relative mx-auto w-full max-w-[540px]">
          <div className="absolute -inset-5 rounded-[36px] bg-[#D4AF37]/12 blur-2xl" />

          <div className="relative overflow-hidden rounded-[28px] border border-white/15 bg-[#122B4A] shadow-[0_32px_80px_rgba(0,0,0,0.4)]">
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-4 sm:px-6">
              <div className="flex items-center gap-3">
                <div className="flex gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-white/25" />
                  <span className="h-2.5 w-2.5 rounded-full bg-white/25" />
                  <span className="h-2.5 w-2.5 rounded-full bg-[#D4AF37]" />
                </div>

                <div>
                  <p className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-[#D4AF37]">
                    Painel Cuidado 360°
                  </p>
                  <p className="mt-0.5 text-sm font-semibold text-white">
                    Todos sendo cuidados em tempo real
                  </p>
                </div>
              </div>

              <span className="rounded-full border border-[#D4AF37]/30 bg-[#0B1D36] px-3 py-1 text-xs font-bold text-[#D4AF37]">
                Esta semana
              </span>
            </div>

            <div className="space-y-4 p-5 sm:p-6">
              <div className="rounded-2xl border border-white/10 bg-[#0B1D36]/80 p-5">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm font-semibold text-white/75">
                    Pessoas em acompanhamento integral
                  </p>
                  <HeartHandshake className="h-5 w-5 text-[#D4AF37]" />
                </div>

                <p className="font-display mt-2 text-4xl font-extrabold text-white">
                  148
                </p>

                <p className="mt-2 text-sm leading-6 text-white/70">
                  Visitantes acolhidos, discípulos ativos, voluntários e
                  liderança acompanhada de perto.
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="rounded-2xl border border-white/10 bg-[#0B1D36]/65 p-4 sm:p-5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold uppercase tracking-wider text-white/70">
                      Primeira Visita
                    </p>
                    <Users className="h-4 w-4 text-[#D4AF37]" />
                  </div>
                  <p className="font-display mt-2.5 text-3xl font-extrabold text-white">
                    18
                  </p>
                  <p className="mt-1.5 text-xs font-semibold text-[#D4AF37]">
                    100% com contato iniciado
                  </p>
                </div>

                <div className="rounded-2xl border border-white/10 bg-[#0B1D36]/65 p-4 sm:p-5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold uppercase tracking-wider text-white/70">
                      Cuidado Contínuo
                    </p>
                    <Sparkles className="h-4 w-4 text-[#D4AF37]" />
                  </div>
                  <p className="font-display mt-2.5 text-3xl font-extrabold text-white">
                    24
                  </p>
                  <p className="mt-1.5 text-xs font-semibold text-white/70">
                    Membros antigos e líderes ativos
                  </p>
                </div>
              </div>

              <div className="rounded-2xl border border-[#D4AF37]/35 bg-[#D4AF37]/12 p-5">
                <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.14em] text-[#D4AF37]">
                  <BellRing className="h-4 w-4 shrink-0" />
                  <span>Alerta de Cuidado Próximo</span>
                </div>

                <p className="mt-2.5 text-sm font-semibold leading-6 text-white">
                  3 membros veteranos diminuíram a frequência nos pequenos
                  grupos e 5 novos visitantes aguardam visita pastoral esta
                  semana.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
