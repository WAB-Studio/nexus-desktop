import { useState } from "react";
import { Capybara } from "../capybara/Capybara";

/** As the student turns their profile on, and only then: it comes out of the reeds. `on`, undefined until it is read. */
export function CameOut({ on }: { on: boolean | undefined }) {
  const [was, setWas] = useState(on);
  const [shows, setShows] = useState(false);
  if (on !== was) {
    setWas(on);
    setShows(was === false && on === true);
  }
  return (
    shows && (
      <div className="capybara-beside">
        <Capybara scene="reeds" priority={1} onEnd={() => setShows(false)} />
      </div>
    )
  );
}
