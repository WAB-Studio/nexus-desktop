// The page off the screen that draws what studyAid's agents look at (`modules/studyaid/draw.rs`). It draws one thing: the
// core loads it again for the next.
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router";
import "../../theme/tokens.css";
import "../../theme/base.css";
import { drawing, drawn, type Drawing } from "../../api/studyaidDraw";
import i18n from "../i18n";
import "../studyaid.css";
import { Drawn } from "./Drawn";
import { settled } from "./settled";

/** An image Claude can read is no taller. */
const TALLEST = 8000;

async function draw(asked: Drawing) {
  // Already here, so nothing of a text waits for them.
  await Promise.all([import("../../markdown/maths"), import("../../markdown/highlight")]);
  const root = document.getElementById("root")!;
  document.documentElement.lang = i18n.language;
  let wrong: unknown;
  createRoot(root, { onUncaughtError: (error) => (wrong = error) }).render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter>
        <Drawn {...asked} />
      </MemoryRouter>
    </I18nextProvider>,
  );
  await settled(root);
  if (wrong) throw wrong;
  const { width, height } = root.firstElementChild!.getBoundingClientRect();
  return { width: Math.ceil(width), height: Math.min(Math.ceil(height), TALLEST) };
}

const asked = await drawing();
await draw(asked).then(
  (size) => drawn(asked.id, { size }),
  // Its name only: what it says may quote what was drawn.
  (error) => drawn(asked.id, { failed: error instanceof Error ? error.name : "Error" }),
);
