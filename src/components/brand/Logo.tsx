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
      aria-label="Meu Chamado — Todos sendo cuidados"
      className={`inline-flex items-center gap-2 sm:gap-3 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:ring-offset-2 ${className}`}
    >
      <svg
        viewBox="0 0 64 64"
        width="44"
        height="44"
        aria-hidden="true"
        className="h-11 w-11 shrink-0"
        style={{ maxWidth: "44px", maxHeight: "44px", width: "44px", height: "44px" }}
      >
        <defs>
          <radialGradient id="mcHorizonGlow" cx="50%" cy="56%" r="48%">
            <stop offset="0%" stopColor="#D4AF37" stopOpacity="0.45" />
            <stop offset="65%" stopColor="#D4AF37" stopOpacity="0.1" />
            <stop offset="100%" stopColor="#0B1D36" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Fundo Azul Noturno com Borda Sutil Dourada */}
        <rect
          width="64"
          height="64"
          rx="16"
          fill={isDark ? "#122B4A" : "#0B1D36"}
          stroke="#D4AF37"
          strokeOpacity="0.32"
          strokeWidth="1.5"
        />

        {/* Halo Dourado Iluminado no Horizonte */}
        <circle cx="32" cy="36" r="24" fill="url(#mcHorizonGlow)" />

        {/* Horizonte / Montanha Suave */}
        <path
          d="M 1 42 Q 32 34 63 42 L 63 63 L 1 63 Z"
          fill={isDark ? "#0B1D36" : "#122B4A"}
        />

        {/* Arco Dourado Iluminado no Horizonte */}
        <path
          d="M 15 32 A 18 18 0 0 1 49 32"
          fill="none"
          stroke="#D4AF37"
          strokeWidth="2.2"
          strokeLinecap="round"
        />

        {/* Sol / Ponto de Luz no Horizonte */}
        <circle cx="32" cy="36.5" r="3" fill="#D4AF37" />
        <circle cx="32" cy="36.5" r="5.5" fill="#D4AF37" fillOpacity="0.22" />

        {/* Caminho Dourado Sinuoso */}
        <path
          d="M 32 39 C 39 46.5 31.5 54 37 63 L 27 63 C 24.5 54 34 46.5 32 39 Z"
          fill="#D4AF37"
        />
      </svg>

      <span className="min-w-0 leading-tight">
        <span className="font-display block text-base font-extrabold tracking-tight sm:text-lg">
          <span className={isDark ? "text-white" : "text-[#0B1D36]"}>Meu</span>
          <span className="text-[#D4AF37]">Chamado</span>
        </span>

        {showTagline && (
          <span
            className={`mt-0.5 block whitespace-nowrap text-[10px] font-semibold tracking-wide sm:text-[11px] ${
              isDark ? "text-white/70" : "text-[#0B1D36]/65"
            }`}
          >
            Todos sendo cuidados
          </span>
        )}
      </span>
    </Link>
  );
}
