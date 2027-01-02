import { useEffect, useState } from "react";
import { onUpdateProgress } from "../api/notice";

/** RNF-14: opened by the person, Nexus updates first. Its installer then shows its own progress. */
export function Updating({ title }: { title: string }) {
  const [percent, setPercent] = useState(0);
  useEffect(() => {
    const stop = onUpdateProgress(setPercent);
    return () => {
      stop.then((unlisten) => unlisten());
    };
  }, []);
  return (
    <main className="notice">
      <section className="notice-card" role="status">
        <span className="notice-title">{title}</span>
        <progress className="notice-progress" aria-label={title} max={100} value={percent} />
      </section>
    </main>
  );
}
