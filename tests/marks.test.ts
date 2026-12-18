import { describe, expect, it } from "vitest";
import { ANY_KEY, type Entry } from "../src/keytree";
import { markEntries, markLabel } from "../src/marks";

const mark = (name: string, line: number, text = "") => ({ name, line, text });

describe("markLabel", () => {
  it("shows the 1-based line and the trimmed line text", () => {
    expect(markLabel(mark("a", 4, "  - item  "))).toBe("5: - item");
  });

  it("shows only the line number for an empty line", () => {
    expect(markLabel(mark("a", 0, "   "))).toBe("1");
  });
});

describe("markEntries", () => {
  it("lists marks in key order and drops the any entry", () => {
    const any: Entry = { key: ANY_KEY, kind: "any", label: "jump to mark", count: 1 };
    const keys = markEntries([mark(".", 2), mark("B", 1), mark("a", 3), mark("<", 0), mark("1", 5)], [any]).map((e) => e.key);
    expect(keys).toEqual(["a", "B", "1", ".", "<"]);
  });

  it("lets a mapping win over a mark with the same key", () => {
    const mapped: Entry = { key: "a", kind: "command", label: "my mapping", count: 1 };
    const entries = markEntries([mark("a", 3, "text"), mark("b", 1, "other")], [mapped]);
    expect(entries.map((e) => [e.key, e.label])).toEqual([
      ["a", "my mapping"],
      ["b", "2: other"],
    ]);
  });

  it("is empty when nothing is set or mapped", () => {
    expect(markEntries([], [])).toEqual([]);
  });
});
