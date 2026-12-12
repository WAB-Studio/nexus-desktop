import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./theme/tokens.css";
import "./theme/base.css";
import "./i18n";
import { loadKept } from "./common/kept";
import { startJourney } from "./journey/journey";
import { followAppearance } from "./theme/appearance";
import { App } from "./window/App";
import { ViewBoundary } from "./window/ViewBoundary";

startJourney();
followAppearance();
// What the views last showed, before the first render: a reopened window starts from it (RF-07, RF-12).
loadKept().then(() =>
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <ViewBoundary>
        <App />
      </ViewBoundary>
    </StrictMode>,
  ),
);
