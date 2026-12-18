"use client";

// Register a festival by its calendar label. Each component owns its own artwork, interaction and copy.
import { useState, type ComponentType } from "react";
import { Gift, Heart, MoonStar, Sparkles, TreePine } from "lucide-react";

function Christmas() {
  const [opened, setOpened] = useState(false);
  return <div className="rounded-2xl bg-sage/15 px-4 py-6 text-center">
    <TreePine aria-hidden className="mx-auto mb-3 size-12 text-ink-soft" />
    {opened ? <p className="scrapbook-hand text-xl leading-8">圣诞快乐。今晚，把最暖的那个拥抱留给你。</p> :
      <button type="button" className="btn-primary inline-flex min-h-11 items-center gap-2 px-5" onClick={() => setOpened(true)}><Gift size={17} />拆开树下的小纸条</button>}
  </div>;
}

function Qixi() {
  const [stars, light] = useState(0);
  return <div className="rounded-2xl bg-rose/10 px-4 py-6 text-center">
    <MoonStar aria-hidden className="mx-auto size-10 text-rose-deep" />
    <div className="my-3 flex justify-center" aria-label="点亮星星">
      {[1, 2, 4].map((bit, i) => <button key={bit} type="button" aria-label={`第 ${i + 1} 颗星`} aria-pressed={Boolean(bit & stars)}
        className="focus-ring grid size-12 place-items-center rounded-full" onClick={() => light((n) => n | bit)}>
        <Sparkles className={bit & stars ? "fill-peach text-rose-deep" : "text-ink-muted"} />
      </button>)}
    </div>
    <p aria-live="polite" className="scrapbook-hand text-xl">{stars === 7 ? "银河很远，幸好你在我身边。" : "一起点亮这三颗星吧"}</p>
  </div>;
}

function LoveLetter() {
  return <div className="rounded-2xl bg-peach/20 p-5 text-center">
    <Heart aria-hidden className="mx-auto mb-3 fill-rose/20 text-rose-deep" />
    <p className="scrapbook-hand text-xl">今天，给彼此留一点只属于两个人的时间吧。</p>
  </div>;
}

export const festivalSurprises: ReadonlyMap<string, ComponentType> = new Map([
  ["圣诞节", Christmas], ["七夕", Qixi], ["春节", LoveLetter], ["情人节", LoveLetter],
  ["520", LoveLetter], ["中秋节", LoveLetter], ["平安夜", LoveLetter], ["跨年夜", LoveLetter],
]);
export const surpriseNames = [...festivalSurprises.keys()];
