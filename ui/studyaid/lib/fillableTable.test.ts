import { describe, expect, it } from "vitest";
import { anyFilled, emptyValues, filledMarkdown, onlyTables, readFilled, tableKey, tableModel } from "./fillableTable";

describe("fillable tables", () => {
  const m = tableModel(
    ["Requisito", "Cifra o condición"],
    [
      ["Carga en el pico", "___ req/s"],
      ["Latencia", "p95 < ___ ms"],
      ["Despliegue", ""],
      ["Disponibilidad", "si cae ___, la emisión ___"],
    ],
  );

  it("finds the blanks: empty cells and ___ inside a cell", () => {
    expect(m.blanks).toBe(5);
    expect(m.rows[1]![1]).toEqual(["p95 < ", " ms"]);
    expect(m.rows[2]![1]).toEqual(["", ""]);
    expect(tableModel(["a", "b"], [["1", "2"]]).blanks).toBe(0);
  });

  it("writes the filled table back, one line per cell and pipes escaped", () => {
    const v = emptyValues(m);
    expect(anyFilled(v)).toBe(false);
    v[0]![1]![0] = "200";
    v[1]![1]![0] = "500";
    v[2]![1]![0] = "sin caída,\nuno a uno | rolling";
    v[3]![1]![0] = "la base";
    expect(anyFilled(v)).toBe(true);
    expect(filledMarkdown(m, v)).toBe(
      [
        "| Requisito | Cifra o condición |",
        "| --- | --- |",
        "| Carga en el pico | 200 req/s |",
        "| Latencia | p95 < 500 ms |",
        "| Despliegue | sin caída, uno a uno \\| rolling |",
        "| Disponibilidad | si cae la base, la emisión |",
      ].join("\n"),
    );
  });

  it("reads the blanks back from the filled table, also among other tables", () => {
    const v = emptyValues(m);
    v[0]![1]![0] = "200";
    v[2]![1]![0] = "uno a uno | rolling";
    v[3]![1]![0] = "la base";
    v[3]![1]![1] = "sigue";
    expect(readFilled(m, filledMarkdown(m, v))).toEqual(v);
    const other = tableModel(["x", "y"], [["1", "___"]]);
    const both = `${filledMarkdown(other, [[[], ["9"]]])}\n\n${filledMarkdown(m, v)}`;
    expect(readFilled(m, both)).toEqual(v);
    expect(readFilled(other, both)).toEqual([[[], ["9"]]]);
    // Not this table: another header, another row, or text written in the box.
    expect(readFilled(tableModel(["Requisito", "Otra"], m.rows.map((r) => r.map((c) => c.join("___")))), both)).toBeNull();
    expect(readFilled(m, both.replace("Latencia", "Latency"))).toBeNull();
    expect(readFilled(m, "Cambio 1 · Ambigüedad: dos formas")).toBeNull();
  });

  it("tells an answer made of tables from one written in the box", () => {
    expect(onlyTables("")).toBe(true);
    expect(onlyTables(filledMarkdown(m, emptyValues(m)))).toBe(true);
    expect(onlyTables("Cambio 1 · Ambigüedad: dos formas")).toBe(false);
  });

  it("keys a draft by the table's content", () => {
    expect(tableKey(m)).toBe(tableKey(tableModel(["Requisito", "Cifra o condición"], m.rows.map((r) => r.map((c) => c.join("___"))))));
    expect(tableKey(m)).not.toBe(tableKey(tableModel(["x"], [[""]])));
  });
});
