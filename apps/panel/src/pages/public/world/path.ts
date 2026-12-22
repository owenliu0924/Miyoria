// Where her world lives, apart from the page so others can link to it without loading it.

/** The snowfield she walks in, one for everybody: anyone may look, logged in or not. */
export const WORLD_PAGE = "/world";

/** The word in the address that says one is inside her house: `/world?in`. */
const INSIDE = "in";
const words = (path: string) => (path.split("#")[0]?.split("?")[1] ?? "").split("&").filter(Boolean);
const isInside = (word: string) => word.split("=")[0] === INSIDE;

/** Whether `path` (path and query) of her world is inside her house. */
export const isInsidePath = (path: string): boolean => words(path).some(isInside);

/** The same address inside her house, or out on the snow. */
export function insidePath(path: string, inside: boolean): string {
  const rest = words(path).filter((w) => !isInside(w));
  const all = inside ? [INSIDE, ...rest] : rest;
  return all.length === 0 ? WORLD_PAGE : `${WORLD_PAGE}?${all.join("&")}`;
}

/** Whether `path` (path and query) is her world. */
export function isWorldPath(path: string): boolean {
  const bare = path.split(/[?#]/)[0] ?? "";
  return bare === WORLD_PAGE || bare === `${WORLD_PAGE}/`;
}
