// @vitest-environment jsdom
import { act, cleanup, createEvent, fireEvent, render, screen } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import i18n from "../i18n";
import { typingProps } from "./typing";
import { useKeyboard } from "./useKeyboard";

beforeAll(async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  // jsdom has none: the keyboard then writes by itself.
  document.execCommand = () => false;
  await i18n.changeLanguage("en");
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

const type = (box: HTMLElement, text: string, more: KeyboardEventInit = {}) =>
  [...text].map((key) => {
    const event = createEvent.keyDown(box, { key, ...more });
    fireEvent(box, event);
    return event.defaultPrevented;
  });

test("phonetic typing takes the keys only of studyAid's boxes answered in the language, and never during a composition", () => {
  localStorage.setItem("studyaid.phonetic.ru-RU", "on");
  function Page() {
    const { button, card } = useKeyboard(["ru-RU"]);
    return (
      <>
        <div className="study">
          {button}
          <textarea aria-label="answer" {...typingProps("phonetic", "ru-RU")} />
          <div {...typingProps("keys")}>
            <textarea aria-label="dictation" />
          </div>
          <textarea aria-label="chat" />
          {card}
        </div>
        <textarea aria-label="Meetings" {...typingProps("phonetic")} />
      </>
    );
  }
  render(<Page />, { wrapper: ({ children }) => <I18nextProvider i18n={i18n}>{children}</I18nextProvider> });
  const box = (name: string) => screen.getByRole<HTMLTextAreaElement>("textbox", { name });

  type(box("answer"), "shchi");
  expect(box("answer").value).toBe("щи");
  expect(type(box("answer"), "k", { isComposing: true })).toEqual([false]);
  expect(type(box("answer"), "k", { keyCode: 229 })).toEqual([false]);
  for (const name of ["dictation", "chat", "Meetings"]) expect(type(box(name), "k")).toEqual([false]);

  // Open since the first box of the language: its keys write in the last box of studyAid, whatever has the focus.
  act(() => box("chat").focus());
  act(() => box("Meetings").focus());
  fireEvent.click(screen.getByRole("button", { name: "д" }));
  expect([box("chat").value, box("Meetings").value]).toEqual(["д", ""]);
});
