/** For tests: jsdom opens neither a `<dialog>` nor a popover. These do what the browser does that a test can see: what is
 * open, and the focus going in and coming back. */
export function standInForLayers() {
  const before = new WeakMap<HTMLDialogElement, Element | null>();
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      before.set(this, document.activeElement);
      this.open = true;
      this.querySelector<HTMLElement>("button, input, textarea, [tabindex='0']")?.focus();
    },
    close(this: HTMLDialogElement) {
      this.open = false;
      (before.get(this) as HTMLElement | null)?.focus();
    },
  });
}
