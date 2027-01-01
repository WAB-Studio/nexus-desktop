import { useState, type ReactNode } from "react";
import { Capybara } from "../capybara/Capybara";

/** As the student turns their profile on, and only then: it comes out of the reeds, before
 * it is in its pond (`children`). `on`, undefined until it is read. */
export function CameOut({ on, children }: { on: boolean | undefined; children: ReactNode }) {
  const [was, setWas] = useState(on);
  const [shows, setShows] = useState(false);
  if (on !== was) {
    setWas(on);
    setShows(was === false && on === true);
  }
  if (!shows) return children;
  return (
    <div className="pond">
      <Capybara scene="reeds" onEnd={() => setShows(false)} />
    </div>
  );
}
