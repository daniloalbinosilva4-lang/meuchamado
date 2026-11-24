import Link from "next/link";
import {
  ArrowRight,
  HeartHandshake,
  Route,
  ShieldCheck,
  Sparkles,
  Users,
  UserRoundCheck,
  Building2,
  Lock,
  Play,
} from "lucide-react";
import { Header } from "@/components/layout/Header";
import { Hero } from "@/components/landing/Hero";
import { Logo } from "@/components/brand/Logo";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";

export const dynamic = "force-dynamic";

const carePillars = [
  {
    number: "01",
    title: "Cuidado inicial em cultos e pequenos grupos",
    description:
      "Cada visitante que entra pelo culto ou por um pequeno grupo recebe atenção ágil, acolhimento nominal e integração verdadeira desde o primeiro contato.",
  },
  {
    number: "02",
    title: "Discipulado e direcionamento ministerial",
    description:
      "Acompanhamento intencional da jornada cristã, conectando discípulos, mentores e dons espirituais para que cada pessoa sirva com propósito.",
  },
  {
    number: "03",
    title: "Cuidado contínuo de membros antigos e liderança",
    description:
      "Visibilidade pastoral para quem já caminha há anos e para quem está na linha de frente — garantindo que ninguém esfrie, adoeça ou sirva sozinho.",
  },
];

const platformModules = [
  {
    icon: UserRoundCheck,
    title: "Visitantes e Recepção",
    description:
      "Registre visitantes no primeiro contato, organize os próximos passos de acolhimento e conduza a integração na igreja com clareza.",
  },
  {
    icon: Users,
    title: "Pessoas e Cuidado 360°",
    description:
      "Acompanhe cada pessoa com visão integral de histórico, família, pequenos grupos, discipulado, dons e necessidade de cuidado próximo.",
  },
  {
    icon: Sparkles,
    title: "Teste de Dons Espirituais",
    description:
      "Avaliação baseada nas Escrituras para ajudar pessoas a descobrirem suas inclinações ministeriais e servirem com alegria e maturidade.",
  },
  {
    icon: ShieldCheck,
    title: "Ministérios e Equipes",
    description:
      "Organize equipes de serviço, escalas e lideranças com visibilidade de voluntários ativos, disponibilidade e saúde das equipes.",
  },
  {
    icon: HeartHandshake,
    title: "Central Pastoral e Oração",
    description:
      "Acompanhe pedidos de oração, visitas, aconselhamentos e atenção próxima com proteção rigorosa da confidencialidade.",
  },
  {
    icon: Route,
    title: "Painel em Tempo Real",
    description:
      "Indicadores claros de acolhimento, crescimento na caminhada, engajamento nos grupos e alertas de cuidado para pastores e líderes.",
  },
];

const journey = [
  {
    title: "Encontro",
    description:
      "Receba novos visitantes com carinho no culto ou pequeno grupo e acompanhe os primeiros passos de acolhimento.",
  },
  {
    title: "Crescimento",
    description:
      "Acompanhe discipulados, batismo, aconselhamento e passos intencionais de amadurecimento na fé.",
  },
  {
    title: "Serviço",
    description:
      "Conecte os dons espirituais revelados no teste às necessidades reais dos ministérios da igreja.",
  },
  {
    title: "Liderança",
    description:
      "Identifique voluntários fiéis, cuide de sua saúde emocional e prepare novos líderes de equipes e grupos.",
  },
  {
    title: "Multiplicação",
    description:
      "Fortaleça a igreja formando discípulos que discipulam, servem e expandem o Reino com cuidado contínuo.",
  },
];

export default function Home() {
  return (
    <div className="min-h-screen overflow-x-hidden bg-white text-[#0B1D36]">
      <Header />

      <main>
        {/* Seção 1: Hero (#0B1D36) */}
        <Hero />

        {/* Seção 2: Discernimento e Cuidado 360° (#F4F6F8) */}
        <section id="cuidado-360" className="bg-[#F4F6F8] py-20 sm:py-28">
          <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 sm:px-6 lg:grid-cols-[1.05fr_0.95fr] lg:px-8">
            <div>
              <span className="inline-flex items-center gap-2 rounded-full border border-[#D4AF37]/40 bg-white px-4 py-2 text-xs font-extrabold uppercase tracking-[0.16em] text-[#0B1D36]">
                <HeartHandshake className="h-4 w-4 text-[#D4AF37]" />
                Discernimento e Cuidado 360°
              </span>

              <h2 className="font-display mt-6 text-3xl font-extrabold tracking-tight text-[#0B1D36] sm:text-4xl lg:text-[42px] lg:leading-[1.14]">
                Crescer em número nunca deve custar a proximidade com cada vida.
              </h2>

              <p className="mt-5 text-lg leading-8 text-[#0B1D36]/75">
                Quando a igreja cresce, o maior desafio deixa de ser atrair
                pessoas e passa a ser cuidar de todas elas. O Meu Chamado ajuda
                pastores e líderes a manterem ninguém invisível na caminhada.
              </p>

              <div className="mt-8 space-y-4">
                {carePillars.map((pillar) => (
                  <div
                    key={pillar.number}
                    className="flex gap-4 rounded-2xl border border-[#0B1D36]/10 bg-white p-5 shadow-sm"
                  >
                    <span className="font-display flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0B1D36] text-xs font-extrabold text-[#D4AF37]">
                      {pillar.number}
                    </span>

                    <div>
                      <h3 className="font-display text-base font-bold text-[#0B1D36] sm:text-lg">
                        {pillar.title}
                      </h3>
                      <p className="mt-1.5 text-sm leading-6 text-[#0B1D36]/75">
                        {pillar.description}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Espaço Reservado — Vídeo Institucional "Todos Sendo Cuidados" */}
            <div className="lg:pl-4">
              <div className="overflow-hidden rounded-3xl border border-[#0B1D36]/15 bg-[#0B1D36] p-3 text-white shadow-[0_28px_70px_rgba(11,29,54,0.18)] sm:p-4">
                <div className="relative flex aspect-video flex-col items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-br from-[#122B4A] via-[#0B1D36] to-[#0B1D36] p-6 text-center">
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-[radial-gradient(circle_at_center,_rgba(212,175,55,0.18),_transparent_60%)]"
                  />

                  <span className="relative rounded-full border border-[#D4AF37]/40 bg-[#0B1D36]/80 px-3.5 py-1 text-[11px] font-extrabold uppercase tracking-[0.18em] text-[#D4AF37]">
                    Vídeo Institucional
                  </span>

                  <div
                    aria-hidden="true"
                    className="relative mt-5 flex h-16 w-16 items-center justify-center rounded-full bg-[#D4AF37] text-[#0B1D36] shadow-[0_0_40px_rgba(212,175,55,0.4)]"
                  >
                    <Play className="ml-0.5 h-7 w-7 fill-current" />
                  </div>

                  <h3 className="font-display relative mt-5 text-xl font-extrabold text-white sm:text-2xl">
                    Todos Sendo Cuidados
                  </h3>

                  <p className="relative mt-2 max-w-sm text-xs leading-5 text-white/75 sm:text-sm">
                    Espaço reservado para incorporação do vídeo institucional
                    apresentando a visão de Cuidado 360° da plataforma.
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 px-3 pt-4 pb-2">
                  <div>
                    <p className="text-xs font-extrabold uppercase tracking-[0.14em] text-[#D4AF37]">
                      Visão Meu Chamado
                    </p>
                    <p className="text-sm font-semibold text-white/90">
                      Do primeiro encontro à maturidade cristã
                    </p>
                  </div>

                  <Link
                    href="/cadastro-igreja"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#D4AF37] px-4 py-2 text-xs font-extrabold text-[#0B1D36] transition hover:bg-[#E2C15D]"
                  >
                    Cadastrar igreja
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Seção 3: Grid de 6 Módulos da Plataforma (#FFFFFF) */}
        <section id="plataforma" className="border-y border-[#0B1D36]/10 bg-white py-20 sm:py-28">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="max-w-3xl">
              <p className="text-xs font-extrabold uppercase tracking-[0.2em] text-[#9E7B1C]">
                Plataforma de Desenvolvimento Ministerial
              </p>

              <h2 className="font-display mt-4 text-3xl font-extrabold tracking-tight text-[#0B1D36] sm:text-5xl">
                Cuidado integral desde o primeiro contato até a formação de líderes.
              </h2>

              <p className="mt-6 text-lg leading-8 text-[#0B1D36]/75">
                O Meu Chamado conecta acolhimento, discipulado, ministérios e
                pastoreio em uma ferramenta simples e segura para toda a liderança.
              </p>
            </div>

            <div className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {platformModules.map((item) => {
                const Icon = item.icon;

                return (
                  <Card
                    key={item.title}
                    className="h-full border border-[#0B1D36]/10 bg-[#F4F6F8]/45 p-7 transition-all hover:border-[#D4AF37]/50 hover:bg-white hover:shadow-md"
                  >
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0B1D36] text-[#D4AF37]">
                      <Icon className="h-6 w-6" />
                    </div>

                    <h3 className="font-display mt-6 text-xl font-extrabold text-[#0B1D36]">
                      {item.title}
                    </h3>

                    <p className="mt-3 text-sm leading-6 text-[#0B1D36]/75">
                      {item.description}
                    </p>
                  </Card>
                );
              })}
            </div>
          </div>
        </section>

        {/* Seção 4: Trilha de Crescimento em 5 Etapas (#F4F6F8) */}
        <section id="jornada" className="bg-[#F4F6F8] py-20 sm:py-28">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="max-w-3xl">
              <p className="text-xs font-extrabold uppercase tracking-[0.2em] text-[#9E7B1C]">
                Trilha de Crescimento
              </p>

              <h2 className="font-display mt-4 text-3xl font-extrabold tracking-tight text-[#0B1D36] sm:text-5xl">
                Do encontro com a igreja à multiplicação de novos discípulos.
              </h2>

              <p className="mt-6 text-lg leading-8 text-[#0B1D36]/75">
                Cada igreja acompanha pessoas em marcos claros e progressivos,
                transformando simples cadastros em desenvolvimento espiritual e
                cuidado comunitário.
              </p>
            </div>

            <div className="mt-12 grid gap-4 md:grid-cols-5">
              {journey.map((item, index) => (
                <article
                  key={item.title}
                  className="rounded-2xl border border-[#0B1D36]/10 bg-white p-6 shadow-sm"
                >
                  <span className="font-display inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#0B1D36] text-xs font-extrabold text-[#D4AF37]">
                    {String(index + 1).padStart(2, "0")}
                  </span>

                  <h3 className="font-display mt-4 text-xl font-extrabold text-[#0B1D36]">
                    {item.title}
                  </h3>

                  <p className="mt-3 text-sm leading-6 text-[#0B1D36]/75">
                    {item.description}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Seção 5: Conversão para o Teste de Dons Gratuito (#0B1D36) */}
        <section className="relative overflow-hidden bg-[#0B1D36] py-20 text-white sm:py-28">
          <div
            aria-hidden="true"
            className="absolute left-1/2 top-0 h-[320px] w-[640px] -translate-x-1/2 rounded-full bg-[#D4AF37]/12 blur-3xl"
          />

          <div className="relative mx-auto max-w-5xl px-4 text-center sm:px-6 lg:px-8">
            <span className="inline-flex items-center gap-2 rounded-full border border-[#D4AF37]/35 bg-[#122B4A] px-4 py-2 text-xs font-extrabold uppercase tracking-[0.16em] text-[#D4AF37]">
              <Sparkles className="h-3.5 w-3.5 text-[#D4AF37]" />
              Teste de Dons Gratuito
            </span>

            <h2 className="font-display mt-6 text-3xl font-extrabold tracking-tight text-white sm:text-5xl">
              Comece descobrindo como seus dons podem servir ao propósito de Deus.
            </h2>

            <p className="mx-auto mt-6 max-w-2xl text-lg leading-8 text-white/75">
              O teste de dons do Meu Chamado é gratuito e individual. Em poucos
              minutos, você identifica suas maiores áreas de afinidade ministerial
              para servir com propósito na igreja local.
            </p>

            <div className="mt-9 flex flex-col justify-center gap-3 sm:flex-row">
              <Button href="/teste-de-dons" variant="secondary" size="lg">
                Iniciar teste de dons
                <ArrowRight className="ml-1 h-4 w-4" />
              </Button>

              <Button href="/cadastro-igreja" variant="outline-light" size="lg">
                <Building2 className="mr-2 h-4 w-4" />
                Cadastrar minha igreja
              </Button>

              <Button href="/fundacao" variant="outline-light" size="lg">
                Conhecer a Fundação
              </Button>
            </div>
          </div>
        </section>

        {/* Seção 6: Segurança Pastoral (#FFFFFF) */}
        <section className="border-b border-[#0B1D36]/10 bg-white py-14 sm:py-16">
          <div className="mx-auto flex max-w-5xl flex-col items-center gap-6 px-4 text-center sm:px-6 md:flex-row md:text-left">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#0B1D36] text-[#D4AF37]">
              <Lock className="h-7 w-7" />
            </div>

            <div>
              <h3 className="font-display text-xl font-extrabold text-[#0B1D36]">
                Segurança, privacidade e responsabilidade pastoral
              </h3>

              <p className="mt-2 text-base leading-7 text-[#0B1D36]/75">
                Isolamento total e exclusivo dos dados de cada igreja, acesso
                protegido por perfis de liderança e sigilo rigoroso sobre anotações
                de oração, cuidado e aconselhamento pastoral.
              </p>
            </div>
          </div>
        </section>
      </main>

      {/* Rodapé Oficial (#0B1D36) */}
      <footer className="bg-[#0B1D36] py-12 text-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-8 px-4 sm:px-6 md:flex-row md:items-center md:justify-between lg:px-8">
          <div>
            <Logo theme="dark" showTagline />
            <p className="mt-3 text-xs text-white/55">
              A primeira Plataforma de Desenvolvimento Ministerial — Cuidado 360°
              para igrejas.
            </p>
          </div>

          <div className="flex flex-wrap gap-x-6 gap-y-3 text-sm font-semibold text-white/80">
            <Link
              href="/teste-de-dons"
              className="transition-colors hover:text-[#D4AF37]"
            >
              Teste de Dons
            </Link>

            <Link
              href="/cadastro-igreja"
              className="transition-colors hover:text-[#D4AF37]"
            >
              Cadastrar Igreja
            </Link>

            <Link
              href="/entrar"
              className="transition-colors hover:text-[#D4AF37]"
            >
              Entrar
            </Link>

            <Link
              href="/fundacao"
              className="transition-colors hover:text-[#D4AF37]"
            >
              Fundação
            </Link>

            <Link
              href="/termos"
              className="transition-colors hover:text-[#D4AF37]"
            >
              Termos de Uso
            </Link>

            <Link
              href="/privacidade"
              className="transition-colors hover:text-[#D4AF37]"
            >
              Privacidade
            </Link>
          </div>

          <p className="text-xs text-white/50">
            © {new Date().getFullYear()} Meu Chamado. Todos os direitos
            reservados.
          </p>
        </div>
      </footer>
    </div>
  );
}
