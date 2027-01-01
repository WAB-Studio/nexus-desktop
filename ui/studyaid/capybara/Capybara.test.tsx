// @vitest-environment jsdom
import { act, cleanup, render, renderHook } from "@testing-library/react";
import { Activity } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { forgetKept } from "../../common/kept";
import { Capybara } from "./Capybara";
import { stage } from "./rig";
import { SCENES, type SceneName } from "./scenes";
import { useUnseen } from "./useUnseen";

let frames: Map<number, FrameRequestCallback>;
let time = 0;
/** What each drawing on the page is told of whether it is on screen. */
let eyes: Map<Element, (isIntersecting: boolean) => void>;

beforeEach(() => {
  frames = new Map();
  eyes = new Map();
  let ids = 0;
  vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => (frames.set(++ids, frame), ids));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      seen?: Element;
      constructor(private tell: (entries: object[]) => void) {}
      observe(element: Element) {
        this.seen = element;
        eyes.set(element, (isIntersecting) => this.tell([{ isIntersecting }]));
        this.tell([{ isIntersecting: true }]);
      }
      disconnect() {
        eyes.delete(this.seen!);
      }
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const play = (seconds: number) =>
  act(() => {
    for (const end = time + seconds * 1000; time < end; ) {
      time += 50;
      const now = [...frames.values()];
      frames.clear();
      now.forEach((frame) => frame(time));
    }
  });
/** The scene's chunk comes. */
const load = (...names: SceneName[]) => act(() => Promise.all([import("./rig"), ...names.map((name) => SCENES[name]())]));
const drawing = (label = "capybara") => document.querySelector(`[aria-label="${label}"]`)!;
/** How far down the animal is: about 235 under the water. */
const depth = (label?: string) => Number(/ (\S+)\)/.exec(drawing(label).querySelector("[id$=-float]")!.getAttribute("transform")!)![1]);

test("a scene plays once, stays on the still pose and costs nothing more", async () => {
  const onEnd = vi.fn();
  render(<Capybara scene="orange" label="capybara" onEnd={onEnd} />);
  await load("orange");
  const still = drawing().querySelector("[id$=-body]")!.getAttribute("d");
  await play(8);
  expect(drawing().querySelector("[id$=-body]")!.getAttribute("d")).not.toBe(still);
  expect(onEnd).not.toHaveBeenCalled();
  await play(9);
  expect(drawing().querySelector("[id$=-body]")!.getAttribute("d")).toBe(still);
  expect(onEnd).toHaveBeenCalledOnce();
  expect(frames.size + eyes.size).toBe(0);
});

test("it waits in its phase for as long as it is told, then goes on to the end", async () => {
  const onEnd = vi.fn();
  const { rerender } = render(<Capybara scene="dive" phase="under" label="capybara" onEnd={onEnd} />);
  await load("dive");
  for (let i = 0; i < 10; i++) {
    await play(7);
    expect(depth()).toBeGreaterThan(200);
  }
  rerender(<Capybara scene="dive" label="capybara" onEnd={onEnd} />);
  await play(15);
  expect(onEnd).toHaveBeenCalledOnce();
  expect(depth()).toBe(0);
});

test("with reduced motion it is still, and being told to go on is its end", async () => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion"), addEventListener() {}, removeEventListener() {} }));
  const onEnd = vi.fn();
  const { rerender } = render(<Capybara scene="dive" phase="under" label="capybara" onEnd={onEnd} />);
  await load("dive");
  expect(depth()).toBeGreaterThan(200);
  expect(onEnd).not.toHaveBeenCalled();
  rerender(<Capybara scene="dive" label="capybara" onEnd={onEnd} />);
  expect(onEnd).toHaveBeenCalledOnce();
  expect(depth()).toBe(0);
  expect(frames.size + eyes.size).toBe(0);
});

test("nothing runs while it is hidden or off screen, and it goes on from where it was", async () => {
  const at = (mode: "visible" | "hidden") => (
    <Activity mode={mode}>
      <Capybara scene="dive" phase="under" label="capybara" />
    </Activity>
  );
  const { rerender } = render(at("visible"));
  await load("dive");
  await play(8);
  rerender(at("hidden"));
  expect(frames.size + eyes.size).toBe(0);
  rerender(at("visible"));
  expect(depth()).toBeGreaterThan(200);
  act(() => eyes.get(drawing())!(false));
  expect(frames.size).toBe(0);
  act(() => eyes.get(drawing())!(true));
  expect(frames.size).toBe(1);
});

test("one moves at a time: the highest, and the other once that one ends", async () => {
  render(
    <>
      <Capybara scene="dive" phase="under" label="logo" priority={-1} />
      <Capybara scene="dive" phase="under" label="shy" waiting="nothing" />
      <Capybara scene="orange" label="orange" priority={1} />
    </>,
  );
  await load("dive", "orange");
  await play(8);
  expect(frames.size).toBe(1);
  expect(depth("logo")).toBe(0);
  expect(drawing("shy").hasAttribute("data-hidden")).toBe(true);
  await play(16);
  expect(depth("shy")).toBeGreaterThan(200);
  expect(drawing("shy").hasAttribute("data-hidden")).toBe(false);
  expect(depth("logo")).toBe(0);
});

test("one that comes back while an equal has the turn waits for it instead of ending", async () => {
  const onEnd = vi.fn();
  render(
    <>
      <Capybara scene="orange" label="first" />
      <Capybara scene="orange" label="second" onEnd={onEnd} />
    </>,
  );
  await load("orange");
  act(() => eyes.get(drawing("first"))!(false));
  await play(5);
  act(() => eyes.get(drawing("second"))!(false));
  act(() => eyes.get(drawing("first"))!(true));
  act(() => eyes.get(drawing("second"))!(true));
  await play(10);
  expect(onEnd).not.toHaveBeenCalled();
  await play(25);
  expect(onEnd).toHaveBeenCalledOnce();
});

test("the first time on a PC nothing is news, and then each fact is once", () => {
  const open = (...ids: string[]) => renderHook((facts: string[]) => useUnseen("units", facts), { initialProps: ids });
  forgetKept();
  const first = open("loops");
  expect(first.result.current).toEqual([]);
  first.rerender(["loops", "lists"]);
  expect(first.result.current).toEqual(["lists"]);
  first.unmount();
  const second = open("loops", "lists", "sets");
  expect(second.result.current).toEqual(["sets"]);
  second.unmount();
  expect(open("lists", "sets", "loops").result.current).toEqual([]);
});

// They are plain JavaScript: this is what checks them.
test.each(Object.keys(SCENES) as SceneName[])("«%s» draws every moment, and is the still drawing at both ends", async (name) => {
  const { default: scene } = await SCENES[name]();
  for (const night of [false, true]) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const put = stage(svg, scene, "c", night);
    const body = (t: number) => {
      put(t, t);
      expect(svg.innerHTML).not.toMatch(/NaN|undefined|null/);
      return ["float", "body", "eye"].flatMap((part) =>
        [...svg.querySelector(`#c-${part}`)!.attributes].flatMap(({ value }) => (value.match(/-?\d+\.\d+/g) ?? []).map(Number)),
      );
    };
    const still = body(0);
    for (let t = 0.5; t < scene.duration; t += 0.5) body(t);
    body(scene.duration).forEach((number, i) => expect(number).toBeCloseTo(still[i], 1));
  }
});
