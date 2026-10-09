import Link from "next/link";
import { LayoutDashboard } from "lucide-react";
import { Logo } from "@/components/brand/Logo";

const navigation = [
  {
    label: "Plataforma",
    href: "/#plataforma",
  },
  {
    label: "Jornada",
    href: "/#jornada",
  },
  {
    label: "Teste",
    href: "/teste",
  },
  {
    label: "Fundação",
    href: "/fundacao",
  },
];

export function Header() {
  return (
    <header className="sticky top-0 z-50 border-b border-[#122B4A]/10 bg-[#F6F2E9]/95 backdrop-blur-xl">
      <div className="mx-auto flex min-h-20 max-w-7xl items-center justify-between gap-5 px-4 sm:px-6 lg:px-8">
        <Logo />

        <nav
          aria-label="Navegação principal"
          className="hidden items-center gap-8 lg:flex"
        >
          {navigation.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="text-sm font-semibold text-[#122B4A]/65 transition-colors hover:text-[#122B4A]"
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          <Link
            href="/painel"
            className="hidden min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-[#122B4A] transition-colors hover:bg-[#122B4A]/5 sm:inline-flex"
          >
            <LayoutDashboard className="h-4 w-4" />
            Meu painel
          </Link>

          <Link
            href="/cadastro"
            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[#122B4A] px-5 py-2.5 text-sm font-extrabold text-white transition-all hover:-translate-y-0.5 hover:bg-[#0B1D36] hover:shadow-lg"
          >
            Fazer o teste
          </Link>
        </div>
      </div>

      <nav
        aria-label="Navegação para celular"
        className="flex gap-1 overflow-x-auto border-t border-[#122B4A]/10 px-4 py-2.5 lg:hidden"
      >
        <Link
          href="/painel"
          className="shrink-0 rounded-lg px-3 py-2 text-sm font-semibold text-[#122B4A]/65 transition-colors hover:bg-[#122B4A]/5 hover:text-[#122B4A]"
        >
          Meu painel
        </Link>
        {navigation.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="shrink-0 rounded-lg px-3 py-2 text-sm font-semibold text-[#122B4A]/65 transition-colors hover:bg-[#122B4A]/5 hover:text-[#122B4A]"
          >
            {item.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
