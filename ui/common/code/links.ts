/** Opens an address that is written in the code, out of the page: how is given by who starts the app that shows the editor. */
export let openLink: (url: string) => void = () => {};
export const openLinksWith = (its: typeof openLink) => void (openLink = its);
