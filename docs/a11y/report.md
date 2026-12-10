# Accessibility and design pass (RNF-12, RNF-13, RNF-16)

2026-12-10, on main's UI (0.1.15). The redesign branch (`feat/redesign-shell`) was not covered.

## How it was checked

- The UI ran under Vite in headless Edge (Playwright), with Tauri's `invoke` mocked by `@tauri-apps/api/mocks` and
  fake data. The harness was not committed.
- Every screen was checked in light and dark, in Spanish and English, with axe-core (WCAG 2.0/2.1/2.2 A and AA, plus
  best practices). A script also looked for text clipped by `overflow` or past the window edge, and walked each screen
  with Tab. The screenshots were then reviewed by eye.
- Screens: sign-in (email and code), Inbox, History, Sync, every Settings page, a website loading, the sidebar in
  icons-only mode, a 720 px window, Meetings (list, recording, a meeting's detail, every page of its settings), the bar
  (empty, card, answer, choices) and the meeting prompt window (record, recover, server).
- Screenshots are in this folder, named `<screen>-<theme>-<lang>.png`. The numbered ones are Settings and Meetings
  settings pages, in sidebar order.
- Grep: no hex, `rgb()`/`hsl()`, `px` or `rem` values outside `tokens.css`. The exceptions are the visually-hidden
  `1px` pattern and the px in `@media`/`@container` queries, where `var()` can't go. No text is written in a component,
  and `es` and `en` have the same keys.
- Toasts are native Windows toasts (`adapters/windows/toast.rs`). Their texts come from the same i18n files through
  `crate::i18n`, and Windows handles their keyboard and screen-reader access.

## Fixed in this branch

| Severity | Where | Problem | Fix |
| --- | --- | --- | --- |
| High | Meetings, every screen | Small data lines (dates, lengths, counts, facts, meter scale, badges) used MT's third grey. Its contrast was 2.6:1 in both themes, short of AA (4.5:1). | `--color-text-faint` takes the muted grey in Meetings. MT's grey stays only for disabled ink, as the new `--color-text-disabled` (WCAG exempts disabled controls). |
| Medium | Meetings settings, People | The "Me" badge was black on sage, at 4.0:1. | It uses `--color-accent` and `--color-on-accent`, which pass AA in both themes. |
| Medium | Meeting detail | A time chip or button reached with Tab scrolled under the sticky player and stayed hidden (WCAG 2.4.11). | `scroll-padding-bottom` the size of the player. |
| Medium | Bar | A text answer appeared with no live region, so a screen reader didn't read it. | The answer goes in a region that is always present, `aria-live="polite"` (`display: contents`, so the layout doesn't change). |
| Low | Meetings recorder pickers | `aria-activedescendant` sat on a plain `button`, where ARIA doesn't allow it. A long choice ended in an ellipsis with no way to see the rest (Spanish: "Microphone (Realtek Audio) (predeterminado)"). | `role="combobox"` (ARIA's select-only combobox pattern), and a `title` with the whole choice. |
| Low | Sign-in | The code field's hint (which address got the code) was not tied to the field. | `aria-describedby`. |
| Low | Meeting detail, side panel | Run dates wrapped in the middle of a value ("2026-" / "12-10 15:05"). | The date doesn't wrap; only whole values do. |
| Low | Bar | The page had no landmark. | Its root is `<main>`. |

## Automated checks added

- `ui/theme/tokens.test.ts`:
  - The AA contrast check now also covers `--color-text-faint`, in all four themes.
  - A new test fails on any hand-written color, `px` or `rem` in a `.css` or `.tsx` file outside `tokens.css`.
- `ui/a11y.test.tsx`: axe-core in Vitest (jsdom) over the sign-in, the Inbox, the bar and Meetings. Contrast is left
  out there, because jsdom lays nothing out; the token test covers it.

## Passed

- **Keyboard:** Tab reaches every control in a sensible order, with no traps, on every screen.
  - Every focused control shows the focus ring. The Meetings search box shows a 1 px accent border instead, which is
    visible but thin.
  - Esc closes the bar, the dialogs, a meeting's detail and Meetings settings.
  - Enter sends the phrase or saves the card.
  - F6 and Ctrl+B work in the main window.
  - The Meetings label dialog is a native modal `<dialog>`.
- **Names, roles and live regions:**
  - Errors use `role="alert"`, and progress lines use `role="status"`.
  - The level meters are named `meter` elements.
  - The sidebar is a named `nav` that marks the current entry with `aria-current`.
  - Icon-only buttons have labels.
- **Text:** nothing is clipped or overflows at 1100 px or 720 px, in either language. The one exception is a long
  recorder picker choice, which ends in an ellipsis and shows whole in its tooltip.

## Not changed

- The bar and the prompt windows have no `h1`. This is an axe best practice, not a WCAG failure, and these are
  one-purpose popups.
- Settings shows the Claude model ids as they are ("sonnet").
- The Inbox names undetected fields with `homefund.fields`, and falls back to the raw name for one it doesn't know.
  Which names HomeFund sends could not be checked here.
