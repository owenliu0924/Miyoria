// Where her world lives, apart from the page so others can link to it without loading it.

/** The snowfield she walks in, one for everybody: anyone may look, logged in or not. */
export const WORLD_PAGE = "/world";

/** Whether `path` (path and query) is her world. */
export function isWorldPath(path: string): boolean {
  const bare = path.split(/[?#]/)[0] ?? "";
  return bare === WORLD_PAGE || bare === `${WORLD_PAGE}/`;
}
