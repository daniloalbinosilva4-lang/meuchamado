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
      className={`inline-flex items-center gap-3 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:ring-offset-4 ${className}`}
    >
      <svg
        viewBox="0 0 64 64"
        aria-hidden="true"
        className="h-11 w-11 shrink-0"
      >
        {/* Fundo Azul Escuro */}
        <rect width="64" height="64" rx="16" fill="#0B1D36" />

        {/* Horizonte/Montanha Suave (Pico invertido / Vale no centro em y=38) */}
        <path 
          d="M 0 42 Q 32 34 64 42 L 64 64 L 0 64 Z" 
          fill="#122B4A" 
        />

        {/* Arco Dourado (Fino, elegante, separado do caminho) */}
        <path
          d="M 16 31 A 18 18 0 0 1 48 31"
          fill="none"
          stroke="#D4AF37"
          strokeWidth="2"
          strokeLinecap="round"
        />

        {/* Ponto de Luz no Horizonte (Discreto) */}
        <circle cx="32" cy="37" r="1.5" fill="#D4AF37" />

        {/* Caminho Dourado Sinuoso (Afunila graciosamente, sem triângulo massivo) */}
        <path
          d="M 32 38 C 38 46 32 54 36 64 L 28 64 C 26 54 34 46 32 38 Z"
          fill="#D4AF37"
        />
      </svg>

      <span className="min-w-0">
        <span
          className={`block text-lg font-black tracking-tight ${
            isDark ? "text-white" : "text-[#0B1D36]"
          }`}
        >
          Meu Chamado
        </span>

        {showTagline && (
          <span
            className={`mt-0.5 block text-xs font-bold tracking-wide ${
              isDark ? "text-white/65" : "text-[#0B1D36]/60"
            }`}
          >
            DO ENCONTRO À MULTIPLICAÇÃO
          </span>
        )}
      </span>
    </Link>
  );
}