// `/world`: the one snowfield she walks in, the same for everybody. Anyone may look; a member can give her one
// thing for the road. The scene is the page; where it cannot be drawn, or motion is not wanted, the same is there
// to read. Nothing here talks to an admin route.

import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { Journey, JourneyGift } from "@miyoria/contracts/api";
import { isNotProvided } from "@/api/http";
import { useApi } from "@/app/connection";
import { Page } from "@/components/page";
import { EmptyLine, ErrorLine } from "@/components/query-state";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { useReducedMotion } from "@/hooks/use-mobile";
import { SITE_NAME } from "@/lib/site-name";
import { WORLD } from "@/lib/world";
import { OpenHeader } from "../MemberHeader";
import { foundLine, stateLine, whereLine } from "./journey";
import { Bag, FindCard } from "./Parts";
import { WORLD_PAGE } from "./path";
import { Stage } from "./Stage";
import { useJourney, useMemberJourney, useNow } from "./use-journey";
import "./world.css";

function hasWebGl(): boolean {
  try {
    return document.createElement("canvas").getContext("webgl2") !== null;
  } catch {
    return false;
  }
}

/** The same to read: where she is, what she found, and what is behind the scene's button. */
function StillPage({ journey, gift, loginUrl }: { journey: Journey; gift: JourneyGift | null; loginUrl: string | null }) {
  const now = useNow(30_000);
  return (
    <Page>
      <div className="grid gap-0.5">
        <p className="text-lg font-semibold tabular-nums">{whereLine(journey, now)}</p>
        <p className="text-sm text-muted-foreground">{stateLine(journey, now)}</p>
      </div>
      <div className="grid items-start gap-(--stage-gap) lg:grid-cols-2">
        <Card aria-label="碰到的東西">
          <CardHeader>
            <CardTitle>碰到的東西</CardTitle>
          </CardHeader>
          {journey.finds.length === 0 ? (
            <EmptyLine>{foundLine(journey)}</EmptyLine>
          ) : (
            <>
              <p className="text-[13px] text-muted-foreground">{foundLine(journey)}</p>
              <ul className="divide-y divide-line-soft">
                {journey.finds.map((f) => (
                  <li key={f.id} className="py-3">
                    <FindCard find={f} />
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
        <Bag journey={journey} gift={gift} loginUrl={loginUrl} />
      </div>
    </Page>
  );
}

export function WorldPage({ onLogout, onBack }: { onLogout?: () => void; onBack?: () => void }) {
  const api = useApi();
  const member = useQuery({
    queryKey: ["member", "session"],
    queryFn: ({ signal }) => api.rpc.member.session(undefined, { signal }),
    retry: false,
  });
  const methods = useQuery(api.q.auth.methods.queryOptions({ retry: false }));
  const who = member.data ?? null;
  const loginUrl = methods.data?.discord ? api.discordLoginUrl(WORLD_PAGE) : null;
  const mine = useMemberJourney(who !== null);
  // A visitor's view, and a member's whenever their own is refused.
  const open = useJourney(member.isError || mine.isError);
  const journey: Journey | undefined = mine.data ?? open.data;
  const gift = mine.data?.gift ?? (who ? { can: false, why: "現在不能給東西", things: [] } : null);

  const still = useReducedMotion();
  const [drawn, setDrawn] = useState(hasWebGl);
  useEffect(() => {
    document.title = `雪原 · ${SITE_NAME}`;
  }, []);

  return (
    <div className="flex min-h-svh flex-col">
      <OpenHeader member={who} pending={member.isPending} loginUrl={loginUrl} onLogout={onLogout} onBack={onBack} />
      <main className="flex min-w-0 flex-1 flex-col">
        <h2 className="sr-only">{WORLD.pronoun}走路的雪原</h2>
        {journey ? (
          drawn && !still ? (
            <Stage journey={journey} gift={gift} loginUrl={loginUrl} failed={() => setDrawn(false)} />
          ) : (
            <StillPage journey={journey} gift={gift} loginUrl={loginUrl} />
          )
        ) : open.isError ? (
          <Page>
            {isNotProvided(open.error) ? <EmptyLine>這裡還沒有開放</EmptyLine> : <ErrorLine error={open.error} onRetry={() => void open.refetch()} />}
          </Page>
        ) : (
          <div className="min-h-80" aria-busy="true" aria-label="讀取中" />
        )}
      </main>
    </div>
  );
}

export default WorldPage;
