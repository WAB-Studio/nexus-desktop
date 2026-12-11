import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../theme/tokens.css";
import "../theme/base.css";
import "../i18n";
import { followAppearance } from "../theme/appearance";
import { blockReload } from "../window/reloadState";
import { TrayMenu } from "./TrayMenu";

followAppearance();
blockReload();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <TrayMenu />
  </StrictMode>,
);
