// 在手账和详情之间保留一次阅读位置，离开这组路由后自动丢弃。
"use client";

import { useRef, type ReactNode } from "react";
import { BookReturnContext, type BookReturn } from "@/lib/book-return";

export default function TimelineLayout({ children }: { children: ReactNode }) {
  const bookmark = useRef<BookReturn | null>(null);
  return <BookReturnContext.Provider value={bookmark}>{children}</BookReturnContext.Provider>;
}
