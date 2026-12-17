"use client";

// Capture installation, offer first-use authorization and restore device notifications and refresh only an idle, persisted home screen.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { BookHeart, Download, Share } from "lucide-react";
import { usePathname } from "next/navigation";
import { toast } from "sonner";
import { installPlatform, isStandalone, latestBuild, safeToUpgrade, type InstallPlatform } from "@/lib/pwa";
import { readLocal } from "@/lib/browser-storage";
import { TOKEN_KEY, useAppStore } from "@/lib/store";
import { ConfirmDialog } from "./confirm-dialog";
import { PushSettings } from "./push-settings";
import { disablePush, enablePush, preparePush, pushDisabled, pushOwner, pushSupported, restorePush, stopPush } from "@/lib/push";

interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const PwaContext = createContext<{
  platform: InstallPlatform;
  standalone: boolean;
  installed: boolean;
  secure: boolean;
  install: (() => Promise<void>) | null;
  status: "idle" | "checking" | "current" | "available" | "offline";
  check: () => void;
} | null>(null);

const BUILD = process.env.NEXT_PUBLIC_BOOK_BUILD;
const LAST_RELOAD = "love-book:last-auto-update";

export function PwaProvider({ children }: { children: ReactNode }) {
  const [device, setDevice] = useState<{ platform: InstallPlatform; standalone: boolean; secure: boolean }>();
  const [installed, setInstalled] = useState(false);
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [status, setStatus] = useState<"idle" | "checking" | "current" | "available" | "offline">("idle");
  const lastInput = useRef(Date.now());
  const checking = useRef(false);
  const promptedUser = useRef<number | null>(null);
  const memoryOnly = useAppStore((s) => s.memoryOnly);
  const pathname = usePathname();
  const userId = useAppStore((s) => s.me?.user.id);
  const token = useAppStore((s) => s.token);

  const canPush = process.env.NODE_ENV === "production" && !!device?.secure && !memoryOnly &&
    (device.platform !== "ios" || device.standalone);

  useEffect(() => {
    if (!canPush || !userId || !token || !pushSupported()) return;
    const sync = () => {
      if (document.visibilityState === "visible") void restorePush(userId, token).catch(() => undefined);
    };
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, [canPush, userId, token]);

  useEffect(() => {
    if (!canPush || pathname !== "/timeline" || !userId || promptedUser.current === userId || !token || !pushSupported() ||
        Notification.permission !== "default" || pushDisabled(userId)) return;
    let alive = true;
    const id = "device-alerts";
    void preparePush().then((setup) => {
      if (!alive || Notification.permission !== "default" || pushDisabled(userId)) return;
      promptedUser.current = userId;
      toast("有新留言和礼物时，提醒你一下？", {
        id, duration: 15000, description: "锁屏通知不会显示正文。",
        action: {
          label: "开启提醒",
          onClick: () => {
            void enablePush(setup, userId, token).then(() => toast.success("本机消息提醒已开启"))
              .catch(() => toast.info("未能开启提醒，可在设置中重试。"));
          },
        },
        cancel: {
          label: "不用了",
          onClick: () => void disablePush(userId, token).catch(() => undefined),
        },
      });
    }).catch(() => undefined);
    return () => { alive = false; toast.dismiss(id); };
  }, [canPush, pathname, token, userId]);

  useEffect(() => useAppStore.subscribe((current, previous) => {
    if (previous.token && !current.token && pushOwner()) {
      void stopPush(previous.token).catch(() => undefined);
    }
  }), []);

  useEffect(() => {
    if (memoryOnly) toast.info("浏览器没有保存登录状态，关闭后可能需要重新登录。");
  }, [memoryOnly]);

  const check = useCallback(async (automatic = false) => {
    if (checking.current || !BUILD || process.env.NODE_ENV !== "production") return;
    checking.current = true;
    setStatus("checking");
    const next = await latestBuild();
    checking.current = false;
    setStatus(!next ? "offline" : next === BUILD ? "current" : "available");
    if (!next || next === BUILD || !automatic) return;
    const { token, me, memoryOnly, createWindowPhase } = useAppStore.getState();
    const now = Date.now();
    try {
      if (safeToUpgrade({
        url: new URL(location.href), visible: document.visibilityState === "visible",
        standalone: isStandalone(), persisted: !!me && !!token && !memoryOnly && readLocal(TOKEN_KEY) === token,
        busy: createWindowPhase !== "closed" || !!document.querySelector(
          '[role="dialog"], [role="alertdialog"], [aria-modal="true"], [aria-busy="true"], form, textarea, input, [contenteditable="true"]',
        ),
        idleMs: now - lastInput.current, lastAttempt: Number(sessionStorage.getItem(LAST_RELOAD)), now,
      })) {
        sessionStorage.setItem(LAST_RELOAD, String(now));
        location.reload();
      }
    } catch {
      // Storage restrictions disable automatic reloads. A fresh launch still gets the new page.
    }
  }, []);

  useEffect(() => {
    const display = window.matchMedia("(display-mode: standalone)");
    const detect = () => setDevice({
      platform: installPlatform(navigator.userAgent, navigator.maxTouchPoints),
      standalone: isStandalone(), secure: window.isSecureContext,
    });
    const offer = (event: Event) => {
      event.preventDefault();
      setPrompt(event as InstallPrompt);
    };
    const complete = () => { setInstalled(true); setPrompt(null); };
    const interact = () => { lastInput.current = Date.now(); };
    const resume = () => {
      if (document.visibilityState !== "visible" || !isStandalone()) return;
      void check(true);
    };
    detect();
    display.addEventListener("change", detect);
    window.addEventListener("beforeinstallprompt", offer);
    window.addEventListener("appinstalled", complete);
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", resume);
    const actions = ["pointerdown", "keydown", "wheel", "input", "touchstart", "scroll"];
    actions.forEach((action) => document.addEventListener(action, interact, { passive: true, capture: true }));
    const timer = window.setInterval(resume, 30 * 60_000);
    if (process.env.NODE_ENV === "production" && window.isSecureContext && "serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {
        // Browsers can deny service workers. Normal online use remains available.
      });
    }
    resume();
    return () => {
      display.removeEventListener("change", detect);
      window.removeEventListener("beforeinstallprompt", offer);
      window.removeEventListener("appinstalled", complete);
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", resume);
      actions.forEach((action) => document.removeEventListener(action, interact, true));
      window.clearInterval(timer);
    };
  }, [check]);

  async function install() {
    if (!prompt) return;
    setPrompt(null);
    try {
      await prompt.prompt();
      if ((await prompt.userChoice).outcome === "accepted") setInstalled(true);
    } catch {
      toast.info("可以从浏览器菜单添加到主屏幕。");
    }
  }

  return (
    <PwaContext.Provider value={device ? {
      ...device, installed, install: prompt ? install : null, status, check: () => void check(),
    } : null}>
      {children}
    </PwaContext.Provider>
  );
}

const guide = {
  ios: "用 Safari 打开，点分享 → 添加到主屏幕。如果看到「作为网页 App 打开」，请保持开启，再点添加。",
  android: "用 Chrome 打开，点右上角 ⋮ → 添加到主屏幕 → 安装。也可以在浏览器菜单中找「安装应用」。",
  embedded: "请用右上角菜单在系统浏览器中打开，再从浏览器菜单添加到主屏幕。",
  desktop: "在浏览器地址栏或菜单里选择「安装」。也可以在手机浏览器中打开手账，再添加到主屏幕。",
};

export function InstallBook({ compact = false }: { compact?: boolean }) {
  const pwa = useContext(PwaContext);
  const [confirmUpdate, setConfirmUpdate] = useState(false);
  const memoryOnly = useAppStore((s) => s.memoryOnly);
  if (!pwa || (compact && (pwa.standalone || pwa.installed || pwa.platform === "desktop"))) return null;
  const added = pwa.standalone || pwa.installed;
  const action = pwa.install && pwa.secure ? (
    <button type="button" onClick={pwa.install}
      className="btn-primary inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm focus-ring">
      <Download size={17} aria-hidden /> 安装 Love Book
    </button>
  ) : null;
  const instructions = (
    <div className="grid gap-2 text-left text-sm leading-6 text-ink-soft">
      <p>{pwa.secure ? guide[pwa.platform] : "请先用 HTTPS 打开手账，再添加到主屏幕。"}</p>
      <p>从图标第一次打开时，可能需要再登录一次。请备好登录名和安全密码，或使用入口口令。</p>
      {action}
    </div>
  );
  if (compact) return (
    <details className="min-w-0">
      <summary className="flex min-h-11 cursor-pointer items-center justify-center gap-2 text-sm focus-ring">
        <Share size={16} aria-hidden /> 添加到主屏幕
      </summary>
      {instructions}
    </details>
  );
  return (
    <section className="settings-group mt-5 grid min-w-0 gap-3 p-5 sm:p-6">
      <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-ink">
        <BookHeart className="text-rose-deep" size={21} aria-hidden />
        {added ? "主屏幕上的手账" : "添加到主屏幕"}
      </h2>
      {!added && instructions}
      {memoryOnly && <p role="status" className="text-sm text-rose-deep">当前只在本次打开时保持登录。</p>}
      <p className="text-sm leading-6 text-ink-soft">手账需要联网。选照片时只会读取你选择的图片，无需开启定位或麦克风。</p>
      {process.env.NODE_ENV === "production" && <PushSettings needsHomeScreen={pwa.platform === "ios" && !pwa.standalone} />}
      {process.env.NODE_ENV === "production" && (
        <div className="flex items-center justify-between gap-3 border-t border-line/60 pt-3 text-sm text-ink-soft">
          <p role="status">{pwa.status === "available" ? "有新版，保存后重新打开即可更新。"
            : pwa.status === "current" ? "已是最新版" : pwa.status === "offline" ? "暂时无法检查更新。"
            : "重新打开时自动更新。"}</p>
          {pwa.status === "available" && !memoryOnly ? (
            <button type="button" className="btn-primary min-h-11 shrink-0 rounded-xl px-3 focus-ring"
              onClick={() => setConfirmUpdate(true)}>立即更新</button>
          ) : (
            <button type="button" className="btn-ghost min-h-11 shrink-0 px-2 text-rose-deep focus-ring"
              disabled={pwa.status === "checking"} onClick={pwa.check}>
              {pwa.status === "checking" ? "检查中…" : "检查更新"}
            </button>
          )}
        </div>
      )}
      <ConfirmDialog open={confirmUpdate} title="现在重新打开手账？"
        description="更新会刷新这一页。请先保存正在修改的内容，等照片上传完成。"
        confirmLabel="重新打开" cancelLabel="稍后" onCancel={() => setConfirmUpdate(false)}
        onConfirm={() => location.reload()} />
    </section>
  );
}
