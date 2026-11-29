// A line of hers that is nothing but tags says nothing to anyone (2026-11-29: `<沉默/>`, `<感受>`
// and `</感受>` went out as a message; the model had translated her control tags and nothing read
// them). Such a line is not sent, and a past line of hers like it is not shown to her as something
// she said: reading it, she would write it again.

/** One tag: `<name …>`, `</name>`, `<name/>`, the name in any script. */
const TAG = /<\/?[ \t]{0,3}[\p{L}_][^<>\n]{0,62}>/gu;

/**
 * What Discord writes in brackets, and a link in brackets: words, not tags. `<@id>`, `<#id>` and
 * `<:name:id>` never start with a letter; these do.
 */
const NOT_A_TAG =
  /^<(?:a:[^:<>]+:\d+|t:-?\d+(?::[a-z])?|\/[^<>:]+:\d+|id:[\w-]+|[a-z][a-z0-9+.-]*:\/\/[^<>]*|mailto:[^<>]*)>$/iu;

/**
 * Whether `text` is only tags and spaces: `<某某/>`, `<x></x>`, `<思考>` (a line of its own holds
 * the opening tag of a block). Anything with a letter, a digit or a mark outside the brackets
 * (`好啦 <x/>`, `<_<`) is words.
 */
export function isOnlyTags(text: string): boolean {
  const tags = text.match(TAG) ?? [];
  if (tags.length === 0 || tags.some((t) => NOT_A_TAG.test(t))) return false;
  return text.replace(TAG, "").trim() === "";
}
