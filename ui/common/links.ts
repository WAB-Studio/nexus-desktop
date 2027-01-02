let open: (url: string) => void = () => {};
/** Each entry gives its own. */
export const openLinksWith = (its: typeof open) => void (open = its);
/** A web or mail link, in the default browser. */
export const openLink = (url: string) => open(url);
