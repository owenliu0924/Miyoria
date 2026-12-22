// What there is to read about her journey, the same in the scene's panel and on the still page: a thing she
// found, her diary, what she carries, the gift for the road and what is in her house.

import { Backpack, LogIn } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import type { Journey, JourneyFind, JourneyGift, JourneyHomeThing } from "@miyoria/contracts/api";
import { EmptyLine } from "@/components/query-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { WORLD } from "@/lib/world";
import { dayLabel } from "./journey";
import { useGive } from "./use-journey";

const HER = WORLD.pronoun;

/** A thing she found: the day, what she said there, and her drawing of it if there is one. */
export function FindCard({ find, titled = true }: { find: JourneyFind; titled?: boolean }) {
  return (
    <div className="grid gap-2">
      <div className="flex items-baseline justify-between gap-4">
        {titled && <h3 className="text-sm font-semibold">{find.title}</h3>}
        <p className="shrink-0 text-xs text-muted-foreground">
          {dayLabel(find.at)},{find.km.toFixed(1)} 公里
        </p>
      </div>
      {find.said && <p className="text-[13px] leading-relaxed">{find.said}</p>}
      {find.picture && (
        <img src={find.picture} alt={`${HER}畫的${find.title}`} loading="lazy" className="max-h-72 max-w-full rounded-md bg-white" />
      )}
    </div>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="grid gap-1">
      <h3 id={id} className="text-[13px] font-medium">
        {title}
      </h3>
      {children}
    </section>
  );
}

export function Diary({ days }: { days: Journey["diary"] }) {
  return (
    <Block title={`${HER}的日記`}>
      {days.length === 0 ? (
        <EmptyLine>還沒有寫</EmptyLine>
      ) : (
        <ul className="divide-y divide-line-soft">
          {days.map((d) => (
            <li key={d.day} className="grid grid-cols-[4.75rem_minmax(0,1fr)] gap-3 py-(--row-y)">
              <span className="pt-px text-xs leading-5 text-muted-foreground">{dayLabel(d.day)}</span>
              <p className="text-[13px] leading-5">{d.text}</p>
            </li>
          ))}
        </ul>
      )}
    </Block>
  );
}

const Yours = () => <Badge variant="brand">你給的</Badge>;

function Carrying({ things }: { things: Journey["carrying"] }) {
  return (
    <Block title="帶在路上的">
      {things.length === 0 ? (
        <EmptyLine>行李是空的</EmptyLine>
      ) : (
        <ul className="flex flex-wrap gap-x-4 gap-y-1.5 py-(--row-y)">
          {things.map((t, i) => (
            <li key={`${t.id}-${i}`} className="flex items-center gap-1.5 text-[13px]">
              {t.name}
              {t.yours && <Yours />}
            </li>
          ))}
        </ul>
      )}
    </Block>
  );
}

function Give({ gift }: { gift: JourneyGift }) {
  const [picked, setPicked] = useState<string | null>(null);
  const give = useGive();
  const name = useId();
  if (!gift.can) return gift.why ? <p className="py-(--row-y) text-[13px] text-muted-foreground">{gift.why}</p> : null;
  return (
    <form
      className="grid gap-3 pt-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (picked) give.mutate(picked);
      }}
    >
      <fieldset className="flex flex-wrap gap-1.5" disabled={give.isPending}>
        <legend className="sr-only">選一樣給{HER}帶著</legend>
        {gift.things.map((t) => (
          <label
            key={t.id}
            className={cn(
              "inline-flex min-h-8 cursor-pointer items-center rounded-md bg-control px-2.5 text-[13px] transition-colors hover:bg-control-hover pointer-coarse:min-h-10",
              "has-checked:bg-secondary has-checked:text-secondary-foreground has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring",
            )}
          >
            <input type="radio" name={name} value={t.id} checked={picked === t.id} onChange={() => setPicked(t.id)} className="sr-only" />
            {t.name}
          </label>
        ))}
      </fieldset>
      <Button type="submit" className="justify-self-start" disabled={picked === null} busy={give.isPending}>
        <Backpack aria-hidden />
        放進{HER}的行李
      </Button>
    </form>
  );
}

/** Who gave it is as the Core tells it; someone not to be named is just a friend. */
export function HomeThings({ things, titled = true }: { things: readonly JourneyHomeThing[]; titled?: boolean }) {
  const list =
    things.length === 0 ? (
      <EmptyLine>還沒有朋友給的東西</EmptyLine>
    ) : (
      <ul className="divide-y divide-line-soft">
        {things.map((t, i) => (
          <li key={`${t.id}-${t.at}-${i}`} className="flex items-baseline gap-3 py-(--row-y)">
            <span className="min-w-0 flex-1 text-[13px]">{t.name}</span>
            {t.yours ? <Yours /> : <span className="truncate text-xs text-muted-foreground">{t.by ?? "一位朋友"}</span>}
            <span className="shrink-0 text-xs text-muted-foreground">{dayLabel(t.at)}</span>
          </li>
        ))}
      </ul>
    );
  return titled ? <Block title={`${HER}家裡的東西`}>{list}</Block> : list;
}

/** Everything behind the one quiet button. `gift` is null for a visitor, who gets the way to log in. */
export function Bag({ journey, gift, loginUrl }: { journey: Journey; gift: JourneyGift | null; loginUrl: string | null }) {
  return (
    <div className="grid gap-6">
      <Diary days={journey.diary} />
      <Carrying things={journey.carrying} />
      <Block title={`給${HER}一樣路上用的東西`}>
        {gift ? (
          <Give gift={gift} />
        ) : loginUrl ? (
          <Button asChild variant="outline" className="mt-1.5 justify-self-start">
            <a href={loginUrl}>
              <LogIn aria-hidden />
              登入後可以給
            </a>
          </Button>
        ) : (
          <EmptyLine>登入後可以給</EmptyLine>
        )}
      </Block>
      <HomeThings things={journey.home} />
    </div>
  );
}
