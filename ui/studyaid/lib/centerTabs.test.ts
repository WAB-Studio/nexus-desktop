import { describe, expect, it } from "vitest";
import { closeTab, moveTab, openTab, restoreTabs, toWork, type CenterTabs } from "./centerTabs";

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

    const saved = { files: [ex("gone.py"), ex("a.py"), ex("b.py"), { source: "solution", path: "b.py" }], active: "exercise:b.py" };
    expect(restoreTabs(saved, ["a.py", "b.py"])).toEqual({ files: [ex("a.py"), ex("b.py")], active: "exercise:b.py" });
    expect(restoreTabs({ files: "?" }, ["a.py"]).files).toEqual([]);
  });

  it("finds where the student works: the file they had open, else the first; without an editor, its tab", () => {
    const coding = ["start-here", "editor"] as const;
    const start: CenterTabs = { files: [], active: "start-here" };
    expect(toWork({ files: [ex("a.py"), ex("b.py")], active: "exercise:b.py" }, coding, ["a.py", "b.py"]).active).toBe("exercise:b.py");
    expect(toWork({ files: [ex("b.py")], active: "exercise:gone.py" }, coding, ["a.py", "b.py"]).active).toBe("exercise:b.py");
    expect(toWork(start, coding, ["a.py"])).toEqual({ files: [ex("a.py")], active: "exercise:a.py" });
    expect(toWork(start, ["start-here", "work", "solution"], []).active).toBe("work");
  });
});
