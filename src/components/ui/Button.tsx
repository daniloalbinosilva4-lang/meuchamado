import Link from "next/link";
import type {
  AnchorHTMLAttributes,
  ButtonHTMLAttributes,
  ReactNode,
} from "react";

type ButtonVariant =
  | "primary"
  | "secondary"
  | "outline"
  | "outline-light"
  | "ghost";
type ButtonSize = "sm" | "md" | "lg";

type BaseProps = {
  children: ReactNode;
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  className?: string;
};

type ButtonElementProps = BaseProps &
  ButtonHTMLAttributes<HTMLButtonElement> & {
    href?: never;
  };

type LinkElementProps = BaseProps &
  AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string;
  };

type ButtonProps = ButtonElementProps | LinkElementProps;

const variantStyles: Record<ButtonVariant, string> = {
  primary:
    "bg-[#122B4A] text-white hover:bg-[#0B1D36] focus-visible:ring-[#122B4A]",
  secondary:
    "bg-[#D4AF37] text-[#0B1D36] hover:bg-[#E2C15D] focus-visible:ring-[#D4AF37]",
  outline:
    "border border-slate-200 bg-white text-[#122B4A] hover:border-slate-300 hover:bg-slate-50 focus-visible:ring-[#122B4A]/40",
  "outline-light":
    "border-2 border-white/60 bg-transparent text-white hover:border-white hover:bg-white/15 focus-visible:ring-white/50",
  ghost:
    "bg-transparent text-[#122B4A] hover:bg-[#122B4A]/5 focus-visible:ring-[#122B4A]/30",
};

const sizeStyles: Record<ButtonSize, string> = {
  sm: "min-h-9 rounded-[10px] px-4 py-2 text-sm",
  md: "min-h-11 rounded-xl px-5 py-2.5 text-sm",
  lg: "min-h-13 rounded-[14px] px-6 py-3.5 text-base",
};

function joinClasses(
  ...classes: Array<string | false | null | undefined>
): string {
  return classes.filter(Boolean).join(" ");
}

export function Button({
  children,
  variant = "primary",
  size = "md",
  fullWidth = false,
  className,
  href,
  ...props
}: ButtonProps) {
  const styles = joinClasses(
    "inline-flex items-center justify-center gap-2 font-extrabold",
    "transition-all duration-200",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2",
    "disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50",
    "hover:-translate-y-0.5",
    variantStyles[variant],
    sizeStyles[size],
    fullWidth && "w-full",
    className,
  );

  if (href) {
    return (
      <Link
        href={href}
        className={styles}
        {...(props as AnchorHTMLAttributes<HTMLAnchorElement>)}
      >
        {children}
      </Link>
    );
  }

  return (
    <button
      type="button"
      className={styles}
      {...(props as ButtonHTMLAttributes<HTMLButtonElement>)}
    >
      {children}
    </button>
  );
}
