import { describe, expect, it } from "vitest";
import { DEFAULT_LEADER, parseVimrc, splitKeys } from "../src/vimrc";
import { parseFixture } from "./helpers";

describe("splitKeys", () => {
  it.each([
    ["<Space>fn", ["<Space>", "f", "n"]],
    ["S<", ["S", "<"]],
    ["g<", ["g", "<"]],
    ["<C-x>d", ["<C-x>", "d"]],
    ["s(", ["s", "("]],
    ["<C-]>x", ["<C-]>", "x"]],
    ["<C-S-Tab>", ["<C-S-Tab>"]],
    ["<lt>", ["<lt>"]],
    ["<a>", ["<", "a", ">"]],
    ["<", ["<"]],
  ])("%s", (lhs, keys) => {
    expect(splitKeys(lhs)).toEqual(keys);
  });
});

describe("parseVimrc", () => {
  const find = async (lhs: string) => (await parseFixture()).mappings.filter((m) => m.lhs === lhs);

  it("reads mappings with keys, context, rhs and noremap", async () => {
    expect(await find("<Space>fs")).toEqual([
      expect.objectContaining({ keys: ["<Space>", "f", "s"], rhs: ":save<cr>", noremap: false, source: "vimrc" }),
    ]);
    const [y] = await find("Y");
    expect(y).toMatchObject({ context: "normal", noremap: true, rhs: "y$" });
    expect((await find("<Space>x"))[0]).toMatchObject({ noremap: true });
    expect((await find("<Space>x"))[0]?.context).toBeUndefined();
  });

  it("keeps one mapping per context for the same lhs", async () => {
    const fn = await find("<Space>fn");
    expect(fn.map((m) => [m.context, m.rhs])).toEqual([
      ["normal", ":enew<cr>"],
      ["visual", ":extractSelection<cr>"],
    ]);
  });

  it("stores the context of omap and imap", async () => {
    expect((await find("s("))[0]?.context).toBe("operatorPending");
    expect((await find("<C-x>d"))[0]?.context).toBe("insert");
  });

  it("replaces <leader> in any case with mapleader", async () => {
    const vimrc = await parseFixture();
    expect(vimrc.leader).toBe(",");
    expect(vimrc.mappings.some((m) => m.lhs === ",p")).toBe(true);
    expect(vimrc.mappings.some((m) => m.lhs === ",y")).toBe(true);
  });

  it("defaults the leader to backslash", async () => {
    const vimrc = await parseVimrc("nmap <leader>p :save<cr>");
    expect(vimrc.leader).toBe(DEFAULT_LEADER);
    expect(vimrc.mappings[0]?.lhs).toBe("\\p");
  });

  it("reads mapleader the way vimrc-support does", async () => {
    const leader = async (line: string) => (await parseVimrc(line)).leader;
    expect(await leader(`LET MapLeader = ","`)).toBe(",");
    expect(await leader(`let mapleader='<Space>'`)).toBe("<Space>");
    expect(await leader(`let mapleader = ",'`)).toBe(",");
    expect(await leader(`let mapleader = ""`)).toBe(DEFAULT_LEADER);
    expect(await leader(`let maplocalleader = ","`)).toBe(DEFAULT_LEADER);
  });

  it("applies a leader only to the lines after it", async () => {
    const vimrc = await parseVimrc(`nmap <leader>a x\nlet mapleader = ","\nnmap <leader>b y`);
    expect(vimrc.mappings.map((m) => m.lhs)).toEqual(["\\a", ",b"]);
  });

  it("splits a <Space> leader into one key", async () => {
    const vimrc = await parseVimrc(`let mapleader = "<Space>"\nnmap <leader>fs :save<cr>`);
    expect(vimrc.mappings[0]?.keys).toEqual(["<Space>", "f", "s"]);
  });

  it("drops a literal space leader as vim.js does", async () => {
    const vimrc = await parseVimrc(`let mapleader = " "\nnmap <leader>f x\nnunmap <leader>g`);
    expect(vimrc.mappings.map((m) => [m.lhs, m.rhs])).toEqual([["f", "x"]]);
    expect(vimrc.unmappedBuiltins).toEqual([{ lhs: "g", context: "normal" }]);
  });

  it("assigns the nearest preceding all-caps section", async () => {
    expect((await find("<Space>fs"))[0]?.section).toBe("FILE");
    expect((await find("<Space>hk"))[0]?.section).toBe("LIST");
    expect((await find("<Space>hj"))[0]?.section).toBe("HEADING");
    // Lowercase and indented comments do not start a section.
    expect((await find("s("))[0]?.section).toBe("SURROUND");
    expect((await find("Q")).length).toBe(0);
    expect((await find("gx"))[0]?.section).toBe("LEADER");
  });

  it("unmap removes only the context-free entry, nunmap only the normal one", async () => {
    expect(await find("Q")).toEqual([]);
    const c = await find("C");
    expect(c).toHaveLength(1);
    expect(c[0]?.context).toBeUndefined();
  });

  it("keeps remapped entries in order; unmap removes only the newest", async () => {
    expect((await find("gx")).map((m) => m.rhs)).toEqual([":copyPath<cr>", ":save<cr>"]);
    expect((await find("gu")).map((m) => m.rhs)).toEqual([":save<cr>"]);
  });

  it("records unmaps that matched no vimrc mapping", async () => {
    expect((await parseFixture()).unmappedBuiltins).toEqual([{ lhs: "gJ" }]);
  });

  it("reads exmaps with kind and argument", async () => {
    const { exmaps } = await parseFixture();
    expect(exmaps.get("enew")).toEqual({
      name: "enew",
      body: "obcommand file-explorer:new-file",
      kind: "obcommand",
      arg: "file-explorer:new-file",
    });
    expect(exmaps.get("copyPath")?.kind).toBe("jsfile");
    expect(exmaps.get("surroundParens")?.arg).toBe("( )");
    expect(exmaps.size).toBe(13);
  });

  it("reads wk overrides for labels and groups", async () => {
    const { overrides } = await parseFixture();
    expect(overrides.get("<Space>fy")).toBe("copy file path");
    expect(overrides.get("<Space>m")).toBe("+misc");
  });

  it("parses a sourced file in place, one level deep", async () => {
    expect((await find("<Space>fE"))[0]).toMatchObject({ rhs: ":save<cr>" });
    expect(await find("<Space>fZ")).toEqual([]);
  });

  it("ignores ex-to-ex mappings and unknown lines", async () => {
    const vimrc = await parseFixture();
    expect(vimrc.mappings.some((m) => m.lhs.startsWith(":"))).toBe(false);
    expect(vimrc.mappings.some((m) => m.lhs === "clipboard=unnamed")).toBe(false);
  });

  it("uses only the second word as rhs, like vim.js", async () => {
    const vimrc = await parseVimrc("map x :foo bar<cr>");
    expect(vimrc.mappings[0]?.rhs).toBe(":foo");
  });

  it("handles CRLF line endings", async () => {
    const vimrc = await parseVimrc('" FILE\r\nmap a b\r\n');
    expect(vimrc.mappings[0]).toMatchObject({ lhs: "a", rhs: "b", section: "FILE" });
  });
});
