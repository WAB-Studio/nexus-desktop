// The way to studyAid's server, whatever the platform: its addresses, and how a failure reaches the student.
import { errorCode } from "../../api/errors";
import i18n from "../i18n";
import { platform, type Failure, type Manner, type Method, type Url } from "../platform";

/** A failed call. `message` is what the student reads (the server's own words come in their language) and is never
 * logged; `status` only when the server refused it. */
export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function failure(error: unknown): ApiError {
  const code = errorCode(error);
  const { detail } = error as Failure;
  if (code === "refused" && detail) return new ApiError(code, detail.message, detail.status);
  return new ApiError(code, i18n.t([`studyaid.view.link.${code}.title`, "studyaid.view.link.failed.title"]));
}

/** What the platform answers, its failure as an `ApiError`. */
export const answered = <T>(answer: Promise<T>) =>
  answer.catch((error): never => {
    throw failure(error);
  });

/** url`/api/exercises/${id}/tutor`: each value is encoded; a list is a path of its own (a file's). */
export function url(parts: TemplateStringsArray, ...values: (string | number | string[])[]): Url {
  const encoded = values.map((value) => [value].flat().map(encodeURIComponent).join("/"));
  return { path: String.raw({ raw: parts }, ...encoded), shape: parts.join(":") };
}

export const request = <T>(method: Method, address: Url, body?: unknown, manner?: Manner) =>
  answered(platform.server.request<T>(method, address, body, manner));

export async function* stream<E extends { event: string; data: unknown }>(
  address: Url,
  body: unknown,
  manner: Manner & { signal?: AbortSignal } = {},
): AsyncGenerator<E> {
  try {
    yield* platform.server.stream<E>(address, body, manner);
  } catch (error) {
    throw failure(error);
  }
}
