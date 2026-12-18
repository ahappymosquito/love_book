"use client";

// Responsive, keyboard-accessible paper dialogs for shared dates, book lookup and yearbook editing.
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";

export function BookPanel({ title, children, onClose, wide = false }: {
  title: string; children: ReactNode; onClose: () => void; wide?: boolean;
}) {
  return <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-[90] bg-black/30" />
      <Dialog.Content aria-describedby={undefined} className={`content-surface fixed inset-x-0 bottom-0 z-[91] mx-auto flex !min-h-0 max-h-[92dvh] w-full min-w-0 flex-col overflow-hidden rounded-t-[1.75rem] border border-line/70 shadow-xl sm:bottom-auto sm:top-1/2 sm:w-[calc(100%-2rem)] sm:-translate-y-1/2 sm:rounded-[1.75rem] ${wide ? "max-w-4xl" : "max-w-xl"}`}>
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line/60 py-2 pl-5 pr-2">
          <Dialog.Title className="scrapbook-hand text-xl font-bold text-ink">{title}</Dialog.Title>
          <Dialog.Close className="focus-ring grid size-11 place-items-center rounded-full text-ink-soft hover:bg-peach/15" aria-label="关闭窗口"><X size={19} /></Dialog.Close>
        </div>
        <div className="min-w-0 overflow-y-auto overscroll-contain p-4 pb-[calc(env(safe-area-inset-bottom,0px)+1.25rem)] sm:p-6">{children}</div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
