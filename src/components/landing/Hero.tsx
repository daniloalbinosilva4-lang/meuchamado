import { ArrowRight, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/Button";

const journeySteps = [
  "Encontro",
  "Crescimento",
  "Serviço",
  "Liderança",
  "Multiplicação",
];

export function Hero() {
  return (
    <section className="relative overflow-hidden bg-[#F6F2E9]">
      <div
        aria-hidden="true"
        className="absolute -right-40 -top-40 h-[520px] w-[520px] rounded-full bg-[#C4A35A]/10 blur-3xl"
      />

      <div
        aria-hidden="true"
        className="absolute -bottom-48 -left-40 h-[460px] w-[460px] rounded-full bg-[#122B4A]/5 blur-3xl"
      />

      <div className="relative mx-auto grid max-w-7xl items-center gap-14 px-4 py-16 sm:px-6 sm:py-20 lg:min-h-[720px] lg:grid-cols-[1.08fr_0.92fr] lg:px-8 lg:py-24">
        <div className="max-w-3xl">
          <span className="inline-flex items-center gap-2 rounded-full border border-[#C4A35A]/30 bg-[#FFFCF7] px-4 py-2 text-xs font-extrabold uppercase tracking-[0.16em] text-[#8B7139]">
            <Sparkles className="h-3.5 w-3.5" />
            A primeira Plataforma de Desenvolvimento Ministerial
          </span>

          <h1 className="mt-7 text-5xl font-black tracking-[-0.045em] text-[#0B1D36] sm:text-6xl lg:text-[68px] lg:leading-[1.04]">
            Desenvolvendo pessoas para cumprir o seu chamado.
          </h1>

          <p className="mt-7 max-w-2xl text-lg leading-8 text-[#122B4A]/70 sm:text-xl">
            Acompanhe cada pessoa desde o primeiro encontro com a igreja até a
            formação de novos líderes, reunindo cuidado, discipulado, serviço e
            inteligência em uma única plataforma.
          </p>

          <div className="mt-9 flex flex-col gap-3 sm:flex-row">
            <Button href="#plataforma" size="lg">
              Conhecer a plataforma
              <ArrowRight className="h-4 w-4" />
            </Button>

            <Button href="/cadastro" variant="outline" size="lg">
              Fazer o teste de dons
            </Button>
          </div>

          <div className="mt-11">
            <p className="text-xs font-extrabold uppercase tracking-[0.2em] text-[#122B4A]/45">
              Do encontro à multiplicação
            </p>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              {journeySteps.map((step, index) => (
                <div key={step} className="flex items-center gap-2">
                  <span className="rounded-full border border-[#122B4A]/10 bg-[#FFFCF7] px-3 py-2 text-sm font-bold text-[#122B4A]/70">
                    {step}
                  </span>

                  {index < journeySteps.length - 1 && (
                    <span
                      aria-hidden="true"
                      className="text-sm font-black text-[#C4A35A]"
                    >
                      →
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="relative mx-auto w-full max-w-[540px]">
          <div className="absolute -inset-5 rounded-[40px] bg-[#C4A35A]/10 blur-2xl" />

          <div className="relative overflow-hidden rounded-[30px] border border-[#122B4A]/10 bg-[#FFFCF7] p-3 shadow-[0_30px_80px_rgba(11,29,54,0.12)] sm:p-5">
            <div className="overflow-hidden rounded-[22px] bg-[#0B1D36]">
              <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
                <div className="flex items-center gap-3">
                  <div className="flex gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-white/25" />
                    <span className="h-2.5 w-2.5 rounded-full bg-white/25" />
                    <span className="h-2.5 w-2.5 rounded-full bg-[#C4A35A]" />
                  </div>

                  <div>
                    <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#D5BC82]">
                      Painel da Jornada
                    </p>
                    <p className="mt-1 text-sm font-semibold text-white">
                      Visão da igreja
                    </p>
                  </div>
                </div>

                <span className="rounded-full bg-white/10 px-3 py-1.5 text-xs font-bold text-white/75">
                  Esta semana
                </span>
              </div>

              <div className="space-y-4 p-5 sm:p-6">
                <div className="rounded-2xl border border-white/10 bg-white/[0.06] p-5">
                  <p className="text-sm font-semibold text-white/60">
                    Pessoas avançando na jornada
                  </p>

                  <p className="mt-2 text-4xl font-black text-white">38</p>

                  <p className="mt-2 text-sm leading-6 text-white/60">
                    12 iniciaram discipulado e 6 começaram a servir.
                  </p>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="rounded-2xl bg-[#F6F2E9] p-5">
                    <p className="text-sm font-bold text-[#122B4A]/65">
                      Novos visitantes
                    </p>
                    <p className="mt-3 text-3xl font-black text-[#0B1D36]">
                      14
                    </p>
                    <p className="mt-2 text-xs font-semibold text-[#122B4A]/50">
                      8 receberam acompanhamento
                    </p>
                  </div>

                  <div className="rounded-2xl bg-[#F6F2E9] p-5">
                    <p className="text-sm font-bold text-[#122B4A]/65">
                      Líderes em formação
                    </p>
                    <p className="mt-3 text-3xl font-black text-[#0B1D36]">
                      07
                    </p>
                    <p className="mt-2 text-xs font-semibold text-[#122B4A]/50">
                      3 próximos da conclusão
                    </p>
                  </div>
                </div>

                <div className="rounded-2xl border border-[#C4A35A]/25 bg-[#C4A35A]/10 p-5">
                  <p className="text-xs font-extrabold uppercase tracking-[0.14em] text-[#D5BC82]">
                    Sugestão inteligente
                  </p>

                  <p className="mt-3 text-sm font-semibold leading-6 text-white">
                    Quatro pessoas concluíram a trilha inicial e podem conhecer
                    ministérios compatíveis com seus dons.
                  </p>

                  <span className="mt-4 inline-flex rounded-lg bg-[#C4A35A] px-4 py-2 text-sm font-extrabold text-[#0B1D36]">
                    Ver recomendação
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}