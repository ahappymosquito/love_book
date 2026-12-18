"use client";

// One shared date, multiple visits. Authors can correct drafts before both partners' notes become one journal entry.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { BedDouble, Camera, Check, ImagePlus, MapPin, Pencil, Smile, Utensils, X } from "lucide-react";
import { toast } from "sonner";
import { apiRequest } from "@/lib/api";
import { cn } from "@/lib/cn";
import { diaryStats, prompts, type Diary, type DiaryNote, type Topic } from "@/lib/meeting-diary";
import { useAppStore } from "@/lib/store";
import type { TodoMeetingOut } from "@/lib/types";
import { useAuthedBlobUrl } from "@/lib/use-authed-blob-url";
import { BookPanel } from "./panel";
import { Preferences } from "./preferences";
import { SaveSpecialDay } from "./special-calendar";

const icons = { food: Utensils, play: MapPin, stay: BedDouble, mood: Smile, photo: Camera };
const topics = Object.keys(prompts) as Topic[];
const feelings = ["开心", "放松", "心动", "疲惫", "委屈", "舍不得"];

function Photo({ id, index }: { id: number; index: number }) {
  const { url, status } = useAuthedBlobUrl({ kind: "diary-thumb", id, index });
  return <span className="grid aspect-square w-20 place-items-center rounded-xl bg-cream bg-cover bg-center text-xs text-ink-soft"
    role="img" aria-label={`约会照片 ${index + 1}`} style={url ? { backgroundImage: `url(${url})` } : {}}>
    {status === "error" ? "暂时无图" : null}
  </span>;
}

function Preview({ file, remove }: { file: File; remove: () => void }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const source = URL.createObjectURL(file);
    setUrl(source);
    return () => URL.revokeObjectURL(source);
  }, [file]);
  return <button type="button" className="focus-ring flex size-20 justify-end rounded-xl bg-cream bg-cover bg-center"
    style={url ? { backgroundImage: `url(${url})` } : {}} aria-label={`移除 ${file.name}`} onClick={remove}>
    <span className="m-1 rounded-full bg-cream p-1"><X size={15} /></span>
  </button>;
}

function EditNote({ note, path, firstDay, lastDay, onSaved, onClose }: {
  note: DiaryNote; path: string; firstDay: string; lastDay: string;
  onSaved: (next: Diary) => void; onClose: () => void;
}) {
  const [body, setBody] = useState(note.body);
  const [mood, setMood] = useState(note.mood);
  const [day, setDay] = useState(note.day);
  const [topic, setTopic] = useState<Topic>(note.topic);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  async function submit() {
    if (busy) return;
    setBusy(true);
    try {
      const next = await apiRequest<Diary>(`${path}/notes/${note.id}`, removing ? { method: "DELETE" } :
        { method: "PATCH", json: { day, topic, body, mood } });
      onSaved(next);
    } catch { /* Keep unsaved changes visible on failure. */ }
    finally { setBusy(false); }
  }
  return <BookPanel title={removing ? "删除这段记录？" : "修改这一段"} onClose={() => { if (!busy) onClose(); }}>
    <fieldset disabled={busy} className="min-w-0 space-y-4">
      {removing ? <p className="text-sm leading-6">这段文字和随附的照片会一起删除，其他片段会保留。</p> : <>
        <label className="block text-sm">主题
          <select className="input-field mt-1 w-full" value={topic} onChange={(e) => setTopic(e.target.value as Topic)}>
            {topics.map((key) => <option key={key} value={key}>{prompts[key][0]}</option>)}
          </select>
        </label>
        <label className="block text-sm">日期
          <input type="date" className="input-field mt-1 min-w-0 max-w-full" min={firstDay} max={lastDay} value={day} onChange={(e) => setDay(e.target.value)} />
        </label>
        <textarea className="input-field w-full" aria-label="片段内容" value={body} rows={4} maxLength={1500} onChange={(e) => setBody(e.target.value)} />
        <label className="block text-sm">心情
          <input className="input-field mt-1" value={mood} maxLength={20} onChange={(e) => setMood(e.target.value)} />
        </label>
        {!!note.photo_count && <p className="text-xs text-ink-soft">保留原来的 {note.photo_count} 张照片。</p>}
      </>}
      <div className="flex flex-wrap justify-between gap-2">
        <button type="button" className="btn-ghost px-4 text-rose-deep" onClick={() => setRemoving(!removing)}>{removing ? "返回修改" : "删除这一段"}</button>
        <button type="button" className="btn-primary px-5" disabled={busy || (!removing && (!day || !(body.trim() || mood.trim() || note.photo_count)))}
          onClick={() => void submit()}>{removing ? "确认删除" : "保存修改"}</button>
      </div>
    </fieldset>
  </BookPanel>;
}

interface Props {
  meeting: TodoMeetingOut;
  meetings: TodoMeetingOut[];
  today: string;
  names: Map<number, string>;
  onSelect: (id: number) => void;
  onEdit: () => void;
  onPlan: () => void;
  onDirty: (dirty: boolean) => void;
}

export function MeetingDiary({ meeting, meetings, today, names, onSelect, onEdit, onPlan, onDirty }: Props) {
  const router = useRouter();
  const owner = useAppStore((state) => state.me?.user.id);
  const [editing, setEditing] = useState<DiaryNote>();
  const path = `/meeting-diary/${meeting.id}`;
  const lastDay = today < meeting.ended_on ? today : meeting.ended_on;
  const [day, setDay] = useState(lastDay);
  const [topic, setTopic] = useState<Topic>("food");
  const [body, setBody] = useState("");
  const [mood, setMood] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const [diary, setDiary] = useState<Diary>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const sequence = useRef(0);
  const request = useRef("");
  const dirty = Boolean(body.trim() || mood || photos.length);
  const notes = diary?.notes ?? [];
  const stats = diaryStats(notes);
  const future = today < meeting.started_on;

  useEffect(() => {
    onDirty(dirty);
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => { window.removeEventListener("beforeunload", warn); onDirty(false); };
  }, [dirty, onDirty]);

  useEffect(() => {
    if (day < meeting.started_on || day > lastDay) setDay(lastDay);
  }, [day, lastDay, meeting.started_on]);

  const refresh = useCallback(async () => {
    if (document.hidden || busy || confirm || editing || future) return;
    const serial = ++sequence.current;
    try {
      const result = await apiRequest<Diary>(path, { silent: true });
      if (serial === sequence.current) { setDiary(result); setFailed(false); }
    } catch { if (serial === sequence.current) setFailed(true); }
  }, [path, busy, confirm, editing, future]);
  useEffect(() => {
    void refresh();
    const invalidate = () => { sequence.current += 1; };
    const timer = window.setInterval(refresh, 8000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      invalidate();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [refresh, meeting.started_on, meeting.ended_on]);

  async function write(publish: boolean) {
    if (busy || (publish ? dirty || !stats.pending : !dirty)) return;
    setBusy(true);
    sequence.current++;
    const data = new FormData();
    if (!publish) {
      if (!request.current) request.current = Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
      for (const [key, value] of Object.entries({ day, topic, body, mood, request_id: request.current })) data.set(key, value);
      photos.forEach((file) => data.append("photos", file));
    }
    try {
      const result = await apiRequest<Diary>(path + (publish ? "/publish" : "/notes"), {
        method: "POST", body: publish ? undefined : data,
      });
      setDiary(result);
      setFailed(false);
      setConfirm(false);
      if (publish) {
        if (result.summary_id) router.push(`/timeline/${result.summary_id}`);
        return;
      }
      request.current = "";
      setBody(""); setMood(""); setPhotos([]);
      setTopic(topics.find((key) => !diaryStats(result.notes).topics.has(key)) ?? "play");
      toast.success("这段记好了，随时可以接着写");
    } catch { /* Keep the draft and idempotency key until an edit or successful save. */ }
    finally { setBusy(false); }
  }

  return <div className="min-w-0 space-y-4">
    <section className="content-surface flex min-w-0 flex-wrap items-center justify-between gap-3 p-5">
      <div className="min-w-0 flex-1 basis-60">
        <button type="button" disabled={busy} className="focus-ring inline-flex max-w-full items-center gap-2 rounded-md text-left" onClick={onEdit}>
          <h2 className="break-words font-display text-xl font-semibold sm:text-2xl">{meeting.title}</h2>
          <Pencil size={15} className="shrink-0 text-ink-muted" />
        </button>
        <p className="mt-1 text-sm text-ink-soft">{meeting.started_on}{meeting.started_on !== meeting.ended_on && ` 至 ${meeting.ended_on}`}</p>
        <SaveSpecialDay title={meeting.title} source={{ meeting_id: meeting.id }} />
      </div>
      {meetings.length > 1 && <label className="block w-full min-w-0 text-xs text-ink-soft sm:w-72">切换见面
        <select className="input-field mt-1 w-full min-w-0 max-w-full truncate" value={meeting.id} disabled={busy}
          onChange={(e) => onSelect(Number(e.target.value))}>
          {[...meetings].reverse().map((entry) => <option key={entry.id} value={entry.id}>{entry.started_on} · {entry.title}</option>)}
        </select>
      </label>}
    </section>
    {future ? <section className="content-surface space-y-4 p-6 text-center">
      <p>见面那天，就能从这里开始记了。</p>
      <button type="button" className="btn-primary px-5" onClick={onPlan}>先排一排行程</button>
    </section> : <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1.04fr)_minmax(0,1fr)]">
      <section className="content-surface min-w-0 p-4 sm:p-6">
        <h3 className="font-display text-lg font-semibold">这次见面，想先记点什么？</h3>
        <p className="mb-4 mt-1 text-sm leading-6 text-ink-soft">每次选一个想写的，想起什么再回来补。两个人都能看到。</p>
        <fieldset disabled={busy} className="min-w-0 space-y-4" onChange={() => { request.current = ""; }}>
          <div className="flex flex-wrap gap-2" role="group" aria-label="选择记录主题">
            {topics.map((key) => {
              const Icon = icons[key];
              return <button key={key} type="button" aria-pressed={key === topic}
                className={cn("focus-ring inline-flex min-h-11 items-center gap-1.5 rounded-2xl border px-3 text-sm",
                  key === topic ? "border-rose/50 bg-rose/15 font-semibold text-rose-deep" : "border-line/70 bg-cream/50 text-ink-soft")}
                onClick={() => { request.current = ""; setTopic(key); }}>
                <Icon size={16} />{prompts[key][0]}{stats.topics.has(key) && <Check size={13} aria-label="已记录" />}
              </button>;
            })}
          </div>
          {lastDay > meeting.started_on && <label className="block text-sm">发生在哪天
            <input className="input-field mt-1 block w-full min-w-0 max-w-full" type="date" min={meeting.started_on} max={lastDay}
              value={day} onChange={(e) => setDay(e.target.value)} />
          </label>}
          <textarea aria-label={prompts[topic][0]} className="input-field block w-full resize-y leading-7" rows={4} maxLength={1500}
            value={body} placeholder={prompts[topic][1]} onChange={(e) => setBody(e.target.value)} />
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="选填当时的心情">
            {feelings.map((value) => <button type="button" key={value} aria-pressed={value === mood}
              onClick={() => { request.current = ""; setMood(value === mood ? "" : value); }}
              className={cn("focus-ring min-h-10 rounded-full px-3 text-sm", value === mood ? "bg-peach/45 font-semibold text-ink" : "bg-cream text-ink-soft")}>{value}</button>)}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {photos.map((file, i) => <Preview key={i} file={file} remove={() => { request.current = ""; setPhotos(photos.filter((_, j) => j !== i)); }} />)}
            {photos.length < 6 && <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-dashed border-line px-3 text-sm text-ink-soft focus-within:ring-2">
              <ImagePlus size={18} />添照片 · {photos.length}/6
              <input type="file" accept="image/*" multiple className="sr-only" onChange={(e) => {
                const files = [...photos, ...Array.from(e.target.files ?? [])];
                if (files.length > 6) toast.info("一次最多放六张，其余照片可以下一段再加");
                setPhotos(files.slice(0, 6)); e.target.value = "";
              }} />
            </label>}
          </div>
          <button type="button" disabled={!dirty || !day || busy} className="btn-primary min-h-11 w-full" onClick={() => void write(false)}>
            {busy && !confirm ? "保存中…" : "保存这一段"}
          </button>
        </fieldset>
        {topic === "food" && <div className="mt-2"><Preferences /></div>}
      </section>
      <section className="content-surface min-w-0 p-4 sm:p-6">
        <h3 className="scrapbook-hand text-xl font-bold">我们的约会</h3>
        <p className="mt-1 text-sm text-ink-soft">{notes.length} 段回忆 · {stats.pictures} 张照片</p>
        {failed && <button className="btn-ghost mt-3" type="button" onClick={() => void refresh()}>暂时没同步上，点这里再试</button>}
        {!failed && !notes.length && <p className="my-5 rounded-2xl bg-cream/70 p-5 text-sm leading-7 text-ink-soft">
          {diary ? "先留下一段吧。等这次约会告一段落，就能把两个人写的内容合成一篇手账。" : "正在翻开这次约会…"}</p>}
        {diary?.summary_id && <Link className="mt-3 inline-flex min-h-11 items-center text-sm text-rose-deep underline" href={`/timeline/${diary.summary_id}`}>去手账看看</Link>}
        {stats.pending > 0 && <div className="my-4 space-y-2">
          <button className="btn-primary min-h-11 w-full" type="button" disabled={busy || dirty || failed} onClick={() => setConfirm(true)}>
            {diary?.summary_id ? "补进这次见面" : "汇总进手账"} · {stats.pending} 段
          </button>
          {dirty && <p className="text-xs text-ink-soft">先保存正在写的这一段，再一起汇总。</p>}
        </div>}
        <ol className="mt-2 divide-y divide-line/60">
          {notes.map((note) => <li key={note.id} className="min-w-0 space-y-2 py-4">
            <div className="flex flex-wrap items-baseline gap-2 text-xs text-ink-soft">
              <span>{note.day}</span><span className="max-w-full break-words">{names.get(note.author_id)}</span>
              <strong className="text-sm text-ink">{prompts[note.topic][0]}</strong>
              {note.summary_id && <span className="ml-auto">已汇总</span>}
              {!note.summary_id && note.author_id === owner && <button type="button" disabled={busy} onClick={() => setEditing(note)}
                className="focus-ring ml-auto min-h-11 rounded-xl px-2 text-rose-deep">修改</button>}
            </div>
            {note.body && <p className="whitespace-pre-wrap break-words text-sm leading-7">{note.body}</p>}
            {note.mood && <span className="inline-block rounded-full bg-peach/30 px-3 py-1 text-xs">{note.mood}</span>}
            {!!note.photo_count && <div className="flex flex-wrap gap-2">
              {Array.from({ length: note.photo_count }, (_, i) => <Photo key={i} id={note.id} index={i} />)}
            </div>}
          </li>)}
        </ol>
      </section>
    </div>}
    {editing && <EditNote note={editing} path={path} firstDay={meeting.started_on} lastDay={lastDay}
      onSaved={(next) => { setDiary(next); setEditing(undefined); }} onClose={() => setEditing(undefined)} />}
    {confirm && <BookPanel title="收进这次见面" onClose={() => { if (!busy) setConfirm(false); }}>
      <p className="break-words text-base font-semibold">{meeting.title}</p>
      <p className="my-4 text-sm leading-7 text-ink-soft">把两个人还没汇总的文字、心情和照片{diary?.summary_id ? "补到原来的那一篇" : "合成一篇手账"}。之后还能继续补写。</p>
      <button type="button" disabled={busy} className="btn-primary min-h-11 w-full" onClick={() => void write(true)}>{busy ? "整理中…" : "确认汇总"}</button>
    </BookPanel>}
  </div>;
}
