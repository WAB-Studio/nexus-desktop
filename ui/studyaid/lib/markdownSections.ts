// The README's and the solution's `## ` sections as the screens show them (the split itself: studyaid-client/views).

import { CATALOGS } from "studyaid-client/catalogs";
import { LOCALE_IDS } from "studyaid-client/i18n";
import { CONTEXT_SECTION, fenced, MAIN_SECTION, SECTION_HEADING, sectionKey as keyIn, shownHeading, splitSections } from "studyaid-client/views";

/**
 * Every locale's `catalog:sections`: the headings the app validates (README.md, rubric.md), written in the
 * student's language when the exercise was generated, so recognised in any of them.
 */
const HEADINGS = LOCALE_IDS.map((lng) => (CATALOGS[lng].catalog as { sections: Record<string, string> }).sections);

/** The catalog key (`sections.<key>`) of a heading the app validates, or undefined for any other heading. */
export const sectionKey = (title: string): string | undefined => keyIn(title, HEADINGS);

/** The Markdown with each validated `## ` heading outside code fences shown as `label(key)` (the current language), a part's letter kept; other headings as written. */
export function localizeSections(markdown: string, label: (key: string) => string): string {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const inFence = fenced(lines);
  return lines
    .map((line, i) => {
      const title = inFence[i] ? undefined : SECTION_HEADING.exec(line)?.[1];
      const shown = title === undefined ? null : shownHeading(title, HEADINGS, label);
      return shown ? `## ${shown}` : line;
    })
    .join("\n");
}

/** What the tabs where the student works keep beside the work: the README's context and its problem. */
export interface WorkPanel {
  context: string | null;
  problem: string | null;
}

/** The README's CONTEXT_SECTION and MAIN_SECTION bodies, or null when it has neither (nothing to show beside the work). */
export function workPanel(markdown: string): WorkPanel | null {
  const { sections } = splitSections(markdown);
  const body = (key: string) => sections.find((s) => sectionKey(s.title) === key)?.body.trim() || null;
  const panel = { context: body(CONTEXT_SECTION), problem: body(MAIN_SECTION) };
  return panel.context || panel.problem ? panel : null;
}
