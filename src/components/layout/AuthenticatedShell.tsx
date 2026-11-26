"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Building2,
  CalendarDays,
  Clock3,
  Compass,
  CreditCard,
  HeartHandshake,
  Home,
  LayoutDashboard,
  LayoutGrid,
  LoaderCircle,
  Lock,
  Mail,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Route,
  Settings,
  ShieldAlert,
  Sparkles,
  UserRoundCheck,
  Users,
  Wallet,
  X,
} from "lucide-react";
import type { EligibleChurch } from "@/lib/auth/require-current-church-context";
import type { BillingAccessPolicy, SubscriptionStatus } from "@/lib/billing";
import { Logo } from "@/components/brand/Logo";
import { SignOutButton } from "@/components/auth/SignOutButton";
import {
  getSidebarSectionsForRole,
  isSidebarItemActive,
  type SidebarIconName,
} from "@/lib/navigation/sidebar";

export interface BillingShellAccessState {
  provisioned: boolean;
  status: SubscriptionStatus;
  daysRemainingInTrial: number;
  daysOverdue: number;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  policy: BillingAccessPolicy;
  isPlatformAdmin?: boolean;
}

interface AuthenticatedShellProps {
  role: string;
  churchName?: string | null;
  currentChurchId?: string | null;
  availableChurches?: EligibleChurch[];
  userName?: string | null;
  billingAccess?: BillingShellAccessState | null;
  isPlatformAdmin?: boolean;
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
    case "credit-card":
      return <CreditCard className={className} />;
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
  billingAccess: propBillingAccess,
  isPlatformAdmin: propIsPlatformAdmin,
  children,
}: AuthenticatedShellProps) {
  const pathname = usePathname();
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [mobileOpenPath, setMobileOpenPath] = useState<string | null>(null);
  const [fetchedChurches, setFetchedChurches] = useState<EligibleChurch[]>([]);
  const [selectedChurchId, setSelectedChurchId] = useState<string>("");
  const [isSwitchingChurch, setIsSwitchingChurch] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const [navState, setNavState] = useState<{ fromPath: string; href: string } | null>(null);
  const [fetchedBillingAccess, setFetchedBillingAccess] = useState<BillingShellAccessState | null>(
    null,
  );

  const mobileOpen = mobileOpenPath === pathname;
  const setMobileOpen = (open: boolean) => setMobileOpenPath(open ? pathname : null);
  const navigatingHref = navState?.fromPath === pathname ? navState.href : null;
  const setNavigatingHref = (href: string | null) =>
    setNavState(href ? { fromPath: pathname, href } : null);

  const churches =
    propAvailableChurches && propAvailableChurches.length > 0
      ? propAvailableChurches
      : fetchedChurches;
  const activeChurchId = selectedChurchId || propCurrentChurchId || "";
  const billingAccess =
    propBillingAccess !== undefined ? propBillingAccess : fetchedBillingAccess;
  const showPlatformAdminLink = Boolean(
    propIsPlatformAdmin ?? fetchedBillingAccess?.isPlatformAdmin ?? propBillingAccess?.isPlatformAdmin,
  );

  const sections = getSidebarSectionsForRole(role);
  const roleLabel = ROLE_LABELS[role] ?? role;
  const isBillingPage = pathname === "/assinatura" || pathname.startsWith("/assinatura/");

  useEffect(() => {
    if (propBillingAccess !== undefined) {
      return;
    }

    let cancelled = false;
    fetch("/api/billing/access-state", {
      cache: "no-store",
      credentials: "same-origin",
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data || !data.policy) return;
        setFetchedBillingAccess(data as BillingShellAccessState);
      })
      .catch(() => {
        // Silencioso em testes unitários sem servidor HTTP
      });

    return () => {
      cancelled = true;
    };
  }, [propBillingAccess, activeChurchId]);

  useEffect(() => {
    if (propAvailableChurches && propAvailableChurches.length > 0) {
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
        setFetchedChurches(data.churches);
        if (data.currentChurchId) {
          setSelectedChurchId(data.currentChurchId);
        }
      })
      .catch(() => {
        // Silencioso em ambientes sem cookie/fetch (testes unitários)
      });

    return () => {
      cancelled = true;
    };
  }, [propAvailableChurches]);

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
      setSelectedChurchId(nextChurchId);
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
        <div className="border-t border-white/10 p-3 space-y-2">
          {showPlatformAdminLink && (
            <Link
              href="/admin/assinaturas"
              onClick={() => {
                if (pathname !== "/admin/assinaturas") {
                  setNavigatingHref("/admin/assinaturas");
                }
              }}
              title={collapsed ? "Admin Assinaturas" : undefined}
              className={`flex items-center gap-2.5 rounded-xl border border-white/10 px-3 py-2 text-xs font-semibold transition ${
                collapsed ? "justify-center px-2" : ""
              } ${
                pathname === "/admin/assinaturas"
                  ? "bg-[#122B4A] text-[#D4AF37] border-[#D4AF37]/40"
                  : "text-white/65 hover:bg-white/5 hover:text-white"
              }`}
            >
              <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[#D4AF37]" />
              {!collapsed && <span className="truncate">Admin Assinaturas</span>}
            </Link>
          )}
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
      <div
        className="min-w-0 flex-1 overflow-x-hidden pb-16"
        data-billing-restricted={
          billingAccess?.provisioned &&
          billingAccess.policy.showRestrictedBanner &&
          !isBillingPage
            ? "true"
            : undefined
        }
      >
        {/* Banner discreto nos últimos 7 dias do Trial — apenas owner e administrator */}
        {billingAccess?.provisioned &&
          billingAccess.policy.showTrialBanner &&
          !isBillingPage && (
            <div
              role="status"
              className="border-b border-sky-200 bg-sky-50 px-4 py-2.5 text-xs text-sky-950 lg:px-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold">
                  <Clock3 className="h-4 w-4 shrink-0 text-sky-700" />
                  <span>
                    Período de avaliação gratuita termina em{" "}
                    <strong>
                      {billingAccess.daysRemainingInTrial}{" "}
                      {billingAccess.daysRemainingInTrial === 1 ? "dia" : "dias"}
                    </strong>
                    . Escolha seu plano para manter o acesso sem interrupções.
                  </span>
                </div>
                <Link
                  href="/assinatura"
                  className="inline-flex items-center gap-1 rounded-lg bg-[#0B1D36] px-3 py-1.5 text-[11px] font-bold text-white transition hover:bg-[#122B4A]"
                >
                  <CreditCard className="h-3.5 w-3.5 text-[#D4AF37]" />
                  <span>Gerenciar assinatura</span>
                </Link>
              </div>
            </div>
          )}

        {/* Banner de pendência (past_due) — EXCLUSIVAMENTE para owner e administrator */}
        {billingAccess?.provisioned &&
          billingAccess.policy.showPastDueBanner &&
          !isBillingPage && (
            <div
              role="alert"
              className="border-b border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 lg:px-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 font-semibold">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
                  <span>
                    Identificamos pendência na assinatura da igreja
                    {billingAccess.daysOverdue > 0
                      ? ` (${billingAccess.daysOverdue} ${billingAccess.daysOverdue === 1 ? "dia" : "dias"} em atraso)`
                      : ""}
                    . Regularize para evitar restrição de cadastros e edições.
                  </span>
                </div>
                <Link
                  href="/assinatura"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-700 px-3.5 py-1.5 text-[11px] font-black text-white transition hover:bg-amber-800"
                >
                  <CreditCard className="h-3.5 w-3.5" />
                  <span>Regularizar em /assinatura</span>
                </Link>
              </div>
            </div>
          )}

        {/* Faixa de modo somente leitura (restricted) */}
        {billingAccess?.provisioned &&
          billingAccess.policy.showRestrictedBanner &&
          !isBillingPage && (
            <div
              role="alert"
              className="border-b border-orange-300 bg-orange-50 px-4 py-3 text-xs text-orange-950 lg:px-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 font-semibold">
                  <Lock className="h-4 w-4 shrink-0 text-orange-700" />
                  <span>
                    <strong>Modo somente leitura:</strong> criações e edições estão
                    temporariamente bloqueadas por pendência financeira da assinatura.
                  </span>
                </div>
                {billingAccess.policy.canAccessBilling ? (
                  <Link
                    href="/assinatura"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-orange-700 px-3.5 py-1.5 text-[11px] font-black text-white transition hover:bg-orange-800"
                  >
                    <CreditCard className="h-3.5 w-3.5" />
                    <span>Regularizar assinatura</span>
                  </Link>
                ) : (
                  <span className="text-[11px] font-bold text-orange-800">
                    Contate o administrador da igreja.
                  </span>
                )}
              </div>
            </div>
          )}

        {/* Bloqueio focado em regularização financeira (suspended) fora de /assinatura */}
        {billingAccess?.provisioned &&
        billingAccess.policy.requiresRegularizationFocus &&
        !isBillingPage ? (
          <main className="flex min-h-[calc(100vh-4rem)] items-center justify-center px-5 py-12">
            <div className="w-full max-w-xl rounded-3xl border border-rose-200 bg-white p-8 text-center shadow-sm">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-700">
                <ShieldAlert className="h-7 w-7" />
              </div>
              <h1 className="mt-5 text-2xl font-black tracking-tight text-[#0B1D36]">
                Assinatura Suspensa — Regularização Necessária
              </h1>
              <p className="mt-3 text-sm leading-6 text-slate-600">
                {billingAccess.policy.canAccessBilling
                  ? "O acesso operacional desta igreja foi pausado temporariamente por pendência financeira. Todos os dados permanecem preservados com segurança e o acesso completo é reativado automaticamente após o pagamento."
                  : "O acesso operacional desta igreja está temporariamente pausado por pendência na assinatura. Entre em contato com o proprietário ou administrador da igreja para regularização."}
              </p>

              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                {billingAccess.policy.canAccessBilling && (
                  <Link
                    href="/assinatura"
                    className="inline-flex items-center gap-2 rounded-xl bg-[#0B1D36] px-5 py-3 text-sm font-black text-white shadow-xs transition hover:bg-[#122B4A]"
                  >
                    <CreditCard className="h-4 w-4 text-[#D4AF37]" />
                    <span>Regularizar Assinatura Agora</span>
                  </Link>
                )}
              </div>
            </div>
          </main>
        ) : (
          children
        )}
      </div>
    </div>
  );
}
