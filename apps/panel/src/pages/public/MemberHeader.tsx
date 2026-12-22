// The header of every member page (the tabs under `/me`, her live page and her world): the ways to the coins,
// her live picture and her room, and a menu with what is about the account. On a phone the words
// fold away, never the links; each keeps its accessible name.

import { ArrowLeft, Coins, Download, Github, House, LogIn, LogOut, Radio } from "lucide-react";
import { type MouseEvent, type ReactNode, useEffect, useRef, useState } from "react";
import type { MemberSession } from "@miyoria/contracts/api";
import { Logo } from "@/components/logo";
import { Dot } from "@/components/status";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { fmtInt } from "@/lib/format";
import { SITE_NAME } from "@/lib/site-name";
import { cn } from "@/lib/utils";
import { GitHubLink, useGitHubLink, useGitHubOutcome } from "./GitHubLink";
import { LIVE_PAGE } from "./live/path";
import { YourData } from "./Member";
import { type MemberTab, memberTabPath, plainClick } from "./member-tabs";
import { ROOM_PAGE } from "./room/path";
import { useRoomOpen } from "./room/link";
import { usePublicStatus } from "./status";
import { useWallet } from "./spend";

/** A link to one of the tabs: followed in the page where `onTab` can, else the browser's. */
function TabLink({
  tab,
  onTab,
  children,
  ...props
}: Omit<React.ComponentProps<"a">, "href" | "onClick"> & { tab: MemberTab; onTab?: (t: MemberTab) => void }) {
  return (
    <a
      {...props}
      href={memberTabPath(tab)}
      onClick={(e: MouseEvent) => {
        if (!onTab || !plainClick(e.nativeEvent)) return;
        e.preventDefault();
        onTab(tab);
      }}
    >
      {children}
    </a>
  );
}

/** What they have, on the way to the coins' tab. A spend shows for a moment as it leaves. */
function BalanceLink({ onTab }: { onTab?: (t: MemberTab) => void }) {
  const w = useWallet().data;
  const balance = w?.can_earn ? w.balance : null;
  const [spent, setSpent] = useState<{ n: number; amount: number } | null>(null);
  const before = useRef(balance);
  useEffect(() => {
    const was = before.current;
    before.current = balance;
    if (was === null || balance === null || balance >= was) return;
    setSpent({ n: Date.now(), amount: was - balance });
  }, [balance]);
  useEffect(() => {
    if (spent === null) return;
    const t = setTimeout(() => setSpent(null), 1400);
    return () => clearTimeout(t);
  }, [spent]);
  if (!w || balance === null) return null;
  return (
    <Button asChild variant="ghost" className="relative tabular-nums">
      <TabLink tab="wallet" onTab={onTab} aria-label={`${fmtInt(balance)} ${w.currency}`}>
        <Coins aria-hidden />
        {fmtInt(balance)}
        <span className="hidden text-muted-foreground sm:inline">{w.currency}</span>
        {spent && (
          <span key={spent.n} aria-hidden className="wallet-spent pointer-events-none absolute top-full right-2 text-xs font-medium text-primary">
            −{fmtInt(spent.amount)}
          </span>
        )}
      </TabLink>
    </Button>
  );
}

function WatchLink() {
  const live = usePublicStatus().data?.live ?? false;
  return (
    <Button asChild variant="ghost">
      <a href={LIVE_PAGE} aria-label={live ? "看直播,直播中" : "看直播"}>
        <Radio aria-hidden />
        <span className="hidden sm:inline">看直播</span>
        {live && <Dot tone="brand" pulse className="size-1.5 [&>span]:size-1.5" />}
      </a>
    </Button>
  );
}

/** The main way out of the member page; nothing while her room is closed to them. */
function RoomLink() {
  if (!useRoomOpen()) return null;
  return (
    <Button asChild variant="secondary">
      <a href={ROOM_PAGE}>
        <House aria-hidden />
        她的房間
      </a>
    </Button>
  );
}

function AccountMenu({ member, onLogout, onBack }: { member: MemberSession; onLogout?: () => void; onBack?: () => void }) {
  const github = useGitHubLink().data?.available === true;
  // Back from GitHub: what came of it is said once, over the block it is about.
  const returned = useGitHubOutcome();
  const [open, setOpen] = useState<"data" | "github" | null>(returned ? "github" : null);
  const close = (o: boolean) => !o && setOpen(null);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="rounded-full" aria-label={`${member.name} 的選單`}>
            {member.avatar_url ? (
              <img src={member.avatar_url} alt="" className="size-7 rounded-full" />
            ) : (
              <span aria-hidden className="grid size-7 place-items-center rounded-full bg-muted text-[13px] font-semibold">
                {[...member.name.trim()][0] ?? "?"}
              </span>
            )}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <p className="max-w-52 truncate px-2 py-1.5 text-xs text-muted-foreground">{member.name}</p>
          <DropdownMenuItem onSelect={() => setOpen("data")}>
            <Download />
            你的資料
          </DropdownMenuItem>
          {github && (
            <DropdownMenuItem onSelect={() => setOpen("github")}>
              <Github />
              GitHub
            </DropdownMenuItem>
          )}
          {onBack && (
            <DropdownMenuItem onSelect={onBack}>
              <ArrowLeft />
              回到管理面板
            </DropdownMenuItem>
          )}
          {onLogout && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={onLogout}>
                <LogOut />
                登出
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={open === "data"} onOpenChange={close}>
        <DialogContent aria-describedby={undefined} className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>你的資料</DialogTitle>
          </DialogHeader>
          <YourData />
        </DialogContent>
      </Dialog>
      <Dialog open={open === "github" && github} onOpenChange={close}>
        <DialogContent aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>GitHub</DialogTitle>
          </DialogHeader>
          <GitHubLink />
        </DialogContent>
      </Dialog>
    </>
  );
}

/** The bar itself, one height everywhere, so what sticks under it knows where. */
export function SiteHeader({ children }: { children: ReactNode }) {
  return (
    <header className="glass-dock sticky top-0 z-30 flex h-13 shrink-0 items-center gap-1 border-b px-3 sm:gap-1.5 sm:px-7">
      {children}
    </header>
  );
}

/** The way back at the left of a page that is not one of the tabs. */
export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Button asChild variant="ghost">
      <a href={href}>
        <ArrowLeft aria-hidden />
        {children}
      </a>
    </Button>
  );
}

export function MemberHeader({
  member,
  onLogout,
  onBack,
  onTab,
  watching = false,
}: {
  member: MemberSession;
  onLogout?: () => void;
  /** An admin looking at their own page: the way back to the admin panel. */
  onBack?: () => void;
  /** Opens a tab in the page; without it the links load it. */
  onTab?: (t: MemberTab) => void;
  /** On a page outside the tabs (her live page, her world): a way back instead of the link to the live one. */
  watching?: boolean;
}) {
  return (
    <SiteHeader>
      <h1 className={cn("text-[15px] font-semibold", watching && "max-sm:sr-only")}>
        <TabLink
          tab="overview"
          onTab={onTab}
          aria-label={SITE_NAME}
          className="flex h-9 items-center gap-2.5 rounded-md px-1 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Logo className="size-5 shrink-0 text-primary" />
          <span className="hidden sm:inline">{SITE_NAME}</span>
        </TabLink>
      </h1>
      {watching && <BackLink href={memberTabPath("overview")}>我的頁面</BackLink>}
      <span className="flex-1" />
      <BalanceLink onTab={onTab} />
      {!watching && <WatchLink />}
      <RoomLink />
      <AccountMenu member={member} onLogout={onLogout} onBack={onBack} />
    </SiteHeader>
  );
}

/** The header of a page anyone may open (her live page, her world): the member's own, or a visitor's with the way to log in. */
export function OpenHeader({
  member,
  pending,
  loginUrl,
  onLogout,
  onBack,
}: {
  member: MemberSession | null;
  /** Not known yet who is looking. */
  pending: boolean;
  /** The login that comes back to this page; null when there is none. */
  loginUrl: string | null;
  onLogout?: () => void;
  onBack?: () => void;
}) {
  if (member) return <MemberHeader member={member} onLogout={onLogout} onBack={onBack} watching />;
  return (
    <SiteHeader>
      {!pending && <BackLink href="/">首頁</BackLink>}
      <h1 className="flex items-center gap-2.5 px-1 text-[15px] font-semibold">
        <Logo className="size-5 shrink-0 text-primary" />
        {SITE_NAME}
      </h1>
      <span className="flex-1" />
      {!pending && loginUrl && (
        <Button asChild variant="outline">
          <a href={loginUrl}>
            <LogIn aria-hidden />
            登入
          </a>
        </Button>
      )}
    </SiteHeader>
  );
}
