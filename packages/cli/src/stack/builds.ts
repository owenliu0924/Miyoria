// What `miyoria update` rebuilds and `doctor --deep` compares: the SDK, extension `dist`, the panel
// and the overlay. "Stale" means a source file is newer than the newest output file.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import type { Config } from "@miyoria/runtime/kernel";
import { isJsonObject } from "@miyoria/types";
import { t } from "../i18n/index.js";

const SKIP_DIRS = new Set(["node_modules", "dist", "dist.next", "build", ".git", "out"]);

/** Newest modification time (ms) of any file under the paths; 0 when there is none. */
export function newestMtime(paths: readonly string[]): number {
  let newest = 0;
  const visit = (path: string) => {
    let stat: ReturnType<typeof statSync>;
    try {
      stat = statSync(path);
    } catch {
      return;
    }
    if (stat.isDirectory()) {
      if (SKIP_DIRS.has(basename(path))) return;
      for (const name of readdirSync(path)) visit(join(path, name));
    } else if (!path.endsWith(".tsbuildinfo")) {
      newest = Math.max(newest, stat.mtimeMs);
    }
  };
  for (const path of paths) visit(path);
  return newest;
}

/** Same walk for outputs: their folders are the ones `newestMtime` skips by name. */
function newestOutput(paths: readonly string[]): number {
  let newest = 0;
  const visit = (path: string) => {
    let stat: ReturnType<typeof statSync>;
    try {
      stat = statSync(path);
    } catch {
      return;
    }
    if (stat.isDirectory()) for (const name of readdirSync(path)) visit(join(path, name));
    else newest = Math.max(newest, stat.mtimeMs);
  };
  for (const path of paths) visit(path);
  return newest;
}

export type FreshState = "fresh" | "stale" | "missing";

export interface Freshness {
  state: FreshState;
  detail: string;
}

/** One second of slack: file systems with coarse timestamps. */
const SLACK_MS = 1000;

export function freshness(
  sources: readonly string[],
  outputs: readonly string[],
  marker?: string,
): Freshness {
  const out = newestOutput(outputs);
  if (out === 0 || (marker !== undefined && !existsSync(marker))) {
    return { state: "missing", detail: t.stack.builds.noOutput };
  }
  const src = newestMtime(sources);
  if (src > out + SLACK_MS) {
    const hours = Math.max(1, Math.round((src - out) / 3_600_000));
    return { state: "stale", detail: t.stack.builds.stale(t.common.duration(hours * 3600)) };
  }
  return { state: "fresh", detail: t.stack.builds.upToDate };
}

// ---- targets -----------------------------------------------------------------------------

export interface BuildTarget {
  id: string;
  label: string;
  cwd: string;
  sources: string[];
  outputs: string[];
  /** File that must exist for the output to count (the panel's `index.html`). */
  marker?: string;
  command: string;
  args: string[];
  /**
   * Vite builds: the output goes to `<dir>.next` and replaces `<dir>` only when the build worked,
   * so a failed build (a locked temp file) never leaves an empty `dist`.
   */
  swapDir?: string;
  /**
   * Arguments for a second try when the first build fails (the Vite build without the minifier,
   * for antivirus that locks esbuild's temp files). A fallback, not the default.
   */
  fallbackArgs?: string[];
  /** Config section naming this target (extension id); missing outputs only fail when set up. */
  configured?: boolean;
}

/** Vite flags that avoid esbuild's minifier temp files, which antivirus tends to lock. */
export const SAFE_VITE_ARGS = ["--minify", "false", "--target", "esnext"];

function readJson(path: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(readFileSync(path, "utf8"));
    return isJsonObject(value) ? value : null;
  } catch {
    return null;
  }
}

function hasBuildScript(pkg: Record<string, unknown> | null): boolean {
  return isJsonObject(pkg?.scripts) && typeof pkg.scripts.build === "string";
}

export interface ExtensionInfo {
  id: string;
  dir: string;
  entry: string;
  packageName: string | null;
  hasBuild: boolean;
}

/** Folders with a `miyoria.extension.toml` under the configured extension dirs (two levels deep). */
export function discoverExtensions(configDir: string, config: Config): ExtensionInfo[] {
  const section = config.module("extensions").config;
  const dirs =
    isJsonObject(section) && Array.isArray(section.dirs)
      ? section.dirs.filter((d): d is string => typeof d === "string")
      : ["extensions"];
  const found: ExtensionInfo[] = [];
  const consider = (dir: string): boolean => {
    const manifest = join(dir, "miyoria.extension.toml");
    if (!existsSync(manifest)) return false;
    const text = readFileSync(manifest, "utf8");
    const field = (key: string) => new RegExp(`^${key}\\s*=\\s*"([^"]*)"`, "m").exec(text)?.[1];
    if (field("runtime") !== "node") return true;
    const pkg = readJson(join(dir, "package.json"));
    found.push({
      id: field("id") ?? basename(dir),
      dir,
      entry: field("entry") ?? "dist/index.js",
      packageName: typeof pkg?.name === "string" ? pkg.name : null,
      hasBuild: hasBuildScript(pkg),
    });
    return true;
  };
  const subdirs = (dir: string): string[] => {
    try {
      return readdirSync(dir, { withFileTypes: true })
        .filter((e) => e.isDirectory() && e.name !== "node_modules" && e.name !== "examples")
        .map((e) => join(dir, e.name));
    } catch {
      return [];
    }
  };
  for (const base of dirs) {
    const root = resolve(configDir, base);
    for (const child of subdirs(root)) {
      if (consider(child)) continue;
      for (const grandchild of subdirs(child)) consider(grandchild);
    }
  }
  return found;
}

/** `[extensions."<id>"]` exists and is not turned off. */
function extensionConfigured(config: Config, id: string): boolean {
  const section = config.section("extensions");
  const own = isJsonObject(section) ? section[id] : undefined;
  return isJsonObject(own) && own.enabled !== false;
}

export function buildTargets(root: string, configDir: string, config: Config): BuildTarget[] {
  const targets: BuildTarget[] = [];
  // The SDK compiles against the built contracts, so they come first: a checkout that moved to
  // a newer commit has stale contracts, and the SDK build then fails on names it cannot find.
  const contracts = join(root, "packages", "contracts");
  const contractSources: string[] = [];
  if (existsSync(join(contracts, "package.json"))) {
    contractSources.push(
      join(contracts, "package.json"),
      join(contracts, "tsconfig.build.json"),
      ...readdirSync(contracts, { withFileTypes: true })
        .filter((e) => e.isDirectory() && existsSync(join(contracts, e.name, "src")))
        .map((e) => join(contracts, e.name, "src")),
    );
    targets.push({
      id: "contracts",
      label: t.stack.builds.contracts,
      cwd: root,
      sources: contractSources,
      outputs: [join(contracts, "dist")],
      command: "pnpm",
      args: ["--filter", "@miyoria/contracts", "build"],
    });
  }
  const sdk = join(root, "packages", "sdk");
  targets.push({
    id: "sdk",
    label: t.stack.builds.sdk,
    cwd: root,
    sources: [
      join(sdk, "src"),
      join(sdk, "package.json"),
      join(sdk, "tsconfig.build.json"),
      ...contractSources,
    ],
    outputs: [join(sdk, "dist")],
    command: "pnpm",
    args: ["--filter", "@miyoria/sdk", "build"],
  });
  for (const ext of discoverExtensions(configDir, config)) {
    if (!ext.hasBuild || ext.packageName === null) continue;
    targets.push({
      id: `ext:${ext.id}`,
      label: t.stack.builds.extension(ext.id),
      cwd: root,
      sources: [
        join(ext.dir, "src"),
        join(ext.dir, "package.json"),
        join(ext.dir, "tsconfig.build.json"),
        join(sdk, "src"),
      ],
      outputs: [dirname(join(ext.dir, ext.entry))],
      marker: join(ext.dir, ext.entry),
      command: "pnpm",
      args: ["--filter", ext.packageName, "build"],
      configured: extensionConfigured(config, ext.id),
    });
  }
  for (const app of ["panel", "overlay"] as const) {
    const dir = join(root, "apps", app);
    if (!existsSync(join(dir, "package.json"))) continue;
    targets.push({
      id: app,
      label: app === "panel" ? t.stack.builds.panel : t.stack.builds.overlay,
      cwd: root,
      sources: [
        join(dir, "src"),
        join(dir, "public"),
        join(dir, "index.html"),
        join(dir, "package.json"),
        join(dir, "vite.config.ts"),
      ],
      outputs: [join(dir, "dist")],
      marker: join(dir, "dist", "index.html"),
      command: "pnpm",
      args: ["--filter", `@miyoria/${app}`, "exec", "vite", "build"],
      fallbackArgs: ["--filter", `@miyoria/${app}`, "exec", "vite", "build", ...SAFE_VITE_ARGS],
      swapDir: join(dir, "dist"),
    });
  }
  return targets;
}

export function checkTarget(t: BuildTarget): Freshness {
  return freshness(t.sources, t.outputs, t.marker);
}
