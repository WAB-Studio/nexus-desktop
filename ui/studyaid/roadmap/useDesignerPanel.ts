import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router";
import { useDesignerState } from "../curriculum/useDesignerState";
import { api, keys } from "../data/client";

/**
 * The course designer beside the roadmap. The address says whether it is open (`?designer=open`), so a reload keeps it. It
 * opens by itself on a new proposal, and on what a link asks for: a text in its composer (`?ask=…`), which the student
 * sends, or the review of their habits (`?review=habits`).
 */
export function useDesignerPanel() {
  const queries = useQueryClient();
  const { busy, pending } = useDesignerState();
  const [params, setParams] = useSearchParams();
  const open = params.get("designer") === "open";
  // A new object each time, so the same text can be asked again.
  const [request, setRequest] = useState<{ text?: string } | null>(null);
  const setOpen = useCallback(
    (next: boolean) =>
      setParams(
        (now) => {
          if (next) now.set("designer", "open");
          else now.delete("designer");
          return now;
        },
        { replace: true },
      ),
    [setParams],
  );

  // Not again on the proposal it was closed on.
  const closedOn = useRef<string | null>(null);
  useEffect(() => {
    if (pending && !open && pending !== closedOn.current) setOpen(true);
  }, [pending, open, setOpen]);

  const refresh = () => queries.invalidateQueries({ queryKey: keys.curriculumAgent });
  const review = useMutation({
    mutationFn: api.reviewWeaknesses,
    onSuccess: () => {
      setOpen(true);
      return refresh();
    },
  });
  const habits = useMutation({ mutationFn: api.reviewHabits, onSettled: refresh });
  const reviewHabits = habits.mutate;

  // What a link asks for, once per navigation (its key: an effect also runs again, in development and when the view is
  // shown), and out of the address in one change: two in a row would each start from the same address.
  const asked = params.get("ask");
  const habitsAsked = params.get("review") === "habits";
  const { key: navigation } = useLocation();
  const taken = useRef<string | null>(null);
  useEffect(() => {
    if ((!asked && !habitsAsked) || taken.current === navigation) return;
    taken.current = navigation;
    setParams(
      (now) => {
        now.delete("ask");
        now.delete("review");
        now.set("designer", "open");
        return now;
      },
      { replace: true },
    );
    if (asked) setRequest({ text: asked });
    if (habitsAsked) reviewHabits();
  }, [asked, habitsAsked, navigation, setParams, reviewHabits]);

  return {
    open,
    request,
    /** It works, or was just asked to. */
    busy: busy || review.isPending || habits.isPending,
    /** A proposal waits. */
    waiting: pending !== null,
    /** Opens it ready to write in. */
    show: () => {
      setRequest({});
      setOpen(true);
    },
    close: () => {
      closedOn.current = pending;
      setRequest(null);
      setOpen(false);
    },
    /** Opens it with the text written. */
    ask: (text: string) => {
      setRequest({ text });
      setOpen(true);
    },
    reviewWeakSpots: () => review.mutate(),
  };
}
