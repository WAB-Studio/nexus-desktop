/** How long nothing has to change, and the longest it is waited for: a diagram whose code has an error never comes. */
const STILL_MS = 300;
const LONGEST_MS = 8_000;

/** Once all that `root` draws by itself is there: colours, formulas, diagrams, fonts and images. */
export async function settled(root: Element) {
  let changed = performance.now();
  const until = changed + LONGEST_MS;
  const watching = new MutationObserver(() => (changed = performance.now()));
  watching.observe(root, { childList: true, subtree: true });
  const busy = () => performance.now() - changed < STILL_MS || !!root.querySelector("code.language-mermaid");
  while (performance.now() < until && busy()) await new Promise((resolve) => setTimeout(resolve, STILL_MS / 3));
  watching.disconnect();
  await document.fonts.ready;
  // One that is no image shows as such.
  await Promise.allSettled([...root.querySelectorAll("img")].map((image) => image.decode()));
}
