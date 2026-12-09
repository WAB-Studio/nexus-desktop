// JSON Pointers (RFC 6901), the paths the core uses for labels, so a card can edit a field inside a list.

export const child = (path: string, key: string | number) =>
  `${path}/${String(key).replace(/~/g, "~0").replace(/\//g, "~1")}`;

/** A copy of `root` with `value` at `path`. */
export function setAt<T>(root: T, path: string, value: unknown): T {
  const keys = path
    .split("/")
    .slice(1)
    .map((key) => key.replace(/~1/g, "/").replace(/~0/g, "~"));
  return set(root, keys, value) as T;
}

function set(node: unknown, [key, ...rest]: string[], value: unknown): unknown {
  if (key === undefined) return value;
  if (Array.isArray(node)) return node.map((item, i) => (String(i) === key ? set(item, rest, value) : item));
  const object = node as Record<string, unknown>;
  return { ...object, [key]: set(object[key], rest, value) };
}
