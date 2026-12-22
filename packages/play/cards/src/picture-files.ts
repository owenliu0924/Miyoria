// The files of the pictures (`[modules.cards] pictures_dir`): the pool's in the folder itself, one
// person's own in `own/`, and `inbox/`, where a new picture is dropped with a JSON file of the same
// name. A file is always reached by a name made here, never by one from outside. What the inbox
// holds that is not a good pair stays there and is reported.

import { lstat, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { type JsonValue, sniffImage } from "@miyoria/types";
import { z } from "zod";
import { PICTURE_KINDS } from "./picture-artist.js";

const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_SIDECAR_BYTES = 64 * 1024;
const INBOX = "inbox";
const OWN = "own";

const EXTENSIONS: Readonly<Record<string, string>> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
};
const TYPES = new Map(Object.entries(EXTENSIONS).map(([type, ext]) => [ext, type]));
const IMAGE = /\.(png|jpe?g|webp)$/i;
const SIDECAR = /\.json$/i;
/** The names made here: `<id>.png`, `own/<id>.png`. */
const FILE = /^(own\/)?[\w-]+\.(png|jpg|webp)$/;

export const PictureTitleSchema = z.string().trim().min(1).max(40);
export const FaceSchema = z.number().min(0).max(1);

/** What lies next to a picture in the inbox. A five-star picture is never brought in. */
export const SidecarSchema = z.strictObject({
  stars: z.union([z.literal(3), z.literal(4)]),
  title: PictureTitleSchema,
  kind: z.enum(PICTURE_KINDS).exclude(["own"]),
  happened_at: z.iso.date().nullish(),
  face_x: FaceSchema.optional(),
  face_y: FaceSchema.optional(),
  form: z.json().optional(),
});
export type Sidecar = z.output<typeof SidecarSchema>;

/** Something in the inbox that was not brought in, and why. */
export interface InboxProblem {
  file: string;
  problem: string;
}

export interface PictureImage {
  bytes: Uint8Array;
  type: string;
}

/** A pair of the inbox that can be brought in. */
export interface InboxPicture {
  image: string;
  sidecar: string;
  ext: string;
  about: Sidecar & { form?: JsonValue };
}

export class PictureFiles {
  constructor(readonly dir: string) {}

  #path(file: string): string {
    if (!FILE.test(file)) throw new Error(`not a picture file: ${file}`);
    return join(this.dir, file);
  }

  /** The picture `file`; `null` when it is gone. */
  async read(file: string): Promise<PictureImage | null> {
    const type = TYPES.get(extname(file));
    if (type === undefined) return null;
    try {
      return { bytes: await readFile(this.#path(file)), type };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }

  /** Writes picture `id`, one person's `own` or of the pool; its file. */
  async save(id: string, bytes: Uint8Array, own = false): Promise<string> {
    const ext = EXTENSIONS[sniffImage(bytes) ?? ""];
    if (ext === undefined) throw new Error("what was drawn is not a picture");
    await mkdir(own ? join(this.dir, OWN) : this.dir, { recursive: true });
    const file = own ? `${OWN}/${id}${ext}` : `${id}${ext}`;
    await writeFile(this.#path(file), bytes);
    return file;
  }

  async remove(file: string): Promise<void> {
    await rm(this.#path(file), { force: true });
  }

  /** Removes every own picture that is not in `keep` (its person was forgotten); how many. */
  async sweepOwn(keep: ReadonlySet<string>): Promise<number> {
    const names = await readdir(join(this.dir, OWN)).catch(() => []);
    const gone = names.map((n) => `${OWN}/${n}`).filter((f) => FILE.test(f) && !keep.has(f));
    for (const file of gone) await this.remove(file);
    return gone.length;
  }

  /** What the inbox holds: the good pairs, and what is wrong with the rest. */
  async inbox(): Promise<{ pictures: InboxPicture[]; problems: InboxProblem[] }> {
    await mkdir(join(this.dir, INBOX), { recursive: true });
    const names = (await readdir(join(this.dir, INBOX))).sort();
    const pictures: InboxPicture[] = [];
    const problems: InboxProblem[] = [];
    const base = (name: string) => name.slice(0, name.length - extname(name).length);
    for (const sidecar of names.filter((n) => SIDECAR.test(n))) {
      const images = names.filter((n) => IMAGE.test(n) && base(n) === base(sidecar));
      try {
        const [image] = images;
        if (image === undefined) throw new Error("there is no picture of this name");
        if (images.length > 1) throw new Error("more than one picture has this name");
        const about = JSON.parse((await this.#take(sidecar, MAX_SIDECAR_BYTES)).toString("utf8"));
        const parsed = SidecarSchema.safeParse(about);
        if (!parsed.success) throw new Error(z.prettifyError(parsed.error));
        const ext = EXTENSIONS[sniffImage(await this.#take(image, MAX_IMAGE_BYTES)) ?? ""];
        if (ext === undefined) throw new Error(`${image} is not a png, jpeg or webp picture`);
        pictures.push({ image, sidecar, ext, about: parsed.data });
      } catch (error) {
        problems.push({
          file: sidecar,
          problem: error instanceof Error ? error.message : String(error),
        });
      }
    }
    const told = new Set(names.filter((n) => SIDECAR.test(n)).map(base));
    for (const name of names) {
      if (IMAGE.test(name) && !told.has(base(name))) {
        problems.push({ file: name, problem: "there is no .json file of this name" });
      }
    }
    return { pictures, problems };
  }

  /** A file of the inbox, if it is a plain file (not a link to somewhere else) of a usual size. */
  async #take(name: string, max: number): Promise<Buffer> {
    const path = join(this.dir, INBOX, name);
    const info = await lstat(path);
    if (!info.isFile()) throw new Error(`${name} is not a plain file`);
    if (info.size > max) throw new Error(`${name} is too large`);
    return readFile(path);
  }

  /** Moves `picture` out of the inbox as `id`, with `record` once its file is in place. */
  async bring(picture: InboxPicture, id: string, record: (file: string) => void): Promise<void> {
    const from = join(this.dir, INBOX, picture.image);
    const file = `${id}${picture.ext}`;
    await rename(from, this.#path(file));
    try {
      record(file);
    } catch (error) {
      await rename(this.#path(file), from);
      throw error;
    }
    await rm(join(this.dir, INBOX, picture.sidecar), { force: true });
  }
}
