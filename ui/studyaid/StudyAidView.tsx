import { QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { I18nextProvider } from "react-i18next";
import { RouterProvider } from "react-router";
import { onSessionChanged } from "../api/session";
import { tellShown } from "../api/studyaidRest";
import { useTestMcp } from "../testing/useTestMcp";
import { LiveProvider } from "./data/live";
import { queryClient } from "./data/query";
import i18n from "./i18n";
import { Shown } from "./Layout";
import { router, startOver } from "./routes";
import "./motion.css";
import "./studyaid.css";

/**
 * studyAid. It stays mounted while another sidebar entry shows, so nothing open in it is lost; hidden, its screens'
 * effects are undone and run again when it is back: no timer, shortcut or listener of theirs goes on meanwhile.
 */
export default function StudyAidView({ shown }: { shown: boolean }) {
  const testing = useTestMcp()?.on;
  const tested = useRef(testing);
  useEffect(() => {
    if (tested.current !== undefined && testing !== tested.current) startOver();
    tested.current = testing;
  }, [testing]);
  useEffect(() => {
    const listening = onSessionChanged((signedIn) => !signedIn && startOver());
    return () => {
      listening.then((stop) => stop());
    };
  }, []);
  useEffect(() => tellShown(shown), [shown]);
  return (
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <LiveProvider>
          <Shown value={shown}>
            <RouterProvider router={router} />
          </Shown>
        </LiveProvider>
      </QueryClientProvider>
    </I18nextProvider>
  );
}
