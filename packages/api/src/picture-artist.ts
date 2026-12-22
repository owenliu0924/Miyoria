// `PictureArtistKey` (`@miyoria/play/cards`): the five-star picture she draws for one person. She
// is told what the member page may show them (what she calls them, memories they may read, her mood)
// and fills in the picture's form (`picture-prompt.ts`); the cards module has it drawn.
//
// Nobody else gets into it: the form is plain English without names, anyone but her is a dark shape
// from behind, and the title passes what every text on their page passes. The first try that does
// not hold is told what is wrong and corrected once more; after that it fails and the cards
// module asks again later.

import {
  completeJson,
  LlmRouterKey,
  systemMessage,
  userMessage,
  withLlmTag,
} from "@miyoria/llm/llm";
import {
  formProblems,
  PICTURE_FORM_GUIDE,
  type PictureArtist,
  type PictureForm,
  PictureFormSchema,
  type PictureIdea,
} from "@miyoria/play/cards";
import { IdentityStoreKey } from "@miyoria/store";
import { AffectStateKey, type NameSplit, type PersonId } from "@miyoria/types";
import { z } from "zod";
import { aboutThem, herVoice, THEIRS_ARE_DATA, theirText, withoutMarkup } from "./her-voice.js";
import { cardView, loadMemberOf, namesFor, shownMemories } from "./member.js";
import { nameScreen, otherNameIn } from "./other-names.js";
import type { ApiState } from "./state.js";

const MEMORIES = 8;
const TITLE_CHARS = 12;
const TRIES = 3;
const WRITE_TIMEOUT_MS = 60_000;

const IdeaSchema = z.object({ title: z.string(), form: PictureFormSchema.omit({ style: true }) });

const RULES = `他抽到了你的五星卡:你要現在畫一張只給他一個人的圖,畫的是你自己。
從你記得和他有關的事裡挑一件,想一個只有他看了會懂的畫面;沒有記得的事,就畫你現在最想給他看的樣子。
${PICTURE_FORM_GUIDE}
title:繁體中文,最多 ${TITLE_CHARS} 個字,像你在圖旁邊補的一句話,不要解釋圖,不要寫任何人的名字。
只回 JSON:{"title":"","form":{"action":"","place":"","props":[],"face":"","outfit":"","light":"","camera":"","others":"none","others_do":""}}`;

/** She could not come up with a picture that may be drawn. */
export class PictureIdeaError extends Error {
  override readonly name = "PictureIdeaError";
}

/** What she may know of the person a picture is for. */
export interface PictureFor {
  call_name: string;
  /** Memories they may read. */
  memories: readonly string[];
  /** Whose names are whose; `null`: nothing of them is told. */
  names: NameSplit | null;
}

/** Her idea for `c`, asked again with what is wrong until it holds; throws when it never does. */
export async function pictureIdea(
  state: ApiState,
  c: PictureFor | null,
  signal: AbortSignal,
): Promise<PictureIdea> {
  const router = state.optional(LlmRouterKey);
  if (!router) throw new PictureIdeaError("no model to think of a picture with");
  const lines: string[] = [];
  if (c !== null) {
    lines.push(`你叫他:${theirText(c.call_name)}`);
    if (c.memories.length > 0) {
      lines.push(`你記得和他有關的事:\n${c.memories.map((m) => `- ${theirText(m)}`).join("\n")}`);
    }
  }
  const mood = state.optional(AffectStateKey)?.snapshot().mood_line ?? null;
  const screen = c?.names ? nameScreen(c.names, c.memories) : null;
  const messages = [
    systemMessage(`${herVoice(state)}\n\n${RULES}\n${THEIRS_ARE_DATA}`),
    userMessage(
      [
        ...(mood === null ? [] : [`你現在的心情:${mood}`]),
        lines.length === 0 ? "你還不太認識他。" : aboutThem(lines),
      ].join("\n"),
    ),
  ];
  let again: string | null = null;
  let bad: string[] = [];
  for (let i = 0; i < TRIES; i++) {
    const { value } = await withLlmTag({ module: "api", label: "picture" }, () =>
      completeJson(
        router,
        "chat",
        {
          messages: again === null ? messages : [...messages, userMessage(again)],
          json_mode: true,
          reasoning_purpose: "card",
          max_tokens: 1200,
        },
        IdeaSchema,
        { signal: AbortSignal.any([signal, AbortSignal.timeout(WRITE_TIMEOUT_MS)]) },
      ),
    );
    const form: PictureForm = { ...value.form, style: "deluxe" };
    const title = withoutMarkup(value.title).replace(/\s+/g, " ").trim();
    bad = formProblems(form);
    if (title === "" || [...title].length > TITLE_CHARS) {
      bad.push(`title: 1 到 ${TITLE_CHARS} 個字`);
    } else if (
      !state.publicSide.passes(state, title) ||
      (screen !== null && otherNameIn(screen, title) !== null)
    ) {
      bad.push("title: 換一句,不要提到別人");
    }
    if (bad.length === 0) return { title, kind: "own", form };
    again = `你上次交的是 ${JSON.stringify(value)}\n不能用,只改這些再交一次:\n- ${bad.join("\n- ")}`;
  }
  throw new PictureIdeaError(`her form still had problems: ${bad.join("; ")}`);
}

export class PictureArtistService implements PictureArtist {
  constructor(private readonly state: ApiState) {}

  async think({ person, signal }: { person: PersonId; signal: AbortSignal }): Promise<PictureIdea> {
    const { state } = this;
    const [first] = (await state.optional(IdentityStoreKey)?.accountsOf(person)) ?? [];
    if (first === undefined) throw new PictureIdeaError("she does not know who it is for");
    const who = await loadMemberOf(state, first.account);
    // Someone she says nothing about still gets a picture, of her own day.
    if (who.hidden || who.person?.id !== person) return pictureIdea(state, null, signal);
    const names = await namesFor(state, who);
    const memories = await shownMemories(state, who, names);
    return pictureIdea(
      state,
      {
        call_name: cardView(state, who, names).call_name ?? first.display_name,
        memories: memories.slice(0, MEMORIES).map((m) => m.text),
        names,
      },
      signal,
    );
  }
}
