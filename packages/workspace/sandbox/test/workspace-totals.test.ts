// The whole workspace's kept counts: a write near the caps does not walk everyone's files, and
// the counts stay what a walk would find.

import { mkdtempSync, rmSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SandboxConfigSchema } from "../src/config.js";
import { PersistentWorkspace } from "../src/workspace-store.js";
import { CountedWorkspace } from "../src/workspace-totals.js";

const LIMITS = { maxBytes: 64 * 1024 * 1024, maxFiles: 5000, maxFileBytes: 1024 * 1024 };

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "miyoria-ws-totals-"));
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

async function others(n: number): Promise<void> {
  const folder = join(dir, "people", "discord-300");
  await mkdir(folder, { recursive: true });
  for (let i = 0; i < n; i++) await writeFile(join(folder, `f${i}.txt`), "x".repeat(10));
}

describe("kept counts", () => {
  it("writes keep the counts without walking again", async () => {
    await others(300);
    const root = new CountedWorkspace(dir, LIMITS);
    const walks = vi.spyOn(PersistentWorkspace.prototype, "usage");
    for (let i = 0; i < 20; i++) await root.write(`n${i}.md`, `note ${i}`);
    await root.write("n0.md", "longer note 0");
    // One walk for all of them.
    expect(walks).toHaveBeenCalledTimes(1);
    walks.mockRestore();
    // What a fresh walk finds.
    const fresh = await new PersistentWorkspace(dir, LIMITS).usage();
    expect(await root.usage()).toEqual(fresh);
    expect(fresh.files).toBe(320);
  });

  it("still refuses at the total, the folders people once had included", async () => {
    await others(8);
    const root = new CountedWorkspace(dir, { ...LIMITS, maxFiles: 10 });
    await root.write("a.md", "x");
    await root.write("b.md", "x");
    await expect(root.write("c.md", "x")).rejects.toMatchObject({ kind: "limit" });
    // A removal walks again, and frees the room.
    await root.remove("a.md");
    await root.write("c.md", "x");
    expect((await root.usage()).files).toBe(10);
  });

  it("walks again after its refresh time, and when told the files changed", async () => {
    let now = 0;
    const root = new CountedWorkspace(dir, LIMITS, undefined, { now: () => now, refreshMs: 1000 });
    expect((await root.usage()).files).toBe(0);
    await others(2);
    expect((await root.usage()).files).toBe(0);
    now += 1000;
    expect((await root.usage()).files).toBe(2);
    await writeFile(join(dir, "people", "discord-300", "f9.txt"), "x");
    root.invalidate();
    expect((await root.usage()).files).toBe(3);
  });
});

describe("holding a workspace that is over its caps to them", () => {
  it("never removes what is in people/, only counts it", async () => {
    await others(5);
    const root = new CountedWorkspace(dir, { ...LIMITS, maxFiles: 3 });
    await writeFile(join(dir, "old.md"), "x");
    const before = await root.snapshot();
    await writeFile(join(dir, "new.md"), "x");
    const removed = await root.enforce(before);
    expect(removed.map((r) => r.path)).toEqual(["new.md", "old.md"]);
    expect((await root.list("people")).entries).toHaveLength(5);
  });
});

describe("the config", () => {
  it("reads a file that still has the keys of people's own folders and shares", () => {
    const config = SandboxConfigSchema.parse({
      workspace: { max_files: 7, person_max_mb: 1, person_max_files: 2 },
      sessions: { max: 3, per_person: 1 },
      browser: { max_sessions: 4, per_person: 1 },
    });
    expect(config.workspace).not.toHaveProperty("person_max_mb");
    expect(config.workspace).not.toHaveProperty("person_max_files");
    expect(config.sessions).not.toHaveProperty("per_person");
    expect(config.browser).not.toHaveProperty("per_person");
    expect([config.workspace.max_files, config.sessions.max]).toEqual([7, 3]);
    expect(config.browser.max_sessions).toBe(4);
  });
});
