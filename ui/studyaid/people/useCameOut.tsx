import { useState } from "react";
import { useMedia } from "../../common/useMedia";
import { Capybara } from "../capybara/Capybara";

/** As the student turns their profile on, and only then: it comes out of the reeds, in place of its pond. Otherwise
 * undefined. `on`, undefined until it is read. */
export function useCameOut(on: boolean | undefined) {
  const [was, setWas] = useState(on);
  const [shows, setShows] = useState(false);
  // Still, there is nothing to see of it.
  const motionless = useMedia("(prefers-reduced-motion: reduce)");
  if (on !== was) {
    setWas(on);
    setShows(was === false && on === true);
  }
  if (!shows || motionless) return;
  return (
    <div className="pond">
      <Capybara scene="reeds" onEnd={() => setShows(false)} />
    </div>
  );
}
