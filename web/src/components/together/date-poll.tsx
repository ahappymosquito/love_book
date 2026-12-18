"use client";

// A couple can compare candidate weekends, add alternatives and confirm a mutual choice in the meeting editor.
import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarPlus, Check, ChevronDown, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { apiRequest, APIError, friendlyErrorMessage } from "@/lib/api";
import { rankedOptions, type DateOption, type Poll, type Vote } from "@/lib/together";
import { cn } from "@/lib/cn";
import type { MeetingSessionOut } from "@/lib/types";
import { MeetingEditorDialog } from "@/components/meeting-editor-dialog";
import { Preferences } from "./preferences";

const labels = { yes: "可以", maybe: "待定", no: "不行" } as const;
const blank = (): DateOption => ({ started_on: "", ended_on: "" });

function DateInputs({ dates, setDates, today }: { dates: DateOption[]; setDates: (next: DateOption[]) => void; today: string }) {
  return <div className="space-y-3">
    {dates.map((item, i) => <fieldset key={i} className="min-w-0">
      <legend className="flex w-full items-center justify-between pb-1 text-xs text-ink-muted">候选 {i + 1}
        {dates.length > 2 && <button type="button" className="focus-ring p-2" aria-label="移除候选日期" onClick={() => setDates(dates.filter((_, j) => i !== j))}><X size={16} /></button>}
      </legend>
      <div className="grid min-w-0 grid-cols-2 gap-2">
        {(["started_on", "ended_on"] as const).map((field) => <label key={field} className="min-w-0 text-xs text-ink-soft">
          {field === "started_on" ? "从" : "到"}
          <input type="date" className="input-field mt-1 min-w-0 max-w-full px-2 text-sm" value={item[field]}
            min={field === "started_on" ? today : item.started_on || today} onChange={(e) => {
              const next = { ...item, [field]: e.target.value };
              if (field === "started_on" && (!item.ended_on || item.ended_on === item.started_on || item.ended_on < next.started_on)) next.ended_on = next.started_on;
              setDates(dates.map((old, j) => i === j ? next : old));
            }} />
        </label>)}
      </div>
    </fieldset>)}
  </div>;
}

export function PlanExtras({ today, onSaved }: { today: string; onSaved: (meeting: MeetingSessionOut) => Promise<void> }) {
  const [poll, setPoll] = useState<Poll | null>(null);
  const [open, setOpen] = useState(false);
  const [dates, setDates] = useState<DateOption[]>([blank(), blank()]);
  const [adding, setAdding] = useState(false);
  const [cancel, setCancel] = useState(false);
  const [chosen, setChosen] = useState<{ option: DateOption; revision: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const serial = useRef(0);
  const invalidate = useCallback(() => { serial.current++; }, []);
  const reload = useCallback(async () => {
    const id = ++serial.current;
    try {
      const data = await apiRequest<Poll | null>("/together/poll", { silent: true });
      if (id !== serial.current) return;
      if (!data) {
        setAdding(false);
        setCancel(false);
        setDates((current) => current.length === 1 ? [blank(), blank()] : current);
      }
      setPoll(data);
      setError(false);
    } catch { if (id === serial.current) setError(true); }
  }, []);
  useEffect(() => {
    if (busy || chosen) return;
    const refresh = () => { if (!document.hidden) void reload(); };
    refresh();
    const timer = window.setInterval(refresh, 8000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      invalidate();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [reload, busy, chosen, invalidate]);

  async function change(path: string, method: string, json?: unknown) {
    serial.current++;
    setBusy(true);
    try {
      const updated = await apiRequest<Poll | null>(`/together/poll${path}`, { method, json, silent: true });
      setPoll(updated);
      setDates([blank(), blank()]);
      setAdding(false);
      setCancel(false);
    } catch (err) {
      toast.error(err instanceof APIError && err.status === 409 ? "对方刚刚更新了投票，请再选一次" : friendlyErrorMessage(err));
    } finally { setBusy(false); }
  }
  const options = poll ? rankedOptions(poll, today) : [];
  const valid = dates.every((d) => d.started_on >= today && d.started_on <= d.ended_on) &&
    new Set(dates.map((d) => d.started_on + d.ended_on)).size === dates.length &&
    !dates.some((d) => poll?.options.some((item) => item.started_on === d.started_on && item.ended_on === d.ended_on));
  const ready = options.filter((item) => item.ready).length;
  return <>
    <section className="content-surface mt-3 min-w-0 px-3 py-1 sm:px-5" aria-label="约会小帮手">
      <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-start gap-2 sm:grid-cols-2">
        <button type="button" className="focus-ring inline-flex min-h-11 items-center gap-2 rounded-xl px-1 text-sm font-semibold text-rose-deep"
          aria-expanded={open} onClick={() => { setOpen(!open); if (!open) void reload(); }}>
          <CalendarPlus size={17} />{poll ? ready ? `${ready} 个日期都可以` : "见面投票中" : "哪天见？"}<ChevronDown size={15} />
        </button>
        <Preferences />
      </div>
      {open && <div className="space-y-4 border-t border-line/70 py-4">
        {error && <button type="button" onClick={() => void reload()} className="btn-ghost">投票暂未同步，重新加载</button>}
        {poll && <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {options.map((option) => {
            const { index, ready, started_on, ended_on } = option;
            const other = poll.partner[index];
            return <div key={index} className={cn("min-w-0 rounded-2xl border p-3", ready ? "border-sage/60 bg-sage/10" : "border-line/70 bg-cream/40")}>
              <p className="break-words font-semibold">{started_on}{started_on !== ended_on && ` 至 ${ended_on}`}</p>
              <p className="my-2 text-xs text-ink-soft">对方{other ? `选了「${labels[other]}」` : "还没选"}{started_on < today && " · 已过期"}</p>
              <div className="grid grid-cols-3 gap-1" role="group" aria-label={`${started_on} 我的选择`}>
                {(Object.keys(labels) as Vote[]).map((choice) => <button key={choice} type="button" aria-pressed={poll.mine[index] === choice}
                  className={cn("focus-ring min-h-11 rounded-xl text-sm", poll.mine[index] === choice ? "bg-rose/15 font-semibold text-rose-deep" : "bg-surface-raised text-ink-soft")}
                  disabled={busy || started_on < today} onClick={() => void change("", "PUT", { revision: poll.revision, index, choice })}>{labels[choice]}</button>)}
              </div>
              {ready && <button type="button" className="btn-primary mt-3 w-full" disabled={busy}
                onClick={() => setChosen({ option: { started_on, ended_on }, revision: poll.revision })}><Check size={16} />定这次见面</button>}
            </div>;
          })}
        </div>}
        {(!poll || adding) && <div className="mx-auto max-w-xl space-y-3">
          <p className="text-sm text-ink-soft">{poll ? "再提一个方便的日子" : "挑两个或更多日子，一起选个都有空的周末。"}</p>
          <DateInputs dates={dates} setDates={setDates} today={today} />
          <div className="flex flex-wrap gap-2">
            {!poll && dates.length < 8 && <button type="button" className="btn-ghost" onClick={() => setDates([...dates, blank()])}><Plus size={16} />再加一个</button>}
            <button type="button" className="btn-primary" disabled={busy || !valid || (!poll && dates.length < 2)}
              onClick={() => void (poll ? change("/options", "POST", { ...dates[0], revision: poll.revision }) : change("", "POST", { options: dates }))}>
              {poll ? "加入候选" : "发起投票"}
            </button>
          </div>
        </div>}
        {poll && <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          {poll.options.length < 8 && <button type="button" className="btn-ghost" disabled={busy}
            onClick={() => { setAdding(!adding); setDates([blank()]); }}>{adding ? "收起" : "补一个日期"}</button>}
          <button type="button" disabled={busy} className="min-h-11 px-2 text-ink-soft" onClick={() => setCancel(!cancel)}>{cancel ? "先保留" : "结束投票"}</button>
          {cancel && <button type="button" disabled={busy} className="btn-ghost text-rose-deep" onClick={() => void change(`/${poll.revision}`, "DELETE")}>确认清除双方投票</button>}
        </div>}
      </div>}
    </section>
    {chosen && <MeetingEditorDialog open session={null} createDefaults={{ title: "我们的下一次见面", ...chosen.option }}
      pollRevision={chosen.revision} onOpenChange={(value) => { if (!value) setChosen(undefined); }}
      onSaved={async (meeting) => { setPoll(null); setOpen(false); await onSaved(meeting); }} onDeleted={() => {}} />}
  </>;
}
