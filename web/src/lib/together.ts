// Shared book filters, date poll ranking and yearbook projection. All dates use the Shanghai calendar.
import { shanghaiDateKey } from "./dates";
import type { EventSummary } from "./types";
import type { JournalMonth, JournalOut } from "./journal-types";

export interface Card {
  birthday: string | null;
  food: string;
  likes: string;
  other: string;
}
export type Cards = { mine: Card; partner: Card };
export type SpecialDay = {
  day: string;
  kind: "custom" | "birthday" | "week" | "hundred" | "month" | "year" | "festival";
  label: string;
  original: string | null;
  id: number | null;
  meeting_id: number | null;
  event_id: number | null;
};
export type DateOption = { started_on: string; ended_on: string };
export type Vote = "yes" | "maybe" | "no";
export type Poll = { revision: string; options: DateOption[]; mine: (Vote | null)[]; partner: (Vote | null)[] };

export function rankedOptions(poll: Poll, today: string) {
  return poll.options.map((option, index) => ({
    ...option, index,
    ready: option.started_on >= today && poll.mine[index] === "yes" && poll.partner[index] === "yes",
  })).sort((a, b) => Number(b.ready) - Number(a.ready) || a.started_on.localeCompare(b.started_on));
}

export function canRevisit(event: EventSummary) {
  return event.submission_state.unlocked && !event.gift_masked && event.gift_state !== "wrapped";
}

export function eventDay(event: EventSummary) {
  return shanghaiDateKey(event.occurred_at ?? event.created_at);
}

export function findMemories(events: EventSummary[], query: string, meeting: boolean, photos: boolean, onDay?: string) {
  const needle = query.trim().toLowerCase();
  return events.filter((event) => {
    if (!canRevisit(event) || (meeting && !event.meeting_session_id) || (photos && !event.image_count)) return false;
    if (onDay) {
      const day = eventDay(event);
      return day.slice(5) === onDay.slice(5) && day.slice(0, 4) < onDay.slice(0, 4);
    }
    return [event.title, event.description, event.meeting_session?.title].some((text) => text?.toLowerCase().includes(needle));
  }).sort((a, b) => Date.parse(b.occurred_at ?? b.created_at) - Date.parse(a.occurred_at ?? a.created_at));
}

export type Selection = { image_id: number | null; caption: string };
export type Picks = Record<string, Selection>;
export type Yearbook = { journal: JournalOut; picks: Picks; revision: string | null };

export function photosForMonth(month: JournalMonth) {
  return month.entries.flatMap((entry) => entry.locked || entry.gift?.state === "wrapped" ? [] :
    entry.images.map((image) => ({ image, entry })));
}

export function initialPicks(data: Yearbook): Picks {
  const result: Picks = {};
  for (const month of data.journal.months) {
    const photos = photosForMonth(month);
    const saved = data.picks[month.month];
    if (saved && (saved.image_id === null || photos.some(({ image }) => image.id === saved.image_id))) {
      result[month.month] = saved;
    } else if (photos.length) {
      result[month.month] = { image_id: photos[0].image.id, caption: photos[0].entry.title.slice(0, 100) };
    }
  }
  return result;
}

// Build a clean journal for both the sandboxed reader and the long-image renderer.
// Reject changed photos instead of silently substituting another memory beneath an old caption.
export function selectedJournal(journal: JournalOut, picks: Picks, year: number): JournalOut {
  const months: JournalMonth[] = [];
  for (const [key, pick] of Object.entries(picks).sort(([a], [b]) => a.localeCompare(b))) {
    if (pick.image_id === null) continue;
    const month = journal.months.find((item) => item.month === key);
    const photo = month && photosForMonth(month).find(({ image }) => image.id === pick.image_id);
    if (!month || !photo) throw new Error("photo-changed");
    months.push({ ...month, entries: [{
      ...photo.entry, title: pick.caption.trim() || month.label, description: null,
      kind: "memory", gift: null, comments: [], meeting_title: null, meeting_session_id: null,
      images: [photo.image],
    }] });
  }
  return {
    ...journal, title: `${year} · 我们的年度回忆录`, months, meetings: [],
    stats: { entry_count: months.length, image_count: months.length, gift_count: 0, meeting_count: 0 },
  };
}
