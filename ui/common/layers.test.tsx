// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Activity } from "react";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import i18n from "../i18n";
import { standInForLayers } from "./browserLayers";
import { useConfirm } from "./useConfirm";

beforeAll(standInForLayers);
afterEach(cleanup);

test("a question starts on Cancel, does nothing until confirmed, and gives the focus back to its button", () => {
  const retire = vi.fn();
  function Book() {
    const { ask, dialog } = useConfirm();
    const question = { title: "Retire the book?", description: "Its words stay.", confirm: "Retire", onConfirm: retire };
    return (
      <>
        <button onClick={() => ask(question)}>Book</button>
        {dialog}
      </>
    );
  }
  // The view is hidden and shown again with the question open.
  const view = (mode: "visible" | "hidden") => (
    <Activity mode={mode}>
      <Book />
    </Activity>
  );
  const { rerender } = render(view("visible"));
  const book = screen.getByRole("button", { name: "Book" });
  const open = () => {
    book.focus();
    fireEvent.click(book);
    return screen.getByRole<HTMLDialogElement>("dialog", { name: "Retire the book?" });
  };

  const dialog = open();
  expect(document.activeElement?.textContent).toBe(i18n.t("common.cancel"));
  act(() => rerender(view("hidden")));
  expect(dialog.open).toBe(false);
  act(() => rerender(view("visible")));
  expect(dialog.open).toBe(true);
  fireEvent(dialog, new Event("cancel", { cancelable: true }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(book);
  expect(retire).not.toHaveBeenCalled();

  open();
  fireEvent.click(screen.getByRole("button", { name: "Retire" }));
  expect(retire).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(book);
});
