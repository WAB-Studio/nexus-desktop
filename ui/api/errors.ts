// Commands fail with `{ code, detail }` (see `CommandError` in Rust); the UI translates the `code`.
export const errorCode = (error: unknown): string =>
  typeof error === "object" && error !== null && "code" in error ? String(error.code) : "failed";

/** A failure's `detail` when it is text, such as an app's own reason for refusing a command. */
export const errorDetail = (error: unknown): string | null =>
  typeof error === "object" && error !== null && "detail" in error && typeof error.detail === "string"
    ? error.detail
    : null;
