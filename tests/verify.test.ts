import { describe, expect, it } from "vitest";
import { PROBE_KEYS, compareProbe } from "../src/verify";
import type { ProbeResult } from "../src/vim-bridge";

const probe = (accepted: Record<string, ProbeResult>, keys: readonly string[] = PROBE_KEYS) =>
  new Map(keys.map((k) => [k, accepted[k] ?? "none"] as const));

describe("compareProbe", () => {
  it("reports keys Vim accepts that the table lacks, and the reverse", () => {
    const results = probe({ a: "full", b: "partial" }, [...PROBE_KEYS, "<A-y>"]);
    expect(compareProbe(["a", "<A-y>"], results)).toEqual({ missing: ["b"], extra: ["<A-y>"], anyKey: false });
  });

  it("agrees when the table matches", () => {
    expect(compareProbe(["a", "B"], probe({ a: "full", B: "partial" }))).toEqual({ missing: [], extra: [], anyKey: false });
  });

  it("ignores a partial match on `<`, the string-prefix artifact of `g<CR>`, but not a full one", () => {
    expect(compareProbe(["a"], probe({ "<": "partial", a: "full" })).missing).toEqual([]);
    expect(compareProbe(["a"], probe({ "<": "full", a: "full" })).missing).toEqual(["<"]);
  });

  it("skips a prefix where Vim accepts nearly every key", () => {
    const all = Object.fromEntries(PROBE_KEYS.map((k) => [k, "full" as ProbeResult]));
    expect(compareProbe(["w"], probe(all))).toEqual({ missing: [], extra: [], anyKey: true });
  });
});
