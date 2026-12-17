"use client";

// Opt-in system notifications from settings, including device-specific troubleshooting and a personal delivery test.
import { useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { apiRequest } from "@/lib/api";
import { pushOwner, pushSupported, savePush, stopPush } from "@/lib/push";
import { useAppStore } from "@/lib/store";

export function PushSettings({ needsHomeScreen }: { needsHomeScreen: boolean }) {
  const token = useAppStore((s) => s.token);
  const userId = useAppStore((s) => s.me?.user.id);
  const memoryOnly = useAppStore((s) => s.memoryOnly);
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState("");
  const [setup, setSetup] = useState<{ registration: ServiceWorkerRegistration; key: string }>();
  const supported = pushSupported() && !needsHomeScreen && !memoryOnly;

  useEffect(() => {
    if (!supported || !token || !userId) return;
    let alive = true;
    async function prepare() {
      try {
        const [registration, data] = await Promise.all([
          navigator.serviceWorker.ready,
          apiRequest<{ public_key: string }>("/push/key", { silent: true }),
        ]);
        const existing = await registration.pushManager.getSubscription();
        if (!alive) return;
        setSetup({ registration, key: data.public_key });
        setActive(!!existing && pushOwner() === String(userId) && Notification.permission === "granted");
      } catch {
        if (alive) setMessage("提醒暂时不可用，请稍后重新打开设置。");
      } finally {
        if (alive) setBusy(false);
      }
    }
    const timeout = setTimeout(() => {
      if (alive) setMessage("提醒服务尚未就绪，请联网后重新打开设置。");
    }, 12000);
    void prepare().finally(() => clearTimeout(timeout));
    return () => { alive = false; clearTimeout(timeout); };
  }, [supported, token, userId]);

  async function change(test = false) {
    if (!setup || !token || !userId || busy) return;
    setBusy(true);
    setMessage("");
    try {
      const manager = setup.registration.pushManager;
      if (test) {
        const subscription = await manager.getSubscription();
        if (!subscription) throw new Error("Missing subscription");
        await apiRequest("/push/test", { method: "POST", silent: true, json: { endpoint: subscription.endpoint } });
        setMessage("已交给推送服务，请查看本机通知。");
      } else if (active) {
        await stopPush(token);
        setActive(false);
      } else {
        // Safari requires a direct user gesture. Prepare the server key before showing the button.
        const subscription = await manager.subscribe({ userVisibleOnly: true, applicationServerKey: setup.key });
        try {
          await savePush(subscription, userId, token);
          setActive(true);
        } catch (error) {
          await subscription.unsubscribe();
          throw error;
        }
      }
    } catch {
      setMessage(Notification.permission === "denied" ? "请在系统或浏览器设置中允许 Love Book 发送通知。"
        : "暂时没能连接推送服务，请检查网络和通知权限后重试。");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="border-t border-line/60 pt-4">
      <h3 className="flex items-center gap-2 font-semibold text-ink"><Bell size={17} aria-hidden />本机消息提醒</h3>
      <p className="mt-2 text-sm leading-6 text-ink-soft">
        {needsHomeScreen ? "请先添加到主屏幕，再从图标打开手账，在这里开启通知（iOS 16.4 或更新版本）。"
          : !supported ? "当前环境无法使用系统通知，仍可用邮件接收提醒。"
          : "有新小事、留言、礼物动态或见面邀请时，通过浏览器推送服务提醒你。通知不显示正文，邮件照常发送。"}
      </p>
      {supported && setup && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className="btn-primary min-h-11 rounded-xl px-4 text-sm focus-ring"
            disabled={busy} onClick={() => void change()}>{active ? "关闭本机提醒" : "开启消息提醒"}</button>
          {active && <button type="button" className="btn-ghost min-h-11 rounded-xl px-3 text-sm focus-ring"
            disabled={busy} onClick={() => void change(true)}>发送测试提醒</button>}
        </div>
      )}
      {message && <p role="status" className="mt-2 text-sm text-ink-soft">{message}</p>}
    </div>
  );
}
