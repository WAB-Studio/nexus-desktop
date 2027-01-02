// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import axe from "axe-core";
import { Activity } from "react";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import i18n from "../i18n";
import { standInForLayers } from "./browserLayers";
import { Dialog } from "./Dialog";
import { Disclosure } from "./Disclosure";
import { FloatingCard } from "./FloatingCard";
import { LoadError } from "./LoadError";
import { Menu } from "./Menu";
import { NumberField } from "./NumberField";
import { Picker } from "./Picker";
import { RadioGroup } from "./RadioGroup";
import { Slider } from "./Slider";
import { SplitPanes } from "./SplitPanes";
import { TabPanel, Tabs } from "./Tabs";
import { TextBox, TextField } from "./TextBox";
import { useConfirm } from "./useConfirm";

// jsdom lays nothing out: the box the cards are in has this size, and `resized` says it changed.
const area = { width: 1000, height: 700 };
let resized = () => {};
beforeAll(() => {
  standInForLayers();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(measure: () => void) {
        resized = measure;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => Math.round(area.width) });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => Math.round(area.height) });
  HTMLElement.prototype.getBoundingClientRect = () => new DOMRect(0, 0, area.width, area.height);
});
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

test("a menu keeps its Esc, and an action that opens a dialog gets the focus back on the menu's button", () => {
  const leave = vi.fn();
  function Course() {
    const { ask, dialog } = useConfirm();
    const archive = () => ask({ title: "Archive?", description: "It can come back.", confirm: "Archive", onConfirm: () => {} });
    return (
      <div onKeyDown={(event) => event.key === "Escape" && leave()}>
        <Menu
          label="Course"
          items={[
            { label: "Build", disabled: true, onSelect: () => {} },
            { label: "Versions", onSelect: () => {} },
            { label: "Archive", onSelect: archive },
          ]}
        />
        {dialog}
      </div>
    );
  }
  render(<Course />);
  const button = screen.getByRole("button", { name: "Course" });
  const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key });
  button.focus();
  press("ArrowDown");
  expect(document.activeElement?.textContent).toBe("Versions");
  press("ArrowUp");
  expect(document.activeElement?.textContent).toBe("Archive");
  press("Escape");
  expect(screen.queryByRole("menu")).toBeNull();
  expect(document.activeElement).toBe(button);
  expect(leave).not.toHaveBeenCalled();

  fireEvent.click(button);
  fireEvent.click(screen.getByRole("menuitem", { name: "Archive" }));
  expect(screen.queryByRole("menu")).toBeNull();
  const dialog = screen.getByRole("dialog", { name: "Archive?" });
  press("Escape");
  expect(leave).not.toHaveBeenCalled();
  fireEvent(dialog, new Event("cancel", { cancelable: true }));
  expect(document.activeElement).toBe(button);
});

test("a floating card stays inside its view, moves with the arrows and is where it was left", () => {
  const show = () =>
    render(
      <FloatingCard id="calculator" title="Calculator" icon="" size={{ w: 600, h: 320 }} onClose={() => {}}>
        2 + 2
      </FloatingCard>,
    );
  const place = () => {
    const { style } = screen.getByRole("dialog", { name: "Calculator" });
    return ["--x", "--y", "--w", "--h"].map((name) => parseFloat(style.getPropertyValue(name)));
  };
  const resize = (width: number, height: number) => {
    Object.assign(area, { width, height });
    act(resized);
  };
  show();
  expect(place()).toEqual([344, 356, 600, 320]);
  fireEvent.keyDown(screen.getByRole("button", { name: "Calculator" }), { key: "ArrowRight", shiftKey: true });
  expect(place()).toEqual([400, 356, 600, 320]);

  resize(500, 300);
  expect(place()).toEqual([0, 0, 500, 300]);
  // Zoomed, a view measures parts of a pixel: past it by less than one, the page would scroll and jump without end.
  resize(499.6, 299.6);
  expect(place()).toEqual([0, 0, 499.6, 299.6]);
  // Its view hidden: nothing to measure.
  resize(0, 0);
  resize(1000, 700);
  expect(place()).toEqual([400, 356, 600, 320]);

  // By its top left corner, the opposite one stays: down to the least, and up to the view's own corner.
  const [topLeft] = document.querySelectorAll(".floating-edges > *");
  topLeft.setPointerCapture = () => {};
  fireEvent.pointerDown(topLeft, { clientX: 400, clientY: 356 });
  fireEvent.pointerMove(topLeft, { clientX: 2000, clientY: 2000 });
  expect(place()).toEqual([744, 548, 256, 128]);
  fireEvent.pointerMove(topLeft, { clientX: -2000, clientY: -2000 });
  expect(place()).toEqual([0, 0, 1000, 676]);
  fireEvent.pointerMove(topLeft, { clientX: 400, clientY: 356 });
  fireEvent.lostPointerCapture(topLeft);
  fireEvent.keyDown(screen.getByRole("button", { name: i18n.t("common.card.resize") }), { key: "ArrowLeft" });
  expect(place()).toEqual([400, 356, 584, 320]);

  fireEvent.click(screen.getByRole("button", { name: i18n.t("common.card.minimize") }));
  expect(screen.queryByText("2 + 2")).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: i18n.t("common.card.restore", { title: "Calculator" }) }));
  cleanup();
  show();
  expect(place()).toEqual([400, 356, 584, 320]);
});

test("the shared controls pass axe (RNF-16)", async () => {
  const none = () => {};
  render(
    <main>
      <Menu label="Course" items={[{ label: "Versions", onSelect: none }]} />
      <Picker label="Language" value="fr" onChange={none} choices={[{ value: "fr", label: "Français", lang: "fr" }]} />
      <Tabs
        id="center"
        label="Exercise"
        value="main.py"
        onChange={none}
        onClose={none}
        tabs={[
          { value: "start", label: "Start here" },
          { value: "main.py", label: "main.py", closable: true, dirty: true },
        ]}
      />
      <TabPanel tabs="center" value="main.py" shown>
        <RadioGroup label="Answer" value="" onChange={none} choices={[{ value: "a", label: <p>Four</p>, tone: "right", note: "Correct" }]} />
        <Slider label="Position" value={3} max={10} valueText="0:03" onChange={none} />
        <NumberField label="Hours" value={2} min={1} max={60} step={0.5} onChange={none} />
        <TextField aria-label="Answer" fit={4} />
        <TextBox aria-label="Reflection" grow />
      </TabPanel>
      <SplitPanes
        id="exercise"
        panes={[
          { id: "files", size: 20, least: 10, children: <Disclosure summary="Printed">one</Disclosure> },
          { id: "work", size: 80, least: 30, children: <LoadError message="No answer" onRetry={async () => {}} /> },
        ]}
      />
      <FloatingCard id="word" title="Word" icon="" size={{ w: 300, h: 300 }} onClose={none}>
        loop
      </FloatingCard>
      <Dialog title="Versions" size="wide" description="The last ones" onClose={none}>
        <p>None</p>
      </Dialog>
    </main>,
  );
  const failing = async () => {
    const { violations } = await axe.run(document.body, { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } });
    return violations.map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.target.join(" ")).join(", ")}`);
  };
  expect(await failing()).toEqual([]);
  fireEvent.click(screen.getByRole("button", { name: "Course" }));
  expect(await failing()).toEqual([]);
  fireEvent.mouseDown(document.body);
  fireEvent.click(screen.getByRole("combobox", { name: "Language" }));
  expect(screen.getByRole("option", { name: "Français" })).toBeTruthy();
  expect(await failing()).toEqual([]);
});
