"use client";

import { useEffect, useState } from "react";
import { Download, Share, X } from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: "accepted" | "dismissed";
    platform: string;
  }>;
  prompt(): Promise<void>;
}

const DISMISS_STORAGE_KEY = "mc_pwa_install_prompt_dismissed_v1";

function detectStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const mediaMatch =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(display-mode: standalone)").matches;
  const iosStandalone =
    "standalone" in window.navigator &&
    Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
  return mediaMatch || iosStandalone;
}

function detectIosSafari(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent || "";
  const isIos = /iPad|iPhone|iPod/.test(ua);
  const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
  return isIos && isSafari;
}

function detectMobileViewport(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent || "";
  return (
    /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || window.innerWidth <= 900
  );
}

export function PwaInstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [mode, setMode] = useState<"android" | "ios" | null>(null);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (detectStandalone()) return;
    if (!detectMobileViewport()) return;

    try {
      if (window.localStorage.getItem(DISMISS_STORAGE_KEY) === "1") {
        return;
      }
    } catch {
      // Ignore storage access restrictions
    }

    let iosTimer: number | null = null;

    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
      setMode("android");
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setMode(null);
      try {
        window.localStorage.setItem(DISMISS_STORAGE_KEY, "1");
      } catch {
        // Ignore storage error
      }
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    if (detectIosSafari()) {
      iosTimer = window.setTimeout(() => {
        setMode((current) => current ?? "ios");
      }, 600);
    }

    return () => {
      if (iosTimer !== null) {
        window.clearTimeout(iosTimer);
      }
      window.removeEventListener(
        "beforeinstallprompt",
        handleBeforeInstallPrompt,
      );
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  if (!mode) {
    return null;
  }

  const handleDismiss = () => {
    setMode(null);
    setDeferredPrompt(null);
    try {
      window.localStorage.setItem(DISMISS_STORAGE_KEY, "1");
    } catch {
      // Ignore storage errors
    }
  };

  const handleInstallClick = async () => {
    if (!deferredPrompt) return;
    setInstalling(true);
    try {
      await deferredPrompt.prompt();
      const result = await deferredPrompt.userChoice;
      if (result.outcome === "accepted") {
        setMode(null);
        setDeferredPrompt(null);
      }
    } catch {
      // User dismissed or browser canceled prompt
    } finally {
      setInstalling(false);
    }
  };

  return (
    <aside
      aria-label="Instalar aplicativo Meu Chamado"
      className="fixed inset-x-3 bottom-3 z-50 mx-auto max-w-md rounded-2xl border border-[#D4AF37]/45 bg-[#0B1D36] p-3.5 text-white shadow-[0_18px_40px_-14px_rgba(11,29,54,0.72)] sm:bottom-5"
    >
      <div className="flex items-start gap-3">
        <div
          aria-hidden="true"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#D4AF37]/45 bg-[#122B4A] shadow-xs"
        >
          <svg
            viewBox="0 0 64 64"
            width="28"
            height="28"
            className="h-7 w-7"
          >
            <path
              d="M 1 42 Q 32 34 63 42 L 63 63 L 1 63 Z"
              fill="#0B1D36"
            />
            <path
              d="M 15 32 A 18 18 0 0 1 49 32"
              fill="none"
              stroke="#D4AF37"
              strokeWidth="2.6"
              strokeLinecap="round"
            />
            <circle cx="32" cy="36.5" r="5.5" fill="#D4AF37" fillOpacity="0.24" />
            <circle cx="32" cy="36.5" r="3" fill="#D4AF37" />
            <path
              d="M 32 39 C 39 46.5 31.5 54 37 63 L 27 63 C 24.5 54 34 46.5 32 39 Z"
              fill="#D4AF37"
            />
          </svg>
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#D4AF37]">
            Aplicativo Meu Chamado
          </p>
          {mode === "android" ? (
            <p className="mt-0.5 text-xs leading-relaxed text-white/90">
              Instale na tela inicial para abrir mais rápido, em tela cheia e
              sem barras do navegador.
            </p>
          ) : (
            <p className="mt-0.5 text-xs leading-relaxed text-white/90">
              No Safari, toque em{" "}
              <span className="inline-flex items-center gap-1 font-semibold text-[#D4AF37]">
                <Share className="h-3.5 w-3.5" aria-hidden="true" />
                Compartilhar
              </span>{" "}
              e depois em{" "}
              <span className="font-semibold text-white">
                Adicionar à Tela de Início
              </span>
              .
            </p>
          )}
          {mode === "android" && (
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleInstallClick}
                disabled={installing}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[#D4AF37] px-3.5 py-1.5 text-xs font-bold text-[#0B1D36] transition hover:bg-[#e1be4d] disabled:opacity-60"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                {installing ? "Abrindo..." : "Instalar app"}
              </button>
              <button
                type="button"
                onClick={handleDismiss}
                className="min-h-9 rounded-lg px-2.5 py-1.5 text-xs font-medium text-white/75 transition hover:text-white"
              >
                Agora não
              </button>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Fechar aviso de instalação"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white/70 transition hover:bg-white/10 hover:text-white"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </aside>
  );
}
