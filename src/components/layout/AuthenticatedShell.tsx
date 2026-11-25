"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  BookOpen,
  Building2,
  CalendarDays,
  Compass,
  HeartHandshake,
  Home,
  LayoutDashboard,
  LayoutGrid,
  LoaderCircle,
  Mail,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Route,
  Settings,
  Sparkles,
  UserRoundCheck,
  Users,
  Wallet,
  X,
} from "lucide-react";
import type { EligibleChurch } from "@/lib/auth/require-current-church-context";
import { Logo } from "@/components/brand/Logo";
import { SignOutButton } from "@/components/auth/SignOutButton";
import {
  getSidebarSectionsForRole,
  isSidebarItemActive,
  type SidebarIconName,
} from "@/lib/navigation/sidebar";

interface AuthenticatedShellProps {
  role: string;
  churchName?: string | null;
  currentChurchId?: string | null;
  availableChurches?: EligibleChurch[];
  userName?: string | null;
  children: React.ReactNode;
}

const ROLE_LABELS: Record<string, string> = {
  owner: "Proprietário",
  administrator: "Administrador",
  pastor: "Pastor",
  leader: "Líder",
  volunteer: "Voluntário",
  discipler: "Discipulador",
  cell_leader: "Líder de Life",
  ministry_leader: "Líder Ministerial",
  member: "Membro",
};

function SidebarIcon({ name, className }: { name: SidebarIconName; className?: string }) {
  switch (name) {
    case "layout-dashboard":
      return <LayoutDashboard className={className} />;
    case "compass":
      return <Compass className={className} />;
    case "users":
      return <Users className={className} />;
    case "user-round-check":
      return <UserRoundCheck className={className} />;
    case "heart-handshake":
      return <HeartHandshake className={className} />;
    case "route":
      return <Route className={className} />;
    case "sparkles":
      return <Sparkles className={className} />;
    case "home":
      return <Home className={className} />;
    case "layout-grid":
      return <LayoutGrid className={className} />;
    case "calendar-days":
      return <CalendarDays className={className} />;
    case "book-open":
      return <BookOpen className={className} />;
    case "bar-chart-3":
      return <BarChart3 className={className} />;
    case "mail":
      return <Mail className={className} />;
    case "wallet":
      return <Wallet className={className} />;
    case "settings":
      return <Settings className={className} />;
  }
}

export function AuthenticatedShell({
  role,
  churchName,
  currentChurchId: propCurrentChurchId,
  availableChurches: propAvailableChurches,
  userName,
  children,
}: AuthenticatedShellProps) {
  const pathname = usePathname();
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [churches, setChurches] = useState<EligibleChurch[]>(propAvailableChurches ?? []);
  const [activeChurchId, setActiveChurchId] = useState<string>(propCurrentChurchId ?? "");
  const [isSwitchingChurch, setIsSwitchingChurch] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const [navigatingHref, setNavigatingHref] = useState<string | null>(null);

  const sections = getSidebarSectionsForRole(role);
  const roleLabel = ROLE_LABELS[role] ?? role;

  useEffect(() => {
    setMobileOpen(false);
    setNavigatingHref(null);
  }, [pathname]);

  useEffect(() => {
    if (propCurrentChurchId) {
      setActiveChurchId(propCurrentChurchId);
    }

    if (propAvailableChurches && propAvailableChurches.length > 0) {
      setChurches(propAvailableChurches);
      return;
    }

    let cancelled = false;
    fetch("/api/auth/my-churches", {
      cache: "no-store",
      credentials: "same-origin",
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data || !Array.isArray(data.churches)) return;
        setChurches(data.churches);
        if (data.currentChurchId) {
          setActiveChurchId(data.currentChurchId);
        }
      })
      .catch(() => {
        // Silencioso em ambientes sem cookie/fetch (testes unitários)
      });

    return () => {
      cancelled = true;
    };
  }, [propAvailableChurches, propCurrentChurchId]);

  async function handleSidebarChurchSwitch(nextChurchId: string) {
    if (!nextChurchId || nextChurchId === activeChurchId) return;
    setSwitchError(null);
    setIsSwitchingChurch(true);
    try {
      const response = await fetch("/api/auth/select-church", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ churchId: nextChurchId }),
      });
      if (!response.ok) {
        const errorPayload = await response.json().catch(() => null);
        const serverError =
          errorPayload &&
          typeof errorPayload === "object" &&
          "error" in errorPayload &&
          typeof errorPayload.error === "string"
            ? errorPayload.error
            : null;
        setSwitchError(
          serverError
            ? `Não foi possível alternar a igreja: ${serverError}`
            : "Não foi possível alternar a igreja.",
        );
        setIsSwitchingChurch(false);
        return;
      }
      setActiveChurchId(nextChurchId);
      // Em páginas de detalhe por UUID de outra igreja, redireciona para /painel para evitar 404 cross-tenant
      if (/^\/(pessoas|lifes|ministerios)\/[^/]+/.test(pathname)) {
        window.location.href = "/painel";
      } else {
        window.location.reload();
      }
    } catch {
      setSwitchError("Erro de rede ao alternar a igreja.");
      setIsSwitchingChurch(false);
    }
  }

  function renderNavContent(collapsed: boolean) {
    return (
      <div className="flex h-full flex-col bg-[#0B1D36] text-white">
        {/* Topo da marca */}
        <div
          className={`flex items-center border-b border-white/10 px-4 py-4 ${
            collapsed ? "justify-center" : "justify-between gap-2"
          }`}
        >
          {collapsed ? (
            <Link
              href="/painel"
              title="Meu Chamado — Painel"
              className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#122B4A] text-[#D4AF37] font-black border border-[#D4AF37]/30"
            >
              MC
            </Link>
          ) : (
            <div className="min-w-0">
              <Logo href="/painel" theme="dark" />
              <p className="mt-1 truncate pl-[56px] text-[10px] font-bold uppercase tracking-[0.16em] text-[#D4AF37]/85">
                Desenvolvimento Ministerial
              </p>
            </div>
          )}

          <button
            type="button"
            onClick={() => setIsCollapsed((prev) => !prev)}
            aria-label={collapsed ? "Expandir barra lateral" : "Recolher barra lateral"}
            title={collapsed ? "Expandir menu" : "Recolher menu"}
            className="hidden lg:inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white/65 transition hover:bg-white/10 hover:text-white"
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        </div>

        {/* Contexto da igreja ativa + Seletor Rápido quando houver múltiplas igrejas */}
        {!collapsed && (
          <div className="mx-3 mt-3 rounded-xl border border-white/10 bg-[#122B4A]/75 px-3 py-2.5 space-y-1.5">
            {churches.length > 1 ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="sidebar-church-switcher"
                    className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[#D4AF37]/85"
                  >
                    <Building2 className="h-3 w-3" />
                    Igreja Ativa
                  </label>
                  <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] font-bold text-white/75">
                    {isSwitchingChurch && (
                      <LoaderCircle className="h-2.5 w-2.5 animate-spin text-[#D4AF37]" />
                    )}
                    {churches.length} igrejas
                  </span>
                </div>
                <select
                  id="sidebar-church-switcher"
                  aria-label="Alternar igreja ativa na sidebar"
                  value={activeChurchId || churches[0]?.id || ""}
                  disabled={isSwitchingChurch}
                  onChange={(e) => void handleSidebarChurchSwitch(e.target.value)}
                  className="w-full rounded-lg border border-white/20 bg-[#0B1D36] px-2.5 py-1.5 text-xs font-extrabold text-white outline-none transition hover:border-[#D4AF37]/60 focus:border-[#D4AF37] disabled:opacity-60 cursor-pointer"
                >
                  {churches.map((ch) => (
                    <option key={ch.id} value={ch.id} className="bg-[#0B1D36] text-white">
                      {ch.name}
                    </option>
                  ))}
                </select>
                {switchError && (
                  <p className="text-[10px] font-semibold text-rose-300">
                    {switchError}
                  </p>
                )}
              </div>
            ) : (
              <p className="truncate text-xs font-extrabold text-white">
                {churchName || churches[0]?.name || "Igreja Ativa"}
              </p>
            )}
            <p className="truncate text-[11px] font-semibold text-white/60">
              {userName ? `${userName} · ` : ""}
              <span className="text-[#D4AF37]">{roleLabel}</span>
            </p>
          </div>
        )}

        {/* Links de navegação */}
        <nav
          aria-label="Navegação do painel"
          className="flex-1 overflow-y-auto px-3 py-4 space-y-5"
        >
          {sections.map((section) => (
            <div key={section.id}>
              {!collapsed && (
                <p className="px-2.5 mb-1.5 text-[10px] font-extrabold uppercase tracking-[0.16em] text-white/40">
                  {section.title}
                </p>
              )}
              <ul className="space-y-1">
                {section.items.map((item) => {
                  const active = isSidebarItemActive(pathname, item);
                  return (
                    <li key={item.id}>
                      <Link
                        href={item.href}
                        onClick={() => {
                          if (!active) {
                            setNavigatingHref(item.href);
                          }
                        }}
                        title={collapsed ? item.label : undefined}
                        className={`group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-bold transition ${
                          collapsed ? "justify-center px-2" : ""
                        } ${
                          active
                            ? "bg-[#122B4A] text-[#F5D882] shadow-sm ring-1 ring-[#C4A35A]/40"
                            : "text-white/75 hover:bg-white/5 hover:text-white"
                        }`}
                      >
                        {navigatingHref === item.href ? (
                          <LoaderCircle className="h-4 w-4 shrink-0 animate-spin text-[#D4AF37]" />
                        ) : (
                          <SidebarIcon
                            name={item.icon}
                            className={`h-4 w-4 shrink-0 transition ${
                              active
                                ? "text-[#D4AF37]"
                                : "text-white/55 group-hover:text-[#D4AF37]"
                            }`}
                          />
                        )}
                        {!collapsed && <span className="truncate">{item.label}</span>}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        {/* Rodapé da barra lateral */}
        <div className="border-t border-white/10 p-3">
          {collapsed ? (
            <div className="flex justify-center" title="Sair da conta">
              <SignOutButton mode="inline" variant="dark" compact />
            </div>
          ) : (
            <SignOutButton mode="inline" variant="dark" />
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#122B4A] lg:flex">
      {/* Sidebar Desktop fixa */}
      <aside
        className={`hidden lg:block shrink-0 border-r border-[#122B4A]/15 transition-all duration-200 ${
          isCollapsed ? "w-[78px]" : "w-[264px]"
        }`}
      >
        <div className="sticky top-0 h-screen">{renderNavContent(isCollapsed)}</div>
      </aside>

      {/* Cabeçalho Mobile com gatilho do menu */}
      <div className="sticky top-0 z-40 flex items-center justify-between border-b border-[#122B4A]/15 bg-[#0B1D36] px-4 py-3 text-white lg:hidden">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Abrir menu de navegação"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-[#122B4A] text-white transition hover:bg-white/10"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <p className="truncate text-sm font-black text-white">Meu Chamado</p>
            <p className="truncate text-[11px] font-semibold text-[#D4AF37]">
              {churchName || "Desenvolvimento Ministerial"}
            </p>
          </div>
        </div>
        <span className="shrink-0 rounded-full border border-white/15 bg-[#122B4A] px-2.5 py-1 text-[10px] font-bold text-white/80">
          {roleLabel}
        </span>
      </div>

      {/* Drawer Mobile */}
      {mobileOpen && (
        <div className="fixed inset-0 z-[60] flex lg:hidden">
          <button
            type="button"
            aria-label="Fechar menu"
            onClick={() => setMobileOpen(false)}
            className="fixed inset-0 bg-black/55 backdrop-blur-xs"
          />
          <aside className="relative z-10 h-full w-[280px] max-w-[85vw] shadow-2xl">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Fechar barra lateral"
              className="absolute right-3 top-4 z-20 inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20"
            >
              <X className="h-4 w-4" />
            </button>
            {renderNavContent(false)}
          </aside>
        </div>
      )}

      {/* Área de conteúdo principal com respiro inferior para nunca colidir com o banner de Staging */}
      <div className="min-w-0 flex-1 overflow-x-hidden pb-16">{children}</div>
    </div>
  );
}
