"use client";

// Hydrate sessions, discard old account views across windows and mount PWA, motion, navigation and toast providers.

import { useEffect } from "react";
import { MotionConfig } from "framer-motion";
import { Toaster } from "sonner";
import { BottomNav } from "@/components/bottom-nav";
import { CreateEventWindow } from "@/components/create-event-window";
import { MOTION_TRANSITIONS } from "@/lib/motion";
import { TOKEN_KEY, useAppStore } from "@/lib/store";
import { PwaProvider } from "./pwa";

export function Providers({ children }: { children: React.ReactNode }) {
  const hydrate = useAppStore((s) => s.hydrate);

  useEffect(() => {
    hydrate();
    function syncSession() {
      const state = useAppStore.getState();
      if (state.memoryOnly || location.pathname.startsWith("/admin")) return;
      try {
        if (localStorage.getItem(TOKEN_KEY) !== state.token) location.replace("/");
      } catch {
        // No shared storage in this browser context.
      }
    }
    const changed = (event: StorageEvent) => {
      if (event.key === TOKEN_KEY || event.key === null) syncSession();
    };
    window.addEventListener("storage", changed);
    window.addEventListener("pageshow", syncSession);
    return () => {
      window.removeEventListener("storage", changed);
      window.removeEventListener("pageshow", syncSession);
    };
  }, [hydrate]);

  return (
    <MotionConfig reducedMotion="user" transition={MOTION_TRANSITIONS.state}>
      <PwaProvider>{children}</PwaProvider>
      <CreateEventWindow />
      <BottomNav />
      <Toaster
        position="top-center"
        richColors
        closeButton
        toastOptions={{
          style: {
            fontFamily: "var(--font-inter), var(--font-noto-sc), sans-serif",
            borderRadius: "1rem",
          },
        }}
      />
    </MotionConfig>
  );
}
