import { useState, type ReactNode } from "react";
import { useMedia } from "../../common/useMedia";
import { Capybara } from "../capybara/Capybara";

/** As the student turns their profile on, and only then: it comes out of the reeds, before
 * it is in its pond (`children`). `on`, undefined until it is read. */
export function CameOut({ on, children }: { on: boolean | undefined; children: ReactNode }) {
  const [was, setWas] = useState(on);
  const [shows, setShows] = useState(false);
  // Still, there is nothing to see of it.
  const motionless = useMedia("(prefers-reduced-motion: reduce)");
  if (on !== was) {
    setWas(on);
    setShows(was === false && on === true);
  }
  if (!shows || motionless) return children;
  return (
    <div className="pond">
      <Capybara scene="reeds" onEnd={() => setShows(false)} />
    </div>
  );
}
