import { useEffect, useState } from "react";
import { meetingLive, onLiveChanged, type Live, type LiveChange } from "../../api/meetingCopilot";
import { playChime } from "./chime";

/** One meeting's live view (RF-44), kept up to date from the core's changes for this meeting only. */
export function useLive(id: string): Live | null {
  const [live, setLive] = useState<Live | null>(null);
  useEffect(() => {
    let read = false;
    // Changes that come before the first read are applied after it.
    const early: LiveChange[] = [];
    meetingLive(id).then(
      (found) => {
        read = true;
        setLive(found && early.reduce(apply, found));
      },
      () => {},
    );
    const stop = onLiveChanged(({ meeting, change }) => {
      if (meeting !== id) return;
      if (change.kind === "question" && change.chime) playChime(change.slot);
      if (!read) early.push(change);
      else setLive((now) => now && apply(now, change));
    });
    return () => {
      stop.then((unlisten) => unlisten());
    };
  }, [id]);
  return live;
}

function apply(live: Live, change: LiveChange): Live {
  switch (change.kind) {
    case "line": {
      const partials = live.partials.filter((p) => p.speaker !== change.line.speaker);
      return { ...live, partials, lines: [...live.lines, change.line] };
    }
    case "partial": {
      const others = live.partials.filter((p) => p.speaker !== change.partial.speaker);
      return { ...live, partials: change.partial.text ? [...others, change.partial] : others };
    }
    case "question":
      return { ...live, lines: live.lines.map((l) => (l.seq === change.seq ? { ...l, question: true } : l)) };
    case "answer": {
      const shown = live.answers.some((a) => a.id === change.answer.id);
      const answers = shown
        ? live.answers.map((a) => (a.id === change.answer.id ? change.answer : a))
        : [...live.answers, change.answer].slice(-3);
      return { ...live, answers };
    }
  }
}
