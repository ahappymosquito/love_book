"use client";

// Shared date calendar with recurrence rules, editable keepsakes and same-day surprise replay.
import Link from "next/link";
import { useEffect, useState } from "react";
import { CalendarHeart, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { toast } from "sonner";
import { APIError, apiRequest, friendlyErrorMessage } from "@/lib/api";
import { shanghaiDateKey } from "@/lib/dates";
import { daysInMonth, shiftMonthKey } from "@/lib/journal-book";
import type { SpecialDay } from "@/lib/together";
import { cn } from "@/lib/cn";
import { BookPanel } from "./panel";
import { remindersFor } from "@/lib/celebrations";
import { surpriseNames } from "./festival-surprises";
import { CelebrationCard } from "./today-celebration";

type Source = { event_id: number } | { meeting_id: number };
const path = "/together/days";

function DayForm({ title, source, day, done }: { title: string; source?: Source; day?: string; done: (item: SpecialDay) => void }) {
  const [label, setLabel] = useState(title.slice(0, 60));
  const [date, setDate] = useState(day ?? shanghaiDateKey());
  const [busy, setBusy] = useState(false);
  async function submit() {
    if (busy) return;
    setBusy(true);
    try {
      const saved = await apiRequest<SpecialDay>(path, {
        method: "POST", json: { label: label.trim(), ...(source ?? { day: date }) }, silent: true,
      });
      toast.success("已记进纪念日历");
      window.dispatchEvent(new Event("love-book:dates-changed"));
      done(saved);
    } catch (error) {
      toast.error(error instanceof APIError && error.status === 409 ? "请在纪念日历查看已保存的日子，或确认原记录已解锁" : friendlyErrorMessage(error));
    } finally { setBusy(false); }
  }
  return <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
    <label className="block text-sm">纪念日名称
      <input required maxLength={60} className="input-field mt-1" placeholder="第一次一起看海" value={label} onChange={(e) => setLabel(e.target.value)} />
    </label>
    {!source && <label className="block min-w-0 text-sm">最初的日子
      <input className="input-field mt-1 min-w-0" type="date" min="1901-01-01" max="2099-12-31" required value={date} onChange={(e) => setDate(e.target.value)} />
    </label>}
    <p className="text-xs text-ink-soft">每年在这一天，两个人都能在纪念日历里看到。</p>
    <button className="btn-primary w-full" disabled={busy || !label.trim() || !date}>记住这一天</button>
  </form>;
}

export function SaveSpecialDay({ title, source }: { title: string; source: Source }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="focus-ring mt-1 inline-flex min-h-10 items-center gap-1 rounded-full px-1 text-xs font-medium text-rose-deep"
      onClick={() => setOpen(true)}><CalendarHeart size={15} />设为纪念日</button>
    {open && <BookPanel title="每年都记得" onClose={() => setOpen(false)}>
      <DayForm title={title} source={source} done={() => setOpen(false)} />
    </BookPanel>}
  </>;
}

function DayRow({ item, today, reload }: { item: SpecialDay; today: string; reload: () => void }) {
  const [edit, setEdit] = useState(false);
  const [remove, setRemove] = useState(false);
  const [label, setLabel] = useState(item.label);
  const [busy, setBusy] = useState(false);
  const distance = (Date.parse(item.day) - Date.parse(today)) / 86400000;
  async function update(deleting: boolean) {
    if (busy) return;
    setBusy(true);
    try {
      await apiRequest(`${path}/${item.id}`, deleting ? { method: "DELETE" } : { method: "PATCH", json: { label } });
      setEdit(false);
      window.dispatchEvent(new Event("love-book:dates-changed"));
      reload();
    } catch { /* Keep the editor open on failure. */ }
    finally { setBusy(false); }
  }
  return <li className="min-w-0 border-b border-line/60 py-2.5 last:border-0">
    <div className="flex min-w-0 items-center gap-3">
      <time dateTime={item.day} className="w-12 shrink-0 text-sm tabular-nums text-ink-muted">{item.day.slice(5).replace("-", ".")}</time>
      <div className="min-w-0 flex-1">
        <p className="break-words text-sm font-semibold">{item.label}</p>
        {item.original && <p className="text-xs text-ink-muted">从 {item.original} 起</p>}
        {item.event_id && <Link className="text-xs text-rose-deep underline" href={`/timeline/${item.event_id}`}>回到那一页</Link>}
        {item.meeting_id && <Link className="text-xs text-rose-deep underline" href={`/journal?scope=meeting&meeting_id=${item.meeting_id}`}>翻看这次见面</Link>}
      </div>
      <span className={cn("shrink-0 text-xs", distance < 0 ? "text-ink-muted" : "font-semibold text-rose-deep")}>
        {distance === 0 ? "今天" : distance < 0 ? `${-distance} 天前` : `还有 ${distance} 天`}
      </span>
      {item.id && <button type="button" className="focus-ring min-h-11 text-xs text-ink-soft"
        onClick={() => { setEdit(!edit); setLabel(item.label); setRemove(false); }}>{edit ? "收起" : "编辑"}</button>}
    </div>
    {edit && <div className="mt-2 flex flex-wrap gap-2">
      <input aria-label="改纪念日名称" className="input-field" maxLength={60} value={label} onChange={(e) => setLabel(e.target.value)} />
      <button type="button" className="btn-primary" disabled={!label.trim() || busy} onClick={() => void update(false)}>保存</button>
      <button type="button" className="btn-ghost" disabled={busy} onClick={() => remove ? void update(true) : setRemove(true)}>{remove ? "确认取消纪念" : "取消纪念日"}</button>
    </div>}
  </li>;
}

export function SpecialCalendar({ initial, onLookBack, firstYears }: {
  initial: string; onLookBack: (day: string) => void; firstYears: Map<string, number>;
}) {
  const today = shanghaiDateKey();
  const [month, setMonth] = useState(initial);
  const [items, setItems] = useState<SpecialDay[]>([]);
  const [adding, setAdding] = useState(false);
  const [reload, setReload] = useState(0);
  const [status, setStatus] = useState<"loading" | "failed" | "ready">("loading");
  const [selected, setSelected] = useState("");
  const [onlyOurs, setOnlyOurs] = useState(false);
  const [replay, setReplay] = useState(false);
  const reminders = remindersFor(items, today, surpriseNames);
  const year = Number(month.slice(0, 4));
  useEffect(() => {
    const abort = new AbortController();
    setStatus("loading");
    apiRequest<SpecialDay[]>(`${path}?year=${year}`, { signal: abort.signal, silent: true })
      .then((result) => { if (!abort.signal.aborted) { setItems(result); setStatus("ready"); } })
      .catch(() => { if (!abort.signal.aborted) setStatus("failed"); });
    return () => abort.abort();
  }, [year, reload]);
  function move(next: string) {
    setMonth(next);
    setSelected("");
    setAdding(false);
  }
  const days = items.filter((item) => item.day.startsWith(month) && (!onlyOurs || item.kind !== "festival"));
  const offset = (new Date(month + "-01T00:00:00Z").getUTCDay() + 6) % 7;
  return <div className="space-y-3">
    <details className="rounded-2xl bg-cream/70 px-4 py-3 text-sm leading-6 text-ink-soft">
      <summary className="cursor-pointer font-medium text-ink">纪念日怎么算？</summary>
      <ul className="mt-2 list-disc space-y-1 pl-4">
        <li>按北京时间，恋爱开始当天是第 1 天。每 100 天、第 520 天和第 1314 天都纪念。</li>
        <li>每过 7 天满一周。每月同号满一个月，缺少这一天就跳过。满 12 个月时只记周年。</li>
        <li>生日、周年和自定义日期每年同月同日纪念，2 月 29 日遇平年提前到 2 月 28 日。见面取首日，小事取发生日。</li>
        <li>首页当天合并提醒生日、自定义纪念日、百天、520 天、1314 天、周年和特别节日。关闭后，同一账号在这台浏览器上当天不再重复提醒，新增纪念日除外。</li>
        <li>特别节日包括{surpriseNames.join("、")}。整周、整月和其他节日可以在日历里查看。</li>
      </ul>
    </details>
    {status === "ready" && reminders.length > 0 && <button type="button" className="btn-ghost min-h-11 w-full text-rose-deep"
      onClick={() => setReplay(true)}>重看今天的惊喜</button>}
    {replay && reminders.length > 0 && <CelebrationCard items={reminders} onClose={() => setReplay(false)} />}
    <div className="flex items-center justify-between">
      <button className="focus-ring grid size-11 place-items-center rounded-full" disabled={month <= "1901-01"} aria-label="上个月" onClick={() => move(shiftMonthKey(month, -1))}><ChevronLeft size={18} /></button>
      <label className="relative min-w-0 font-semibold">{year} 年 {Number(month.slice(-2))} 月
        <input type="month" value={month} min="1901-01" max="2099-12" aria-label="选择纪念月份" className="absolute inset-0 h-full w-full opacity-0"
          onChange={(e) => { if (e.target.value >= "1901-01" && e.target.value <= "2099-12") move(e.target.value); }} />
      </label>
      <button className="focus-ring grid size-11 place-items-center rounded-full" disabled={month >= "2099-12"} aria-label="下个月" onClick={() => move(shiftMonthKey(month, 1))}><ChevronRight size={18} /></button>
    </div>
    {status === "failed" && <button type="button" className="btn-ghost" onClick={() => setReload(reload + 1)}>重新读取日历</button>}
    {status === "loading" && <p role="status">正在翻日历…</p>}
    {status === "ready" && <>
      <div className="grid grid-cols-7 gap-y-1 rounded-2xl bg-cream/70 p-2 text-center">
        {Array.from("一二三四五六日", (d) => <span className="pb-1 text-xs text-ink-muted" key={d}>{d}</span>)}
        {Array.from({ length: offset }, (_, i) => <span key={i} />)}
        {Array.from({ length: daysInMonth(month) }, (_, i) => {
          const key = `${month}-${String(i + 1).padStart(2, "0")}`;
          const matches = days.filter((d) => d.day === key);
          const label = matches.map((d) => d.label).join("、");
          return <button key={key} type="button" aria-pressed={selected === key} title={label} aria-label={`${key} ${label}`}
            className={cn("focus-ring flex min-h-11 min-w-0 flex-col items-center justify-center gap-1 rounded-xl text-sm",
              selected === key ? "bg-rose/20 font-bold text-rose-deep" : key === today && "bg-peach/25 font-semibold")}
            onClick={() => setSelected(selected === key ? "" : key)}>
            {i + 1}<span className={cn("size-1.5 rounded-full", matches.length && (matches.some((d) => d.kind !== "week" && d.kind !== "festival") ? "bg-rose" : "bg-sage"))} />
          </button>;
        })}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <label className="inline-flex min-h-11 items-center gap-1.5"><input type="checkbox" checked={onlyOurs} onChange={(e) => setOnlyOurs(e.target.checked)} />只看我们的日子</label>
        <button className="min-h-11 text-ink-soft" onClick={() => move(today.slice(0, 7))}>本月</button>
        <button className="inline-flex min-h-11 items-center font-medium text-rose-deep" onClick={() => setAdding(!adding)}><Plus size={15} />{adding ? "收起" : "纪念日"}</button>
      </div>
      {adding && <DayForm key={selected} title="" day={selected || (month === today.slice(0, 7) ? today : month + "-01")}
        done={(item) => { move(item.day.slice(0, 7)); setSelected(item.day); setReload(reload + 1); }} />}
      {selected && <div className="flex items-center justify-between text-sm">
        <button type="button" className="btn-ghost" onClick={() => setSelected("")}>查看整月</button>
        {(firstYears.get(selected.slice(5)) ?? Infinity) < year && <button type="button" className="btn-ghost" onClick={() => onLookBack(selected)}>翻看往年这一天</button>}
      </div>}
      <ul>{days.filter((d) => !selected || d.day === selected).map((item) =>
        <DayRow key={`${item.kind}-${item.day}-${item.id ?? item.label}`} item={item} today={today} reload={() => setReload(reload + 1)} />)}</ul>
      {selected && !days.some((d) => d.day === selected) && <p className="text-sm text-ink-muted">这天还没有特别的记号。</p>}
      <Link href="/us" className="inline-flex min-h-11 items-center text-sm text-rose-deep underline">去我们的档案填写生日</Link>
    </>}
  </div>;
}
