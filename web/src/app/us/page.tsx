"use client";

// Two illustrated HuaPet companions share one picnic scene. Selecting a character opens that partner's own profile.
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { CakeSlice, Flower, Heart, NotebookPen, Pencil, Smile, Sparkle, Utensils } from "lucide-react";
import { AppHeader } from "@/components/app-header";
import { AuthGate } from "@/components/auth-gate";
import { BookPanel } from "@/components/together/panel";
import { fields, Preferences } from "@/components/together/preferences";
import { apiRequest } from "@/lib/api";
import { cn } from "@/lib/cn";
import { shanghaiDateKey } from "@/lib/dates";
import { PAGE_MAIN_WIDTH_CLASS } from "@/lib/page-width";
import { useAppStore } from "@/lib/store";
import { companions, companionProfile, type Card, type Cards, type Companion } from "@/lib/together";
import styles from "./stage.module.css";

const icons = { bio: NotebookPen, personality: Smile, food: Utensils, likes: Heart, other: Flower };

function PortraitPicker({ selected, select, days }: {
  selected: Companion; select: (pet: Companion) => void; days: number;
}) {
  const controls = useRef<(HTMLButtonElement | null)[]>([]);
  return <section className={cn(styles.scene, "content-surface")} aria-label="两个人的小档案">
    <p className={cn(styles.days, "scrapbook-hand")}>
      <Heart aria-hidden size={18} className="fill-rose/25 text-rose-deep" />
      在一起第 <strong>{days}</strong> 天
    </p>
    <div className={styles.pair} role="radiogroup" aria-label="选择角色查看档案">
      <div aria-hidden className={styles.doodles}>
        <Flower className={styles.flower} strokeWidth={1.6} />
        <Sparkle className={styles.star} strokeWidth={1.6} />
        <Heart className={styles.heart} strokeWidth={1.8} />
      </div>
      {companions.map(({ id, name }, index) => <button type="button" role="radio" key={id}
        ref={(element) => { controls.current[index] = element; }}
        className={cn(styles.choice, "focus-ring")} data-pet={id} aria-checked={id === selected}
        aria-controls="companion-profile" tabIndex={id === selected ? 0 : -1}
        onClick={() => select(id)}
        onKeyDown={(event) => {
          if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const next = event.key === "Home" ? 0 : event.key === "End" ? 1 : 1 - index;
          select(companions[next].id);
          controls.current[next]?.focus();
        }}>
        <span className={styles.figure} aria-hidden>
          <Image src="/pets/huapet-journal.png" alt="" fill priority draggable={false}
            sizes="(min-width: 1280px) 680px, (min-width: 1024px) 57vw, (min-width: 640px) 680px, 114vw" />
        </span>
        <span className={cn(styles.name, "scrapbook-hand")}>
          {id === selected && <Heart aria-hidden size={15} fill="currentColor" />}
          {name}
        </span>
      </button>)}
    </div>
  </section>;
}

function Details({ card, mine }: { card: Card; mine: boolean }) {
  const entries = fields.filter(([key]) => key !== "bio" && card[key]);
  return <>
    {card.bio && <p className={styles.bio}>{card.bio}</p>}
    {card.birthday && <p className="mt-5 flex items-center gap-2 text-sm text-ink-soft">
      <CakeSlice size={17} aria-hidden className="text-rose-deep" />
      生日 <strong className="text-ink">{card.birthday.split("-").map(Number).join(" 月 ")} 日</strong>
    </p>}
    {entries.length ? <dl className={styles.entries}>
      {entries.map(([key, label]) => {
        const Icon = icons[key];
        return <div key={key}>
          <dt><Icon aria-hidden size={17} />{label}</dt>
          <dd>{card[key]}</dd>
        </div>;
      })}
    </dl> : <p className={styles.empty}>
      <Flower aria-hidden className="mb-3 size-6 text-rose-deep" />
      {mine ? "喜欢吃什么，平时有什么小习惯？写下来，让对方更懂你一点。" : "等对方写下性格、口味和喜欢的东西，就能在这里读到啦。"}
    </p>}
  </>;
}

function Selector() {
  const me = useAppStore((s) => s.me);
  const [cards, setCards] = useState<Cards>();
  const [pet, select] = useState<Companion>("lulu");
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
  const profile = cards && companionProfile(pet, me, cards);
  const name = companions.find((entry) => entry.id === pet)?.name;
  return <div className="viewport-guard min-h-dvh pb-[calc(var(--lb-nav-clearance)+2rem)] text-ink">
    <AppHeader title="我们" subtitle="点一点，翻开彼此的小档案" />
    <main className={cn(styles.layout, "mx-auto grid w-full min-w-0 items-start gap-4 px-4 pt-4 sm:px-6 sm:pt-5 lg:gap-6", PAGE_MAIN_WIDTH_CLASS["7xl"])}>
      <PortraitPicker selected={pet} select={select} days={days} />
      <section className={cn(styles.profile, "content-surface min-w-0 p-5 sm:p-7 lg:p-9")} id="companion-profile" aria-labelledby="companion-name">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0" aria-live="polite" aria-atomic>
            <p className="mb-1 text-sm font-medium text-rose-deep">{name}{profile && (profile.mine ? " · 我" : " · 我的另一半")}</p>
            <h2 id="companion-name" className="break-words font-display text-2xl font-bold">{profile?.name || "小档案"}</h2>
          </div>
          {profile?.mine && <button type="button" className="btn-ghost inline-flex min-h-11 items-center gap-1.5 px-3 text-sm" onClick={() => setEdit(true)}>
            <Pencil aria-hidden size={15} />编辑资料
          </button>}
        </div>
        {profile ? <Details card={profile.card} mine={profile.mine} /> :
          error ? <button className="btn-ghost mt-5" type="button" onClick={() => retry(attempt + 1)}>重新读取资料</button> :
            <p className="mt-4 text-sm" role="status">正在翻开小档案…</p>}
      </section>
    </main>
    {edit && profile?.mine && <BookPanel title="我的小档案" onClose={() => setEdit(false)}>
      <Preferences edit initialOpen onSaved={(next) => { setCards(next); setEdit(false); }} />
    </BookPanel>}
  </div>;
}

export default function UsPage() {
  return <AuthGate><Selector /></AuthGate>;
}
