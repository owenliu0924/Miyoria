import { useQuery } from "@tanstack/react-query";
import { useApi } from "@/app/connection";
import { Page } from "@/components/page";
import { OpenHeader } from "../MemberHeader";
import { LiveStage } from "./LiveStage";
import type { SourceFactory } from "./feed";
import { LIVE_PAGE } from "./path";

export { isLivePath, LIVE_PAGE } from "./path";

/**
 * `/watch`: her, for anyone with the link. Watching needs nothing; patting needs a Discord login,
 * which comes back here. The way out is the member's own page, or the front page for a visitor.
 * Nothing on it talks to an admin route.
 */
export function LivePage({
  source,
  onLogout,
  onBack,
}: {
  source?: SourceFactory | null;
  onLogout?: () => void;
  /** An admin: the way back to the admin panel. */
  onBack?: () => void;
}) {
  const api = useApi();
  const member = useQuery({
    queryKey: ["member", "session"],
    queryFn: ({ signal }) => api.rpc.member.session(undefined, { signal }),
    retry: false,
  });
  const methods = useQuery(api.q.auth.methods.queryOptions({ retry: false }));
  const who = member.data ?? null;
  const loginUrl = methods.data?.discord ? api.discordLoginUrl(LIVE_PAGE) : null;
  return (
    <div className="flex min-h-svh flex-col">
      <OpenHeader member={who} pending={member.isPending} loginUrl={loginUrl} onLogout={onLogout} onBack={onBack} />
      <main className="flex min-w-0 flex-1 flex-col">
        <Page>
          {member.isPending ? (
            <div className="min-h-80" aria-busy="true" aria-label="讀取中" />
          ) : (
            <LiveStage member={who} loginUrl={loginUrl} source={source} size="page" />
          )}
        </Page>
      </main>
    </div>
  );
}
