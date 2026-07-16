import Link from "next/link";

type LogoProps = {
  href?: string;
  showTagline?: boolean;
  theme?: "light" | "dark";
  className?: string;
};

export function Logo({
  href = "/",
  showTagline = false,
  theme = "light",
  className = "",
}: LogoProps) {
  const isDark = theme === "dark";

  return (
    <Link
      href={href}
      aria-label="Meu Chamado — Página inicial"
      className={`inline-flex items-center gap-3 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C4A35A] focus-visible:ring-offset-4 ${className}`}
    >
      <svg
        viewBox="0 0 64 64"
        aria-hidden="true"
        className="h-11 w-11 shrink-0"
      >
        <rect width="64" height="64" rx="16" fill="#122B4A" />

        <path
          d="M9 51C16 45 18 36 25 33C32 30 34 23 38 15"
          fill="none"
          stroke="#F6F2E9"
          strokeWidth="5"
          strokeLinecap="round"
        />

        <path
          d="M22 51C27 43 31 37 38 34C44 31 48 24 52 14"
          fill="none"
          stroke="#C4A35A"
          strokeWidth="5"
          strokeLinecap="round"
        />

        <circle cx="47" cy="13" r="3.5" fill="#C4A35A" />
      </svg>

      <span className="min-w-0">
        <span
          className={`block text-lg font-black tracking-tight ${
            isDark ? "text-white" : "text-[#122B4A]"
          }`}
        >
          Meu Chamado
        </span>

        {showTagline && (
          <span
            className={`mt-0.5 block text-xs font-medium ${
              isDark ? "text-white/65" : "text-[#122B4A]/60"
            }`}
          >
            Desenvolvendo pessoas para cumprir o seu chamado.
          </span>
        )}
      </span>
    </Link>
  );
}