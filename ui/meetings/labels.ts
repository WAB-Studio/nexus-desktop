// Labels are paths of the meetings' labels tree (`project/subproject`).

const under = (tag: string, path: string) => tag === path || tag.startsWith(`${path}/`);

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

