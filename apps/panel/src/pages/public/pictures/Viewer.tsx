// A picture as large as the screen lets it be. A press on it hides its words.

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Download, XIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import type { CardPicture } from "@miyoria/contracts/api";
import { Button } from "@/components/ui/button";
import { Dialog, DialogOverlay } from "@/components/ui/dialog";
import { faceOf, pictureUrl } from "./data";
import { PictureCard } from "./PictureCard";

/** The dark room a card is looked at in. */
export function CardStage({ title, onClose, foot, children }: { title: string; onClose: () => void; foot?: ReactNode; children: ReactNode }) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogPrimitive.Portal>
        <DialogOverlay className="bg-black/85" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed inset-0 z-50 grid place-content-center justify-items-center gap-5 p-4 outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0"
        >
          <DialogPrimitive.Title className="sr-only">{title}</DialogPrimitive.Title>
          <div className="w-[min(24rem,calc(100vw-2.5rem),calc((100dvh-9rem)*5/7))]">{children}</div>
          <div className="flex min-h-9 flex-wrap items-center justify-center gap-2">{foot}</div>
          <DialogPrimitive.Close className="absolute top-3 right-3 grid size-11 place-items-center rounded-md text-white/75 outline-none hover:text-white focus-visible:ring-2 focus-visible:ring-ring">
            <XIcon className="size-5" />
            <span className="sr-only">關閉</span>
          </DialogPrimitive.Close>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </Dialog>
  );
}

/** Saves the picture itself, without the words. */
export function DownloadPicture({ id, className }: { id: string; className?: string }) {
  return (
    <Button asChild variant="outline" className={className}>
      <a href={`${pictureUrl(id)}?download=1`} download>
        <Download />
        下載
      </a>
    </Button>
  );
}

export function LargeCard({ picture, landing }: { picture: CardPicture; landing?: boolean }) {
  const [words, setWords] = useState(true);
  return (
    <button
      type="button"
      aria-pressed={!words}
      aria-label={words ? "只看圖" : "顯示文字"}
      onClick={() => setWords((w) => !w)}
      className="block w-full rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <PictureCard face={faceOf(picture)} src={pictureUrl(picture.id)} live words={words} landing={landing} />
    </button>
  );
}
