"use client";

// Select either HuaPet companion, spin their 3D model and read the corresponding partner's self-authored profile.
import { useEffect, useRef, useState } from "react";
import { CakeSlice, ChevronLeft, ChevronRight, Heart, Pencil, RotateCw } from "lucide-react";
import { AppHeader } from "@/components/app-header";
import { AuthGate } from "@/components/auth-gate";
import { BookPanel } from "@/components/together/panel";
import { fields, Preferences } from "@/components/together/preferences";
import { apiRequest } from "@/lib/api";
import { cn } from "@/lib/cn";
import { shanghaiDateKey } from "@/lib/dates";
import type { Pet } from "@/lib/huapet-model";
import type { mountPet } from "@/lib/huapet-stage";
import { PAGE_MAIN_WIDTH_CLASS } from "@/lib/page-width";
import { useAppStore } from "@/lib/store";
import type { Cards } from "@/lib/together";
import styles from "./stage.module.css";

const names = { lulu: "噜噜", lumei: "撸妹" };
const pets: Pet[] = ["lulu", "lumei"];

function Turntable({ pet }: { pet: Pet }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<ReturnType<typeof mountPet> | null>(null);
  const [ready, setReady] = useState<Pet | null>(null);
  useEffect(() => {
    let closed = false;
    setReady(null);
    import("@/lib/huapet-stage").then(({ mountPet }) => {
      if (!closed && canvas.current) {
        stage.current = mountPet(canvas.current, pet, () => setReady(null));
        setReady(pet);
      }
    }).catch(() => { if (!closed) setReady(null); });
    return () => {
      closed = true;
      stage.current?.dispose();
      stage.current = null;
    };
  }, [pet]);
  return <>
    <div className={styles.turntable}>
      <div aria-hidden className={styles.plinth} />
      {ready !== pet && <div role="img" aria-label={names[pet]} className={cn(styles.portrait, styles.standin)} data-pet={pet} />}
      <canvas ref={canvas} aria-label={`${names[pet]}的立体模型`} aria-hidden={ready !== pet}
        className={cn("relative size-full touch-pan-y cursor-grab active:cursor-grabbing", ready !== pet && "opacity-0")} />
    </div>
    <div className="flex min-h-11 justify-center">
      {ready === pet && <button type="button" className="focus-ring inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-xs text-ink-soft"
        onClick={() => stage.current?.rotate(Math.PI / 4)}><RotateCw size={15} />点击或左右拖动旋转</button>}
    </div>
  </>;
}

function Selector() {
  const me = useAppStore((s) => s.me);
  const [cards, setCards] = useState<Cards>();
  const [pet, select] = useState<Pet>("lulu");
  const [edit, setEdit] = useState(false);
  const [attempt, retry] = useState(0);
  const [error, setError] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    setError(false);
    apiRequest<Cards>("/together/cards", { signal: abort.signal, silent: true })
      .then((next) => { if (!abort.signal.aborted) setCards(next); })
      .catch(() => { if (!abort.signal.aborted) setError(true); });
    return () => abort.abort();
  }, [attempt, me?.pair_id, me?.user.id]);
  if (!me) return null;
  const days = Math.max(1, (Date.parse(shanghaiDateKey()) - Date.parse(me.love_started_on)) / 86400000 + 1);
  const mine = (key: Pet) => (key === "lulu") === (cards?.lulu_user_id === me.user.id);
  const nickname = (key: Pet) => (mine(key) ? me.user : me.counterpart).display_name;
  const card = mine(pet) ? cards?.mine : cards?.partner;
  const other = pet === "lulu" ? "lumei" : "lulu";
  return <div className="viewport-guard min-h-dvh pb-[calc(var(--lb-nav-clearance)+2rem)] text-ink">
    <AppHeader title="我们" subtitle="翻看两个人的小档案" />
    <main className={cn("mx-auto grid w-full min-w-0 items-start gap-4 px-4 pt-4 sm:px-6 sm:pt-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:gap-6", PAGE_MAIN_WIDTH_CLASS["7xl"])}>
      <section aria-label="选择角色" data-pet={pet} className={cn(styles.scene, "content-surface min-w-0 overflow-hidden p-4 sm:p-6")}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault(); select(other);
          }
        }}>
        <div className="relative flex items-center justify-center gap-2 text-sm text-ink-soft">
          <Heart className="size-4 fill-rose/20 text-rose-deep" />在一起第 {days} 天
        </div>
        <div className="relative">
          <Turntable pet={pet} />
          {([ChevronLeft, ChevronRight] as const).map((Icon, index) => <button key={index} type="button"
            className={cn("focus-ring absolute top-[44%] grid size-11 place-items-center rounded-full border border-line/60 bg-surface-raised/90 text-ink-soft shadow-sm", index ? "right-0" : "left-0")}
            aria-label={index ? "下一个角色" : "上一个角色"} onClick={() => select(other)}><Icon size={22} /></button>)}
        </div>
        <div className="relative mx-auto grid max-w-md grid-cols-2 gap-2 sm:gap-4">
          {pets.map((key) => <button key={key} type="button" aria-pressed={pet === key}
            onClick={() => select(key)} className={cn(styles.option, "focus-ring flex min-w-0 items-center justify-center gap-2 rounded-2xl border-2 px-2 py-2 text-left transition-colors")}>
            <span aria-hidden data-pet={key} className={cn(styles.portrait, "size-12 shrink-0 sm:size-16")} />
            <span className="min-w-0">
              <strong className="block text-base">{names[key]}</strong>
              {cards && <span className="block truncate text-xs text-ink-soft">{nickname(key)}</span>}
            </span>
          </button>)}
        </div>
      </section>
      <section className="content-surface min-w-0 p-5 sm:p-7 lg:p-9" aria-live="polite">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="mb-1 text-sm font-medium text-rose-deep">{names[pet]}{cards && (mine(pet) ? " · 我" : " · 我的另一半")}</p>
            <h2 className="break-words font-display text-2xl font-bold">{cards ? nickname(pet) : "小档案"}</h2>
          </div>
          {cards && mine(pet) && <button type="button" className="btn-ghost inline-flex min-h-11 items-center gap-1.5 px-3 text-sm" onClick={() => setEdit(true)}><Pencil size={15} />编辑资料</button>}
        </div>
        {card ? <>
          <div className="mb-2 mt-6 flex items-center gap-3 rounded-2xl bg-peach/15 px-4 py-3 text-sm">
            <CakeSlice size={18} className="shrink-0 text-rose-deep" />生日
            <strong className="ml-auto">{card.birthday ? card.birthday.replace("-", " 月 ") + " 日" : "还没填写"}</strong>
          </div>
          <dl className="divide-y divide-line/60">
            {fields.map(([key, name]) => <div key={key} className="grid min-w-0 gap-2 py-4 sm:grid-cols-[6.5rem_minmax(0,1fr)]">
              <dt className="font-medium text-ink-soft">{name}</dt>
              <dd className="min-w-0 whitespace-pre-wrap break-words leading-7">{card[key] || <span className="text-sm text-ink-muted">还没填写</span>}</dd>
            </div>)}
          </dl>
        </> : error ? <button className="btn-ghost mt-5" type="button" onClick={() => retry(attempt + 1)}>重新读取资料</button> : <p className="mt-4 text-sm">正在翻开小档案…</p>}
      </section>
    </main>
    {edit && <BookPanel title="我的小档案" onClose={() => setEdit(false)}>
      <Preferences edit initialOpen onSaved={(next) => { setCards(next); setEdit(false); }} />
    </BookPanel>}
  </div>;
}

export default function UsPage() {
  return <AuthGate><Selector /></AuthGate>;
}
