"use client";

// Self-edited character profile, birthday and preferences, with read-only partner cards in settings, planning and gift wrapping.
import { useEffect, useState } from "react";
import { Heart, ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { apiRequest } from "@/lib/api";
import type { Card, Cards } from "@/lib/together";
import { useAppStore } from "@/lib/store";

export const fields = [
  ["bio", "关于我", "最近的生活、爱好，或一句自我介绍"],
  ["personality", "性格", "慢热、好奇，熟悉以后话很多"],
  ["food", "饮食口味", "拿铁半糖，少冰"],
  ["likes", "喜欢的东西", "白色洋桔梗、蜂蜜味的糖"],
  ["other", "其他小事", "衣服尺码，或想让对方记住的小事"],
] as const;

function ReadCard({ card }: { card: Card }) {
  const filled = fields.filter(([key]) => card[key]);
  return <dl className="space-y-3 break-words text-sm">
    {card.birthday && <div><dt className="text-xs text-ink-muted">生日</dt><dd>{card.birthday.replace("-", " 月 ")} 日</dd></div>}
    {filled.map(([key, name]) => <div key={key}><dt className="text-xs text-ink-muted">{name}</dt><dd className="mt-1 whitespace-pre-wrap">{card[key]}</dd></div>)}
    {!card.birthday && !filled.length && <div className="text-ink-soft">还没有留下小偏好。</div>}
  </dl>;
}

export function Preferences({ edit = false, onSaved, initialOpen = false }: { edit?: boolean; onSaved?: (value: Cards) => void; initialOpen?: boolean }) {
  const partner = useAppStore((state) => state.me?.counterpart.display_name);
  const [open, setOpen] = useState(initialOpen);
  const [cards, setCards] = useState<Cards>();
  const [busy, setBusy] = useState(false);
  const [birthday, setBirthday] = useState(["", ""]);
  const [failed, setFailed] = useState(false);
  async function load() {
    setFailed(false);
    setCards(undefined);
    setBusy(true);
    try {
      const result = await apiRequest<Cards>("/together/cards");
      setCards(result);
      setBirthday(result.mine.birthday?.split("-") ?? ["", ""]);
    } catch { setFailed(true); }
    finally { setBusy(false); }
  }
  useEffect(() => { if (initialOpen) void load(); }, [initialOpen]);
  async function save() {
    if (!cards || busy) return;
    setBusy(true);
    try {
      const mine = { ...cards.mine, birthday: birthday[0] ? birthday.join("-") : null };
      const result = await apiRequest<Cards>("/together/cards", { method: "PUT", json: mine });
      setCards(result);
      onSaved?.(result);
      toast.success("你的小偏好已保存");
    } catch { /* The API shows a safe message and leaves the draft intact. */ }
    finally { setBusy(false); }
  }
  const days = new Date(2000, Number(birthday[0]), 0).getDate();
  return <div className={edit ? "settings-group mt-5 overflow-hidden" : "min-w-0"}>
    <button type="button" aria-expanded={open} disabled={busy} className={`focus-ring flex min-h-11 w-full items-center gap-2 rounded-xl text-left ${edit ? "px-5 py-4 font-semibold" : "px-2 text-sm text-ink-soft"}`}
      onClick={() => { if (!open) void load(); setOpen(!open); }}>
      <Heart className="size-4 shrink-0 text-rose-deep" /><span className="min-w-0 truncate">{edit ? "个人资料和小偏好" : `${partner || "对方"}的小偏好`}</span>
      <ChevronDown size={16} className={`ml-auto shrink-0 ${open ? "rotate-180" : ""}`} />
    </button>
    {open && <div className="space-y-4 rounded-xl bg-cream/50 p-4">
      {!cards && (failed ? <button type="button" className="btn-ghost" onClick={() => void load()}>重新加载</button> : <p>正在翻开小档案…</p>)}
      {cards && <>
        {edit && <div className="space-y-3 border-b border-line pb-4">
          <p className="font-medium">我的生日 <span className="text-xs font-normal text-ink-muted">仅保存月日，两个人都能看到</span></p>
          <div className="grid grid-cols-2 gap-2">
            {[12, days].map((count, i) => <select key={i} className="input-field" aria-label={i ? "生日日期" : "生日月份"}
              disabled={i === 1 && !birthday[0]} value={birthday[i]} onChange={(e) => {
                const v = e.target.value;
                setBirthday(i ? [birthday[0], v] : [v, v && Number(birthday[1]) <= new Date(2000, Number(v), 0).getDate() ? birthday[1] : ""]);
              }}>
              <option value="">{i ? "选择日期" : "暂不填写"}</option>
              {Array.from({ length: count }, (_, j) => <option value={String(j + 1).padStart(2, "0")} key={j}>{j + 1}{i ? "日" : "月"}</option>)}
            </select>)}
          </div>
          {fields.map(([key, name, hint]) => <label key={key} className="block text-sm">{name}
            <textarea rows={2} className="input-field mt-1 resize-y" maxLength={300} value={cards.mine[key]} placeholder={hint}
              onChange={(e) => setCards({ ...cards, mine: { ...cards.mine, [key]: e.target.value } })} />
          </label>)}
          <button type="button" disabled={busy || Boolean(birthday[0] && !birthday[1])} className="btn-primary w-full" onClick={() => void save()}>保存我的资料</button>
        </div>}
        {edit && <p className="break-words font-medium">{partner}的小偏好</p>}
        <ReadCard card={cards.partner} />
      </>}
    </div>}
  </div>;
}
