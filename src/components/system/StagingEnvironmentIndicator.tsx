"use client";

import { useEffect, useState } from "react";
import { isStagingEnvironment } from "@/lib/env";

export function StagingEnvironmentIndicator() {
  const [isStaging, setIsStaging] = useState(false);
  const [isDismissed, setIsDismissed] = useState(false);

  useEffect(() => {
    setIsStaging(isStagingEnvironment());
  }, []);

  if (!isStaging || isDismissed) {
    return null;
  }

  return (
    <aside
      aria-label="Aviso de ambiente de homologação"
      className="fixed bottom-2 right-2 z-40 flex items-center gap-2 rounded-full border border-amber-400 bg-amber-500/95 px-3 py-1.5 text-xs font-semibold text-slate-950 shadow-lg backdrop-blur-sm transition-all sm:bottom-3 sm:right-3"
    >
      <span className="flex h-2 w-2 rounded-full bg-amber-900 animate-pulse" />
      <span>Ambiente de Homologação (Staging)</span>
      <button
        type="button"
        onClick={() => setIsDismissed(true)}
        className="ml-1 rounded px-1 text-slate-900 hover:bg-amber-600/50"
        title="Ocultar aviso nesta sessão"
        aria-label="Ocultar aviso de homologação"
      >
        ✕
      </button>
    </aside>
  );
}
