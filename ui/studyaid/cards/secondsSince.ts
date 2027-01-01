import { MAX_HEARTBEAT_SECONDS } from "studyaid-client/api";

/** How long the student was at a card, which is time of its track: one beat at most, for who left it there. */
export const secondsSince = (from: number) => Math.min((Date.now() - from) / 1000, MAX_HEARTBEAT_SECONDS);
