import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { DrawClient } from "../src/draw-client.js";
import {
  formProblems,
  PICTURE_NEGATIVE,
  PICTURE_SIZE,
  type PictureForm,
  PictureFormSchema,
  picturePrompt,
} from "../src/picture-prompt.js";

const FORM: PictureForm = PictureFormSchema.parse({
  style: "everyday",
  outfit: "maid",
  action: "holds a rice spoon in her right hand, her left hand on the open rice cooker.",
  face: "asleep",
  place: "in a dark kitchen, in the middle of the picture",
  props: ["a rice cooker"],
  light: "fridge",
  camera: "from_above",
});

describe("the form of a picture", () => {
  it("fills every part of both styles and never says the colour of closed eyes", () => {
    expect(formProblems(FORM)).toEqual([]);
    for (const style of ["everyday", "deluxe"] as const) {
      const { prompt } = picturePrompt({ ...FORM, style, others: "two", others_do: "one laughs" });
      expect(prompt).not.toMatch(/[{}]|undefined/);
      expect(prompt).toContain("one laughs");
      expect(prompt).toContain("Around her: a rice cooker.");
      expect(prompt).not.toContain("sky-blue eyes");
    }
    expect(picturePrompt({ ...FORM, style: "deluxe" }).lora).toBeGreaterThan(
      picturePrompt(FORM).lora,
    );
  });

  it("says what is wrong in words", () => {
    const bad = formProblems({
      ...FORM,
      action: "stands beautiful",
      place: "在廚房",
      others: "one_left",
      others_do: "",
    });
    expect(bad).toEqual([
      "action: leave out 'beautiful'",
      "place: plain English only, no names of people",
      "action: say what her hands are doing",
      "others_do: say what the others are doing",
    ]);
  });

  it("keeps a `$` or a brace she writes as it is", () => {
    const { prompt } = picturePrompt({ ...FORM, others: "two", others_do: "$& {face}" });
    expect(prompt).toContain("$& {face}");
  });
});

describe("the drawing service's client", () => {
  const stops: (() => void)[] = [];
  afterEach(() => {
    for (const stop of stops.splice(0)) stop();
  });

  async function service(states: string[], file: Buffer) {
    const calls: string[] = [];
    const server = createServer((req, res) => {
      calls.push(`${req.method} ${req.url}`);
      req.resume();
      if (req.method === "POST") res.writeHead(201).end(JSON.stringify({ id: "ab" }));
      else if (req.method === "DELETE") res.end("{}");
      else if (req.url === "/jobs/ab/0") res.end(file);
      else {
        const state = states.length > 1 ? states.shift() : states[0];
        res.end(JSON.stringify({ state, error: state === "failed" ? "out of memory" : null }));
      }
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    stops.push(() => server.close());
    const { port } = server.address() as AddressInfo;
    return { calls, client: new DrawClient(`http://127.0.0.1:${port}`, 5) };
  }
  const job = { prompt: "p", negative: PICTURE_NEGATIVE, size: PICTURE_SIZE, seed: 1, lora: 0.8 };
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1]);

  it("waits for the picture and gives it", async () => {
    const { client } = await service(["queued", "running", "done"], png);
    expect(Buffer.from(await client.draw(job, new AbortController().signal))).toEqual(png);
  });

  it("says why it failed, and refuses what is not a picture", async () => {
    const failed = await service(["failed"], png);
    await expect(failed.client.draw(job, new AbortController().signal)).rejects.toThrow(
      "out of memory",
    );
    const odd = await service(["done"], Buffer.from("<html>"));
    await expect(odd.client.draw(job, new AbortController().signal)).rejects.toThrow("picture");
  });

  it("cancels the job when it is told to stop", async () => {
    const { client, calls } = await service(["running"], png);
    const stop = new AbortController();
    const drawing = client.draw(job, stop.signal);
    setTimeout(() => stop.abort(), 30);
    await expect(drawing).rejects.toThrow();
    expect(calls).toContain("DELETE /jobs/ab");
  });
});
