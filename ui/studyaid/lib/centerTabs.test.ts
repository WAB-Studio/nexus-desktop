import { describe, expect, it } from "vitest";
import { closeTab, mainTab, moveTab, openTab, restoreTabs, type CenterTabs } from "./centerTabs";

const ex = (path: string) => ({ source: "exercise" as const, path });
const keys = (t: CenterTabs) => t.files.map((f) => `${f.source}:${f.path}`);

describe("center tabs", () => {
  it("opens, reorders, closes to the right/left neighbour and restores only existing files", () => {
    let t: CenterTabs = { files: [], active: "start-here" };
    t = openTab(t, ex("a.py"));
    t = openTab(t, ex("b.py"));
    t = openTab(t, { source: "solution", path: "a.py" });
    t = openTab(t, ex("a.py")); // already open: only activates
    expect(keys(t)).toEqual(["exercise:a.py", "exercise:b.py", "solution:a.py"]);
    expect(t.active).toBe("exercise:a.py");

    t = moveTab(t, "solution:a.py", "exercise:a.py");
    expect(keys(t)).toEqual(["solution:a.py", "exercise:a.py", "exercise:b.py"]);

    t = closeTab(t, "exercise:a.py"); // active: the right neighbour wins
    expect(t.active).toBe("exercise:b.py");
    t = closeTab(t, "exercise:b.py"); // no right neighbour: the left one
    expect(t.active).toBe("solution:a.py");
    t = closeTab(t, "solution:a.py"); // none left: Start here
    expect(t).toEqual({ files: [], active: "start-here" });

    const saved = { files: [ex("gone.py"), ex("b.py"), { source: "solution", path: "b.py" }], active: "exercise:gone.py" };
    const coding = ["start-here", "editor"] as const;
    const restored = restoreTabs(saved, coding, new Set(["b.py"]), t);
    expect(restored).toEqual({ files: [ex("b.py")], active: "start-here" });
    expect(restoreTabs(null, coding, new Set(["README.md"]), { files: [ex("README.md")], active: "start-here" }).files).toEqual([
      ex("README.md"),
    ]);
  });

  it("restores only a tab of the view, and finds where the student works", () => {
    const coding = ["start-here", "editor"] as const;
    const fallback: CenterTabs = { files: [], active: "start-here" };
    expect(restoreTabs({ files: [], active: "start-here" }, coding, new Set(), fallback).active).toBe("start-here");
    expect(restoreTabs({ files: [], active: "diagram" }, coding, new Set(), fallback).active).toBe("start-here");
    expect(restoreTabs({ files: [], active: "start" }, coding, new Set(), fallback).active).toBe("start-here");
    expect(mainTab(["start-here", "work", "solution"])).toBe("work");
  });
});
