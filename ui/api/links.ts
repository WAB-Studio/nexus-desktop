import { invoke } from "@tauri-apps/api/core";

/** A web or mail link in the default browser; the core refuses any other kind. */
export const openLink = (url: string) => invoke<void>("open_link", { url });
