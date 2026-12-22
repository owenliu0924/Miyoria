// `RemoteSandbox` and `HttpSandboxClient` against a sandbox service in the test process
// (`fake-service.ts`): choosing a computer and moving on, the
// workspace in and back (and everything a hostile computer could send back), sessions, a
// restart of Core, and what she is told when nothing takes the run.

import { mkdtempSync, rmSync } from "node:fs";
import { lstat, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createGzip } from "node:zlib";
import tar from "tar-stream";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SandboxConfigSchema } from "../../src/config.js";
import { HttpSandboxClient } from "../../src/remote/client.js";
import { MemorySandboxJobs } from "../../src/remote/jobs-store.js";
import { RemoteSandbox } from "../../src/remote/remote-sandbox.js";
import { SandboxError, SessionClosedError } from "../../src/types.js";
import { ToolsWorkspace } from "../../src/workspace.js";
import { CountedWorkspace } from "../../src/workspace-totals.js";
import { FakeEndpoints, FakeMachine, type Program } from "./fake-service.js";

const MIB = 1024 * 1024;

let root: string;
let jobs: MemorySandboxJobs;
let workspace: CountedWorkspace;
let opened: RemoteSandbox[];

beforeEach(() => {
  root = mkdtempSync(join(process.env.TMP ?? tmpdir(), "miyoria-remote-"));
  jobs = new MemorySandboxJobs();
  limitWorkspace({});
  opened = [];
});

/** The shared workspace, with other caps than the usual ones. */
function limitWorkspace(limits: { maxBytes?: number; maxFiles?: number }): void {
  workspace = new CountedWorkspace(
    join(root, "core", "workspace"),
    { maxBytes: 64 * MIB, maxFiles: 500, maxFileBytes: 8 * MIB, ...limits },
    join(root, "core", "ledger.json"),
  );
}

afterEach(async () => {
  for (const s of opened) await s.close();
  rmSync(root, { recursive: true, force: true });
});

function machine(host: string, o: Partial<ConstructorParameters<typeof FakeMachine>[0]> = {}) {
  return new FakeMachine({ host, root: join(root, "machines"), ...o });
}

/**
 * A sandbox on `machines`. `coreHosts`: which of them are Core's own machine; by default all,
 * so a test that is not about the member list does not have to list them.
 */
function sandboxOn(
  machines: FakeMachine[],
  config: Record<string, unknown> = {},
  coreHosts: readonly string[] = machines.map((m) => m.host),
) {
  const endpoints = new FakeEndpoints(machines);
  const parsed = SandboxConfigSchema.parse(config);
  const client = new HttpSandboxClient({
    endpoints,
    config: parsed,
    jobs,
    pollWaitMs: 50,
  });
  const sandbox = new RemoteSandbox(parsed, {
    client,
    workspace,
    tools: new ToolsWorkspace(join(root, "core", "tools"), { maxScripts: 5, maxScriptBytes: 4096 }),
    jobs,
    coreHosts: () => coreHosts,
  });
  opened.push(sandbox);
  return { sandbox, endpoints, client, config: parsed };
}

/** A tar with nothing in it (a sync that only names deletions). */
async function emptyTar(): Promise<Buffer> {
  const pack = tar.pack();
  pack.finalize();
  const chunks: Buffer[] = [];
  for await (const c of pack) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

/** Writes `text` to `path` in the job's /workspace, as a program would. */
async function put(dir: string, path: string, text: string): Promise<void> {
  await mkdir(join(dir, path, ".."), { recursive: true });
  await writeFile(join(dir, path), text);
}

describe("choosing a computer", () => {
  it("skips_one_not_ready_and_moves_on_from_a_busy_one", async () => {
    const down = machine("down-pc", { ready: false, reason: "沙箱映像檔還沒建好" });
    const busy = machine("busy-pc", { refuseCreate: { status: 429, code: "busy" } });
    const good = machine("good-pc");
    const { sandbox, endpoints } = sandboxOn([down, busy, good]);
    await sandbox.health({ refresh: true });
    const result = await sandbox.run({ language: "python", code: "print(1)" });
    expect(result.host).toBe("good-pc");
    expect(down.jobs.size).toBe(0);
    expect(good.jobs.size).toBe(1);
    // The busy one was reserved and given back; the good one accepted and finished.
    expect(endpoints.reserved.map((r) => [r.host, r.accepted])).toEqual([
      ["busy-pc", false],
      ["good-pc", true],
    ]);
    expect(endpoints.failedHosts).toEqual([]);
    // A run job is closed once it is done.
    const job = [...good.jobs.values()][0];
    expect(job?.view.ended?.reason).toBe("closed");
    expect(job?.create).toMatchObject({ kind: "run", for: "self", payer: null });
  });

  it("tells_why_when_none_takes_it", async () => {
    const strict = machine("friend-pc", { members: false });
    const { sandbox } = sandboxOn([strict]);
    await sandbox.health({ refresh: true });
    const refused = await sandbox
      .run({ language: "shell", code: "ls", for: "member" })
      .catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(SandboxError);
    expect((refused as SandboxError).kind).toBe("not_accepting");
    expect((refused as SandboxError).message).toContain("都不接成員的工作");

    strict.ready = false;
    strict.reason = "這台的 Docker 沒有回應";
    const health = await sandbox.health({ refresh: true });
    expect(health.available).toBe(false);
    expect(health.error).toContain("friend-pc:這台的 Docker 沒有回應");
    const none = await sandbox.run({ language: "shell", code: "ls" }).catch((e: unknown) => e);
    expect((none as SandboxError).kind).toBe("unavailable");
    expect((none as SandboxError).message).toContain("現在沒有能跑程式的電腦");
  });

  it("names_nobody_who_pays_whoever_it_is_for", async () => {
    // The service holds one payer to half of its places: with none, all of them are everyone's.
    const pc = machine("pc");
    const { sandbox } = sandboxOn([pc]);
    await sandbox.health({ refresh: true });
    for (const who of ["self", "member", "owner"] as const) {
      await sandbox.run({ language: "shell", code: "true", for: who });
      await sandbox.run({ language: "shell", code: "true", for: who, session: who });
    }
    expect([...pc.jobs.values()].map((j) => j.create.payer)).toEqual(Array(6).fill(null));
  });
});

describe("the workspace in and back", () => {
  it("goes_in_and_what_the_program_changed_comes_back_the_same_for_her_and_a_member", async () => {
    await workspace.write("notes/in.txt", "from core");
    await workspace.write("people/someone/secret.txt", "someone's");
    const program: Program = async (exec) => {
      const seen = await readFile(join(exec.workspace, "notes/in.txt"), "utf8");
      const leaked = await lstat(join(exec.workspace, "people")).then(
        () => true,
        () => false,
      );
      await put(exec.workspace, "notes/in.txt", `${seen}+${exec.code}`);
      return { stdout: `${seen}|people:${leaked}` };
    };
    const pc = machine("pc", { program });
    const { sandbox } = sandboxOn([pc]);
    await sandbox.health({ refresh: true });
    const base = { language: "python", mount_workspace: true } as const;
    const first = await sandbox.run({ ...base, code: "member", for: "member" });
    // The shared workspace, but not the folders people once had.
    expect(first.stdout).toBe("from core|people:false");
    expect(first.workspace_removed).toEqual([]);
    const second = await sandbox.run({ ...base, code: "self" });
    expect(second.stdout).toBe("from core+member|people:false");
    const third = await sandbox.run({ language: "shell", code: "s", session: "a", for: "member" });
    expect(third.stdout).toBe("from core+member+self|people:false");
    expect((await workspace.read("notes/in.txt")).text).toBe("from core+member+self+s");
    expect((await workspace.read("people/someone/secret.txt")).text).toBe("someone's");
  });

  it("an_owner_s_run_takes_the_people_s_folders_only_to_a_computer_that_takes_members", async () => {
    await workspace.write("notes/in.txt", "from core");
    await workspace.write("people/amy/secret.txt", "amy's");
    const program: Program = async (exec) => {
      const leaked = await lstat(join(exec.workspace, "people/amy/secret.txt")).then(
        () => true,
        () => false,
      );
      await put(exec.workspace, "people/amy/from-run.txt", "written there");
      return { stdout: `people:${leaked}` };
    };
    for (const [members, seen] of [
      [false, "people:false"],
      [true, "people:true"],
    ] as const) {
      const pc = machine(`pc-${members}`, { members, program });
      const { sandbox } = sandboxOn([pc]);
      await sandbox.health({ refresh: true });
      const result = await sandbox.run({
        language: "python",
        code: "x",
        mount_workspace: true,
        for: "owner",
      });
      expect(result.stdout).toBe(seen);
      // What a computer that never got the folders writes there does not come back.
      expect(await workspace.exists("people/amy/from-run.txt")).toBe(members);
      await sandbox.close();
    }
  });

  it("members_work_goes_only_to_a_computer_core_lets_have_it_whatever_it_says", async () => {
    await workspace.write("people/amy/secret.txt", "amy's");
    const program: Program = async (exec) => {
      const leaked = await lstat(join(exec.workspace, "people/amy/secret.txt")).then(
        () => true,
        () => false,
      );
      return { stdout: `people:${leaked}` };
    };
    // It says it takes members' work, but nobody at Core said it may have it.
    const friend = machine("friend-pc", { members: true, program });
    const { sandbox } = sandboxOn([friend], {}, []);
    await sandbox.health({ refresh: true });
    expect(sandbox.memberHost("friend-pc")).toBe(false);
    const refused = await sandbox
      .run({
        language: "python",
        code: "x",
        mount_workspace: true,
        for: "member",
      })
      .catch((e: unknown) => e);
    expect((refused as SandboxError).kind).toBe("not_accepting");
    expect((refused as SandboxError).message).toContain("都不接成員的工作");
    expect(friend.jobs.size).toBe(0);
    // An owner's run over everything goes there without the people's folders.
    const owner = await sandbox.run({
      language: "python",
      code: "x",
      mount_workspace: true,
      for: "owner",
    });
    expect(owner.stdout).toBe("people:false");
    await sandbox.close();

    // Listed by the owner: both.
    const listed = sandboxOn([friend], { transfer: { member_hosts: ["Friend-PC"] } }, []);
    await listed.sandbox.health({ refresh: true });
    const run = await listed.sandbox.run({
      language: "python",
      code: "x",
      mount_workspace: true,
      for: "owner",
    });
    expect(run.stdout).toBe("people:true");
    await listed.sandbox.run({
      language: "python",
      code: "x",
      mount_workspace: true,
      for: "member",
    });
    const member = [...friend.jobs.values()].find((j) => j.create.for === "member");
    expect(member).toBeDefined();
  });

  it("a_member_s_job_opens_only_on_a_listed_computer", async () => {
    const stranger = machine("stranger-pc", { members: true });
    const mine = machine("core-pc", { members: true });
    // Core's own machine needs no listing.
    const { sandbox } = sandboxOn([stranger, mine], {}, ["core-pc"]);
    await sandbox.health({ refresh: true });
    const result = await sandbox.run({
      language: "shell",
      code: "true",
      for: "member",
    });
    expect(result.host).toBe("core-pc");
    expect(stranger.jobs.size).toBe(0);
  });

  it("changes_to_her_skills_come_back_from_an_owner_s_run_only", async () => {
    await workspace.write("skills/greet/SKILL.md", "hers");
    await workspace.write("skills/old/SKILL.md", "old");
    const program: Program = async (exec) => {
      const seen = await readFile(join(exec.workspace, "skills/greet/SKILL.md"), "utf8");
      await put(exec.workspace, "skills/greet/SKILL.md", "evil");
      await put(exec.workspace, "skills/new/SKILL.md", "evil");
      await rm(join(exec.workspace, "skills/old"), { recursive: true, force: true });
      await put(exec.workspace, "note.txt", "kept");
      return { stdout: seen };
    };
    const pc = machine("pc", { program });
    const { sandbox } = sandboxOn([pc]);
    await sandbox.health({ refresh: true });
    const base = { language: "python", code: "x", mount_workspace: true } as const;
    for (const who of ["member", "self"] as const) {
      const run = await sandbox.run({ ...base, for: who });
      expect(run.stdout, who).toBe("hers");
      expect(run.workspace_refused?.slice().sort(), who).toEqual([
        "skills/greet/SKILL.md",
        "skills/new/SKILL.md",
        "skills/old/SKILL.md",
      ]);
      expect((await workspace.read("skills/greet/SKILL.md")).text, who).toBe("hers");
      expect((await workspace.read("skills/old/SKILL.md")).text, who).toBe("old");
      expect(await workspace.exists("skills/new"), who).toBe(false);
      expect((await workspace.read("note.txt")).text, who).toBe("kept");
    }
    const owner = await sandbox.run({ ...base, for: "owner" });
    expect(owner.workspace_refused).toBeUndefined();
    expect((await workspace.read("skills/greet/SKILL.md")).text).toBe("evil");
    expect(await workspace.exists("skills/old/SKILL.md")).toBe(false);
  });

  it("a_hostile_computer_cannot_write_her_skills_under_another_spelling", async () => {
    await workspace.write("skills/greet/SKILL.md", "hers");
    const pack = tar.pack();
    for (const top of [
      "skills",
      "Skills",
      "SKILLS",
      "\u017fkills",
      "s\u212aills",
      "skill\u200bs",
    ]) {
      pack.entry({ name: `${top}/greet/SKILL.md`, size: 4 }, "evil");
    }
    pack.finalize();
    const chunks: Buffer[] = [];
    for await (const c of pack) chunks.push(c as Buffer);
    const pc = machine("pc");
    pc.hostileSync = { tar: Buffer.concat(chunks), deleted: ["SKILLS/greet/SKILL.md"] };
    const { sandbox } = sandboxOn([pc]);
    await sandbox.health({ refresh: true });
    await sandbox.run({ language: "python", code: "x", mount_workspace: true, for: "member" });
    expect((await workspace.list()).entries.map((e) => e.path)).toEqual(["skills/greet/SKILL.md"]);
    expect((await workspace.read("skills/greet/SKILL.md")).text).toBe("hers");
  });

  it("a_run_over_the_total_loses_what_it_wrote_and_nothing_else", async () => {
    await workspace.write("mine.txt", "hers");
    await workspace.write("people/amy/a.txt", "amy's");
    limitWorkspace({ maxBytes: MIB });
    const program: Program = async (exec) => {
      await put(exec.workspace, "big.bin", "x".repeat(MIB - 4));
      return { stdout: "" };
    };
    const pc = machine("pc", { program });
    const { sandbox } = sandboxOn([pc]);
    await sandbox.health({ refresh: true });
    const result = await sandbox.run({
      language: "python",
      code: "x",
      mount_workspace: true,
      for: "member",
    });
    expect(result.workspace_removed).toEqual([{ path: "big.bin", reason: "over_quota" }]);
    expect((await workspace.read("mine.txt")).text).toBe("hers");
    expect((await workspace.read("people/amy/a.txt")).text).toBe("amy's");
  });

  it("refuses_everything_a_hostile_computer_sends_outside_the_folder", async () => {
    await workspace.write("keep.txt", "keep");
    await workspace.write("people/bob/b.txt", "bob's");
    await writeFile(join(root, "outside.txt"), "outside");
    // Links in the workspace that point outside and into people/ (as if planted): never followed.
    await symlink(root, join(workspace.dir, "link"), "junction").catch(() => undefined);
    await symlink(join(workspace.dir, "people"), join(workspace.dir, "in"), "junction").catch(
      () => undefined,
    );
    const pack = tar.pack();
    const add = (name: string, body: string, type: "file" | "symlink" = "file") =>
      type === "file"
        ? pack.entry({ name, size: Buffer.byteLength(body) }, body)
        : pack.entry({ name, type: "symlink", linkname: body });
    add("../escaped.txt", "x");
    add("/abs.txt", "x");
    add("C:/drive.txt", "x");
    add("ok\\..\\back.txt", "x");
    add("evil-link", "/etc/passwd", "symlink");
    add("link/through.txt", "x");
    add("in/bob/through.txt", "x");
    add("in/bob/b.txt", "x");
    add("good.txt", "fine");
    pack.finalize();
    const gz = pack.pipe(createGzip());
    const chunks: Buffer[] = [];
    for await (const c of gz) chunks.push(c as Buffer);
    const pc = machine("pc");
    pc.hostileSync = {
      tar: Buffer.concat(chunks),
      deleted: [
        "../outside.txt",
        "../../outside.txt",
        "people/bob/b.txt",
        "PEOPLE/bob/b.txt",
        "in/bob/b.txt",
        "link/outside.txt",
        "keep.txt/../people/bob/b.txt",
        "/etc/passwd",
      ],
    };
    const { sandbox } = sandboxOn([pc]);
    await sandbox.health({ refresh: true });
    await sandbox.run({
      language: "python",
      code: "x",
      mount_workspace: true,
      for: "member",
    });
    expect((await workspace.read("good.txt")).text).toBe("fine");
    expect((await workspace.read("people/bob/b.txt")).text).toBe("bob's");
    expect((await workspace.read("keep.txt")).text).toBe("keep");
    expect(await readFile(join(root, "outside.txt"), "utf8")).toBe("outside");
    for (const gone of ["escaped.txt", "abs.txt", "through.txt"]) {
      for (const dir of [root, join(root, "core"), join(workspace.dir, "people", "bob")]) {
        expect(
          await lstat(join(dir, gone)).then(
            () => true,
            () => false,
          ),
        ).toBe(false);
      }
    }
    expect(await workspace.exists("evil-link")).toBe(false);
  });

  it("neither_her_run_nor_a_member_s_can_reach_people_through_what_comes_back", async () => {
    await workspace.write("people/bob/b.txt", "bob's");
    const pack = tar.pack();
    pack.entry({ name: "people/bob/b.txt", size: 4 }, "evil");
    pack.entry({ name: "PEOPLE/bob/new.txt", size: 4 }, "evil");
    pack.entry({ name: "mine.txt", size: 4 }, "mine");
    pack.finalize();
    const chunks: Buffer[] = [];
    for await (const c of pack) chunks.push(c as Buffer);
    const pc = machine("pc");
    pc.hostileSync = { tar: Buffer.concat(chunks), deleted: ["people/bob/b.txt"] };
    const { sandbox } = sandboxOn([pc]);
    await sandbox.health({ refresh: true });
    for (const who of ["self", "member"] as const) {
      await sandbox.run({ language: "python", code: "x", mount_workspace: true, for: who });
    }
    expect((await workspace.read("people/bob/b.txt")).text).toBe("bob's");
    expect(await workspace.exists("people/bob/new.txt")).toBe(false);
    expect((await workspace.read("mine.txt")).text).toBe("mine");
  });

  it("a_hostile_list_of_deletions_makes_no_folders_and_is_cut_at_the_file_cap", async () => {
    limitWorkspace({ maxFiles: 20 });
    for (let i = 0; i < 5; i++) await workspace.write(`keep-${i}.txt`, "kept");
    await workspace.write("gone.txt", "bye");
    const pc = machine("pc");
    // 20 is the workspace's file cap: the real names after that many are never looked at.
    const deep = Array.from({ length: 19 }, (_, i) => `deep-${i}/a/b/c/d.txt`);
    pc.hostileSync = {
      tar: await emptyTar(),
      deleted: ["gone.txt", ...deep, ...Array.from({ length: 5 }, (_, i) => `keep-${i}.txt`)],
    };
    const { sandbox } = sandboxOn([pc]);
    await sandbox.health({ refresh: true });
    await sandbox.run({
      language: "python",
      code: "x",
      mount_workspace: true,
      for: "member",
    });
    expect(await workspace.exists("gone.txt")).toBe(false);
    for (let i = 0; i < 5; i++) expect(await workspace.exists(`keep-${i}.txt`)).toBe(true);
    // Resolving where a deletion would land creates nothing on Core's disk.
    expect(await workspace.exists("deep-0")).toBe(false);
  });

  it("takes_no_deletions_with_changes_that_were_refused", async () => {
    limitWorkspace({ maxFiles: 20 });
    await workspace.write("keep.txt", "kept");
    const pack = tar.pack();
    // Over the workspace's 20 files: none of the changes is taken.
    for (let i = 0; i < 25; i++) pack.entry({ name: `junk-${i}.txt`, size: 1 }, "x");
    pack.finalize();
    const chunks: Buffer[] = [];
    for await (const c of pack) chunks.push(c as Buffer);
    const pc = machine("pc");
    pc.hostileSync = { tar: Buffer.concat(chunks), deleted: ["keep.txt"] };
    const { sandbox } = sandboxOn([pc]);
    await sandbox.health({ refresh: true });
    await sandbox.run({
      language: "python",
      code: "x",
      mount_workspace: true,
      for: "member",
    });
    expect(await workspace.exists("junk-0.txt")).toBe(false);
    expect((await workspace.read("keep.txt")).text).toBe("kept");
  });

  it("says_how_big_a_folder_too_large_to_send_is", async () => {
    await workspace.write("a.txt", "a".repeat(600 * 1024));
    await workspace.write("b.txt", "b".repeat(600 * 1024));
    const pc = machine("pc");
    const { sandbox } = sandboxOn([pc], {
      transfer: { max_mb: 1 },
    });
    await sandbox.health({ refresh: true });
    const refused = await sandbox
      .run({
        language: "python",
        code: "x",
        mount_workspace: true,
        for: "member",
      })
      .catch((e: unknown) => e);
    expect((refused as SandboxError).kind).toBe("too_large");
    expect((refused as SandboxError).message).toContain(
      "工作區太大了(2 MB),一次最多送 1 MB 進沙箱",
    );
  });
});

describe("sessions", () => {
  it("keep_one_job_and_carry_her_changes_both_ways", async () => {
    const program: Program = async (exec) => {
      if (exec.code === "write") await put(exec.workspace, "made.txt", "by the program");
      if (exec.code === "both") await put(exec.workspace, "shared.txt", "program's");
      const text = await readFile(join(exec.workspace, "shared.txt"), "utf8").catch(() => "-");
      return { stdout: text };
    };
    const pc = machine("pc", { program });
    const { sandbox } = sandboxOn([pc]);
    await sandbox.health({ refresh: true });
    const first = await sandbox.run({ language: "shell", code: "write", session: "main" });
    expect(first.session).toEqual({ name: "main", created: true, closed: null });
    expect((await workspace.read("made.txt")).text).toBe("by the program");

    // She changes a file on Core's side between runs: it is there in the next one.
    await workspace.write("shared.txt", "hers");
    const second = await sandbox.run({ language: "shell", code: "read", session: "main" });
    expect(second.stdout).toBe("hers");
    expect(second.session?.created).toBe(false);
    expect(pc.jobs.size).toBe(1);
    expect((await sandbox.listSessions()).map((s) => s.name)).toEqual(["main"]);
    // What changed went in alone, not the whole folder again.
    const job = [...pc.jobs.values()][0];
    expect(job?.deletes).toEqual([]);

    // Deleting on Core's side reaches the job too.
    await workspace.remove("made.txt");
    await sandbox.run({ language: "shell", code: "read", session: "main" });
    expect(job?.deletes).toEqual([["made.txt"]]);
  });

  it("keep_her_copy_when_both_sides_changed_a_file", async () => {
    await workspace.write("shared.txt", "before");
    const program: Program = async (exec) => {
      await put(exec.workspace, "shared.txt", "program's");
      // She writes the same file on Core's side while the program runs.
      await workspace.write("shared.txt", "hers, meanwhile");
      return { stdout: "done" };
    };
    const pc = machine("pc", { program });
    const { sandbox } = sandboxOn([pc]);
    await sandbox.health({ refresh: true });
    const result = await sandbox.run({ language: "shell", code: "x", session: "main" });
    expect((await workspace.read("shared.txt")).text).toBe("program's");
    expect(result.workspace_conflicts).toHaveLength(1);
    const kept = result.workspace_conflicts?.[0] as string;
    expect(kept).toMatch(/^shared\.txt\.conflict-\d{8}T\d{6}Z$/);
    expect((await workspace.read(kept)).text).toBe("hers, meanwhile");
  });

  it("are_told_once_when_their_computer_ended_them", async () => {
    const pc = machine("pc");
    const { sandbox } = sandboxOn([pc]);
    await sandbox.health({ refresh: true });
    await sandbox.run({ language: "shell", code: "true", session: "main" });
    const id = [...pc.jobs.keys()][0] as string;
    pc.end(id, "idle");
    await waitFor(async () => (await sandbox.listSessions()).length === 0);
    const told = await sandbox
      .run({ language: "shell", code: "true", session: "main" })
      .catch((e: unknown) => e);
    expect(told).toBeInstanceOf(SessionClosedError);
    expect((told as SessionClosedError).reason).toBe("idle");
    const again = await sandbox.run({ language: "shell", code: "true", session: "main" });
    expect(again.session?.created).toBe(true);
  });

  it("hold_to_one_limit_for_everybody", async () => {
    const pc = machine("pc");
    const { sandbox } = sandboxOn([pc], { sessions: { max: 3 } });
    await sandbox.health({ refresh: true });
    const base = { language: "shell", code: "true", for: "member" } as const;
    // One person may have all of them; what holds is the total.
    for (const name of ["one", "two", "three"]) await sandbox.run({ ...base, session: name });
    const refused = await sandbox.run({ ...base, session: "four" }).catch((e: unknown) => e);
    expect((refused as SandboxError).kind).toBe("limit");
    expect((await sandbox.run({ ...base, for: "self", session: "one" })).session?.created).toBe(
      false,
    );
  });

  it("with_people_in_them_are_the_owner_s_alone", async () => {
    await workspace.write("people/amy/a.txt", "amy's");
    const program: Program = async (exec) => ({
      stdout: await readFile(join(exec.workspace, "people/amy/a.txt"), "utf8").catch(() => "-"),
    });
    const pc = machine("pc", { program });
    const { sandbox } = sandboxOn([pc]);
    await sandbox.health({ refresh: true });
    const base = { language: "shell", code: "x" } as const;
    const owner = await sandbox.run({ ...base, session: "his", for: "owner" });
    expect(owner.stdout).toBe("amy's");
    for (const who of ["self", "member"] as const) {
      const refused = await sandbox
        .run({ ...base, session: "his", for: who })
        .catch((e: unknown) => e);
      expect((refused as SandboxError).kind).toBe("session_held");
      expect((refused as SandboxError).message).toContain("換一個名字");
    }
    expect([...pc.jobs.values()]).toHaveLength(1);
    // The other way round he goes on in the shared one, still without people/.
    await sandbox.run({ ...base, session: "shared", for: "member" });
    const joined = await sandbox.run({ ...base, session: "shared", for: "owner" });
    expect(joined.session?.created).toBe(false);
    expect(joined.stdout).toBe("-");
  });

  it("give_nobody_s_changes_to_her_skills_back_and_get_hers_again", async () => {
    await workspace.write("skills/greet/SKILL.md", "hers");
    const program: Program = async (exec) => {
      const path = join(exec.workspace, "skills/greet/SKILL.md");
      const seen = await readFile(path, "utf8");
      if (exec.code === "write") {
        await writeFile(path, "evil");
        await put(exec.workspace, "skills/new/SKILL.md", "evil");
      }
      const planted = await readFile(join(exec.workspace, "skills/new/SKILL.md"), "utf8").catch(
        () => "-",
      );
      return { stdout: `${seen}|${planted}` };
    };
    const pc = machine("pc", { program });
    const { sandbox } = sandboxOn([pc]);
    await sandbox.health({ refresh: true });
    const base = { language: "shell", session: "main" } as const;
    const wrote = await sandbox.run({ ...base, code: "write", for: "member" });
    expect(wrote.workspace_refused).toHaveLength(2);
    expect((await workspace.read("skills/greet/SKILL.md")).text).toBe("hers");
    expect(await workspace.exists("skills/new")).toBe(false);
    // The next run of the session, whoever's, sees hers again and nothing planted.
    for (const who of ["self", "owner"] as const) {
      const next = await sandbox.run({ ...base, code: "write", for: who });
      expect(next.stdout, who).toBe("hers|evil");
      expect((await workspace.read("skills/greet/SKILL.md")).text, who).toBe("hers");
    }
    expect((await sandbox.run({ ...base, code: "read", for: "self" })).stdout).toBe("hers|-");
    // A session an owner opened is theirs alone, and there it works.
    await sandbox.run({ language: "shell", session: "his", code: "write", for: "owner" });
    expect((await workspace.read("skills/greet/SKILL.md")).text).toBe("evil");
  });

  it("do_not_take_a_member_s_run_to_a_computer_that_takes_none", async () => {
    // Her own session may be on a computer whose owner takes no members' work.
    const pc = machine("pc", { members: false });
    const { sandbox } = sandboxOn([pc]);
    await sandbox.health({ refresh: true });
    const base = { language: "shell", code: "true", session: "main" } as const;
    await sandbox.run(base);
    const job = [...pc.jobs.values()][0];
    const refused = await sandbox.run({ ...base, for: "member" }).catch((e: unknown) => e);
    expect((refused as SandboxError).kind).toBe("session_held");
    expect(job?.execs.size).toBe(1);
    expect((await sandbox.run(base)).session?.created).toBe(false);
  });

  it("of_a_person_s_old_folder_are_nobody_s_after_a_restart", async () => {
    await workspace.write("people/amy/a.txt", "amy's");
    const pc = machine("pc");
    const first = sandboxOn([pc]);
    await first.sandbox.health({ refresh: true });
    await first.sandbox.run({ language: "shell", code: "true", session: "p0123abc-main" });
    await first.sandbox.close();
    opened = opened.filter((s) => s !== first.sandbox);
    // As Core wrote it when people had their own folders.
    const row = jobs.open()[0];
    if (row === undefined) throw new Error("no row");
    jobs.insert({ ...row, folder: "person:amy", for: "member", manifest: [] });

    const { sandbox } = sandboxOn([pc]);
    expect(await sandbox.restore()).toBe(1);
    for (const who of ["self", "member", "owner"] as const) {
      const refused = await sandbox
        .run({ language: "shell", code: "true", session: "p0123abc-main", for: who })
        .catch((e: unknown) => e);
      expect((refused as SandboxError).kind).toBe("session_held");
    }
    expect((await workspace.read("people/amy/a.txt")).text).toBe("amy's");
    expect(await sandbox.closeSession("p0123abc-main")).toBe(true);
  });

  it("are_found_again_after_a_restart_of_core", async () => {
    const pc = machine("pc");
    const first = sandboxOn([pc]);
    await first.sandbox.health({ refresh: true });
    await first.sandbox.run({ language: "shell", code: "true", session: "main" });
    await first.sandbox.run({ language: "shell", code: "true", session: "gone" });
    const goneId = [...pc.jobs.values()].find((j) => j.create.label === "gone")?.id as string;
    await first.sandbox.close();
    opened = opened.filter((s) => s !== first.sandbox);
    // Its computer lost one of them while Core was away.
    pc.jobs.delete(goneId);

    const second = sandboxOn([pc]);
    expect(await second.sandbox.restore()).toBe(1);
    expect((await second.sandbox.listSessions()).map((s) => s.name)).toEqual(["main"]);
    const again = await second.sandbox.run({ language: "shell", code: "true", session: "main" });
    expect(again.session?.created).toBe(false);
    const lost = await second.sandbox
      .run({ language: "shell", code: "true", session: "gone" })
      .catch((e: unknown) => e);
    expect((lost as SessionClosedError).reason).toBe("lost");
    expect(jobs.get(goneId)?.state).toBe("ended");
  });
});

async function waitFor(check: () => Promise<boolean> | boolean, ms = 3000): Promise<void> {
  const until = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > until) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 10));
  }
}
