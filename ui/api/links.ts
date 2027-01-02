import { invoke } from "./invoke";

/** A web or mail link in the default browser; the core refuses any other kind. */
export const openLink = (url: string) => void invoke<void>("open_link", { url }).catch(() => {});
