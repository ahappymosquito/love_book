"use client";

// Collaborative annual photo editor with per-month choices, revision checks, sandboxed preview and bounded PNG export.
import { useEffect, useRef, useState } from "react";
import { Album, ChevronLeft, ChevronRight, Download, Share2 } from "lucide-react";
import { toast } from "sonner";
import { apiRequest, APIError, friendlyErrorMessage } from "@/lib/api";
import { shanghaiDateKey } from "@/lib/dates";
import { collectJournalAssets } from "@/lib/journal-assets";
import { canShareFiles, downloadFiles, exportJournalFiles, shareFiles } from "@/lib/journal-export";
import { renderJournalDocument } from "@/lib/journal-render";
import type { JournalMonth } from "@/lib/journal-types";
import { initialPicks, photosForMonth, selectedJournal, type Picks, type Selection, type Yearbook } from "@/lib/together";
import { PhotoThumb } from "./book-lookup";
import { BookPanel } from "./panel";

export function YearbookButton() {
  const [open, setOpen] = useState(false);
  return <>
    <button className="focus-ring inline-flex min-h-11 items-center gap-1.5 rounded-full px-2 text-sm font-medium text-rose-deep hover:bg-rose/10"
      onClick={() => setOpen(true)}><Album size={18} />年度回忆录</button>
    {open && <AnnualEditor close={() => setOpen(false)} />}
  </>;
}

function MonthPicker({ month, pick, change }: { month: JournalMonth; pick: Selection; change: (pick: Selection) => void }) {
  const photos = photosForMonth(month);
  const index = photos.findIndex(({ image }) => image.id === pick.image_id);
  const current = photos[index];
  const select = (i: number) => {
    const next = photos[(i + photos.length) % photos.length];
    change({ image_id: next.image.id, caption: next.entry.title.slice(0, 100) });
  };
  return <section className="min-w-0 rounded-2xl border border-line/70 bg-surface-raised p-3">
    <div className="flex items-center justify-between gap-2">
      <h3 className="scrapbook-hand font-semibold">{month.label}</h3>
      <button type="button" className="focus-ring min-h-11 text-xs text-rose-deep" onClick={() => current ? change({ image_id: null, caption: "" }) : select(0)}>
        {current ? "跳过这个月" : "放回相册"}
      </button>
    </div>
    {current && <>
      <div className="aspect-[4/3] overflow-hidden rounded-xl bg-cream"><PhotoThumb id={current.image.id} alt={current.entry.title} /></div>
      <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
        <button className="focus-ring grid size-11 place-items-center rounded-full" aria-label="上一张照片" disabled={photos.length < 2} onClick={() => select(index - 1)}><ChevronLeft size={16} /></button>
        {index + 1} / {photos.length}
        <button className="focus-ring grid size-11 place-items-center rounded-full" aria-label="下一张照片" disabled={photos.length < 2} onClick={() => select(index + 1)}><ChevronRight size={16} /></button>
      </div>
      <textarea rows={2} className="input-field resize-y text-sm" value={pick.caption} maxLength={100} aria-label={month.label + "的图注"}
        placeholder="想为这张照片留一句什么话？" onChange={(e) => change({ ...pick, caption: e.target.value })} />
    </>}
  </section>;
}

function AnnualEditor({ close }: { close: () => void }) {
  const currentYear = Number(shanghaiDateKey().slice(0, 4));
  const [year, setYear] = useState(currentYear);
  const [loaded, setLoaded] = useState<Yearbook>();
  const [picks, setPicks] = useState<Picks>({});
  const [dirty, setDirty] = useState(false);
  const [reload, setReload] = useState(0);
  const [problem, setProblem] = useState("");
  const [progress, setProgress] = useState("");
  const [preview, setPreview] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [discard, setDiscard] = useState<(() => void) | null>(null);
  const active = useRef<AbortController | null>(null);
  const url = `/together/yearbook/${year}`;
  const busy = !!progress;
  const count = Object.values(picks).filter((choice) => choice.image_id !== null).length;
  useEffect(() => {
    const abort = new AbortController();
    setLoaded(undefined);
    setProblem("");
    setPreview("");
    setFiles([]);
    setDirty(false);
    setPicks({});
    apiRequest<Yearbook>(url, { signal: abort.signal, silent: true }).then((data) => {
      if (abort.signal.aborted) return;
      setPicks(initialPicks(data));
      setLoaded(data);
    }).catch((error) => {
      if (!abort.signal.aborted) setProblem(error instanceof APIError && error.status === 422
        ? "这一年的记录太多，请在手账里按月导出。" : "这次没有读到照片，请再试一次。");
    });
    return () => { abort.abort(); active.current?.abort(); };
  }, [url, reload]);

  function leave(next: () => void) {
    if (dirty) setDiscard(() => next);
    else next();
  }

  async function run(action: "save" | "preview" | "export") {
    if (!loaded || busy) return;
    const abort = new AbortController();
    active.current = abort;
    const signal = abort.signal;
    setProblem("");
    setFiles([]);
    setProgress(action === "save" ? "正在保存选片…" : "正在核对照片…");
    try {
      if (action === "save") {
        const draft = await apiRequest<Pick<Yearbook, "revision" | "picks">>(url, {
          method: "PUT", json: { revision: loaded.revision, picks }, signal, silent: true,
        });
        if (signal.aborted) return;
        setLoaded({ ...loaded, ...draft });
        setDirty(false);
        toast.success("选片已保存，对方也能接着选");
        return;
      }
      const fresh = await apiRequest<Yearbook>(url, { signal, silent: true });
      if (loaded.revision !== fresh.revision) {
        setProblem("对方已经保存了新的选片。请重新加载后再继续。");
        return;
      }
      const journal = selectedJournal(fresh.journal, picks, year);
      if (!journal.months.length) return;
      if (action === "preview") {
        setProgress("正在排好这一年…");
        const assets = await collectJournalAssets(journal, { includeImages: true, size: "thumb", maxEdge: 960, quality: 0.85, signal });
        if (signal.aborted) return;
        setPreview(renderJournalDocument(journal, assets, { layout: "web", animate: false, includeImages: true }));
        if (assets.failedImages.size) setProblem("有照片暂时打不开，可以返回选片换一张。");
      } else {
        const result = await exportJournalFiles(journal, "png", {
          includeImages: true, signal, onProgress: ({ label }) => { if (!signal.aborted) setProgress(label); },
        });
        if (signal.aborted) return;
        setFiles(result.files);
        if (result.warning) setProblem(result.warning);
        if (!canShareFiles(result.files) || !window.matchMedia("(pointer: coarse)").matches) await downloadFiles(result.files);
      }
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof APIError && error.status === 409) setProblem("对方刚刚改过选片，请重新加载后再保存。");
      else if ((error instanceof APIError && error.status === 422) || (error instanceof Error && error.message === "photo-changed")) {
        setProblem("有照片已经变动，请重新加载后再选。");
      } else setProblem(error instanceof APIError ? friendlyErrorMessage(error) : "这次没有做好，稍后再试一次。");
    } finally { if (active.current === abort) { active.current = null; setProgress(""); } }
  }

  return <BookPanel wide title="我们的年度回忆录" onClose={() => leave(close)}>
    <div className="space-y-4">
      {discard && <div role="alert" className="sticky top-0 z-10 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface-raised p-3 text-sm shadow-sm">
        还有没保存的选片。
        <button className="btn-ghost" onClick={() => setDiscard(null)}>继续编辑</button>
        <button className="btn-ghost" onClick={() => { setDiscard(null); discard(); }}>放弃修改</button>
      </div>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="inline-flex min-w-0 items-center gap-2 text-sm">
          <select aria-label="回忆录年份" className="input-field w-auto" value={year} disabled={busy}
            onChange={(e) => { const next = Number(e.target.value); leave(() => setYear(next)); }}>
            {Array.from({ length: currentYear - 1900 }, (_, i) => <option value={currentYear - i} key={i}>{currentYear - i} 年</option>)}
          </select>
          已选 {count} 张
        </label>
        <button className="btn-ghost" disabled={busy} onClick={() => leave(() => setReload(reload + 1))}>重新加载</button>
      </div>
      {problem && <p role="alert" className="sticky top-0 rounded-xl border border-line bg-surface-raised p-3 text-sm text-ink-soft">{problem}</p>}
      {!loaded && !problem && <p role="status">正在找这一年的照片…</p>}
      {loaded && !loaded.journal.months.length && <p className="rounded-2xl bg-cream/70 p-6 text-center text-sm text-ink-soft">这一年还没有两个人都能看的照片，换一年看看吧。</p>}
      {loaded && loaded.journal.months.length > 0 && <>
        {preview ? <iframe sandbox="allow-scripts" title="年度回忆录预览" srcDoc={preview} className="h-[50dvh] w-full rounded-2xl border border-line" /> :
          <fieldset disabled={busy} className="min-w-0">
            <p className="mb-4 text-sm text-ink-soft">每个月挑一张，写下那时的故事。保存后，两个人都能接着选。</p>
            <div className="grid min-w-0 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {loaded.journal.months.map((month) => <MonthPicker key={month.month} month={month} pick={picks[month.month]}
                change={(choice) => {
                  setPicks({ ...picks, [month.month]: choice });
                  setDirty(true);
                  setFiles([]);
                }} />)}
            </div>
          </fieldset>}
        <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-2 border-t border-line/60 bg-surface py-3">
          {busy ? <><span role="status" className="mr-auto text-sm">{progress}</span>
            <button className="btn-ghost" onClick={() => { active.current?.abort(); setProgress(""); }}>停止</button></> : <>
            <button className="btn-ghost" onClick={() => void run("save")}>保存选片{dirty ? " ·" : ""}</button>
            <button className="btn-ghost" disabled={!count} onClick={() => preview ? setPreview("") : void run("preview")}>{preview ? "返回选片" : "预览"}</button>
            <button className="btn-primary" disabled={!count} onClick={() => void run("export")}><Download size={16} />生成长图</button>
          </>}
          {!!files.length && <div className="flex w-full flex-wrap justify-end gap-2">
            {canShareFiles(files) && <button className="btn-ghost" onClick={async () => {
              if (await shareFiles(files, `${year} 年度回忆录`) === "failed") await downloadFiles(files);
            }}><Share2 size={16} />分享长图</button>}
            <button className="btn-ghost" onClick={() => void downloadFiles(files)}>下载 {files.length} 张</button>
          </div>}
        </div>
      </>}
    </div>
  </BookPanel>;
}
