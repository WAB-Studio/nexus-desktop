import { useEffect, useMemo, useRef, useState } from "react";
import { useKept } from "../../common/kept";
import { useLogTab } from "../activityLog";
import { useNewsListener } from "../data/live";
import { useLatest } from "../lib/useLatest";
import { NO_MESSAGE, type Tutor, type TutorMessage } from "./contracts";

/** The tutor's panel: closed at every opening of the exercise, whatever it was before. `unread`: what came to the chat
 * while it was closed. */
export function useTutorState(exerciseId: string, closing: boolean) {
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [kept, keep] = useKept<TutorMessage>(`studyaid.tutor.${exerciseId}`);
  const message = kept ?? NO_MESSAGE;
  const latest = useLatest(message);
  const box = useRef<HTMLTextAreaElement>(null);
  /** A quote waits for the box, which may not be there yet, and for the button that asked to be gone. */
  const wanted = useRef(false);
  useEffect(() => {
    if (!wanted.current || !box.current) return;
    wanted.current = false;
    box.current.focus();
  }, [message]);
  useLogTab("right", open ? "tutor" : null);
  useNewsListener((news) => {
    if (news.exerciseId === exerciseId && news.task && !open) setUnread((count) => count + 1);
  });

  const actions = useMemo(() => {
    const show = () => {
      setOpen(true);
      setUnread(0);
    };
    const setMessage: Tutor["setMessage"] = (change) => {
      latest.current = change(latest.current);
      keep(latest.current);
    };
    return {
      show,
      close: () => setOpen(false),
      setMessage,
      ask: ((quote) => {
        if (!quote.text.trim()) return;
        setMessage((message) => ({ ...message, quotes: [...message.quotes, quote] }));
        show();
        wanted.current = true;
      }) satisfies Tutor["ask"],
      box: (element: HTMLTextAreaElement | null) => {
        box.current = element;
        if (!element || !wanted.current) return;
        wanted.current = false;
        element.focus();
      },
    };
  }, [keep, latest]);
  const tutor = useMemo<Tutor>(() => ({ open, message, closing, ...actions }), [open, message, closing, actions]);
  return { tutor, unread };
}
