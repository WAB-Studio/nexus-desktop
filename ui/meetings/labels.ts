// Labels are paths of the meetings' labels tree (`project/subproject`): the tree every label view shows.
import type { PastMeeting } from "../api/meetings";

/** One label in the tree: its whole path, its last part, how deep it is and how many meetings have it or one under it. */
export type Label = { path: string; name: string; depth: number; count: number };

const under = (tag: string, path: string) => tag === path || tag.startsWith(`${path}/`);

/** Every label and its parents, parents first, alphabetical within each level. */
export function labelTree(past: PastMeeting[]): Label[] {
  const paths = new Set<string>();
  for (const tag of past.flatMap((m) => m.labels)) {
    const parts = tag.split("/");
    parts.forEach((_, i) => paths.add(parts.slice(0, i + 1).join("/")));
  }
  return [...paths]
    .sort(byParts)
    .map((path) => ({
      path,
      name: path.split("/").pop() ?? path,
      depth: path.split("/").length - 1,
      count: past.filter((m) => m.labels.some((tag) => under(tag, path))).length,
    }));
}

/** `checked`: the meeting has this label; `mixed`: only one under it. */
export function labelState(tags: string[], path: string): boolean | "mixed" {
  if (tags.includes(path)) return true;
  return tags.some((tag) => under(tag, path)) ? "mixed" : false;
}

/** A label as typed: `#Project / Sub` → `project/sub`, the way Claude writes them. */
export const normalize = (typed: string) =>
  typed
    .split("/")
    .map((part) => part.trim().replace(/^#/, "").toLowerCase().replace(/\s+/g, "-"))
    .filter(Boolean)
    .join("/");

/** Part by part, so a parent's children follow it right away. */
function byParts(a: string, b: string): number {
  const [x, y] = [a.split("/"), b.split("/")];
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const order = x[i].localeCompare(y[i], undefined, { sensitivity: "base" });
    if (order !== 0) return order;
  }
  return x.length - y.length;
}
