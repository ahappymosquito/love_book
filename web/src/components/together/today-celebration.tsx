"use client";

// Combine today's personal reminders and registered festival surprises. Yield to existing dialogs and recheck at Beijing midnight.
import Link from "next/link";
import { useEffect, useState } from "react";
import { CalendarHeart } from "lucide-react";
import { apiRequest } from "@/lib/api";
import { reminderKey, remindersFor, reminderStamp } from "@/lib/celebrations";
import { shanghaiDateKey } from "@/lib/dates";
import { useAppStore } from "@/lib/store";
import type { SpecialDay } from "@/lib/together";
import { festivalSurprises, surpriseNames } from "./festival-surprises";
import { BookPanel } from "./panel";

const seen = new Map<string, string>();
type Notice = { key: string; stamp: string; items: SpecialDay[] };

export function useCelebration() {
  const me = useAppStore((s) => s.me);
  const creating = useAppStore((s) => s.createWindowPhase !== "closed");
  const [notice, setNotice] = useState<Notice>();
  const [ready, setReady] = useState(false);
  const [clear, setClear] = useState(false);
  const key = me ? reminderKey(me.pair_id, me.user.id) : "";
  useEffect(() => {
    if (!key) return;
    let abort: AbortController | undefined;
    let lastDay = "";
    function check(force = false) {
      if (document.hidden) return;
      const day = shanghaiDateKey();
      if (!force && lastDay === day) return;
      if (day !== lastDay) { setNotice(undefined); setReady(false); }
      lastDay = day;
      abort?.abort();
      abort = new AbortController();
      const { signal } = abort;
      apiRequest<SpecialDay[]>(`/together/days?year=${day.slice(0, 4)}&on_day=${day}`, { signal, silent: true })
        .then((result) => {
          if (signal.aborted) return;
          const items = remindersFor(result, day, surpriseNames);
          const stamp = reminderStamp(day, items);
          let handled = seen.get(key) === stamp;
          try { handled ||= window.localStorage.getItem(key) === stamp; } catch { /* In-memory fallback. */ }
          setNotice(items.length && !handled ? { key, stamp, items } : undefined);
        })
        .catch(() => { if (!signal.aborted) lastDay = ""; })
        .finally(() => { if (!signal.aborted) setReady(true); });
    }
    check();
    const refresh = () => check(true);
    const timer = window.setInterval(() => check(), 30_000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("love-book:dates-changed", refresh);
    return () => {
      abort?.abort();
      window.clearInterval(timer);
      window.removeEventListener("love-book:dates-changed", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [key]);

  useEffect(() => {
    if (!notice || creating) { setClear(false); return; }
    // Check again after the calendar, a draft form or a restored search result closes.
    const observer = new MutationObserver(showIfFree);
    function showIfFree() {
      if (!document.querySelector('[role="dialog"]:not([aria-label="周期记录提醒"])')) {
        observer.disconnect();
        setClear(true);
      }
    }
    observer.observe(document.body, { childList: true, subtree: true });
    showIfFree();
    return () => observer.disconnect();
  }, [notice, creating]);

  function dismiss() {
    if (!notice) return;
    seen.set(notice.key, notice.stamp);
    try { window.localStorage.setItem(notice.key, notice.stamp); } catch { /* In-memory fallback. */ }
    setNotice(undefined);
    setClear(false);
  }
  return {
    items: !creating && clear && notice?.key === key ? notice.items : null,
    canPrompt: ready && !notice && !creating,
    dismiss,
  };
}

export function CelebrationCard({ items, onClose }: { items: SpecialDay[]; onClose: () => void }) {
  return <BookPanel title="今天的特别日子" onClose={onClose}>
    <div className="space-y-4 text-center">
      <time className="inline-flex items-center gap-2 text-sm text-ink-soft" dateTime={items[0].day}>
        <CalendarHeart size={17} />{items[0].day.replaceAll("-", " · ")}
      </time>
      {items.map((item, i) => {
        const Surprise = item.kind === "festival" ? festivalSurprises.get(item.label) : undefined;
        const years = item.original ? Number(item.day.slice(0, 4)) - Number(item.original.slice(0, 4)) : 0;
        return <section className="space-y-3" key={i}>
          <h3 className="break-words font-display text-xl font-bold text-rose-deep">{item.label}</h3>
          {item.kind === "custom" && <p className="text-sm text-ink-soft">{years ? `从 ${item.original} 到今天，已经 ${years} 年了。` : "从今天起，年年都记得。"}</p>}
          {item.kind === "birthday" && <p className="scrapbook-hand text-xl">生日快乐，新的一岁也一起过。</p>}
          {(item.kind === "year" || item.kind === "hundred") && <p className="text-sm text-ink-soft">想想第一次见面，最先记起的是什么？</p>}
          {item.event_id && <Link className="inline-block py-2 text-sm text-rose-deep underline" href={`/timeline/${item.event_id}`} onClick={onClose}>翻回那一页</Link>}
          {item.meeting_id && <Link className="inline-block py-2 text-sm text-rose-deep underline" href={`/todo?meeting=${item.meeting_id}`} onClick={onClose}>翻看那次约会</Link>}
          {Surprise && <Surprise />}
        </section>;
      })}
      <button type="button" className="btn-primary min-h-11 w-full" onClick={onClose}>记在心里了</button>
    </div>
  </BookPanel>;
}
