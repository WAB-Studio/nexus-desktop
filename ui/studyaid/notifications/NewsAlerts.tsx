// What is new, said wherever the student is: a sound, and a toast once studyAid shows. Above its <Activity>, which would
// undo its listening while hidden. Only what arrives is said: what a reconnection reads again is already in the panel.
import { useContext, useEffect, useRef } from "react";
import { toast } from "sonner";
import { useLocation, useNavigate } from "react-router";
import type { AppNotification } from "studyaid-client/api";
import { useNewsListener } from "../data/live";
import { Shown } from "../Layout";
import { NOTIFICATION_SOUNDS, TOASTS } from "../lib/notifications";
import { playSound } from "../lib/sounds";

const SHOWN_MS = { success: 8_000, info: 8_000, error: 15_000 };

export function NewsAlerts() {
  const shown = useContext(Shown);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const waiting = useRef<AppNotification[]>([]);
  useNewsListener((news) => {
    const sound = NOTIFICATION_SOUNDS[news.type];
    if (sound) playSound(sound);
    if (shown) announce(news);
    else waiting.current.push(news);
  });

  const announce = (news: AppNotification) => {
    const spec = TOASTS[news.type];
    if (!spec || spec.shownOn?.(news) === pathname) return;
    const link = spec.link?.(news);
    toast[spec.tone](spec.title(news), {
      // With its time: the server counts from 1 again when it restarts.
      id: `news-${news.id}-${news.ts}`,
      description: news.type === "error_logged" ? news.text?.split("\n").slice(1).join("\n") || undefined : undefined,
      action: link ? { label: link.label, onClick: () => void navigate(link.to) } : undefined,
      duration: SHOWN_MS[spec.tone],
    });
  };
  useEffect(() => {
    if (shown) waiting.current.splice(0).forEach(announce);
  }, [shown]);
  return null;
}
