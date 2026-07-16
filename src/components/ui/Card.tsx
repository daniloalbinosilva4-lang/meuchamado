import type { HTMLAttributes, ReactNode } from "react";

type CardVariant = "default" | "soft" | "dark" | "highlight";

type CardProps = HTMLAttributes<HTMLElement> & {
  children: ReactNode;
  variant?: CardVariant;
};

const variantStyles: Record<CardVariant, string> = {
  default:
    "border-[#122B4A]/10 bg-[#FFFCF7] text-[#0B1D36]",
  soft:
    "border-[#122B4A]/8 bg-[#F6F2E9] text-[#0B1D36]",
  dark:
    "border-white/10 bg-[#122B4A] text-white",
  highlight:
    "border-[#D4AF37]/30 bg-[#D4AF37]/10 text-[#0B1D36]",
};

function joinClasses(
  ...classes: Array<string | false | null | undefined>
): string {
  return classes.filter(Boolean).join(" ");
}

export function Card({
  children,
  variant = "default",
  className,
  ...props
}: CardProps) {
  return (
    <article
      className={joinClasses(
        "rounded-[20px] border p-6 transition-all duration-200 sm:p-7",
        "hover:-translate-y-0.5 hover:shadow-[0_18px_45px_rgba(18,43,74,0.08)]",
        variantStyles[variant],
        className,
      )}
      {...props}
    >
      {children}
    </article>
  );
}