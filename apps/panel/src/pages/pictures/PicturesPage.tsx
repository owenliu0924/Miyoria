// 圖片: the pictures for her cards, looked at by the owner before anyone can draw them.

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { AdminPicture, ImportedPictures } from "@miyoria/contracts/api";
import { useApi } from "@/app/connection";
import { Page, PageHeader } from "@/components/page";
import { EmptyLine, QueryView } from "@/components/query-state";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/misc";
import { Segmented } from "@/components/ui/segmented";
import { notify } from "@/lib/notify";
import { PictureCard } from "@/pages/public/pictures/PictureCard";
import { faceOf, numberText, type PictureState, POOL, STATE_EMPTY, STATE_LABEL, usePictureSrc, usePool } from "./data";
import { Editor } from "./Editor";

const STATES: readonly PictureState[] = ["review", "approved", "retired"];

/** True once the element has come near the view; at once where the browser cannot tell. */
function useSeen() {
  const ref = useRef<HTMLButtonElement>(null);
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === "undefined");
  useEffect(() => {
    if (seen || !ref.current) return;
    const watch = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setSeen(true);
      },
      { rootMargin: "400px" },
    );
    watch.observe(ref.current);
    return () => watch.disconnect();
  }, [seen]);
  return { ref, seen };
}

function Thumb({ picture, onOpen }: { picture: AdminPicture; onOpen: () => void }) {
  const { ref, seen } = useSeen();
  const src = usePictureSrc(picture.id, seen);
  return (
    <button
      ref={ref}
      type="button"
      aria-label={`打開 ${numberText(picture.number)} ${picture.title}`}
      className="block w-full rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onClick={onOpen}
    >
      {src ? <PictureCard face={faceOf(picture)} src={src} /> : <Skeleton className="aspect-[5/7] w-full" />}
    </button>
  );
}

/** The picture `step` places from `id` in `list`, round the end; null when there is no other. */
function beside(list: readonly AdminPicture[], id: string, step: 1 | -1): string | null {
  const at = list.findIndex((p) => p.id === id);
  const next = list[(at + step + list.length) % list.length];
  return next && next.id !== id ? next.id : null;
}

/** Lets in every picture that waits, one after another; one the Core refuses stays waiting. */
function LetAllIn({ waiting }: { waiting: AdminPicture[] }) {
  const api = useApi();
  const client = useQueryClient();
  const all = useMutation({
    mutationFn: async () => {
      const refused: unknown[] = [];
      for (const { id } of waiting) {
        try {
          await api.rpc.picturesAdmin.update({ params: { id }, body: { state: "approved" } });
        } catch (e) {
          refused.push(e);
        }
      }
      return refused;
    },
    onSuccess: (refused) => {
      const done = waiting.length - refused.length;
      if (refused.length === 0) notify.ok(`${done} 張都可以抽了`);
      else notify.error(refused[0], `${done} 張可以抽了，${refused.length} 張放不進去`);
    },
    onSettled: () => client.invalidateQueries({ queryKey: POOL }),
  });
  return (
    <Button writes size="sm" busy={all.isPending} onClick={() => all.mutate()}>
      全部放進卡池
    </Button>
  );
}

function Pool({ pictures }: { pictures: AdminPicture[] }) {
  const [tab, setTab] = useState<PictureState>("review");
  const [open, setOpen] = useState<string | null>(null);
  const of = (state: PictureState) => pictures.filter((p) => p.state === state);
  const shown = of(tab);
  const large = pictures.find((p) => p.id === open);

  // Arrow keys go through the pictures of the tab, unless a field or a choice is using them.
  useEffect(() => {
    if (open === null) return;
    const list = pictures.filter((p) => p.state === tab);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.target instanceof HTMLInputElement) return;
      const next = beside(list, open, e.key === "ArrowRight" ? 1 : -1);
      if (next) setOpen(next);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, tab, pictures]);

  // What opens after one is let in or put away: the next one waiting.
  const after = (decided: AdminPicture) => {
    const list = pictures.filter((p) => p.state === "review" || p.id === decided.id);
    setTab("review");
    setOpen(beside(list, decided.id, 1));
  };

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented
          label="狀態"
          size="md"
          value={tab}
          onChange={setTab}
          options={STATES.map((s) => ({ value: s, label: `${STATE_LABEL[s]} ${of(s).length}` }))}
        />
        {tab === "review" && shown.length > 1 && <LetAllIn waiting={shown} />}
      </div>
      {shown.length === 0 ? (
        <EmptyLine>{STATE_EMPTY[tab]}</EmptyLine>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-4">
          {shown.map((p) => (
            <li key={p.id}>
              <Thumb picture={p} onOpen={() => setOpen(p.id)} />
            </li>
          ))}
        </ul>
      )}
      <Dialog open={large !== undefined} onOpenChange={(o) => !o && setOpen(null)}>
        {large && (
          <DialogContent
            className="sm:max-w-5xl"
            // Not into the first field, where the arrow keys would move the cursor.
            onOpenAutoFocus={(e) => {
              e.preventDefault();
              (e.currentTarget as HTMLElement).focus();
            }}
          >
            <Editor key={large.id} picture={large} onDecided={() => after(large)} />
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}

function Imported({ result }: { result: ImportedPictures }) {
  return (
    <div role="status" className="grid gap-1.5 text-[13px]">
      <p>匯入了 {result.imported.length} 張</p>
      {result.problems.length > 0 && (
        <ul aria-label="沒匯入的檔案" className="grid">
          {result.problems.map((p) => (
            <li key={`${p.file}:${p.problem}`} className="flex flex-wrap gap-x-4 border-b border-line-soft py-1.5 last:border-0">
              <span className="font-mono break-all">{p.file}</span>
              <span className="text-primary">{p.problem}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function PicturesPage() {
  const api = useApi();
  const client = useQueryClient();
  const pool = usePool();
  const bring = useMutation({
    mutationFn: (): Promise<ImportedPictures> => api.rpc.picturesAdmin.import(),
    onSuccess: () => client.invalidateQueries({ queryKey: POOL }),
    onError: (e) => notify.error(e, "匯入失敗"),
  });
  return (
    <Page>
      <PageHeader
        title="圖片"
        actions={
          <Button writes variant="outline" size="sm" busy={bring.isPending} onClick={() => bring.mutate()}>
            <Upload />
            匯入
          </Button>
        }
      />
      {bring.data && <Imported result={bring.data} />}
      <QueryView query={pool}>{(data) => <Pool pictures={data.pictures} />}</QueryView>
    </Page>
  );
}
