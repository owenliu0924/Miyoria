// `/world`: the one snowfield she walks in, the same for everybody. Anyone may look; a member can give her
// something, the same way as on the member page. The scene is the page; where it cannot be drawn, or motion is not wanted, the same is there
// to read. Nothing here talks to an admin route.

import { useQuery } from "@tanstack/react-query";
import { LogOut } from "lucide-react";
import { useEffect, useState } from "react";
import type { Journey } from "@miyoria/contracts/api";
import { isNotProvided } from "@/api/http";
import { useApi } from "@/app/connection";
import { Page } from "@/components/page";
import { EmptyLine, ErrorLine } from "@/components/query-state";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { useReducedMotion } from "@/hooks/use-mobile";
import { SITE_NAME } from "@/lib/site-name";
import { WORLD } from "@/lib/world";
import { OpenHeader } from "../MemberHeader";
import { foundLine, insideLine, stateLine, whereLine } from "./journey";
import { Bag, FindCard, HomeThings } from "./Parts";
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
function StillPage({ journey, member, loginUrl }: { journey: Journey; member: boolean; loginUrl: string | null }) {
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
        <Bag journey={journey} member={member} loginUrl={loginUrl} />
      </div>
    </Page>
  );
}

/** The inside to read: whether she is in, and what friends gave her. */
function StillInside({ journey, onOut }: { journey: Journey; onOut: () => void }) {
  return (
    <Page>
      <div className="flex items-start justify-between gap-4">
        <div className="grid gap-0.5">
          <p className="text-lg font-semibold">{WORLD.pronoun}家</p>
          <p className="text-sm text-muted-foreground">{insideLine(journey)}</p>
        </div>
        <Button variant="outline" onClick={onOut}>
          <LogOut aria-hidden />
          出去
        </Button>
      </div>
      <Card aria-label="家裡的東西">
        <CardHeader>
          <CardTitle>家裡的東西</CardTitle>
        </CardHeader>
        <HomeThings things={journey.home} titled={false} />
      </Card>
    </Page>
  );
}

interface WorldPageProps {
  onLogout?: () => void;
  onBack?: () => void;
  /** Inside her house (`/world?in`), and how to change that; without these the page keeps it itself. */
  inside?: boolean;
  onInside?: (on: boolean) => void;
}

export function WorldPage({ onLogout, onBack, inside: asked, onInside }: WorldPageProps) {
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

  const still = useReducedMotion();
  const [drawn, setDrawn] = useState(hasWebGl);
  const [own, setOwn] = useState(false);
  const inside = asked ?? own;
  const go = onInside ?? setOwn;
  useEffect(() => {
    document.title = `${inside ? `${WORLD.pronoun}家` : "雪原"} · ${SITE_NAME}`;
  }, [inside]);

  return (
    <div className="flex min-h-svh flex-col">
      <OpenHeader member={who} pending={member.isPending} loginUrl={loginUrl} onLogout={onLogout} onBack={onBack} />
      <main className="flex min-w-0 flex-1 flex-col">
        <h2 className="sr-only">{WORLD.pronoun}{inside ? "家裡面" : "走路的雪原"}</h2>
        {journey ? (
          drawn && !still ? (
            <Stage journey={journey} member={who !== null} loginUrl={loginUrl} failed={() => setDrawn(false)} inside={inside} onInside={go} />
          ) : inside ? (
            <StillInside journey={journey} onOut={() => go(false)} />
          ) : (
            <StillPage journey={journey} member={who !== null} loginUrl={loginUrl} />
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
