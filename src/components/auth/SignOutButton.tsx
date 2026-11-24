"use client";

import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { LoaderCircle, LogOut } from "lucide-react";
import { createBrowserSupabaseClient } from "@/lib/supabase/browser";

type SignOutButtonProps = {
  mode?: "floating" | "inline";
  variant?: "light" | "dark";
  compact?: boolean;
  className?: string;
};

const platformRoutes: string[] = [];

function isPlatformRoute(pathname: string): boolean {
  return platformRoutes.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`),
  );
}

export function SignOutButton({
  mode = "inline",
  variant = "light",
  compact = false,
  className = "",
}: SignOutButtonProps) {
  const pathname = usePathname();
  const router = useRouter();

  const [isLeaving, setIsLeaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (mode === "floating" && !isPlatformRoute(pathname)) {
    return null;
  }

  async function handleSignOut() {
    setIsLeaving(true);
    setErrorMessage(null);

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3000);

      await fetch("/api/auth/select-church", {
        method: "DELETE",
        signal: controller.signal,
      })
        .catch(() => null)
        .finally(() => clearTimeout(timeoutId));

      const supabase = createBrowserSupabaseClient();

      const { error } = await supabase.auth.signOut();

      if (error) {
        throw error;
      }

      router.replace("/entrar");
      router.refresh();
    } catch {
      setErrorMessage("Não foi possível sair. Tente novamente.");
      setIsLeaving(false);
    }
  }

  const modeStyles =
    mode === "floating"
      ? "fixed bottom-5 right-5 z-[70] shadow-[0_15px_40px_rgba(11,29,54,0.20)]"
      : "w-full";

  const buttonColors =
    variant === "dark"
      ? "border-white/15 bg-white/5 text-white hover:border-white/30 hover:bg-white/10"
      : "border-[#122B4A]/15 bg-[#FFFCF7] text-[#122B4A] hover:border-[#122B4A]/30 hover:bg-white";

  return (
    <div className={`${modeStyles} ${className}`}>
      <button
        type="button"
        onClick={handleSignOut}
        disabled={isLeaving}
        className={`inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border ${
          compact ? "px-2.5 py-2" : "px-4 py-2"
        } text-sm font-extrabold transition hover:-translate-y-0.5 disabled:pointer-events-none disabled:opacity-60 ${buttonColors}`}
      >
        {isLeaving ? (
          <>
            <LoaderCircle className="h-4 w-4 animate-spin" />
            {!compact && "Saindo..."}
          </>
        ) : (
          <>
            <LogOut className="h-4 w-4" />
            {!compact && "Sair"}
          </>
        )}
      </button>

      {errorMessage && (
        <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-center text-xs font-bold text-red-700">
          {errorMessage}
        </p>
      )}
    </div>
  );
}