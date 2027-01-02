import { useMedia } from "./useMedia";

/** As narrow as a phone held upright: the same width as in the style sheets. */
export const usePhone = () => useMedia("(max-width: 480px)");
