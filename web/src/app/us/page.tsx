"use client";

// 2D orchard companion selection, shared cached portraits and the selected partner's editable profile.
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { CakeSlice, Flower, Heart, Pencil, Smile, Sparkle, Utensils } from "lucide-react";
import lulu from "../../../public/pets/lulu-front.png";
import lumei from "../../../public/pets/huapet-pair.png";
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
import { Meadow } from "./meadow";

const icons = { birthday: CakeSlice, personality: Smile, food: Utensils, likes: Heart, other: Flower };

// Static imports give the optimizer content-hashed URLs. Use identical candidates
// for the stage and badge, accounting for the full width of Lumei's paired artwork.
function Portrait({ pet }: { pet: Companion }) {
  const solo = pet === "lulu";
  return <Image src={solo ? lulu : lumei} alt="" fill priority draggable={false}
    sizes={solo ? "(min-width: 900px) min(24vw, 390px), min(42vw, 240px)"
      : "(min-width: 900px) min(64vw, 1040px), min(112vw, 640px)"} />;
}

function PortraitPicker({ selected, select, days }: {
  selected: Companion; select: (pet: Companion) => void; days: number;
}) {
  const controls = useRef<(HTMLButtonElement | null)[]>([]);
  return <section className={styles.scene} aria-label="两个人的小档案">
    <p className={cn(styles.days, "scrapbook-hand")}>
      <Heart aria-hidden size={19} fill="currentColor" />
      在一起第 <strong>{days}</strong> 天
    </p>
    <div className={styles.pair} role="radiogroup" aria-label="选择角色查看档案">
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
          <span className={styles.ground} />
          <span className={styles.marker}><Heart fill="currentColor" /></span>
          <span className={styles.sprite}><Portrait pet={id} /></span>
          <Sparkle className={styles.spark} fill="currentColor" />
          <Sparkle className={styles.spark} fill="currentColor" />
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
  const birthday = card.birthday && card.birthday.split("-").map(Number).join(" 月 ") + " 日";
  const entries = [["birthday", "生日"], ...fields] as const;
  if (!birthday && !fields.some(([key]) => card[key])) {
    return <div className={styles.empty}>
      <div className={styles.letter} aria-hidden>
        <Heart fill="currentColor" />
        <Sparkle fill="currentColor" />
        <Sparkle fill="currentColor" />
      </div>
      <p className="scrapbook-hand">{mine ? "从喜欢的小事写起吧" : "这页还在等落笔"}</p>
      <p>{mine ? "最爱吃什么？有什么小习惯？" : "等对方写下喜好，再来看看吧。"}</p>
    </div>;
  }
  return <>
    {card.bio && <p className={styles.bio}>{card.bio}</p>}
    <dl className={styles.entries}>
      {entries.map(([key, label]) => {
        if (key === "bio" || !card[key]) return null;
        const Icon = icons[key];
        const value = key === "birthday" ? birthday : card[key];
        return <div key={key}>
          <dt><Icon aria-hidden size={18} />{label}</dt>
          <dd>{value}</dd>
        </div>;
      })}
    </dl>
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
  return <div className="viewport-guard flex min-h-dvh flex-col pb-[calc(var(--lb-nav-clearance)+1rem)] text-ink">
    <AppHeader title="我们" subtitle="选个角色，翻开彼此的小档案" />
    <main className={cn("mx-auto flex w-full min-w-0 flex-1 flex-col px-4 pt-4 sm:px-6 sm:pt-5 min-[900px]:justify-center", PAGE_MAIN_WIDTH_CLASS["7xl"])}>
      <div className={cn(styles.layout, "content-surface")}>
        <Meadow />
        <PortraitPicker selected={pet} select={select} days={days} />
        <section className={styles.profile} id="companion-profile" aria-labelledby="companion-name">
          <div className="flex items-center gap-4">
            {companions.map(({ id }) => <div key={id} hidden={pet !== id} className={styles.badge} aria-hidden data-portrait={id}>
              <Portrait pet={id} />
            </div>)}
            <div key={pet} className={cn(styles.identity, "flex min-w-0 flex-1 items-center gap-2")}>
              <div className="min-w-0">
                <p className="mb-1 text-sm font-medium text-rose-deep">{name}的小档案</p>
                <h2 id="companion-name" className="font-display text-2xl font-bold">{profile?.name || name}</h2>
              </div>
              {profile && <span className={styles.owner}>{profile.mine ? "我" : "另一半"}</span>}
            </div>
          </div>
          <div className={styles.sheet} key={pet}>
            {profile ? <Details card={profile.card} mine={profile.mine} /> :
              error ? <button className="btn-ghost mt-5" type="button" onClick={() => retry(attempt + 1)}>重新读取资料</button> :
                <p className="mt-4 text-sm" role="status">正在翻开小档案…</p>}
          </div>
          {profile?.mine && <button type="button" className="btn-primary mt-5 inline-flex min-h-11 w-full items-center justify-center gap-2" onClick={() => setEdit(true)}>
            <Pencil aria-hidden size={16} />编辑资料
          </button>}
        </section>
      </div>
      <span role="status" className="sr-only">{profile && `正在查看${profile.name}的小档案`}</span>
    </main>
    {edit && profile?.mine && <BookPanel title="我的小档案" onClose={() => setEdit(false)}>
      <Preferences edit initialOpen onSaved={(next) => { setCards(next); setEdit(false); }} />
    </BookPanel>}
  </div>;
}

export default function UsPage() {
  return <AuthGate><Selector /></AuthGate>;
}
