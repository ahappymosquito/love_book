"use client";

// Private cross-month search, previous years and recurring dates. Preserve a return trip in memory only.
import Link from "next/link";
import { CalendarHeart, ImageIcon, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { shanghaiDateKey } from "@/lib/dates";
import { canRevisit, eventDay, findMemories } from "@/lib/together";
import type { EventSummary } from "@/lib/types";
import { useAuthedBlobUrl } from "@/lib/use-authed-blob-url";
import { useAppStore } from "@/lib/store";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { BookPanel } from "./panel";
import { SpecialCalendar } from "./special-calendar";

type Tab = "search" | "past" | "calendar";
type Lookup = { tab: Tab; query: string; date: string; meeting: boolean; photos: boolean };
let returning: { owner: number; state: Lookup; page: number; month: string } | undefined;

export function PhotoThumb({ id, alt = "" }: { id: number; alt?: string }) {
  const { url, status } = useAuthedBlobUrl({ kind: "image-thumb", id });
  return url
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={url} alt={alt} className="h-full w-full rounded-[inherit] object-cover" />
    : <span className="grid h-full w-full place-items-center bg-peach/10 text-ink-muted" aria-label={status === "error" ? "照片暂时打不开" : "正在加载照片"}><ImageIcon size={18} /></span>;
}

export function BookLookup({ events, month, page, restore }: {
  events: EventSummary[] | null; month: string; page: number; restore: (month: string, page: number) => void;
}) {
  const today = shanghaiDateKey();
  const owner = useAppStore((state) => state.me?.user.id ?? -1);
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<Lookup>({ tab: "search", date: today, query: "", meeting: false, photos: false });
  const [limit, setLimit] = useState(30);
  const update = (value: Partial<Lookup>) => { setLimit(30); setState((s) => ({ ...s, ...value })); };
  useEffect(() => {
    if (!events || !returning) return;
    const previous = returning;
    returning = undefined;
    if (owner !== previous.owner) return;
    setState(previous.state);
    setOpen(true);
    restore(previous.month, previous.page);
  }, [events, owner, restore]);
  const past = state.tab === "past";
  const results = useMemo(() => !open || state.tab === "calendar" ? [] :
    findMemories(events ?? [], state.query, !past && state.meeting, !past && state.photos, past ? state.date : undefined),
  [events, state, open, past]);
  const hasToday = useMemo(() => (events ?? []).some((e) => canRevisit(e) && eventDay(e) < today && eventDay(e).slice(5) === today.slice(5)), [events, today]);
  const firstYears = useMemo(() => {
    const years = new Map<string, number>();
    for (const entry of events ?? []) {
      if (!canRevisit(entry)) continue;
      const day = eventDay(entry);
      const key = day.slice(5);
      years.set(key, Math.min(years.get(key) ?? Infinity, Number(day.slice(0, 4))));
    }
    return years;
  }, [events]);
  return <>
    <button type="button" aria-label="搜索手账和那年今天" title="搜索手账" className="focus-ring grid size-11 shrink-0 place-items-center rounded-full text-ink-soft hover:bg-peach/15"
      onClick={() => { update({ tab: "search" }); setOpen(true); }}><Search size={18} /></button>
    <button type="button" aria-label="纪念日历" title="纪念日历" className="focus-ring grid size-11 shrink-0 place-items-center rounded-full text-ink-soft hover:bg-peach/15"
      onClick={() => { update({ tab: "calendar" }); setOpen(true); }}><CalendarHeart size={19} /></button>
    {open && <BookPanel title="我们的时光" onClose={() => setOpen(false)}>
      <SegmentedControl<Tab> layoutId="book-lookup-tabs" ariaLabel="翻找手账" value={state.tab} onChange={(tab) => update({ tab })}
        className="mb-4 w-full" options={[
          { value: "search", label: "找小事" }, { value: "past", label: "那年今天" }, { value: "calendar", label: "纪念日历" },
        ]} />
      {state.tab === "calendar" ? <SpecialCalendar initial={today.slice(0, 7)} firstYears={firstYears}
        onLookBack={(date) => update({ tab: "past", date })} /> : <>
        {past ? <label className="block text-sm text-ink-soft">翻看往年同一天
          <input type="date" className="input-field mt-2 min-w-0" value={state.date} onChange={(e) => update({ date: e.target.value || today })} />
        </label> : <>
          <input type="search" aria-label="搜索手账" className="input-field" placeholder="搜标题、描述或见面名称" value={state.query} onChange={(e) => update({ query: e.target.value })} />
          <div className="flex flex-wrap items-center gap-4 py-1 text-sm text-ink-soft">
            <label className="inline-flex min-h-11 items-center gap-2"><input type="checkbox" checked={state.meeting} onChange={(e) => update({ meeting: e.target.checked })} />只看见面</label>
            <label className="inline-flex min-h-11 items-center gap-2"><input type="checkbox" checked={state.photos} onChange={(e) => update({ photos: e.target.checked })} />有照片</label>
          </div>
          {hasToday && !state.query && <button type="button" className="btn-ghost mb-2 w-full text-rose-deep" onClick={() => update({ tab: "past", date: today })}>那年今天，我们也写过一页 →</button>}
        </>}
        <p role="status" className="py-3 text-xs text-ink-muted">{!events ? "正在翻手账…" : results.length ? `找到 ${results.length} 件小事` :
          past ? "往年的这一天还没有留下记录。" : "没有找到，试试换个词。"}</p>
        {results.slice(0, limit).map((e) => <Link key={e.id} href={`/timeline/${e.id}`} prefetch={false}
          onClick={() => { returning = { state, owner, month, page }; }}
          className="focus-ring flex min-w-0 items-center gap-3 rounded-xl border-b border-line/60 px-1 py-3 hover:bg-peach/10">
          {e.preview_image && <span className="block size-16 shrink-0 overflow-hidden rounded-xl"><PhotoThumb id={e.preview_image.id} /></span>}
          <div className="min-w-0">
            <p className="truncate text-xs text-ink-muted">{eventDay(e)} {e.meeting_session?.title}</p>
            <h3 className="mt-1 break-words text-sm font-semibold">{e.title}</h3>
            {e.description && <p className="mt-1 line-clamp-2 break-words text-sm text-ink-soft">{e.description}</p>}
          </div>
        </Link>)}
        {results.length > limit && <button className="btn-ghost mt-3 w-full" onClick={() => setLimit(limit + 30)}>再翻一页</button>}
      </>}
    </BookPanel>}
  </>;
}
