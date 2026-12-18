import { describe, expect, it } from "vitest";
import { applyLabels, groupName, splitCamel, truncateLabel } from "../src/labels";
import type { Mapping } from "../src/vimrc";
import { COMMAND_NAMES, parseFixture } from "./helpers";

describe("splitCamel", () => {
  it.each([
    ["prevListItem", "prev list item"],
    ["enew", "enew"],
    ["copyURL", "copy url"],
    ["toggleH1", "toggle h1"],
    ["surround_wiki", "surround wiki"],
    ["URLToMarkdown", "url to markdown"],
  ])("%s", (name, out) => {
    expect(splitCamel(name)).toBe(out);
  });
});

describe("applyLabels", () => {
  const labelled = async () => {
    const vimrc = await parseFixture();
    const all = applyLabels(vimrc, (id) => COMMAND_NAMES[id]);
    return (lhs: string, context?: string) => all.find((m) => m.lhs === lhs && m.context === context);
  };

  it("labels an exmap target from the exmap name, with the body as detail", async () => {
    const get = await labelled();
    expect(get("<Space>lk")).toMatchObject({ label: "prev list item", detail: "jsfile helpers.js { moveListItem(-1) }" });
  });

  it("uses the Obsidian command name as detail for obcommand targets", async () => {
    const get = await labelled();
    expect(get("<Space>fn", "normal")).toMatchObject({ label: "enew", detail: "Create new note" });
    expect(get("<Space>fn", "visual")).toMatchObject({
      label: "extract selection",
      detail: "Note composer: Extract current selection",
    });
  });

  it("falls back to the command id when the command is unknown", async () => {
    const get = await labelled();
    expect(get("<Space>fs")).toMatchObject({ label: "save", detail: "editor:save-file" });
  });

  it("shows a plain ex command when there is no exmap", async () => {
    const get = await labelled();
    const x = get("<Space>x");
    expect(x?.label).toBe(":nohl");
    expect(x?.detail).toBeUndefined();
  });

  it("shows the raw target for key-to-key mappings", async () => {
    const get = await labelled();
    expect(get("H")?.label).toBe("^");
    expect(get(",p", "normal")?.label).toBe('"+p');
  });

  it("prefers a wk override and keeps the detail", async () => {
    const get = await labelled();
    expect(get("<Space>fy")).toMatchObject({ label: "copy file path", detail: "jsfile helpers.js { copyPath() }" });
  });
});

describe("groupName", () => {
  const m = (section?: string): Mapping => ({
    lhs: "x",
    keys: ["x"],
    rhs: "y",
    noremap: false,
    label: "y",
    source: "vimrc",
    ...(section ? { section } : {}),
  });

  it("uses a +name override first", () => {
    expect(groupName("<Space>m", [m("LIST")], new Map([["<Space>m", "+misc"]]))).toBe("+misc");
  });

  it("ignores a label override that does not start with +", () => {
    expect(groupName("<Space>m", [m("LIST")], new Map([["<Space>m", "misc"]]))).toBe("+list");
  });

  it("uses the majority section at 60% or more", () => {
    expect(groupName("p", [m("FILE"), m("FILE"), m("FILE"), m("LIST"), m("LIST")], new Map())).toBe("+file");
  });

  it("counts mappings without a section against the majority", () => {
    expect(groupName("p", [m("FILE"), m(), m()], new Map())).toBe("+3 keys");
  });

  it("falls back to +N keys below 60%", () => {
    expect(groupName("p", [m("FILE"), m("LIST")], new Map())).toBe("+2 keys");
  });
});

describe("truncateLabel", () => {
  it("cuts at 32 characters with an ellipsis", () => {
    expect(truncateLabel("a".repeat(32))).toBe("a".repeat(32));
    const cut = truncateLabel("a".repeat(40));
    expect(cut).toHaveLength(32);
    expect(cut.endsWith("…")).toBe(true);
  });
});
