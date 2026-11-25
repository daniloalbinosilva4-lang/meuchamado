export type SidebarIconName =
  | "layout-dashboard"
  | "compass"
  | "users"
  | "user-round-check"
  | "heart-handshake"
  | "route"
  | "sparkles"
  | "home"
  | "layout-grid"
  | "calendar-days"
  | "book-open"
  | "bar-chart-3"
  | "mail"
  | "wallet"
  | "credit-card"
  | "settings";

export interface SidebarNavItem {
  id: string;
  label: string;
  href: string;
  icon: SidebarIconName;
  allowedRoles?: string[];
  exactMatch?: boolean;
}

export interface SidebarNavSection {
  id: string;
  title: string;
  items: SidebarNavItem[];
}

export const SIDEBAR_SECTIONS: SidebarNavSection[] = [
  {
    id: "principal",
    title: "Principal",
    items: [
      {
        id: "painel",
        label: "Visão Geral",
        href: "/painel",
        icon: "layout-dashboard",
        exactMatch: true,
      },
      {
        id: "central-pastoral",
        label: "Central Pastoral",
        href: "/central-pastoral",
        icon: "compass",
      },
    ],
  },
  {
    id: "cuidado-jornada",
    title: "Cuidado & Jornada",
    items: [
      {
        id: "pessoas",
        label: "Pessoas",
        href: "/pessoas",
        icon: "users",
      },
      {
        id: "visitantes",
        label: "Visitantes",
        href: "/visitantes",
        icon: "user-round-check",
        allowedRoles: ["owner", "administrator", "pastor", "leader", "volunteer"],
      },
      {
        id: "cuidados",
        label: "Cuidados",
        href: "/cuidados",
        icon: "heart-handshake",
        allowedRoles: [
          "owner",
          "administrator",
          "pastor",
          "leader",
          "volunteer",
          "discipler",
          "cell_leader",
        ],
      },
      {
        id: "jornadas",
        label: "Jornadas",
        href: "/admin/jornada",
        icon: "route",
        allowedRoles: ["owner", "administrator", "pastor"],
      },
      {
        id: "discipulado",
        label: "Discipulado",
        href: "/discipulado",
        icon: "sparkles",
        allowedRoles: ["owner", "administrator", "pastor", "leader", "discipler"],
      },
    ],
  },
  {
    id: "comunidade-servico",
    title: "Comunidade & Serviço",
    items: [
      {
        id: "lifes",
        label: "Lifes / Células",
        href: "/lifes",
        icon: "home",
        allowedRoles: ["owner", "administrator", "pastor", "leader"],
      },
      {
        id: "ministerios",
        label: "Ministérios",
        href: "/ministerios",
        icon: "layout-grid",
        allowedRoles: ["owner", "administrator", "pastor"],
      },
      {
        id: "escalas",
        label: "Escalas",
        href: "/escalas",
        icon: "calendar-days",
        allowedRoles: ["owner", "administrator", "pastor", "ministry_leader", "leader"],
      },
      {
        id: "cursos",
        label: "Cursos",
        href: "/cursos",
        icon: "book-open",
        allowedRoles: ["owner", "administrator", "pastor", "leader"],
      },
    ],
  },
  {
    id: "gestao",
    title: "Gestão",
    items: [
      {
        id: "comunicacao",
        label: "Comunicação",
        href: "/comunicacao",
        icon: "mail",
        allowedRoles: ["owner", "administrator", "pastor", "leader"],
      },
      {
        id: "relatorios",
        label: "Relatórios",
        href: "/relatorios",
        icon: "bar-chart-3",
        allowedRoles: ["owner", "administrator", "pastor"],
      },
      {
        id: "financeiro",
        label: "Financeiro",
        href: "/financeiro",
        icon: "wallet",
        allowedRoles: ["owner", "administrator"],
      },
      {
        id: "assinatura",
        label: "Assinatura",
        href: "/assinatura",
        icon: "credit-card",
        allowedRoles: ["owner", "administrator"],
      },
      {
        id: "configuracoes",
        label: "Configurações",
        href: "/admin",
        icon: "settings",
        allowedRoles: ["owner", "administrator"],
        exactMatch: true,
      },
    ],
  },
];

export function getSidebarSectionsForRole(role: string): SidebarNavSection[] {
  return SIDEBAR_SECTIONS.map((section) => ({
    ...section,
    items: section.items.filter(
      (item) => !item.allowedRoles || item.allowedRoles.includes(role),
    ),
  })).filter((section) => section.items.length > 0);
}

export function isSidebarItemActive(pathname: string, item: Pick<SidebarNavItem, "href" | "exactMatch">): boolean {
  if (item.exactMatch) {
    return pathname === item.href;
  }
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}
