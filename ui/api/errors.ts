// Commands fail with `{ code, detail }` (see `CommandError` in Rust); the UI translates the `code`.
export interface ErrorDto {
  code: string;
  detail?: unknown;
}

export const errorCode = (error: unknown): string =>
  typeof error === "object" && error !== null && "code" in error ? String(error.code) : "failed";
