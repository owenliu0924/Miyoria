// One picture, large, with what the owner may change beside it: its title, stars, day and where her
// face is, and whether it can be drawn.

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type MouseEvent, useState } from "react";
import type { AdminPicture, AdminPictures, UpdatePictureRequest } from "@miyoria/contracts/api";
import { describeError } from "@/api/http";
import { useApi } from "@/app/connection";
import { useCanWrite } from "@/app/session";
import { Button } from "@/components/ui/button";
import { DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/misc";
import { Segmented } from "@/components/ui/segmented";
import { notify } from "@/lib/notify";
import { KIND_LABEL, numberText, POOL, STATE_LABEL, usePictureSrc } from "./data";

/** Where in the picture a click landed, 0 to 1. */
function spot(e: MouseEvent<HTMLElement>): { x: number; y: number } | null {
  const box = e.currentTarget.getBoundingClientRect();
  if (box.width <= 0 || box.height <= 0) return null;
  const part = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000;
  return { x: part((e.clientX - box.left) / box.width), y: part((e.clientY - box.top) / box.height) };
}

export function Editor({ picture, onDecided }: { picture: AdminPicture; onDecided: () => void }) {
  const api = useApi();
  const client = useQueryClient();
  const canWrite = useCanWrite();
  const src = usePictureSrc(picture.id);
  const [title, setTitle] = useState(picture.title);
  const [stars, setStars] = useState(picture.stars);
  const [day, setDay] = useState(picture.happened_at ?? "");
  const [face, setFace] = useState({ x: picture.face_x, y: picture.face_y });

  const changes: UpdatePictureRequest = {
    ...(title.trim() !== picture.title ? { title: title.trim() } : {}),
    // The pool holds three and four stars only.
    ...(stars !== picture.stars && (stars === 3 || stars === 4) ? { stars } : {}),
    ...(day !== (picture.happened_at ?? "") ? { happened_at: day || null } : {}),
    ...(face.x !== picture.face_x ? { face_x: face.x } : {}),
    ...(face.y !== picture.face_y ? { face_y: face.y } : {}),
  };
  const dirty = Object.keys(changes).length > 0;

  const update = useMutation({
    mutationFn: (body: UpdatePictureRequest) => api.rpc.picturesAdmin.update({ params: { id: picture.id }, body }),
    onSuccess: (saved) => {
      client.setQueryData<AdminPictures>(POOL, (pool) => pool && { pictures: pool.pictures.map((p) => (p.id === saved.id ? saved : p)) });
      void client.invalidateQueries({ queryKey: POOL });
    },
  });
  const save = () => update.mutate(changes, { onSuccess: () => notify.ok("存好了") });
  const decide = (state: "approved" | "retired") => update.mutate({ ...changes, state }, { onSuccess: onDecided });
  const busy = update.isPending;
  const untitled = title.trim() === "";

  return (
    <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_17rem]">
      <div className="min-w-0 justify-self-center">
        {src ? (
          <div className="relative w-fit">
            <button
              type="button"
              aria-label="點一下標出她的臉"
              disabled={!canWrite}
              className="block cursor-crosshair rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
              onClick={(e) => {
                const at = spot(e);
                if (at) setFace(at);
              }}
            >
              <img src={src} alt={picture.title} draggable={false} className="block max-h-[75dvh] max-w-full rounded-md" />
            </button>
            <span
              data-testid="face-marker"
              aria-hidden
              className="pointer-events-none absolute size-7 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-primary shadow-[0_0_0_1px_#000a]"
              style={{ left: `${face.x * 100}%`, top: `${face.y * 100}%` }}
            />
          </div>
        ) : (
          <Skeleton className="aspect-[5/7] h-[60dvh]" />
        )}
      </div>

      <form
        className="flex min-w-0 flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (canWrite && dirty && !untitled && !busy) save();
        }}
      >
        <DialogTitle className="pr-6">
          {numberText(picture.number)} · {STATE_LABEL[picture.state]}
        </DialogTitle>
        <Field label="名稱" htmlFor="picture-title">
          <Input id="picture-title" value={title} maxLength={40} disabled={!canWrite} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <div className="grid justify-items-start gap-2">
          <span className="text-[13px] font-medium">星數</span>
          <Segmented
            label="星數"
            size="md"
            disabled={!canWrite}
            value={String(stars)}
            onChange={(v) => setStars(v === "4" ? 4 : 3)}
            options={[
              { value: "3", label: "3 星" },
              { value: "4", label: "4 星" },
            ]}
          />
        </div>
        <Field label="發生的日子" htmlFor="picture-day">
          <Input id="picture-day" type="date" value={day} disabled={!canWrite} onChange={(e) => setDay(e.target.value)} />
        </Field>
        <dl className="grid grid-cols-[4rem_1fr] gap-y-1.5 text-[13px]">
          <dt className="text-muted-foreground">種類</dt>
          <dd>{KIND_LABEL[picture.kind]}</dd>
          <dt className="text-muted-foreground">編號</dt>
          <dd className="tabular-nums">{numberText(picture.number)}</dd>
        </dl>
        {update.isError && (
          <p role="alert" className="text-[13px] text-primary">
            {describeError(update.error)}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {picture.state !== "approved" && (
            <Button writes disabled={untitled || busy} onClick={() => decide("approved")}>
              放進卡池
            </Button>
          )}
          {picture.state !== "retired" && (
            <Button writes variant="outline" disabled={untitled || busy} onClick={() => decide("retired")}>
              收起來
            </Button>
          )}
          <Button writes variant="outline" disabled={!dirty || untitled || busy} onClick={save}>
            儲存
          </Button>
        </div>
      </form>
    </div>
  );
}
