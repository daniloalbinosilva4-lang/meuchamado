import Link from "next/link";
import { Logo } from "@/components/brand/Logo";
import { HeaderAuthActions, type HeaderAuthState } from "./HeaderAuthActions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { resolveCurrentChurchContext } from "@/lib/auth/require-current-church-context";

// Pontos de entrada públicos essenciais garantidos pela plataforma
export const PUBLIC_HEADER_ROUTES = {
  login: "/entrar",
  cadastro: "/cadastro",
  teste: "/teste",
  testeDeDons: "/teste-de-dons",
  cadastroIgreja: "/cadastro-igreja",
};

const navigation = [
  {
    label: "Cuidado 360°",
    href: "/#cuidado-360",
  },
  {
    label: "Plataforma",
    href: "/#plataforma",
  },
  {
    label: "Jornada",
    href: "/#jornada",
  },
  {
    label: "Teste de Dons",
    href: "/teste-de-dons",
  },
  {
    label: "Fundação",
    href: "/fundacao",
  },
];

export async function Header() {
  let initialAuth: HeaderAuthState = {
    isAuthenticated: false,
    hasActiveChurch: false,
    dashboardHref: "/painel",
    actionLabel: "Meu Painel",
  };

  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (!userError && user) {
      initialAuth.isAuthenticated = true;
      const contextResult = await resolveCurrentChurchContext(supabase);

      if (contextResult.ok) {
        initialAuth.hasActiveChurch = true;
        initialAuth.dashboardHref = "/painel";
        initialAuth.actionLabel = "Meu Painel";
      } else {
        initialAuth.hasActiveChurch = false;
        if (contextResult.reason === "membership_missing") {
          initialAuth.dashboardHref = "/cadastro-igreja";
          initialAuth.actionLabel = "Cadastrar Igreja";
        } else {
          initialAuth.dashboardHref = "/painel";
          initialAuth.actionLabel = "Selecionar Igreja";
        }
      }
    }
  } catch {
    // Fallback seguro para visitante caso ocorra indisponibilidade transitória
    initialAuth = {
      isAuthenticated: false,
      hasActiveChurch: false,
      dashboardHref: "/painel",
      actionLabel: "Meu Painel",
    };
  }

  return (
    <header className="sticky top-0 z-50 border-b border-white/10 bg-[#0B1D36]/95 text-white backdrop-blur-xl">
      <div className="mx-auto flex min-h-20 max-w-7xl items-center justify-between gap-2 px-3 sm:gap-4 sm:px-6 lg:px-8">
        <Logo theme="dark" showTagline />

        <nav
          aria-label="Navegação principal"
          className="hidden items-center gap-6 lg:flex"
        >
          {navigation.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="text-sm font-semibold text-white/80 transition-colors hover:text-[#D4AF37]"
            >
              {item.label}
            </Link>
          ))}
        </nav>

        {/* Ações de Autenticação Inteligentes para Desktop (/entrar ou /painel + Começar agora) */}
        <HeaderAuthActions initialAuth={initialAuth} isMobileNav={false} />
      </div>

      {/* Navegação Mobile com Ação Autenticada Inteligente */}
      <nav
        aria-label="Navegação para celular"
        className="flex gap-1 overflow-x-auto border-t border-white/10 px-4 py-2.5 lg:hidden"
      >
        <HeaderAuthActions initialAuth={initialAuth} isMobileNav={true} />
        {navigation.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="shrink-0 rounded-lg px-3 py-2 text-sm font-semibold text-white/80 transition-colors hover:bg-white/10 hover:text-[#D4AF37]"
          >
            {item.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
