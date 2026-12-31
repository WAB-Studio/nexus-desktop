import { ApiError } from "../../api/studyaid";

/** Unpublished, deleted or of somebody who blocked them: the server does not say which. */
export const isGone = (error: unknown) => error instanceof ApiError && error.status === 404;

/** A query's `retry`: what is gone is not asked for again. */
export const unlessGone = (failures: number, error: Error) => failures < 1 && !isGone(error);
