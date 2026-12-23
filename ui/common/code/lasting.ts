import { useLayoutEffect, useRef, useState } from "react";

interface Held {
  dispose(): void;
}

/**
 * Holds something live (an editor, a drawing) for as long as it is on the page. An effect can't: React undoes it when
 * `<Activity>` only hides a screen, which would lose the undo history, and doesn't run it at all when a hidden screen is
 * thrown away.
 */
export class LastingElement extends HTMLElement {
  private held?: Held;

  hold<T extends Held>(make: () => T) {
    return (this.held ??= make()) as T;
  }

  disconnectedCallback() {
    // A move takes it out and puts it back.
    queueMicrotask(() => {
      if (this.isConnected) return;
      this.held?.dispose();
      this.held = undefined;
    });
  }
}
if (!customElements.get("nexus-lasting")) customElements.define("nexus-lasting", LastingElement);

/** What `make` builds in the `<nexus-lasting>` that takes the ref, disposed when that leaves the page. */
export function useLasting<T extends Held>(make: (host: LastingElement) => T) {
  const host = useRef<LastingElement>(null);
  const [held, setHeld] = useState<T | null>(null);
  useLayoutEffect(() => {
    const element = host.current!;
    // Made once: what it needs later, it reads through a ref.
    setHeld(element.hold(() => make(element)));
  }, []);
  return [host, held] as const;
}

declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "nexus-lasting": DetailedHTMLProps<HTMLAttributes<LastingElement>, LastingElement>;
    }
  }
}
