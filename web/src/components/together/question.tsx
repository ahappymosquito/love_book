"use client";

// A daily prompt creates a shared, mutually locked entry only when the first answer is submitted.
import { useEffect, useState } from "react";
import { apiRequest } from "@/lib/api";
import type { EventDetail } from "@/lib/types";

type Question = { day: string; prompt: string; answered: boolean; event_id: number | null };

export function DailyQuestion({ onCreated }: { onCreated: (event: EventDetail) => void }) {
  const [q, setQuestion] = useState<Question>();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    setFailed(false);
    apiRequest<Question>("/together/question", { signal: abort.signal }).then(setQuestion)
      .catch(() => { if (!abort.signal.aborted) setFailed(true); });
    return () => abort.abort();
  }, [refresh]);
  if (failed) return <button type="button" className="btn-ghost" onClick={() => setRefresh(refresh + 1)}>重新取题</button>;
  if (!q) return <p role="status">正在翻开今天的问题…</p>;

  async function submit(day: Question) {
    if (busy) return;
    setBusy(true);
    try {
      const entry = day.answered
        ? await apiRequest<EventDetail>(`/events/${day.event_id}`)
        : await apiRequest<EventDetail>("/together/question", { method: "POST", json: { day: day.day, text: text.trim() } });
      onCreated(entry);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return <form className="mt-3 space-y-4" onSubmit={(e) => { e.preventDefault(); void submit(q); }}>
    <div className="rounded-2xl bg-peach/15 p-5">
      <p className="text-xs font-medium text-rose-deep">{q.day.replaceAll("-", " · ")}　今天一起答</p>
      <h1 className="scrapbook-hand mt-3 text-2xl font-semibold leading-relaxed">{q.prompt}</h1>
    </div>
    {!q.answered && <textarea aria-label="我的回答" className="input-field min-h-32 resize-y" value={text} required maxLength={1500}
      onChange={(e) => setText(e.target.value)} placeholder="我想起了…" />}
    <p className="text-sm text-ink-soft">{q.answered ? "你已经写下了今天的回答。" : "两个人都写下回答后，才能看到彼此写的内容。"}</p>
    <button className="btn-primary w-full" disabled={busy || (!q.answered && !text.trim())}>
      {busy ? "正在翻页…" : q.answered ? "翻到今天的回答" : "收进手账"}
    </button>
  </form>;
}
