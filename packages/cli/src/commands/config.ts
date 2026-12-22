// `miyoria config`: an interactive menu to change one area at a time, plus `list` / `get` /
// `set` / `unset` / `edit` for scripts.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { configuredModules } from "@miyoria/core/light";
import { Config } from "@miyoria/runtime/kernel";
import { t } from "../i18n/index.js";
import {
  isCancelled,
  isInteractive,
  NotTtyError,
  type Prompter,
  type Reporter,
} from "../prompt.js";
import { display, isSecret, mask, maskUrl, type Source, singleRef, sourceLabel } from "../refs.js";
import * as settings from "../settings.js";
import { type Field, tomlField } from "../settings.js";
import {
  formatKey,
  getIn,
  isTable,
  leaves,
  parseKey,
  parseValue,
  showValue,
  TomlDocument,
  type TomlValue,
} from "../toml-patch.js";
import { bold, dim, eprintln, green, plainReporter, println, red, yellow } from "../ui.js";
import * as validate from "../validate.js";
import { type Change, diffToml, renderChange, type Target, Workspace } from "../workspace.js";
import { configuredDatabase } from "./db.js";
import { clientFor, isRunning, moduleAction } from "./remote.js";

export class ConfigCommandError extends Error {
  override readonly name = "ConfigCommandError";
}

// ---- writing -----------------------------------------------------------------------------

export function changeLines(ws: Workspace, changes: readonly Change[]): string[] {
  const lines: string[] = [];
  for (const path of ws.missingFiles())
    lines.push(`${green("+")} ${t.config.create(ws.shown(path))}`);
  for (const target of ["toml", "env", "profile"] as Target[]) {
    const group = changes.filter((c) => c.target === target);
    if (group.length === 0) continue;
    const path = ws.pathOf(target);
    if (path !== undefined) lines.push(bold(ws.shown(path)));
    for (const c of group) {
      const line = renderChange(c);
      const colored = c.old === null ? green(line) : c.new === null ? red(line) : yellow(line);
      lines.push(`  ${colored}`);
    }
  }
  return lines;
}

/** A file besides the workspace's own (`init` writes `host.toml`): shown, confirmed and written with it. */
export interface ExtraWrite {
  /** Lines of the summary; none = nothing to write. */
  lines: string[];
  /** Writes it; returns what to report as written. */
  save(): string[];
}

/**
 * Shows what will change, asks (unless `yes`) and writes. `null` when nothing was written.
 * `ws` is `null` when only `extra` is written.
 */
export async function commit(
  p: Prompter,
  yes: boolean,
  ws: Workspace | null,
  extra?: ExtraWrite,
): Promise<Change[] | null> {
  for (const w of ws?.warnings.splice(0) ?? []) p.warn(w);
  const changes = ws?.changes() ?? [];
  const extraLines = extra?.lines ?? [];
  if (changes.length === 0 && (ws?.missingFiles().length ?? 0) === 0 && extraLines.length === 0) {
    p.note(t.config.noChanges);
    return null;
  }
  p.box(t.config.summaryTitle, [...(ws ? changeLines(ws, changes) : []), ...extraLines]);
  if (!yes && !(await p.confirm(t.config.confirmWrite, true))) {
    p.warn(t.config.nothingWritten);
    return null;
  }
  for (const path of ws?.save() ?? []) p.ok(t.config.wrote(ws?.shown(path) ?? path));
  for (const path of extra?.save() ?? []) p.ok(t.config.wrote(path));
  return changes;
}

/** Writes without asking (for `config set` / `unset`). */
function writeNow(r: Reporter, ws: Workspace): Change[] {
  for (const w of ws.warnings.splice(0)) r.warn(w);
  const changes = ws.changes();
  if (changes.length === 0) {
    r.note(t.config.noChanges);
    return changes;
  }
  for (const line of changeLines(ws, changes)) println(`  ${line}`);
  for (const path of ws.save()) r.ok(t.config.wrote(ws.shown(path)));
  return changes;
}

/** The part of the system a config key belongs to. */
function areaOf(path: readonly string[]): string {
  const first = path[0];
  if (first === "modules") return path[1] ?? "modules";
  if (first === "stage") return t.config.stageArea;
  return first ?? "";
}

/** `[module enable/disable toggles, other affected areas]`. */
export function classify(
  ws: Workspace,
  changes: readonly Change[],
): [Array<[string, boolean]>, string[]] {
  const toggles: Array<[string, boolean]> = [];
  const areas = new Set<string>();
  for (const c of changes) {
    if (c.target === "toml") {
      let path: string[];
      try {
        path = parseKey(c.key);
      } catch {
        continue;
      }
      if (path.length === 3 && path[0] === "modules" && path[2] === "enabled") {
        toggles.push([path[1] as string, c.new !== "false"]);
      } else {
        areas.add(areaOf(path));
      }
    } else if (c.target === "env") {
      for (const key of ws.references(c.key)) {
        try {
          areas.add(areaOf(parseKey(key)));
        } catch {
          // unreachable: keys come from the document
        }
      }
    } else {
      areas.add(t.config.profileArea);
    }
  }
  const toggled = new Set(toggles.map(([id]) => id));
  const sorted = [...areas].filter((a) => !toggled.has(a)).sort();
  return [toggles, sorted];
}

/** The config as the core would see it, with `.env` values from the workspace. */
export function workspaceConfig(ws: Workspace): Config {
  return Config.fromToml(ws.doc.toString(), (name) => ws.lookup(name)?.[0] ?? "");
}

/**
 * After writing: tells what needs a restart and, if a core is running, offers to apply module
 * toggles through the Admin API.
 */
export async function afterWrite(
  p: Prompter | null,
  yes: boolean,
  ws: Workspace,
  changes: readonly Change[],
): Promise<void> {
  const r: Reporter = p ?? plainReporter;
  const [toggles, areas] = classify(ws, changes);
  if (toggles.length === 0 && areas.length === 0) return;
  let client: ReturnType<typeof clientFor>;
  try {
    client = clientFor(workspaceConfig(ws));
  } catch {
    r.note(t.config.notRunning);
    return;
  }
  if (!(await isRunning(client))) {
    r.note(t.config.notRunning);
    return;
  }
  if (toggles.length > 0) {
    const list = t.common.list(
      toggles.map(([id, on]) => (on ? t.config.enable(id) : t.config.disable(id))),
    );
    const apply = yes || (p !== null && (await p.confirm(t.config.applyNow(list), true)));
    if (apply) {
      for (const [id, on] of toggles) {
        try {
          await moduleAction(client, id, on ? "enable" : "disable");
        } catch (error) {
          r.fail(t.config.actionFailed(id, (error as Error).message));
        }
      }
    } else {
      r.note(t.config.applyLater);
    }
  }
  if (areas.length > 0) {
    r.warn(t.config.restartNeeded(t.common.list(areas)));
    r.note(t.config.restartHow);
  }
}

// ---- interactive menu --------------------------------------------------------------------

export type Area =
  | "profile"
  | "llm"
  | "discord"
  | "oauth"
  | "voice"
  | "stage"
  | "database"
  | "owner"
  | "tokens"
  | "modules"
  | "done";

const AREAS: readonly Area[] = [
  "profile",
  "llm",
  "discord",
  "oauth",
  "voice",
  "stage",
  "database",
  "owner",
  "tokens",
  "modules",
  "done",
];

function isSet(ws: Workspace, field: Field): boolean {
  return settings.current(ws, field).value !== "";
}

function areaLabel(area: Area, ws: Workspace): string {
  const set = (b: boolean) => (b ? t.common.set : t.common.notSet);
  const name = t.config.areas[area];
  let status = "";
  switch (area) {
    case "profile":
      status = settings.current(ws, settings.PROFILE).value;
      break;
    case "llm":
      status = settings.llmSummary(ws);
      break;
    case "discord":
      status = t.config.tokenStatus(set(isSet(ws, settings.DISCORD_TOKEN)));
      break;
    case "oauth":
      status = settings.oauthReady(ws) ? t.config.oauthOn : t.common.notSet;
      break;
    case "database":
      status = maskUrl(settings.current(ws, settings.DATABASE).value);
      break;
    case "owner": {
      const v = settings.current(ws, settings.OWNER).value;
      status = v === "" ? t.common.notSet : v;
      break;
    }
    case "tokens": {
      const n = settings.tokens().filter(([v]) => (ws.lookup(v)?.[0] ?? "") !== "").length;
      status = t.config.tokensStatus(n, settings.tokens().length);
      break;
    }
    case "modules": {
      try {
        const mods = configuredModules(workspaceConfig(ws));
        status = t.config.modulesStatus(mods.filter(([, on]) => on).length, mods.length);
      } catch {
        status = "";
      }
      break;
    }
    default:
      break;
  }
  return status === "" ? name : `${name}  · ${status}`;
}

async function modulesArea(p: Prompter, ws: Workspace): Promise<void> {
  const mods = configuredModules(workspaceConfig(ws));
  const labels = mods.map(([id]) => id);
  const defaults = mods.flatMap(([, on], i) => (on ? [i] : []));
  const picked = await p.multiSelect(t.config.pickModules, labels, defaults);
  mods.forEach(([id, was], i) => {
    const now = picked.includes(i);
    if (now === was) return;
    const key = `modules.${formatKey([id])}.enabled`;
    if (now) ws.unset(key);
    else ws.set(key, false);
  });
}

async function tokensArea(p: Prompter, ws: Workspace): Promise<void> {
  const labels = settings.tokens().map(([v, , what]) => {
    const isSetNow = (ws.lookup(v)?.[0] ?? "") !== "";
    return `${v}  ${what}  [${isSetNow ? t.common.set : t.common.notSet}]`;
  });
  const picked = settings.tokens()[await p.select(t.config.pickToken, labels, 0)];
  if (!picked) return;
  const [variable] = picked;
  p.warn(t.config.regenerateWarning(variable));
  ws.setEnv(variable, settings.newToken());
  p.note(t.config.shareToken(variable));
}

export async function runArea(area: Area, p: Prompter, ws: Workspace): Promise<void> {
  switch (area) {
    case "profile":
      await settings.profileStep(p, ws);
      return;
    case "llm":
      await settings.llmStep(p, ws, true);
      return;
    case "discord":
      await settings.editFields(p, ws, [settings.DISCORD_TOKEN, settings.DISCORD_GUILDS]);
      return;
    case "oauth":
      await settings.oauthStep(p, ws, false);
      return;
    case "voice":
      await settings.editFields(p, ws, settings.VOICE);
      p.note(t.config.voiceLinkToken);
      return;
    case "stage":
      await settings.editFields(p, ws, settings.STAGE);
      return;
    case "database":
      await settings.databaseStep(p, ws);
      return;
    case "owner":
      await settings.ask(p, ws, settings.OWNER);
      if (ws.references("MIYORIA_OWNER_ID").length === 0) {
        p.warn(t.config.ownerUnreferenced);
      }
      return;
    case "tokens":
      await tokensArea(p, ws);
      return;
    case "modules":
      await modulesArea(p, ws);
      return;
    case "done":
      return;
  }
}

export async function menu(configPath: string, p: Prompter, yes: boolean): Promise<void> {
  let ws = Workspace.open(configPath);
  if (!isInteractive()) throw new NotTtyError();
  // The answers are checked by the root schema, which loads every module package: start now.
  void validate.configSchema();
  p.intro(t.config.intro);
  p.note(t.config.menuHelp);
  let cursor = 0;
  for (;;) {
    const labels = AREAS.map((a) => areaLabel(a, ws));
    let pick: number;
    try {
      pick = await p.select(t.config.menuQuestion, labels, cursor);
    } catch (error) {
      if (isCancelled(error)) break;
      throw error;
    }
    cursor = pick;
    const area = AREAS[pick] ?? "done";
    if (area === "done") break;
    try {
      await runArea(area, p, ws);
    } catch (error) {
      if (isCancelled(error)) {
        p.warn(t.config.areaCancelled);
        ws = Workspace.open(configPath);
        continue;
      }
      throw error;
    }
    let changes: Change[] | null;
    try {
      changes = await commit(p, yes, ws);
    } catch (error) {
      if (!isCancelled(error)) throw error;
      changes = null;
      p.warn(t.config.nothingWritten);
    }
    if (changes) await afterWrite(p, yes, ws, changes);
    else ws = Workspace.open(configPath);
  }
  p.outro(t.config.outro);
}

// ---- scripting commands ------------------------------------------------------------------

function sources(used: ReadonlyArray<[string, Source]>): string {
  return used.map(([v, src]) => `${v}: ${sourceLabel(src)}`).join(", ");
}

/** One setting of `config list`; secrets are masked unless `--reveal`. */
export interface ListedSetting {
  key: string;
  /** The value as the file writes it (TOML; a secret written in the file is masked). */
  raw: string;
  /** The effective value after `${VAR}` references, when it differs from `raw`; else `null`. */
  value: string | null;
  /** The variables it references and where each value came from. */
  sources: Array<{ variable: string; source: Source }>;
  /** A secret written into miyoria.toml itself instead of `.env`. */
  plain_secret: boolean;
}

/** `config list --json`: schema `miyoria.config-list/1`. */
export interface ConfigListJson {
  schema: "miyoria.config-list/1";
  config: string;
  settings: ListedSetting[];
  env_file: string;
  env: Array<{ name: string; value: string; referenced: boolean }>;
}

/** What `config list` shows, as data. */
export function listData(configPath: string, reveal: boolean): ConfigListJson {
  const ws = Workspace.open(configPath);
  const referenced = new Set<string>();
  const settings: ListedSetting[] = [];
  const sourced = (used: ReadonlyArray<[string, Source]>) =>
    used.map(([variable, source]) => ({ variable, source }));
  for (const leaf of leaves(ws.doc.data)) {
    const key = formatKey(leaf.path);
    const last = leaf.path.at(-1) ?? "";
    const raw = showValue(leaf.value);
    const v = leaf.value;
    const row: ListedSetting = { key, raw, value: null, sources: [], plain_secret: false };
    if (typeof v === "string" && v.includes("${")) {
      const [value, used] = ws.resolve(v);
      const secret = isSecret(last) || used.some(([name]) => isSecret(name));
      for (const [name] of used) referenced.add(name);
      row.value = secret && !reveal ? mask(value) : display("", value, reveal);
      row.sources = sourced(used);
    } else if (typeof v === "string" && isSecret(last) && !reveal) {
      row.raw = `"${mask(v)}"`;
      row.plain_secret = true;
    } else if (typeof v === "string" && !reveal && v.includes("@")) {
      row.raw = `"${maskUrl(v)}"`;
    } else if (Array.isArray(v) && raw.includes("${")) {
      const used: Array<[string, Source]> = [];
      const resolved = v.map((item) => {
        if (typeof item !== "string") return showValue(item);
        const [value, u] = ws.resolve(item);
        used.push(...u);
        return value;
      });
      for (const [name] of used) referenced.add(name);
      row.value = `[${resolved.join(", ")}]`;
      row.sources = sourced(used);
    }
    settings.push(row);
  }
  return {
    schema: "miyoria.config-list/1",
    config: ws.shown(configPath),
    settings,
    env_file: ws.shown(ws.envPath),
    env: ws.env.entries().map(([name, value]) => ({
      name,
      value: display(name, value, reveal),
      referenced: referenced.has(name),
    })),
  };
}

export function list(configPath: string, reveal: boolean, json = false): void {
  const data = listData(configPath, reveal);
  if (json) {
    println(JSON.stringify(data, null, 2));
    return;
  }
  println(bold(data.config));
  for (const s of data.settings) {
    const used = s.sources.map((u): [string, Source] => [u.variable, u.source]);
    if (s.value !== null) {
      println(`${s.key} = ${s.raw}  ${dim("→")} ${s.value}  ${dim(`[${sources(used)}]`)}`);
    } else if (s.plain_secret) {
      println(`${s.key} = ${s.raw}  ${yellow(t.config.plainSecret)}`);
    } else {
      println(`${s.key} = ${s.raw}`);
    }
  }
  if (data.env.length > 0) {
    println(`\n${bold(data.env_file)}`);
    for (const e of data.env) {
      const note = e.referenced ? "" : `  ${dim(t.config.unreferenced)}`;
      println(`${e.name} = ${e.value}${note}`);
    }
  }
}

export async function get(
  configPath: string,
  key: string | undefined,
  env: string | undefined,
  reveal: boolean,
): Promise<void> {
  if (key !== undefined && env === undefined) {
    const ws = Workspace.open(configPath);
    const path = parseKey(key);
    const covered = await layerKey(ws, configPath, path);
    const places = await placeLines(ws, configPath, path);
    const showPlaces = () => {
      if (places.length === 0) return;
      eprintln(dim(t.config.placesHeader));
      for (const line of places) eprintln(`  ${line}`);
    };
    if (covered !== null && covered.key === formatKey(path)) {
      const file = getIn(ws.doc.data, path);
      if (file !== undefined && layerResolved(ws, covered.value) === layerResolved(ws, file)) {
        // The database holds what the file says (after the import): the file's words apply.
        getFromFile(configPath, key, env, reveal);
        eprintln(dim(t.config.sourceSame(covered.version, covered.by, when(covered.at))));
        showPlaces();
        return;
      }
      // The value the module runs with is the database's; say where the file's stands.
      println(layerShown(ws, path, covered.value, reveal));
      eprintln(
        yellow(
          t.config.sourceDatabase(layerSet(covered), file === undefined ? null : showValue(file)),
        ),
      );
      showPlaces();
      return;
    }
    getFromFile(configPath, key, env, reveal);
    if (covered !== null) eprintln(yellow(`(${covered.key} ${layerNote(covered)})`));
    else if (isTable(getIn(ws.doc.data, path)) === false) eprintln(dim(t.config.sourceFile));
    showPlaces();
    return;
  }
  getFromFile(configPath, key, env, reveal);
}

function getFromFile(
  configPath: string,
  key: string | undefined,
  env: string | undefined,
  reveal: boolean,
): void {
  const ws = Workspace.open(configPath);
  if (env !== undefined) {
    const found = ws.lookup(env);
    if (!found) throw new ConfigCommandError(t.config.envNotSet(env));
    println(display(env, found[0], reveal));
    eprintln(dim(t.config.sourceOf(sourceLabel(found[1]))));
    return;
  }
  if (key === undefined) {
    throw new ConfigCommandError(t.config.needKey);
  }
  const path = parseKey(key);
  const item = getIn(ws.doc.data, path);
  if (item === undefined) {
    throw new ConfigCommandError(t.config.noKeyInFile(key));
  }
  const last = path.at(-1) ?? "";
  if (isTable(item)) {
    for (const leaf of leaves(item)) {
      println(`${formatKey([...path, ...leaf.path])} = ${showValue(leaf.value)}`);
    }
    return;
  }
  if (typeof item !== "string") {
    println(showValue(item));
    return;
  }
  const [resolved, used] = ws.resolve(item);
  const secret = isSecret(last) || used.some(([name]) => isSecret(name));
  println(secret && !reveal ? mask(resolved) : display("", resolved, reveal));
  if (used.length > 0) eprintln(dim(t.config.resolvedFrom(showValue(item), sources(used))));
}

// ---- the panel's layer -------------------------------------------------------------------
//
// What the panel changes of a module's config lives in the database (`config_revisions`, docs/archive/
// design/v5-settings.md §4) and wins over `miyoria.toml` key by key. `get` and `set` say when a
// key is covered by it, `overrides` lists it, and `bake` writes it into the file and empties it.

/** One key of the panel's layer. */
export interface LayerKey {
  /** The key as the file writes it: `modules.market.auction_channel`. */
  key: string;
  path: string[];
  value: TomlValue;
  /** The revision that set it, and who and when. */
  version: number;
  by: string;
  at: string;
}

type Doc = { [key: string]: unknown };

const isDoc = (v: unknown): v is Doc => typeof v === "object" && v !== null && !Array.isArray(v);

function docAt(doc: unknown, path: readonly string[]): unknown {
  let at = doc;
  for (const key of path) at = isDoc(at) ? at[key] : undefined;
  return at;
}

/** Every leaf under `modules.<id>` of a layer document, `enabled` left out (it is module on/off). */
function layerLeaves(doc: unknown): string[][] {
  const out: string[][] = [];
  const walk = (value: unknown, path: string[]) => {
    if (isDoc(value) && Object.keys(value).length > 0) {
      for (const [k, v] of Object.entries(value)) walk(v, [...path, k]);
    } else if (!isDoc(value)) out.push(path);
  };
  const modules = docAt(doc, ["modules"]);
  if (!isDoc(modules)) return out;
  for (const [id, section] of Object.entries(modules)) {
    if (!isDoc(section)) continue;
    for (const [k, v] of Object.entries(section)) if (k !== "enabled") walk(v, ["modules", id, k]);
  }
  return out;
}

interface Revisions {
  current(): { version: number; doc: Doc; created_at: string; created_by: string } | null;
  history(limit?: number): { version: number; doc: Doc; created_at: string; created_by: string }[];
  write(doc: Doc, by: string, options?: { note?: string | null; expected?: number }): unknown;
}

type OpenedStore = Awaited<ReturnType<typeof import("@miyoria/store")["SqliteStore"]["open"]>>;

/**
 * Opens the database the config names, when its file is there (a missing one is not created),
 * runs `fn` with it and closes it. `null` when there is no database.
 */
async function withStore<T>(
  ws: Workspace,
  configPath: string,
  fn: (store: OpenedStore) => T,
): Promise<T | null> {
  let path: string;
  try {
    path = await configuredDatabase(workspaceConfig(ws), configPath);
  } catch {
    return null;
  }
  if (!existsSync(path)) return null;
  const { SqliteStore } = await import("@miyoria/store");
  const store = await SqliteStore.open(path);
  try {
    return fn(store);
  } finally {
    await store.close();
  }
}

/** `withStore` over the config revisions. */
function withRevisions<T>(
  ws: Workspace,
  configPath: string,
  fn: (revisions: Revisions) => T,
): Promise<T | null> {
  return withStore(ws, configPath, (store) => fn(store.config.revisions as unknown as Revisions));
}

/** A JSON value as TOML holds it: a whole number is an integer (`48`, not `48.0`). */
function tomlOf(value: unknown): TomlValue {
  if (typeof value === "number" && Number.isInteger(value)) return BigInt(value);
  if (Array.isArray(value)) return value.map(tomlOf) as TomlValue;
  if (isDoc(value)) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, tomlOf(v)])) as TomlValue;
  }
  return value as TomlValue;
}

/** The layer's keys with the revision that set each one. */
function layerKeys(revisions: Revisions): LayerKey[] {
  const current = revisions.current();
  if (current === null) return [];
  const history = revisions.history(2_000);
  return layerLeaves(current.doc).map((path) => {
    const value = docAt(current.doc, path);
    const same = (doc: unknown) => JSON.stringify(docAt(doc, path)) === JSON.stringify(value);
    // The oldest revision of the newest run that holds this value.
    let set = history[0] ?? current;
    for (const row of history) {
      if (!same(row.doc)) break;
      set = row;
    }
    return {
      key: formatKey(path),
      path,
      value: tomlOf(value),
      version: set.version,
      by: set.created_by,
      at: set.created_at,
    };
  });
}

/** The layer's key at `path`, if the panel covers it. */
async function layerKey(ws: Workspace, configPath: string, path: readonly string[]) {
  const key = formatKey(path);
  try {
    const keys = await withRevisions(ws, configPath, layerKeys);
    return keys?.find((k) => k.key === key || key.startsWith(`${k.key}.`)) ?? null;
  } catch {
    // An unreadable database is not this command's business.
    return null;
  }
}

function when(at: string): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return at;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Who put a layer key there, in words: the panel, or `miyoria config import`. */
function layerWho(k: LayerKey): string {
  return k.by === "import" ? t.config.byImport : t.config.byPanel;
}

/** Who set a layer key, its value and the revision. */
function layerSet(k: LayerKey): string {
  return t.config.layerSet(layerWho(k), showValue(k.value), k.version, k.by, when(k.at));
}

/** `layerSet`, and that the file's value is not used. */
function layerNote(k: LayerKey): string {
  return t.config.fileIgnored(layerSet(k));
}

/** A value as the module gets it, in words: its `${NAME}` references resolved like the file's. */
function layerResolved(ws: Workspace, value: TomlValue): string {
  const shown = showValue(value);
  if (!shown.includes("${")) return shown;
  if (typeof value === "string") return showValue(ws.resolve(value)[0]);
  if (Array.isArray(value)) {
    return showValue(value.map((v) => (typeof v === "string" ? ws.resolve(v)[0] : v)) as TomlValue);
  }
  return shown;
}

/** `layerResolved`, masked for a secret key unless `reveal`. */
function layerShown(ws: Workspace, path: readonly string[], value: TomlValue, reveal: boolean) {
  const shown = layerResolved(ws, value);
  return isSecret(path.at(-1) ?? "") && !reveal ? mask(shown) : shown;
}

/** The place settings of `modules.<id>.<path>`: each Space's and room's own value, in words. */
async function placeLines(ws: Workspace, configPath: string, path: readonly string[]) {
  if (path[0] !== "modules" || path.length < 3) return [];
  const module = path[1] as string;
  const key = path.slice(2).join(".");
  try {
    const lines = await withStore(ws, configPath, (store) =>
      store.config.places
        .list({ plugin: module })
        .filter((r) => r.key === key)
        .map((r) => {
          let where: string;
          if (r.scope === "space")
            where = t.config.placeSpace(store.places.space(r.scope_id)?.name ?? r.scope_id);
          else {
            const room = store.places.room(r.scope_id);
            const space = room?.space_id ? store.places.space(room.space_id)?.name : undefined;
            where = t.config.placeRoom(
              room?.name ? `#${room.name}` : (room?.external_id ?? r.scope_id),
              space ? space : null,
            );
          }
          return `${t.config.placeValue(where, showValue(tomlOf(r.value)))}  ${dim(`${r.updated_by} · ${when(r.updated_at)}`)}`;
        }),
    );
    return lines ?? [];
  } catch {
    // An unreadable database is not this command's business.
    return [];
  }
}

/** `miyoria config overrides`: every key the panel covers, its value, the file's and who set it. */
export async function overrides(configPath: string): Promise<void> {
  const ws = Workspace.open(configPath);
  const keys = await withRevisions(ws, configPath, layerKeys);
  if (keys === null) {
    plainReporter.note(t.config.noDatabaseNoOverrides);
    return;
  }
  if (keys.length === 0) {
    plainReporter.note(t.config.noOverrides);
    return;
  }
  for (const k of keys) {
    const file = getIn(ws.doc.data, k.path);
    const fileText = file === undefined ? null : showValue(file);
    println(
      `${k.key} = ${showValue(k.value)}  ${dim(t.config.overrideDetail(fileText, k.version, k.by, when(k.at)))}`,
    );
  }
}

/**
 * `miyoria config bake`: writes every key of the panel's layer into `miyoria.toml` (comments and
 * layout kept), then a revision without those keys, so the file is the only source again. Module
 * on/off flags stay where they are.
 */
export async function bake(configPath: string, yes: boolean, p: Prompter | null): Promise<void> {
  const ws = Workspace.open(configPath);
  const keys = await withRevisions(ws, configPath, layerKeys);
  if (keys === null || keys.length === 0) {
    plainReporter.note(t.config.nothingToBake);
    return;
  }
  for (const k of keys) ws.doc.set(k.path, k.value);
  const changes = ws.changes();
  if (changes.length > 0) {
    for (const line of changeLines(ws, changes)) println(`  ${line}`);
  }
  println(dim(t.config.bakeThenClear(keys.length)));
  if (!yes && !(p !== null && (await p.confirm(t.config.confirmBake, true)))) {
    plainReporter.warn(t.config.bakeNotWritten);
    return;
  }
  for (const path of ws.save()) plainReporter.ok(t.config.wrote(ws.shown(path)));
  await withRevisions(ws, configPath, (revisions) => {
    const current = revisions.current();
    if (current === null) return;
    const doc = structuredClone(current.doc);
    const modules = docAt(doc, ["modules"]);
    if (isDoc(modules)) {
      for (const [id, section] of Object.entries(modules)) {
        if (!isDoc(section)) continue;
        const kept = "enabled" in section ? { enabled: section.enabled } : {};
        if (Object.keys(kept).length === 0) delete modules[id];
        else modules[id] = kept;
      }
    }
    revisions.write(doc, "cli", {
      note: "bake: written to miyoria.toml",
      expected: current.version,
    });
  });
  plainReporter.ok(t.config.baked);
  plainReporter.note(t.config.bakedNote);
}

// ---- the import into the database --------------------------------------------------------
//
// `miyoria config import` (docs/archive/design/v5-settings.md §13): the file becomes the next config
// revision, merged with what the panel set; per-channel levels and per-server channels go to the
// places' own settings. By hand, after a backup; Core never runs it by itself.

/** At most this many lines of one list are printed. */
const IMPORT_SAMPLE = 20;

export interface ImportCommandOptions {
  /** Write the file as it is over the database's config (and import again after an import). */
  replace: boolean;
  /** Print what would change and write nothing. */
  dryRun: boolean;
  yes: boolean;
}

/** The channel fields that may differ per server, from every module's schema. */
async function spaceChannelFields() {
  const [{ MODULE_CONFIG_SCHEMAS }, { placeFields }] = await Promise.all([
    import("@miyoria/core"),
    import("@miyoria/runtime/kernel"),
  ]);
  const out: { module: string; keys: string[]; ref: "id" | "context" }[] = [];
  for (const [module, schema] of MODULE_CONFIG_SCHEMAS) {
    if (schema === null) continue;
    for (const f of placeFields(schema)) {
      if (f.scope === "space" && f.channel !== null) {
        out.push({ module, keys: f.keys, ref: f.channel.ref });
      }
    }
  }
  return out;
}

function sample(lines: readonly string[]): void {
  for (const line of lines.slice(0, IMPORT_SAMPLE)) println(`  ${line}`);
  if (lines.length > IMPORT_SAMPLE) println(dim(t.config.more(lines.length - IMPORT_SAMPLE)));
}

/** `miyoria config import [--replace] [--dry-run]`. */
export async function importConfig(
  configPath: string,
  options: ImportCommandOptions,
  p: Prompter | null,
): Promise<void> {
  const ws = Workspace.open(configPath);
  const text = readFileSync(configPath, "utf8");
  const dbPath = await configuredDatabase(workspaceConfig(ws), configPath);
  if (!existsSync(dbPath)) {
    throw new ConfigCommandError(t.config.importNoDatabase(dbPath));
  }
  const { ConfigImportError, SqliteStore } = await import("@miyoria/store");
  const spaceChannels = await spaceChannelFields();
  const run = async (dryRun: boolean) => {
    const store = await SqliteStore.open(dbPath);
    try {
      return store.importConfig(text, { replace: options.replace, dryRun, spaceChannels });
    } catch (error) {
      if (error instanceof ConfigImportError && error.secrets.length > 0) {
        throw new ConfigCommandError(t.config.importSecrets(t.common.list(error.secrets)));
      }
      throw error;
    } finally {
      await store.close();
    }
  };

  const plan = await run(true);
  if (plan.plan === undefined) {
    const at = plan.revision;
    plainReporter.note(
      t.config.alreadyImported(at ? String(at.version) : "?", at ? when(at.created_at) : "?"),
    );
    return;
  }
  const report = plan.plan;
  const next = (report.base ?? 0) + 1;
  println(bold(t.config.importHeader(ws.shown(configPath), dbPath, options.dryRun)));
  println(
    report.changed.length === 0
      ? t.config.importUnchanged
      : t.config.importChanged(next, options.replace, report.changed.length),
  );
  sample(report.changed.map((path) => `~ ${path}`));
  if (report.panel.length > 0) {
    println(t.config.importPanelKept);
    sample(report.panel);
  }
  const writes = report.places.filter((x) => x.action === "write");
  const keeps = report.places.filter((x) => x.action === "keep");
  const where = (x: (typeof report.places)[number]) =>
    `${x.scope === "space" ? t.config.importServer : t.config.importChannel} ${x.place}${x.scope_id === null ? dim(t.config.importNewPlace) : ""}`;
  if (writes.length > 0) {
    println(t.config.importPlacesWrite);
    sample(
      writes.map(
        (x) =>
          `${green("+")} ${where(x)}  ${x.plugin}.${x.key} = ${showValue(tomlOf(x.value))}  ${dim(`← ${x.from}`)}`,
      ),
    );
  }
  if (keeps.length > 0) {
    println(t.config.importPlacesKeep);
    sample(
      keeps.map((x) => `= ${where(x)}  ${x.plugin}.${x.key} = ${showValue(tomlOf(x.current))}`),
    );
  }
  if (report.kept.length > 0 || report.unplaced.length > 0) {
    println(t.config.importKeptGlobal);
    sample([...report.kept, ...report.unplaced]);
  }
  if (options.dryRun) {
    plainReporter.note(t.config.importDryRun);
    return;
  }

  let running = false;
  try {
    running = await isRunning(clientFor(workspaceConfig(ws)));
  } catch {
    running = false;
  }
  if (running) {
    plainReporter.warn(t.config.importCoreRunning);
  }
  if (!options.yes) {
    if (p === null) throw new ConfigCommandError(t.config.importNeedYes);
    if (!(await p.confirm(t.config.importConfirm, false))) {
      plainReporter.warn(t.config.importNotWritten);
      return;
    }
  }
  const done = await run(false);
  if (!done.imported) {
    plainReporter.note(t.config.importRaced);
    return;
  }
  plainReporter.ok(t.config.imported(done.revision?.version ?? next, done.places.length));
  plainReporter.note(t.config.importedNote);
}

/** `.env` variable name for a new secret key: `stage.obs.password` → `STAGE_OBS_PASSWORD`. */
export function envNameFor(path: readonly string[]): string {
  return path
    .filter((s) => s !== "modules")
    .map((s) => s.replace(/[^A-Za-z0-9]/g, "_").toUpperCase())
    .join("_");
}

export async function set(
  configPath: string,
  args: readonly string[],
  env: string | undefined,
  yes: boolean,
): Promise<void> {
  const ws = Workspace.open(configPath);
  const r = plainReporter;
  if (env !== undefined) {
    if (args.length !== 1) throw new ConfigCommandError(t.config.usageSetEnv);
    const err = validate.envName(env);
    if (err) throw new ConfigCommandError(err);
    ws.setEnv(env, args[0] as string);
    if (ws.references(env).length === 0) r.warn(t.config.envUnreferenced(env));
  } else {
    if (args.length !== 2) throw new ConfigCommandError(t.config.usageSet);
    const [key, value] = args as [string, string];
    const path = parseKey(key);
    const shown = formatKey(path);
    const existing = getIn(ws.doc.data, path);
    if (isTable(existing)) {
      throw new ConfigCommandError(t.config.isTable(shown));
    }
    const reference = typeof existing === "string" ? singleRef(existing)?.name : undefined;
    const last = path.at(-1) ?? "";
    if (reference !== undefined && !value.includes("${")) {
      // Keep `${VAR}` in miyoria.toml; the value goes to .env.
      ws.setEnv(reference, value);
      r.note(t.config.viaReference(shown, reference));
    } else if (isSecret(last) && !value.includes("${")) {
      const known = settings
        .allFields()
        .find((f) => f.key !== null && formatKey(parseKey(f.key)) === shown);
      const variable = known?.env ?? envNameFor(path);
      settings.apply(ws, tomlField("", shown, { type: "secret" }, { env: variable }), value);
      r.note(t.config.secretToEnv(variable));
    } else {
      const parsed = parseValue(value);
      const ctx = await validate.schemaContext(ws.doc.data);
      const err = validate.valueForKey(path, parsed, ctx);
      if (err) throw new ConfigCommandError(t.config.invalidValue(shown, err));
      ws.doc.set(path, parsed);
    }
    const covered = await layerKey(ws, configPath, path);
    if (covered !== null) {
      r.warn(`${covered.key} ${layerNote(covered)}`);
      r.note(t.config.coveredHint);
    }
  }
  const changes = writeNow(r, ws);
  await afterWrite(null, yes, ws, changes);
}

export async function unset(
  configPath: string,
  key: string | undefined,
  env: string | undefined,
  yes: boolean,
): Promise<void> {
  const ws = Workspace.open(configPath);
  if (key === undefined && env !== undefined) {
    if (!ws.env.unset(env)) throw new ConfigCommandError(t.config.envMissing(env));
  } else if (key !== undefined && env === undefined) {
    if (!ws.unset(key)) throw new ConfigCommandError(t.config.keyMissing(key));
  } else {
    throw new ConfigCommandError(t.config.usageUnset);
  }
  const changes = writeNow(plainReporter, ws);
  await afterWrite(null, yes, ws, changes);
}

/** `[program, args]` from `$VISUAL` / `$EDITOR` (Windows: Notepad, else vi). */
export function editorCommand(env: NodeJS.ProcessEnv = process.env): [string, string[]] {
  const editor = [env.VISUAL, env.EDITOR].find((e) => e !== undefined && e.trim() !== "");
  if (editor === undefined) return [process.platform === "win32" ? "notepad" : "vi", []];
  // `EDITOR="code -w"` style values carry arguments; a plain path may have spaces.
  if (existsSync(editor)) return [editor, []];
  const [program, ...args] = editor.trim().split(/\s+/);
  return [program ?? "notepad", args];
}

export async function edit(configPath: string, yes: boolean): Promise<void> {
  const before = Workspace.open(configPath);
  const [program, args] = editorCommand();
  plainReporter.note(t.config.opening(program, before.shown(configPath)));
  const result = spawnSync(program, [...args, configPath], {
    stdio: "inherit",
    shell: process.platform === "win32" && !existsSync(program),
  });
  if (result.error) {
    throw new ConfigCommandError(t.config.editorFailed(program, result.error.message));
  }
  if (result.status !== 0) throw new ConfigCommandError(t.config.editorStatus(result.status));
  const text = readFileSync(configPath, "utf8");
  let doc: TomlDocument;
  try {
    doc = TomlDocument.parse(text);
  } catch (error) {
    throw new ConfigCommandError(t.config.invalidToml(configPath, (error as Error).message));
  }
  const changes = diffToml(before.doc.toString(), doc.data, "toml");
  if (changes.length === 0) {
    plainReporter.note(t.config.noChanges);
    return;
  }
  const after = Workspace.open(configPath);
  for (const line of changeLines(after, changes)) println(`  ${line}`);
  plainReporter.ok(t.config.validToml(after.shown(configPath)));
  await afterWrite(null, yes, after, changes);
}
