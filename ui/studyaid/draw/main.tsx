// The page off the screen that draws what studyAid's agents look at (`modules/studyaid/draw.rs`). It draws one thing: the
// core loads it again for the next.
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router";
import "../../theme/tokens.css";
import "../../theme/base.css";
import { QueryClientProvider } from "@tanstack/react-query";
import { readSounds, SOUND_FENCE } from "studyaid-client/sounds";
import { drawing, drawn, sound, type Drawing } from "../../api/studyaidDraw";
import { keys } from "../data/client";
import { queryClient } from "../data/query";
import i18n from "../i18n";
import "../studyaid.css";
import { Drawn } from "./Drawn";
import { settled } from "./settled";

/** An image Claude can read is no taller. */
const TALLEST = 8000;

const MOUTHS = new RegExp(`^\\s*\`{3}${SOUND_FENCE}\\s*\\n([^\`]*)\`{3}`, "gm");

/** The sounds of a section's figures. One the server does not have shows as such. */
async function loadSounds({ kind, input }: Drawing) {
  if (kind !== "blocks") return;
  const ids = input.blocks.flatMap(({ body }) => [...body.matchAll(MOUTHS)].flatMap(([, code]) => readSounds(code) ?? [])).map(({ sound }) => sound);
  await Promise.all([...new Set(ids)].map((id) => sound(id).then((view) => queryClient.setQueryData(keys.sound(id), view), () => {})));
}

async function draw(asked: Drawing) {
  // Already here, so nothing of a text waits for them.
  await Promise.all([import("../../markdown/maths"), import("../../markdown/highlight"), loadSounds(asked)]);
  const root = document.getElementById("root")!;
  document.documentElement.lang = i18n.language;
  let wrong: unknown;
  createRoot(root, { onUncaughtError: (error) => (wrong = error) }).render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <Drawn {...asked} />
        </MemoryRouter>
      </QueryClientProvider>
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
