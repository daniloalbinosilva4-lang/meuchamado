import {
  Users,
  HeartHandshake,
  ShieldCheck,
  UserCog,
  Sparkles,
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
    id: "ministerios",
    name: "Ministérios",
    description: "Organize equipes e acompanhe onde cada pessoa está servindo.",
    href: "/ministerios",
    icon: ShieldCheck,
    allowedRoles: ["owner", "administrator", "pastor"],
    order: 3,
  },
  {
    id: "teste",
    name: "Teste de Dons",
    description: "Descubra dons e fortaleça o desenvolvimento ministerial.",
    href: "/teste",
    icon: Sparkles,
    order: 4,
  },
  {
    id: "admin",
    name: "Equipe e Configurações",
    description: "Gerencie acessos, convites e usuários administrativos da igreja.",
    href: "/admin",
    icon: UserCog,
    allowedRoles: ["owner", "administrator"],
    order: 5,
  },
];
