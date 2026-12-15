"use client";

// 每笔小事按书页实际高度排版，照片与正文共享空间，溢出时提示阅读全文。礼物与见面列表保留各自的卡片。

import { useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { CalendarHeart, ChevronRight } from "lucide-react";
import { Avatar } from "@/components/avatar";
import { EventImagePreview } from "@/components/event-image-preview";
import { GiftTimelineCard } from "@/components/gift-timeline-card";
import { PolaroidFrame, ScrapbookCard } from "@/components/scrapbook-decor";
import { SubmissionBadge, VisibilityBadge } from "@/components/visibility-badge";
import { shanghaiTimeLabel } from "@/lib/dates";
import { cardTilt } from "@/lib/gift-scrapbook";
import { isGiftEvent } from "@/lib/gift-state";
import { useAppStore } from "@/lib/store";
import type { EventSummary } from "@/lib/types";

export function MeetingBadge() {
  return (
    <span className="pill inline-flex items-center gap-1 bg-rose/10 text-rose-deep">
      <CalendarHeart className="h-3.5 w-3.5" />
      见面
    </span>
  );
}

export function EventPolaroid({ event, featured = false }: { event: EventSummary; featured?: boolean }) {
  if (!event.preview_image) return null;
  return (
    <PolaroidFrame tilt={-cardTilt(event.id + 7)} className={featured ? "book-photo" : "w-[4.5rem] flex-none sm:w-24"}>
      <EventImagePreview imageId={event.preview_image.id} alt={`${event.title}的照片`} className="aspect-square w-full" />
    </PolaroidFrame>
  );
}

export function TimelineEntry({ event, onChanged }: { event: EventSummary; onChanged: () => Promise<void> }) {
  const isMeeting = event.meeting_session_id !== null;
  if (isGiftEvent(event)) return <GiftTimelineCard event={event} showMeetingTag={isMeeting} onChanged={onChanged} />;
  return <MemoryEntry event={event} isMeeting={isMeeting} />;
}

function MemoryEntry({ event, isMeeting }: { event: EventSummary; isMeeting: boolean }) {
  const me = useAppStore((state) => state.me)!;
  const author = event.creator_id === me.user.id ? me.user : me.counterpart;
  const time = event.occurred_at ?? event.created_at;

  const titleOnly = !event.description && !event.preview_image;
  const storyRef = useRef<HTMLDivElement>(null);
  const copyRef = useRef<HTMLParagraphElement>(null);
  const [truncated, setTruncated] = useState(false);

  // 留出完整行。字体加载、语录换行或设备旋转都会改变可读行数。
  useLayoutEffect(() => {
    const story = storyRef.current;
    const copy = copyRef.current;
    if (!story || !copy) return;
    const measure = () => {
      const line = parseFloat(getComputedStyle(copy).lineHeight);
      const height = Math.floor(story.clientHeight / line) * line;
      const textHeight = copy.offsetHeight;
      story.style.setProperty("--copy-height", `${height}px`);
      // 短文下方放得下整张照片时，把小图移到文字下方放大。长文则绕图排版。
      const stack = event.preview_image && height - textHeight >= 160 && textHeight <= height / 3;
      story.style.setProperty("--photo-space", stack ? `${height - textHeight}px` : "0px");
      story.toggleAttribute("data-stack", Boolean(stack));
      setTruncated(textHeight > height + 1);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(story);
    observer.observe(copy);
    return () => observer.disconnect();
  }, [event]);

  return (
    <Link href={`/timeline/${event.id}`} className="scrapbook-entry block h-full rounded-2xl focus-ring">
      <ScrapbookCard id={event.id} tone={isMeeting ? "meeting" : "memory"} className="book-memory">
        <header className="flex min-w-0 items-center gap-2.5">
          <Avatar user={author} size="md" className="book-author" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 font-sc text-xs text-ink-muted">
              <span className="truncate">{author.display_name}</span>
              <time dateTime={time}>{shanghaiTimeLabel(time)}</time>
              <span className="ml-auto inline-flex shrink-0 items-center gap-0.5 text-rose-deep">
                {truncated ? "阅读全文" : "详情"}<ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            </div>
            {!titleOnly && (
              <h3 className="scrapbook-hand mt-1 line-clamp-2 break-words font-semibold leading-snug text-ink">
                {event.title}
              </h3>
            )}
          </div>
        </header>

        <div ref={storyRef} className="book-story font-sc text-ink-soft">
          <div className="book-story-lines">
            <EventPolaroid event={event} featured />
            <p ref={copyRef} className={titleOnly ? "scrapbook-hand book-title-only" : undefined}>
              {titleOnly ? event.title : event.description}
            </p>
          </div>
        </div>

        <footer className="flex min-w-0 flex-wrap items-center gap-1.5 font-sc">
          {isMeeting && <MeetingBadge />}
          {isMeeting && event.meeting_session && (
            <span className="pill min-w-0 max-w-[45%] truncate bg-peach/22 text-ink-soft">
              {event.meeting_session.title}
            </span>
          )}
          <VisibilityBadge mode={event.visibility_mode} />
          <SubmissionBadge state={event.submission_state} mode={event.visibility_mode} />
        </footer>
      </ScrapbookCard>
    </Link>
  );
}
