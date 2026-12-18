import { describe, expect, it } from "vitest";
import { BUILTIN_GROUP_NAMES, builtinMappings } from "../src/builtins";
import { ANY_KEY, KeyTree, appliesIn, compareEntries, parsePrefixes, startsWithAny, stripCount, type Entry } from "../src/keytree";
import { applyLabels } from "../src/labels";
import { parseVimrc } from "../src/vimrc";
import { COMMAND_NAMES, parseFixture } from "./helpers";

async function fixtureTree(): Promise<KeyTree> {
  const vimrc = await parseFixture();
  return new KeyTree(applyLabels(vimrc, (id) => COMMAND_NAMES[id]), vimrc.overrides);
}

const keysOf = (entries: Entry[]) => entries.map((e) => e.key);

describe("appliesIn", () => {
  it("applies context-free mappings everywhere but insert", () => {
    expect(appliesIn(undefined, "normal")).toBe(true);
    expect(appliesIn(undefined, "visual")).toBe(true);
    expect(appliesIn(undefined, "operatorPending")).toBe(true);
    expect(appliesIn(undefined, "insert")).toBe(false);
    expect(appliesIn("visual", "normal")).toBe(false);
    expect(appliesIn("insert", "insert")).toBe(true);
  });
});

describe("stripCount", () => {
  it.each([
    [["3", "<Space>", "f"], ["<Space>", "f"]],
    [["1", "0", "<Space>"], ["<Space>"]],
    [["0"], ["0"]],
    [["0", "1"], ["0", "1"]],
    [["2", "s"], ["s"]],
    [["<Space>", "1"], ["<Space>", "1"]],
    [[], []],
  ])("%j", (keys, out) => {
    expect(stripCount(keys)).toEqual(out);
  });
});

describe("KeyTree", () => {
  it("lists the groups and commands under <Space> in normal mode", async () => {
    const tree = await fixtureTree();
    expect(tree.isPending("normal", ["<Space>"])).toBe(true);
    const entries = tree.next("normal", ["<Space>"]);
    expect(entries.map((e) => [e.key, e.kind, e.label])).toEqual([
      ["f", "group", "+file"],
      ["h", "group", "+2 keys"],
      ["l", "group", "+list"],
      ["m", "group", "+misc"],
      ["x", "command", ":nohl"],
    ]);
  });

  it("labels the same keys by mode", async () => {
    const tree = await fixtureTree();
    const label = (mode: "normal" | "visual") => tree.next(mode, ["<Space>", "f"]).find((e) => e.key === "n")?.label;
    expect(label("normal")).toBe("enew");
    expect(label("visual")).toBe("extract selection");
  });

  it("counts <Space>f once per key in each mode", async () => {
    const tree = await fixtureTree();
    expect(keysOf(tree.next("normal", ["<Space>", "f"]))).toEqual(["n", "s", "y", "E", "R"]);
    expect(keysOf(tree.next("visual", ["<Space>", "f"]))).toEqual(["n", "s", "y", "E", "R"]);
  });

  it("shows omaps only after an operator", async () => {
    const tree = await fixtureTree();
    expect(tree.isPending("normal", ["s"])).toBe(false);
    expect(tree.isPending("operatorPending", [])).toBe(true);
    expect(tree.next("operatorPending", []).find((e) => e.key === "s")).toMatchObject({ kind: "group", count: 2 });
    expect(keysOf(tree.next("operatorPending", ["s"]))).toEqual(["(", ")"]);
  });

  it("keeps only special-key prefixes in insert mode", async () => {
    const tree = await fixtureTree();
    expect(tree.isPending("insert", ["<C-x>"])).toBe(true);
    expect(tree.next("insert", ["<C-x>"]).map((e) => e.label)).toEqual(["insert date"]);
    expect(tree.isPending("insert", ["j"])).toBe(false);
    // Context-free mappings never apply in insert mode.
    expect(tree.isPending("insert", ["<Space>"])).toBe(false);
  });

  it("is not pending on a complete or unknown chord", async () => {
    const tree = await fixtureTree();
    expect(tree.isPending("normal", ["H"])).toBe(false);
    expect(tree.isPending("normal", ["<Space>", "f", "s"])).toBe(false);
    expect(tree.isPending("normal", ["<Space>", "q"])).toBe(false);
    expect(tree.next("normal", ["<Space>", "q"])).toEqual([]);
  });

  it("uses the newest mapping across contexts, as vim.js does", async () => {
    const vimrc = await parseVimrc(["map gz :a<cr>", "nmap gz :b<cr>", "map gz :c<cr>", "vmap gz :d<cr>"].join("\n"));
    const tree = new KeyTree(applyLabels(vimrc));
    expect(tree.next("normal", ["g"])[0]?.label).toBe(":c");
    expect(tree.next("visual", ["g"])[0]?.label).toBe(":d");
    expect(tree.next("operatorPending", ["g"])[0]?.label).toBe(":c");
  });

  it("brings back the older mapping after an unmap", async () => {
    const tree = await fixtureTree();
    expect(tree.next("normal", ["g"]).find((e) => e.key === "u")?.label).toBe("save");
    expect(tree.next("normal", ["g"]).find((e) => e.key === "x")?.label).toBe("save");
  });

  it("treats a key that is both a command and a prefix as a command", async () => {
    const vimrc = await parseVimrc(["map ga :a<cr>", "map gab :b<cr>"].join("\n"));
    const tree = new KeyTree(applyLabels(vimrc));
    expect(tree.next("normal", ["g"])).toMatchObject([{ key: "a", kind: "command", label: ":a" }]);
    expect(tree.isPending("normal", ["g", "a"])).toBe(false);
  });
});

describe("KeyTree with built-ins", () => {
  async function tree(): Promise<KeyTree> {
    const vimrc = await parseFixture();
    return new KeyTree(
      [...builtinMappings(vimrc.unmappedBuiltins), ...applyLabels(vimrc, (id) => COMMAND_NAMES[id])],
      vimrc.overrides,
      BUILTIN_GROUP_NAMES,
    );
  }

  it("lets the vimrc win over a built-in with the same keys", async () => {
    const g = (await tree()).next("normal", ["g"]);
    expect(g.find((e) => e.key === "u")?.label).toBe("save");
    expect(g.find((e) => e.key === "j")?.label).toBe("down a display line");
  });

  it("drops a built-in the vimrc unmapped", async () => {
    expect((await tree()).next("normal", ["g"]).some((e) => e.key === "J")).toBe(false);
  });

  it("names built-in prefixes when no section does", async () => {
    const t = await tree();
    const root = t.next("operatorPending", []);
    expect(root.find((e) => e.key === "g")?.label).toBe("+g commands");
    expect(root.find((e) => e.key === "i")?.label).toBe("+inner");
    expect(root.find((e) => e.key === "s")?.label).toBe("+surround");
  });

  it("does not wait on a command that only takes any key", async () => {
    const t = await tree();
    expect(t.isPending("normal", ["f"])).toBe(false);
    expect(t.isPending("normal", ["m"])).toBe(false);
    expect(t.isPending("operatorPending", ["t"])).toBe(false);
    expect(t.isPending("normal", ["["])).toBe(true);
  });

  it("lists known keys before the any-key entry", async () => {
    const entries = (await tree()).next("normal", ["["]);
    expect(entries[entries.length - 1]).toMatchObject({ key: ANY_KEY, kind: "any" });
    expect(keysOf(entries)).toEqual(expect.arrayContaining(["p", "[", "`", "'"]));
  });

  it("shows any-key commands after an operator as plain entries", async () => {
    const root = (await tree()).next("operatorPending", []);
    expect(root.find((e) => e.key === "f")).toMatchObject({ kind: "command", label: "to char forward" });
    // Actions cannot follow an operator.
    expect(root.some((e) => e.key === "r" || e.key === "z")).toBe(false);
  });

  it("offers text objects after an operator and in visual mode, merged with omaps", async () => {
    const t = await tree();
    const inner = t.next("operatorPending", ["i"]);
    expect(inner.find((e) => e.key === "w")?.label).toBe("inner word");
    expect(inner.find((e) => e.key === "(")?.label).toBe("inner ( ) block");
    expect(t.isPending("visual", ["i"])).toBe(true);
    expect(t.isPending("normal", ["i"])).toBe(false);
  });
});

describe("compareEntries", () => {
  it("sorts groups, then lowercase, uppercase, digits, symbols, special keys", () => {
    const e = (key: string, kind: Entry["kind"] = "command"): Entry => ({ key, kind, label: key, count: 1 });
    const sorted = [e("<C-a>"), e("$"), e("1"), e("A"), e("b"), e("a"), e("z", "group"), e("c", "group")].sort(
      compareEntries,
    );
    expect(keysOf(sorted)).toEqual(["c", "z", "a", "b", "A", "1", "$", "<C-a>"]);
  });
});

describe("ignored prefixes", () => {
  it("splits comma separated chords and replaces <leader>", () => {
    expect(parsePrefixes(" i, a ,<Leader>x,, <Space>f ", ",")).toEqual([["i"], ["a"], [",", "x"], ["<Space>", "f"]]);
  });

  it("matches chords that start with a prefix", () => {
    const prefixes = [["<Space>", "f"], ["z"]];
    expect(startsWithAny(["<Space>", "f"], prefixes)).toBe(true);
    expect(startsWithAny(["<Space>", "f", "n"], prefixes)).toBe(true);
    expect(startsWithAny(["<Space>"], prefixes)).toBe(false);
    expect(startsWithAny(["g"], prefixes)).toBe(false);
    expect(startsWithAny([], prefixes)).toBe(false);
  });
});
