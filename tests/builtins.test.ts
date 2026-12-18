import { describe, expect, it } from "vitest";
import { BUILTIN_SPECS, builtinMappings } from "../src/builtins";

describe("builtinMappings", () => {
  const find = (lhs: string, all = builtinMappings()) => all.filter((m) => m.lhs === lhs);

  it("marks every entry as built-in with a label", () => {
    for (const m of builtinMappings()) {
      expect(m.source).toBe("builtin");
      expect(m.label).not.toBe("");
    }
  });

  it("expands a motion into normal, visual and operator-pending", () => {
    expect(find("gj").map((m) => m.context)).toEqual(["normal", "visual", "operatorPending"]);
  });

  it("keeps operators and actions out of operator-pending mode", () => {
    expect(find("gu").map((m) => m.context)).toEqual(["normal", "visual"]);
    expect(find("zz").map((m) => m.context)).toEqual(["normal", "visual"]);
  });

  it("keeps a registered context", () => {
    expect(find("gi").map((m) => m.context)).toEqual(["normal"]);
    expect(find("g+").map((m) => m.context)).toEqual(["normal"]);
  });

  it("offers text objects in visual and operator-pending mode only", () => {
    expect(find("iw").map((m) => [m.context, m.label])).toEqual([
      ["visual", "inner word"],
      ["operatorPending", "inner word"],
    ]);
    expect(find("a(")[0]?.label).toBe("around ( ) block");
  });

  it("splits wildcard keys as one key", () => {
    expect(find("f<character>")[0]?.keys).toEqual(["f", "<character>"]);
    expect(find("m<register>")[0]?.keys).toEqual(["m", "<register>"]);
  });

  it("drops commands the vimrc unmapped, matching the context exactly", () => {
    const all = builtinMappings([{ lhs: "gJ" }, { lhs: "gi" }, { lhs: "g+", context: "normal" }]);
    expect(find("gJ", all)).toEqual([]);
    // gi is registered with context normal, so a plain unmap misses it.
    expect(find("gi", all)).toHaveLength(1);
    expect(find("g+", all)).toEqual([]);
  });

  it("leaves out the register prefix", () => {
    expect(BUILTIN_SPECS.some((s) => s.keys.startsWith('"'))).toBe(false);
  });
});
