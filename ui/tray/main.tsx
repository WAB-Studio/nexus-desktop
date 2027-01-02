import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../theme/tokens.css";
import "../theme/base.css";
import { sendJourney } from "../api/log";
import "../i18n";
import { followAppearance } from "../theme/appearance";
import { startJourney } from "../journey/journey";
import { blockReload } from "../window/reloadState";
import { ViewBoundary } from "../window/ViewBoundary";
import { TrayMenu } from "./TrayMenu";

startJourney(sendJourney);
followAppearance();
blockReload();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ViewBoundary>
      <TrayMenu />
    </ViewBoundary>
  </StrictMode>,
);
