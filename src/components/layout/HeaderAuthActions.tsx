"use client";

import React, { useEffect, useState, useRef, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  LayoutDashboard,
  LogIn,
  LogOut,
  Sparkles,
  User,
  ChevronDown,
  Loader2,
} from "lucide-react";
import { createBrowserSupabaseClient } from "@/lib/supabase/browser";

export interface HeaderAuthState {
  isAuthenticated: boolean;
  hasActiveChurch: boolean;
  dashboardHref: string;
  actionLabel: string;
}

interface HeaderAuthActionsProps {
  initialAuth: HeaderAuthState;
  isMobileNav?: boolean;
}

export function HeaderAuthActions({
  initialAuth,
  isMobileNav = false,
}: HeaderAuthActionsProps) {
  const [auth, setAuth] = useState<HeaderAuthState>(initialAuth);
  const [isLeaving, setIsLeaving] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const firstMenuItemRef = useRef<HTMLAnchorElement>(null);
  const router = useRouter();

  // Fecha o menu de conta com clique externo (mouse ou touch)
  useEffect(() => {
    function handleInteractionOutside(event: MouseEvent | TouchEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleInteractionOutside);
    document.addEventListener("touchstart", handleInteractionOutside);
    return () => {
      document.removeEventListener("mousedown", handleInteractionOutside);
      document.removeEventListener("touchstart", handleInteractionOutside);
    };
  }, []);

  // Suporte a teclado: fecha com tecla Escape e devolve o foco ao botão
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setIsMenuOpen(false);
        buttonRef.current?.focus();
      }
    },
    []
  );

  useEffect(() => {
    // Sincroniza o cliente em tempo real com mudanças de sessão (login, logout, expiração) sem precisar de F5
    let isMounted = true;
    const supabase = createBrowserSupabaseClient();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!isMounted) return;

      if (event === "SIGNED_OUT" || !session) {
        setAuth({
          isAuthenticated: false,
          hasActiveChurch: false,
          dashboardHref: "/painel",
          actionLabel: "Meu Painel",
        });
        setIsMenuOpen(false);
        router.refresh();
      } else if (event === "SIGNED_IN") {
        setAuth({
          isAuthenticated: true,
          hasActiveChurch: true,
          dashboardHref: "/painel",
          actionLabel: "Meu Painel",
        });
        router.refresh();
      }
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, [router]);

  // Função centralizada e segura de logout
  async function handleSignOut() {
    setIsLeaving(true);
    setIsMenuOpen(false);

    try {
      // 1. Limpa o cookie de igreja ativa no servidor
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3000);

      await fetch("/api/auth/select-church", {
        method: "DELETE",
        signal: controller.signal,
      })
        .catch(() => null)
        .finally(() => clearTimeout(timeoutId));

      // 2. Invalida a sessão Supabase no navegador
      const supabase = createBrowserSupabaseClient();
      const { error: signOutError } = await supabase.auth.signOut();

      if (signOutError) {
        console.error("Falha ao invalidar sessão Supabase:", signOutError);
        // Tenta invalidar localmente se a requisição remota falhar
        await supabase.auth.signOut({ scope: "local" }).catch(() => null);

        // Verifica se a sessão realmente foi encerrada
        const { data: sessionCheck } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
        if (sessionCheck?.session) {
          // Sessão continua ativa: jamais apresentar falsamente uma sessão encerrada
          console.error("Falha no logout: sessão permanece ativa no Supabase.");
          setIsLeaving(false);
          return;
        }
      }

      // 3. Atualiza estado local imediatamente (sem F5)
      setAuth({
        isAuthenticated: false,
        hasActiveChurch: false,
        dashboardHref: "/painel",
        actionLabel: "Meu Painel",
      });

      // 4. Redireciona para /entrar e revalida rotas SSR
      router.replace("/entrar");
      router.refresh();
    } catch (err) {
      console.error("Erro inesperado ao efetuar logout:", err);
      try {
        const supabase = createBrowserSupabaseClient();
        const { data: sessionCheck } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
        if (sessionCheck?.session) {
          // Sessão continua ativa: não finge que encerrou
          setIsLeaving(false);
          return;
        }
      } catch {
        // Ignora
      }

      // Fallback seguro se a sessão realmente não estiver mais acessível
      setAuth({
        isAuthenticated: false,
        hasActiveChurch: false,
        dashboardHref: "/painel",
        actionLabel: "Meu Painel",
      });
      router.replace("/entrar");
    } finally {
      setIsLeaving(false);
    }
  }

  // Se for a barra de navegação secundária mobile horizontal, não duplica acessos
  if (isMobileNav) {
    return null;
  }

  // =========================================================================
  // RENDERIZAÇÃO UNIFICADA E RESPONSIVA (DESKTOP, TABLET E CELULAR)
  // - Visitante: "Entrar" + "Começar agora" (/cadastro-igreja)
  // - Autenticado: "Começar agora" + "Menu de Conta" (com "Meu Painel" e "Sair")
  // - ZERO duplicidades fora do menu.
  // =========================================================================
  return (
    <div className="flex items-center gap-2 sm:gap-3 shrink-0">
      {auth.isAuthenticated ? (
        <>
          {/* 1. CTA Principal: Começar agora */}
          <Link
            href="/cadastro-igreja"
            className="inline-flex min-h-10 sm:min-h-11 items-center justify-center gap-1.5 sm:gap-2 rounded-xl bg-[#D4AF37] px-3 sm:px-5 py-2 text-xs sm:text-sm font-extrabold text-[#0B1D36] shadow-sm transition-all hover:-translate-y-0.5 hover:bg-[#E2C15D] hover:shadow focus:outline-none focus:ring-2 focus:ring-[#D4AF37]/50 shrink-0"
          >
            <Sparkles className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-[#0B1D36] shrink-0" />
            <span>Começar agora</span>
          </Link>

          {/* 2. Menu de Conta: Contém "Meu Painel" e "Sair" (sem duplicidade fora) */}
          <div className="relative" ref={menuRef} onKeyDown={handleKeyDown}>
            <button
              ref={buttonRef}
              id="header-account-menu-button"
              type="button"
              onClick={() => {
                const nextState = !isMenuOpen;
                setIsMenuOpen(nextState);
                if (nextState) {
                  setTimeout(() => firstMenuItemRef.current?.focus(), 50);
                }
              }}
              aria-expanded={isMenuOpen}
              aria-haspopup="menu"
              aria-controls="header-account-menu-dropdown"
              aria-label="Menu de conta do usuário"
              title="Minha Conta"
              className="inline-flex min-h-10 sm:min-h-11 items-center justify-center gap-1.5 sm:gap-2 rounded-xl border border-white/15 bg-[#122B4A] px-2.5 sm:px-3.5 py-2 text-xs sm:text-sm font-bold text-white shadow-sm transition-all hover:border-[#D4AF37]/40 hover:bg-[#19385E] focus:outline-none focus:ring-2 focus:ring-[#D4AF37]/40 shrink-0"
            >
              <div className="flex h-6 w-6 sm:h-7 sm:w-7 items-center justify-center rounded-full bg-white/10 text-[#D4AF37] shrink-0">
                <User className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              </div>
              <span className="hidden sm:inline font-bold">Minha Conta</span>
              <ChevronDown
                className={`h-3.5 w-3.5 text-white/75 transition-transform duration-150 shrink-0 ${
                  isMenuOpen ? "rotate-180" : ""
                }`}
              />
            </button>

            {isMenuOpen && (
              <div
                id="header-account-menu-dropdown"
                role="menu"
                aria-labelledby="header-account-menu-button"
                className="absolute right-0 mt-2 w-52 sm:w-56 rounded-2xl border border-[#122B4A]/10 bg-white p-2 shadow-xl z-50 animate-in fade-in-50 zoom-in-95 duration-100"
              >
                <div className="px-3 py-1.5 text-[11px] font-bold text-[#122B4A]/50 uppercase tracking-wider border-b border-[#122B4A]/5 mb-1.5">
                  Sessão Ativa
                </div>

                {/* Opção A: Meu Painel */}
                <Link
                  ref={firstMenuItemRef}
                  href={auth.dashboardHref}
                  onClick={() => setIsMenuOpen(false)}
                  role="menuitem"
                  className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-bold text-[#122B4A] hover:bg-[#122B4A]/5 transition-colors focus:bg-[#122B4A]/5 focus:outline-none"
                >
                  <LayoutDashboard className="h-4 w-4 text-[#9B7C39] shrink-0" />
                  <span>{auth.actionLabel}</span>
                </Link>

                <div className="border-t border-[#122B4A]/5 my-1.5" />

                {/* Opção B: Sair */}
                <button
                  type="button"
                  onClick={handleSignOut}
                  disabled={isLeaving}
                  title="Sair da conta"
                  role="menuitem"
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-bold text-red-600 hover:bg-red-50 hover:text-red-700 transition-colors disabled:opacity-50 focus:bg-red-50 focus:outline-none"
                >
                  {isLeaving ? (
                    <Loader2 className="h-4 w-4 animate-spin text-red-600 shrink-0" />
                  ) : (
                    <LogOut className="h-4 w-4 text-red-600 shrink-0" />
                  )}
                  {isLeaving ? <span>Saindo...</span> : <span>Sair</span>}
                </button>
              </div>
            )}
          </div>
        </>
      ) : (
        <>
          {/* Visitante Não Autenticado: "Entrar" + "Começar agora" */}
          <Link
            href="/entrar"
            className="inline-flex min-h-10 sm:min-h-11 items-center justify-center rounded-xl px-3 sm:px-4 py-2 text-xs sm:text-sm font-bold text-white/90 transition-colors hover:bg-white/10 hover:text-[#D4AF37] shrink-0"
          >
            Entrar
          </Link>

          <Link
            href="/cadastro-igreja"
            className="inline-flex min-h-10 sm:min-h-11 items-center justify-center gap-1.5 sm:gap-2 rounded-xl bg-[#D4AF37] px-3.5 sm:px-5 py-2 text-xs sm:text-sm font-extrabold text-[#0B1D36] shadow-sm transition-all hover:-translate-y-0.5 hover:bg-[#E2C15D] hover:shadow shrink-0"
          >
            <Sparkles className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-[#0B1D36] shrink-0" />
            <span>Começar agora</span>
          </Link>
        </>
      )}
    </div>
  );
}
