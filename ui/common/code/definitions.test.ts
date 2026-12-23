import { describe, expect, it } from "vitest";
import { findDefinitions } from "./definitions";

describe("findDefinitions", () => {
  it("python: a function in another file, and a class and a top-level constant", () => {
    const files = [
      { path: "main.py", text: "from split import split\n\nprint(split(100, 4, 0))\n" },
      { path: "split.py", text: "TIP = 0.1\n\nclass Bill:\n    pass\n\ndef split(total, people, tip):\n    return total\n" },
    ];
    expect(findDefinitions(files, "split", "python", "main.py")).toEqual([{ path: "split.py", line: 6, column: 5 }]);
    expect(findDefinitions(files, "Bill", "python")).toEqual([{ path: "split.py", line: 3, column: 7 }]);
    expect(findDefinitions(files, "TIP", "python")).toEqual([{ path: "split.py", line: 1, column: 1 }]);
  });

  it("python: a call or a comparison is not a definition", () => {
    const files = [{ path: "a.py", text: "x = split(1)\nif split == 2:\n    pass\n" }];
    expect(findDefinitions(files, "split", "python")).toEqual([]);
  });

  it("the current file's definitions come first", () => {
    const files = [
      { path: "a.py", text: "def helper():\n    pass\n" },
      { path: "b.py", text: "def helper():\n    pass\n" },
    ];
    expect(findDefinitions(files, "helper", "python", "b.py").map((d) => d.path)).toEqual(["b.py", "a.py"]);
  });

  it("ruby: methods (also self.) and classes", () => {
    const files = [{ path: "cart.rb", text: "class Cart\n  def self.empty\n  end\n  def total\n  end\nend\n" }];
    expect(findDefinitions(files, "total", "ruby")).toEqual([{ path: "cart.rb", line: 4, column: 7 }]);
    expect(findDefinitions(files, "empty", "ruby")).toEqual([{ path: "cart.rb", line: 2, column: 12 }]);
    expect(findDefinitions(files, "Cart", "ruby")).toEqual([{ path: "cart.rb", line: 1, column: 7 }]);
  });

  it("java: a method declaration, not its calls nor a return", () => {
    const files = [
      {
        path: "Cart.java",
        text: "public class Cart {\n  public static int total(int[] items) {\n    return total(items, 0);\n  }\n  int x = total(new int[0]);\n}\n",
      },
    ];
    expect(findDefinitions(files, "total", "java")).toEqual([{ path: "Cart.java", line: 2, column: 21 }]);
    expect(findDefinitions(files, "Cart", "java")).toEqual([{ path: "Cart.java", line: 1, column: 14 }]);
  });

  it("cpp: a definition, not its prototype nor a call", () => {
    const files = [
      { path: "split.h", text: "double split(double total, int people);\nstruct Bill { int n; };\n" },
      { path: "split.cpp", text: "#include \"split.h\"\n\ndouble split(double total, int people) {\n  return split(total, 1);\n}\n" },
    ];
    expect(findDefinitions(files, "split", "cpp")).toEqual([{ path: "split.cpp", line: 3, column: 8 }]);
    expect(findDefinitions(files, "Bill", "cpp")).toEqual([{ path: "split.h", line: 2, column: 8 }]);
  });

  it("only plain identifiers are searched", () => {
    expect(findDefinitions([{ path: "a.py", text: "def a():\n  pass\n" }], "a.b", "python")).toEqual([]);
  });
});
