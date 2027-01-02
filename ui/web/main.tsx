import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../theme/tokens.css";
import "../theme/base.css";
import "../i18n";
import "../window/App.css";
import "../window/web.css";
import { forgetKept, loadKept } from "../common/kept";
import { openLinksWith } from "../common/links";
import { ViewBoundary } from "../window/ViewBoundary";
import { keptHere } from "./kept";
import { loadNewVersion } from "./reload";
import { onSignedOut } from "./session";
import { Shell } from "./Shell";
import { followKeyboard } from "./viewport";
import "./web.css";

followKeyboard();
openLinksWith((url) => window.open(url, "_blank", "noopener"));
// A screen whose file is no longer there: another version was deployed.
window.addEventListener("vite:preloadError", loadNewVersion);
// Ctrl+S, pressed out of habit: here everything is saved by itself, and the browser would offer to save the page.
window.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "s") event.preventDefault();
});
// Nothing of who signed out stays in the page, but what they wrote and was not sent, which is kept for them.
onSignedOut(() => {
  forgetKept();
  sessionStorage.clear();
  location.reload();
});
void loadKept(keptHere).then(() =>
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <ViewBoundary>
        <Shell />
      </ViewBoundary>
    </StrictMode>,
  ),
);
