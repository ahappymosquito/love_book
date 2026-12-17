"use client";

// Auth and create-window state. Fall back to a memory-only session if device storage is unavailable.

import { create } from "zustand";
import { readLocal, writeLocal } from "./browser-storage";
import type { MeOut, PairDissolvedOut } from "./types";

export const TOKEN_KEY = "pair-events-token";
const ADMIN_VERIFIED_KEY = "pair-events-admin-verified";

interface AppState {
  token: string | null;
  me: MeOut | null;
  farewell: PairDissolvedOut | null;
  adminKey: string | null;
  hydrated: boolean;
  memoryOnly: boolean;
  createWindowPhase: "closed" | "gathering" | "open";
  setToken: (token: string | null) => void;
  setMe: (me: MeOut | null) => void;
  setFarewell: (farewell: PairDissolvedOut | null) => void;
  setAdminKey: (key: string | null) => void;
  logout: () => void;
  logoutAdmin: () => void;
  hydrate: () => void;
  openCreateWindow: () => void;
  finishCreateWindowOpening: () => void;
  closeCreateWindow: () => void;
}

export const useAppStore = create<AppState>((set) => ({
  token: null,
  me: null,
  farewell: null,
  adminKey: null,
  hydrated: false,
  memoryOnly: false,
  createWindowPhase: "closed",

  setToken: (token) => {
    const saved = writeLocal(TOKEN_KEY, token);
    if (!saved && token) writeLocal(TOKEN_KEY, null);
    set({ token, memoryOnly: Boolean(token && !saved) });
    if (!token) set({ me: null, createWindowPhase: "closed" });
  },

  setMe: (me) => set(me ? { me, farewell: null } : { me }),

  setFarewell: (farewell) => set({ farewell }),

  setAdminKey: (key) => {
    if (typeof window !== "undefined") {
      if (key) {
        window.sessionStorage.setItem(ADMIN_VERIFIED_KEY, "1");
      } else {
        window.sessionStorage.removeItem(ADMIN_VERIFIED_KEY);
      }
    }
    set({ adminKey: key });
  },

  logout: () => {
    writeLocal(TOKEN_KEY, null);
    set({ token: null, memoryOnly: false, me: null, createWindowPhase: "closed" });
  },

  logoutAdmin: () => {
    if (typeof window !== "undefined") {
      window.sessionStorage.removeItem(ADMIN_VERIFIED_KEY);
    }
    set({ adminKey: null });
  },

  hydrate: () => {
    if (typeof window === "undefined") return;
    const token = readLocal(TOKEN_KEY);
    set({ token: token || null, hydrated: true, memoryOnly: false });
  },

  openCreateWindow: () => set({ createWindowPhase: "gathering" }),
  finishCreateWindowOpening: () => set({ createWindowPhase: "open" }),
  closeCreateWindow: () => set({ createWindowPhase: "closed" }),
}));

export function isAdminPreVerified(): boolean {
  if (typeof window === "undefined") return false;
  return window.sessionStorage.getItem(ADMIN_VERIFIED_KEY) === "1";
}
