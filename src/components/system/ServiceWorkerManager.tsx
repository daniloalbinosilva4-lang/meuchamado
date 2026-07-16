"use client";

import { useEffect } from "react";

export function ServiceWorkerManager() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) {
      return;
    }

    if (process.env.NODE_ENV !== "production") {
      async function removeDevelopmentServiceWorkers() {
        try {
          const registrations =
            await navigator.serviceWorker.getRegistrations();

          await Promise.all(
            registrations.map((registration) =>
              registration.unregister(),
            ),
          );

          if (registrations.length > 0) {
            console.log(
              "Service Workers removidos no ambiente local.",
            );
          }
        } catch (error) {
          console.error(
            "Não foi possível remover o Service Worker local:",
            error,
          );
        }
      }

      void removeDevelopmentServiceWorkers();
      return;
    }

    async function registerProductionServiceWorker() {
      try {
        const registration =
          await navigator.serviceWorker.register("/sw.js");

        console.log(
          "Service Worker registrado:",
          registration.scope,
        );
      } catch (error) {
        console.error(
          "Não foi possível registrar o Service Worker:",
          error,
        );
      }
    }

    function handleWindowLoad() {
      void registerProductionServiceWorker();
    }

    window.addEventListener("load", handleWindowLoad);

    return () => {
      window.removeEventListener(
        "load",
        handleWindowLoad,
      );
    };
  }, []);

  return null;
}