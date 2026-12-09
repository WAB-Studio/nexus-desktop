import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../theme/tokens.css";
import "../theme/base.css";
import "../i18n";
import { followAppearance } from "../theme/appearance";
import { Prompt } from "./Prompt";

followAppearance();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Prompt />
  </StrictMode>,
);
