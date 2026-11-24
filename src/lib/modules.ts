import {
  Users,
  HeartHandshake,
  ShieldCheck,
  UserCog,
  Sparkles,
  UserRoundCheck,
  Route,
  CalendarDays,
  Mail,
  Wallet,
  LucideIcon,
} from "lucide-react";

export type ModuleConfig = {
  id: string;
  name: string;
  description: string;
  href: string;
  icon: LucideIcon;
  allowedRoles?: string[];
  order: number;
};

export const MODULES_REGISTRY: ModuleConfig[] = [
  {
    id: "pessoas",
    name: "Pessoas",
    description: "Acompanhe pessoas, jornadas, próximos passos e o Perfil 360°.",
    href: "/pessoas",
    icon: Users,
    order: 1,
  },
  {
    id: "central-pastoral",
    name: "Central Pastoral",
    description: "Acompanhe quem precisa de cuidado, atenção e próximos passos.",
    href: "/central-pastoral",
    icon: HeartHandshake,
    order: 2,
  },
  {
    id: "visitantes",
    name: "Visitantes e Integração",
    description: "Cadastre novos visitantes, acompanhe o acolhimento e realize a conversão em membros.",
    href: "/visitantes",
    icon: UserRoundCheck,
    allowedRoles: ["owner", "administrator", "pastor", "leader", "volunteer"],
    order: 3,
  },
  {
    id: "ministerios",
    name: "Ministérios",
    description: "Organize equipes e acompanhe onde cada pessoa está servindo.",
    href: "/ministerios",
    icon: ShieldCheck,
    allowedRoles: ["owner", "administrator", "pastor"],
    order: 4,
  },
  {
    id: "escalas",
    name: "Escalas Ministeriais",
    description: "Planeje escalas, voluntários e detecte conflitos de participação.",
    href: "/escalas",
    icon: CalendarDays,
    allowedRoles: ["owner", "administrator", "pastor", "ministry_leader", "leader"],
    order: 5,
  },
  {
    id: "lifes",
    name: "Lifes e Células",
    description: "Acompanhe os pequenos grupos, lideranças e encontros da igreja.",
    href: "/lifes",
    icon: HeartHandshake,
    allowedRoles: ["owner", "administrator", "pastor", "leader"],
    order: 6,
  },
  {
    id: "discipulado",
    name: "Discipulado",
    description: "Acompanhe discipuladores, discípulos e a evolução de marcos na jornada.",
    href: "/discipulado",
    icon: Route,
    allowedRoles: ["owner", "administrator", "pastor", "leader", "discipler"],
    order: 7,
  },
  {
    id: "teste",
    name: "Teste de Dons",
    description: "Descubra dons e fortaleça o desenvolvimento ministerial.",
    href: "/teste",
    icon: Sparkles,
    order: 8,
  },
  {
    id: "admin",
    name: "Equipe e Configurações",
    description: "Gerencie acessos, convites e usuários administrativos da igreja.",
    href: "/admin",
    icon: UserCog,
    allowedRoles: ["owner", "administrator"],
    order: 9,
  },
  {
    id: "cuidados",
    name: "Cuidadores e Cuidados",
    description: "Gerencie cuidadores aprovados e acompanhe pessoas ativamente vinculadas.",
    href: "/cuidados",
    icon: HeartHandshake,
    allowedRoles: ["owner", "administrator", "pastor", "leader", "volunteer", "discipler", "cell_leader"],
    order: 10,
  },
  {
    id: "comunicacao",
    name: "Comunicação",
    description: "Dispare comunicados segmentados por ministério, Life ou visitantes consentidos.",
    href: "/comunicacao",
    icon: Mail,
    allowedRoles: ["owner", "administrator", "pastor", "leader"],
    order: 11,
  },
  {
    id: "financeiro",
    name: "Financeiro",
    description: "Gestão financeira isolada da igreja (receitas, despesas, categorias e exportação).",
    href: "/financeiro",
    icon: Wallet,
    allowedRoles: ["owner", "administrator"],
    order: 12,
  },
];
