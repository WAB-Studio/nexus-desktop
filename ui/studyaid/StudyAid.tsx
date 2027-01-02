import { QueryClientProvider } from "@tanstack/react-query";
import { I18nextProvider } from "react-i18next";
import { RouterProvider } from "react-router";
import { ConnectionProvider } from "./data/connection";
import { LiveProvider } from "./data/live";
import { queryClient } from "./data/query";
import i18n from "./i18n";
import type { StudyRouter } from "./routes";
import "./motion.css";
import "./studyaid.css";

/** studyAid, whole, over the platform its entry gave. */
export const StudyAid = ({ router }: { router: StudyRouter }) => (
  <I18nextProvider i18n={i18n}>
    <QueryClientProvider client={queryClient}>
      <LiveProvider>
        <ConnectionProvider>
          <RouterProvider router={router} />
        </ConnectionProvider>
      </LiveProvider>
    </QueryClientProvider>
  </I18nextProvider>
);
