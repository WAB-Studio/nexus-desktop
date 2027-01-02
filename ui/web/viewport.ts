/** The keyboard of a phone covers the page: it is as tall as what is left to see, and what is being written stays in
 * sight. Android's does it by itself (`interactive-widget`, in index.html); an iPhone's only moves the page up. */
export function followKeyboard() {
  const seen = window.visualViewport;
  if (!seen) return;
  const fit = () => {
    // Zoomed in by the person, the page stays as it is.
    if (seen.scale > 1.01) return;
    document.documentElement.style.setProperty("--page-height", `${seen.height}px`);
    window.scrollTo(0, 0);
    document.activeElement?.scrollIntoView({ block: "nearest" });
  };
  seen.addEventListener("resize", fit);
  fit();
}
