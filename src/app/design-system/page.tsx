import { Header } from "@/components/layout/Header";
import { Hero } from "@/components/landing/Hero";
import { Button } from "@/components/ui/Button";

export default function DesignSystemPage() {
  return (
    <main className="min-h-screen overflow-x-hidden bg-[#F7F2E8]">
      <Header />

      <Hero />

      <section className="mx-auto max-w-7xl px-6 py-24">
        <span className="text-sm font-black uppercase tracking-[0.18em] text-[#C89B3C]">
          Meu Chamado Design System
        </span>

        <h2 className="mt-4 text-5xl font-black text-[#0B1B32]">
          Botões
        </h2>

        <p className="mt-5 max-w-3xl text-xl leading-9 text-[#0B1B32]/75">
          Todos os botões oficiais da plataforma.
        </p>

        <div className="mt-14 flex flex-wrap gap-5">

          <Button>
            Primary
          </Button>

          <Button variant="secondary">
            Secondary
          </Button>

          <Button variant="outline">
            Outline
          </Button>

          <Button variant="ghost">
            Ghost
          </Button>

        </div>

        <div className="mt-20 flex flex-wrap gap-5">

          <Button size="sm">
            Pequeno
          </Button>

          <Button size="md">
            Médio
          </Button>

          <Button size="lg">
            Grande
          </Button>

        </div>

      </section>
    </main>
  );
}