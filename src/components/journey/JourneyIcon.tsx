import React from "react";
import {
  UserPlus,
  Heart,
  Users,
  BookOpen,
  Droplet,
  Award,
  Sparkles,
  HandMetal,
  GraduationCap,
  Crown,
  ShieldCheck,
  CheckCircle2,
  Sun,
  Flame,
  Cross,
  Compass,
  Calendar,
  Layers,
  HelpCircle,
  type LucideProps,
} from "lucide-react";

export const AVAILABLE_JOURNEY_ICONS: Record<
  string,
  { label: string; component: React.ComponentType<LucideProps> }
> = {
  "user-plus": { label: "Primeiro Contato / Visitante", component: UserPlus },
  heart: { label: "Decisão / Salvação", component: Heart },
  users: { label: "Pequeno Grupo / Life", component: Users },
  "book-open": { label: "Discipulado / Palavra", component: BookOpen },
  droplet: { label: "Batismo nas Águas", component: Droplet },
  award: { label: "Membro Oficial", component: Award },
  sparkles: { label: "Teste de Dons Espirituais", component: Sparkles },
  "hand-metal": { label: "Voluntariado / Serviço", component: HandMetal },
  "graduation-cap": { label: "Escola de Líderes / Formação", component: GraduationCap },
  crown: { label: "Liderança Ministerial", component: Crown },
  "shield-check": { label: "Líder em Treinamento", component: ShieldCheck },
  "check-circle": { label: "Conclusão Geral", component: CheckCircle2 },
  sun: { label: "Encontro com Deus", component: Sun },
  flame: { label: "Espírito Santo / Avivamento", component: Flame },
  cross: { label: "Evangelho / Cruz", component: Cross },
  compass: { label: "Vocação / Chamado", component: Compass },
  layers: { label: "Etapa Estrutural", component: Layers },
};

export const AVAILABLE_JOURNEY_COLORS = [
  { hex: "#0D9488", label: "Verde Petróleo (Padrão)" },
  { hex: "#2563EB", label: "Azul Real" },
  { hex: "#0284C7", label: "Azul Celeste" },
  { hex: "#E11D48", label: "Rosa Rubi" },
  { hex: "#DC2626", label: "Vermelho Carmesim" },
  { hex: "#D97706", label: "Âmbar Dourado" },
  { hex: "#EA580C", label: "Laranja Queimado" },
  { hex: "#9333EA", label: "Roxo Dons" },
  { hex: "#7C3AED", label: "Violeta Profundo" },
  { hex: "#059669", label: "Verde Esmeralda" },
  { hex: "#4F46E5", label: "Índigo Liderança" },
  { hex: "#475569", label: "Cinza Ardósia" },
];

interface JourneyIconProps extends Omit<LucideProps, "name"> {
  name?: string | null;
}

export function JourneyIcon({ name, ...props }: JourneyIconProps) {
  const iconKey = (name || "").toLowerCase().trim();
  const entry = AVAILABLE_JOURNEY_ICONS[iconKey];

  if (entry) {
    const Component = entry.component;
    return <Component {...props} />;
  }

  return <CheckCircle2 {...props} />;
}
