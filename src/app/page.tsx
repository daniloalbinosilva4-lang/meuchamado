import Link from "next/link";
import {
  ArrowRight,
  BrainCircuit,
  HeartHandshake,
  Route,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { Header } from "@/components/layout/Header";
import { Hero } from "@/components/landing/Hero";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";

const journey = [
  {
    title: "Encontro",
    description: "Receba visitantes e transforme o primeiro contato em conexão.",
  },
  {
    title: "Crescimento",
    description: "Acompanhe discipulados, cursos e próximos passos.",
  },
  {
    title: "Serviço",
    description: "Conecte dons, habilidades e oportunidades ministeriais.",
  },
  {
    title: "Liderança",
    description: "Identifique e desenvolva pessoas prontas para liderar.",
  },
  {
    title: "Multiplicação",
    description: "Forme novos líderes, equipes e pequenos grupos.",
  },
];

const capabilities = [
  {
    icon: Users,
    title: "Pessoas",
    description:
      "Uma visão completa da pessoa, de seus relacionamentos e de sua caminhada na igreja.",
  },
  {
    icon: Route,
    title: "Jornada",
    description:
      "Acompanhe etapas, conquistas, próximos passos e histórias de desenvolvimento.",
  },
  {
    icon: HeartHandshake,
    title: "Cuidado",
    description:
      "Transforme informações em acompanhamento pastoral, discipulado e ações concretas.",
  },
  {
    icon: BrainCircuit,
    title: "Inteligência",
    description:
      "Use IA para identificar oportunidades, gerar recomendações e reduzir tarefas manuais.",
  },
];

export default function Home() {
  return (
    <div className="min-h-screen bg-[#F6F2E9] text-[#122B4A]">
      <Header />

      <main>
        <Hero />

        <section
          id="plataforma"
          className="border-y border-[#122B4A]/10 bg-[#FFFCF7] py-20 sm:py-28"
        >
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="max-w-3xl">
              <p className="text-xs font-extrabold uppercase tracking-[0.2em] text-[#9B7C39]">
                Muito além da gestão
              </p>

              <h2 className="mt-4 text-4xl font-black tracking-tight text-[#0B1D36] sm:text-5xl">
                Sua igreja já cuida de pessoas. Agora pode acompanhar o
                desenvolvimento de cada uma delas.
              </h2>

              <p className="mt-6 text-lg leading-8 text-[#122B4A]/65">
                O Meu Chamado conecta gestão, discipulado, pastoreio, serviço,
                formação de líderes e inteligência em uma única visão.
              </p>
            </div>

            <div className="mt-12 grid gap-5 md:grid-cols-2 lg:grid-cols-4">
              {capabilities.map((item) => {
                const Icon = item.icon;

                return (
                  <Card key={item.title} className="h-full">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#122B4A] text-[#F6F2E9]">
                      <Icon className="h-6 w-6" />
                    </div>

                    <h3 className="mt-6 text-xl font-black text-[#0B1D36]">
                      {item.title}
                    </h3>

                    <p className="mt-3 leading-7 text-[#122B4A]/65">
                      {item.description}
                    </p>
                  </Card>
                );
              })}
            </div>
          </div>
        </section>

        <section id="jornada" className="py-20 sm:py-28">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="max-w-3xl">
              <p className="text-xs font-extrabold uppercase tracking-[0.2em] text-[#9B7C39]">
                Do encontro à multiplicação
              </p>

              <h2 className="mt-4 text-4xl font-black tracking-tight text-[#0B1D36] sm:text-5xl">
                Uma jornada que transforma registros em desenvolvimento.
              </h2>

              <p className="mt-6 text-lg leading-8 text-[#122B4A]/65">
                Cada igreja poderá adaptar nomes, etapas e processos à sua
                própria cultura.
              </p>
            </div>

            <div className="mt-12 grid gap-4 md:grid-cols-5">
              {journey.map((item, index) => (
                <article
                  key={item.title}
                  className="rounded-[20px] border border-[#122B4A]/10 bg-[#FFFCF7] p-6"
                >
                  <span className="text-xs font-black text-[#9B7C39]">
                    {String(index + 1).padStart(2, "0")}
                  </span>

                  <h3 className="mt-4 text-xl font-black text-[#0B1D36]">
                    {item.title}
                  </h3>

                  <p className="mt-3 text-sm leading-6 text-[#122B4A]/60">
                    {item.description}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="bg-[#122B4A] py-20 text-white sm:py-28">
          <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 sm:px-6 lg:grid-cols-2 lg:px-8">
            <div>
              <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-xs font-extrabold uppercase tracking-[0.16em] text-[#D5BC82]">
                <Sparkles className="h-4 w-4" />
                Inteligência com propósito
              </span>

              <h2 className="mt-6 text-4xl font-black tracking-tight sm:text-5xl">
                Informações que ajudam líderes a enxergar quem precisa de
                cuidado e quem está pronto para avançar.
              </h2>

              <p className="mt-6 text-lg leading-8 text-white/65">
                A IA do Meu Chamado será uma conselheira: ela identifica
                padrões, sugere ações e economiza tempo sem substituir o cuidado
                humano ou o discernimento pastoral.
              </p>
            </div>

            <div className="space-y-4">
              {[
                "João está há 28 dias sem participar do pequeno grupo.",
                "Maria concluiu sua trilha e apresenta perfil para liderança.",
                "Quatro visitantes recorrentes estão prontos para integração.",
              ].map((message) => (
                <div
                  key={message}
                  className="rounded-[20px] border border-white/10 bg-white/[0.06] p-5"
                >
                  <p className="text-sm font-bold uppercase tracking-[0.14em] text-[#D5BC82]">
                    Sugestão inteligente
                  </p>

                  <p className="mt-3 font-semibold leading-7 text-white">
                    {message}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="bg-[#F6F2E9] py-20 sm:py-28">
          <div className="mx-auto max-w-5xl px-4 text-center sm:px-6 lg:px-8">
            <h2 className="text-4xl font-black tracking-tight text-[#0B1D36] sm:text-5xl">
              Comece descobrindo como seus dons podem servir ao propósito de
              Deus.
            </h2>

            <p className="mx-auto mt-6 max-w-2xl text-lg leading-8 text-[#122B4A]/65">
              O teste atual é a primeira experiência da plataforma e ajuda cada
              pessoa a compreender seus principais dons e possibilidades de
              atuação.
            </p>

            <div className="mt-9 flex flex-col justify-center gap-3 sm:flex-row">
              <Button href="/cadastro" size="lg">
                Iniciar teste de dons
                <ArrowRight className="h-4 w-4" />
              </Button>

              <Button href="/fundacao" variant="outline" size="lg">
                Conhecer a Fundação
              </Button>
            </div>
          </div>
        </section>

        <section className="border-y border-[#122B4A]/10 bg-[#FFFCF7] py-10">
          <div className="mx-auto flex max-w-5xl flex-col items-center gap-5 px-4 text-center sm:px-6 md:flex-row md:text-left">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#122B4A]/8 text-[#122B4A]">
              <ShieldCheck className="h-6 w-6" />
            </div>

            <div>
              <h2 className="font-black text-[#0B1D36]">
                Segurança, privacidade e responsabilidade
              </h2>

              <p className="mt-1 text-sm leading-6 text-[#122B4A]/60">
                Os dados coletados são utilizados para gerar resultados e
                permitir acompanhamento, sempre respeitando a privacidade e a
                legislação aplicável.
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-[#0B1D36] py-10 text-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 sm:px-6 md:flex-row md:items-center md:justify-between lg:px-8">
          <div>
            <p className="text-lg font-black">Meu Chamado</p>
            <p className="mt-1 text-sm text-white/55">
              Desenvolvendo pessoas para cumprir o seu chamado.
            </p>
          </div>

          <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold text-white/65">
            <Link href="/teste" className="hover:text-white">
              Teste
            </Link>

            <Link href="/fundacao" className="hover:text-white">
              Fundação
            </Link>

            <Link href="/admin" className="hover:text-white">
              Painel administrativo
            </Link>
          </div>

          <p className="text-xs text-white/40">
            © {new Date().getFullYear()} Meu Chamado.
          </p>
        </div>
      </footer>
    </div>
  );
}