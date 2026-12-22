// What there is to read about her journey, the same in the scene's panel and on the still page: a thing she
// found, her diary, what she carries, the gift form of the member page and what is in her house.

import { LogIn } from "lucide-react";
import { type ReactNode, useId } from "react";
import type { Journey, JourneyFind, JourneyHomeThing } from "@miyoria/contracts/api";
import { EmptyLine } from "@/components/query-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { WORLD } from "@/lib/world";
import { GiveHer } from "../Gifts";
import { dayLabel } from "./journey";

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

const Yours = () => <Badge variant="brand">你送的</Badge>;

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

/** Who gave it is as the Core tells it; someone not to be named is just a friend. */
export const giverOf = (t: JourneyHomeThing) => t.by ?? "一位朋友";

/** What is in her house, one a line. `onPick`: inside, a name leads to where the thing stands. */
export function HomeThings({ things, titled = true, onPick }: { things: readonly JourneyHomeThing[]; titled?: boolean; onPick?: (id: string) => void }) {
  const list =
    things.length === 0 ? (
      <EmptyLine>還沒有朋友送的東西</EmptyLine>
    ) : (
      <ul className="divide-y divide-line-soft">
        {things.map((t, i) => (
          <li key={`${t.id}-${t.at}-${i}`} className="flex items-baseline gap-3 py-(--row-y)">
            {onPick ? (
              <button
                type="button"
                onClick={() => onPick(t.id)}
                className="min-w-0 flex-1 rounded-sm text-left text-[13px] underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11"
              >
                {t.name}
              </button>
            ) : (
              <span className="min-w-0 flex-1 text-[13px]">{t.name}</span>
            )}
            {t.yours ? <Yours /> : <span className="truncate text-xs text-muted-foreground">{giverOf(t)}</span>}
            <span className="shrink-0 text-xs text-muted-foreground">{dayLabel(t.at)}</span>
          </li>
        ))}
      </ul>
    );
  return titled ? <Block title={`${HER}家裡的東西`}>{list}</Block> : list;
}

/** Everything behind the one quiet button. A visitor gets the way to log in instead of the gift form. */
export function Bag({ journey, member, loginUrl }: { journey: Journey; member: boolean; loginUrl: string | null }) {
  return (
    <div className="grid gap-6">
      <Diary days={journey.diary} />
      <Carrying things={journey.carrying} />
      <Block title={`送${HER}一樣東西`}>
        <div className="grid gap-3">
          <p className="text-[13px] text-muted-foreground">{HER}收下的東西會放在家裡,下次出門可能會帶著。</p>
          {member ? (
            <GiveHer />
          ) : loginUrl ? (
            <Button asChild variant="outline" className="justify-self-start">
              <a href={loginUrl}>
                <LogIn aria-hidden />
                登入後可以送
              </a>
            </Button>
          ) : (
            <EmptyLine>登入後可以送</EmptyLine>
          )}
        </div>
      </Block>
      <HomeThings things={journey.home} />
    </div>
  );
}
