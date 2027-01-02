import { openLink } from "../api/links";
import { core } from "../api/studyaid";
import { openLinksWith } from "../common/links";
import { start } from "../studyaid/platform";

// studyAid's platform is the PC's in every test, over the fake core of each (`mockIPC`); the web's has its own.
start(core);
openLinksWith(openLink);

// jsdom lays nothing out, so nothing in it is ever on screen, and it matches no media query.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
globalThis.IntersectionObserver ??= class {
  observe() {}
  disconnect() {}
} as unknown as typeof IntersectionObserver;
globalThis.matchMedia ??= (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof matchMedia;
