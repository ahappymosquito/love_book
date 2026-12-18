// Check two-sided HuaPet profile selection, privacy-filtered lookup, Shanghai dates and annual photo curation.
import { describe, expect, it } from "vitest";
import { companionProfile, findMemories, initialPicks, selectedJournal, type Card, type Yearbook } from "./together";
import type { EventSummary, MeOut } from "./types";
import type { JournalEntry, JournalOut } from "./journal-types";
import { renderJournalDocument } from "./journal-render";

describe("双人选角", () => {
  const a = { id: 3, display_name: "小橘", email: "a@example.test" };
  const b = { id: 4, display_name: "小莓", email: "b@example.test" };
  const first = { food: "不吃辣" } as Card;
  const second = { likes: "草莓" } as Card;
  it("keeps Lulu and Lumei in the same order for both partners", () => {
    const cards = { lulu_user_id: a.id, mine: first, partner: second };
    const me = { user: a, counterpart: b } as MeOut;
    expect(companionProfile("lulu", me, cards)).toEqual({ name: "小橘", mine: true, card: first });
    expect(companionProfile("lumei", me, cards)).toEqual({ name: "小莓", mine: false, card: second });
  });
  it("only offers editing for the signed-in member and keeps private account fields out of the portrait", () => {
    const cards = { lulu_user_id: a.id, mine: second, partner: first };
    const me = { user: b, counterpart: a } as MeOut;
    expect(companionProfile("lulu", me, cards)).toEqual({ name: "小橘", mine: false, card: first });
    expect(companionProfile("lumei", me, cards)).toEqual({ name: "小莓", mine: true, card: second });
  });
});

function memory(id: number, overrides: Partial<EventSummary> = {}) {
  return {
    id, title: "巷口砂锅", description: "和你一起", meeting_session_id: null, image_count: 0,
    occurred_at: null, created_at: "2024-12-31T16:05:00Z", submission_state: { unlocked: true },
    ...overrides,
  } as EventSummary;
}

describe("找小事与那年今天", () => {
  const entries = [
    memory(1),
    memory(2, { title: "晚饭", meeting_session_id: 7, meeting_session: { title: "砂锅之旅" } as EventSummary["meeting_session"],
      image_count: 1, occurred_at: "2025-05-20T06:00:00Z" }),
    memory(3, { title: "午饭", description: "砂锅饭" }),
    memory(4, { gift_state: "wrapped" }),
    memory(5, { gift_masked: true }),
    memory(6, { submission_state: { unlocked: false, current_user_submitted: true, counterpart_submitted: false } }),
  ];
  it("searches title, description and meeting across months, hiding both sides of unopened gifts", () => {
    expect(findMemories(entries, " 砂锅 ", false, false).map((e) => e.id)).toEqual([2, 1, 3]);
    expect(findMemories(entries, "", true, true).map((e) => e.id)).toEqual([2]);
    expect(findMemories(entries, "不存在", false, false)).toEqual([]);
  });
  it("uses the same Shanghai month and day in earlier years, including leap days", () => {
    expect(findMemories(entries, "", false, false, "2026-01-01").map((e) => e.id)).toEqual([1, 3]);
    expect(findMemories(entries, "", false, false, "2025-01-01")).toHaveLength(0);
    const leap = memory(10, { occurred_at: "2024-02-29T00:00:00Z" });
    expect(findMemories([leap], "", false, false, "2028-02-29")).toHaveLength(1);
    expect(findMemories([leap], "", false, false, "2028-02-28")).toHaveLength(0);
  });
});

function yearbook(): Yearbook {
  const months = [1, 2, 3].map((i) => ({
    month: `2025-0${i}`, label: `${i} 月`,
    entries: [{
      title: `故事 ${i}`, creator_id: 1, id: i, description: "隐藏正文", occurred_at: `2025-0${i}-01T00:00:00Z`,
      comments: [{ content: "原评论" }], images: [{ id: i * 10 }, { id: i * 10 + 1 }], locked: false,
    } as JournalEntry],
  }));
  return { revision: null, journal: { months, scope: "range", start: "2025-01-01", end: "2025-12-31", pair: { users: [], together_days: 3 } } as unknown as JournalOut,
    picks: { "2025-02": { image_id: null, caption: "" }, "2025-03": { image_id: 31, caption: "<script>图注</script>" } } };
}

describe("年度回忆录", () => {
  it("defaults to the first photo but respects skips and edits, without copying private text or other images", () => {
    const data = yearbook();
    const picks = initialPicks(data);
    const annual = selectedJournal(data.journal, picks, 2025);
    expect(annual.months.map((month) => month.entries[0].images.map((image) => image.id))).toEqual([[10], [31]]);
    expect(annual.stats.image_count).toBe(2);
    const html = renderJournalDocument(annual, { images: new Map(), avatars: new Map(), failedImages: new Set() }, { layout: "web", includeImages: true, animate: false });
    expect(html).toContain("&lt;script&gt;图注&lt;/script&gt;");
    expect(html).not.toMatch(/隐藏正文|原评论|<script>图注/);
  });
  it("refuses export when a photo disappears or the story locks again", () => {
    const data = yearbook();
    const picks = initialPicks(data);
    data.journal.months[0].entries[0].locked = true;
    expect(() => selectedJournal(data.journal, picks, 2025)).toThrow("photo-changed");
    data.journal.months.shift();
    expect(() => selectedJournal(data.journal, picks, 2025)).toThrow("photo-changed");
  });
});
