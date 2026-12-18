import type { Mode } from "./keytree";
import { splitKeys, type Context, type Mapping } from "./vimrc";

/** A key ending in one of these matches any single key. */
export const WILDCARD_KEYS: ReadonlySet<string> = new Set(["<character>", "<register>"]);

type Kind = "motion" | "action" | "operator" | "textObject";

interface BuiltinSpec {
  keys: string;
  kind: Kind;
  label: string;
  /** Context as registered in Vim; `unmap` matches on it. */
  context?: Context;
}

/** Where a command applies when it has no context of its own, as vim.js matches it. */
const KIND_MODES: Record<Kind, readonly Mode[]> = {
  motion: ["normal", "visual", "operatorPending"],
  // An operator or action cannot follow another operator.
  action: ["normal", "visual"],
  operator: ["normal", "visual"],
  // In normal mode `i` and `a` enter insert mode first, so text objects are unreachable there.
  textObject: ["visual", "operatorPending"],
};

const m = (keys: string, kind: Kind, label: string, context?: Context): BuiltinSpec =>
  context ? { keys, kind, label, context } : { keys, kind, label };

const TEXT_OBJECTS: [string, string][] = [
  ["w", "word"],
  ["W", "WORD"],
  ["s", "sentence"],
  ["p", "paragraph"],
  ["t", "tag block"],
  ["(", "( ) block"],
  [")", "( ) block"],
  ["b", "( ) block"],
  ["{", "{ } block"],
  ["}", "{ } block"],
  ["B", "{ } block"],
  ["[", "[ ] block"],
  ["]", "[ ] block"],
  ["<", "< > block"],
  [">", "< > block"],
  ["'", "' quoted"],
  ['"', '" quoted'],
  ["`", "` quoted"],
];

/**
 * Vim's commands under g, z, [ and ], the text objects, and the commands that take any key.
 * From `defaultKeymap` in Obsidian's vim.js, plus commands Obsidian (image) and Vimrc Support map at runtime.
 */
export const BUILTIN_SPECS: readonly BuiltinSpec[] = [
  // g
  m("gj", "motion", "down a display line"),
  m("gk", "motion", "up a display line"),
  m("ge", "motion", "end of previous word"),
  m("gE", "motion", "end of previous WORD"),
  m("gg", "motion", "first line"),
  m("g$", "motion", "end of display line"),
  m("g^", "motion", "first char of display line"),
  m("g0", "motion", "start of display line"),
  m("gn", "motion", "select next match"),
  m("gN", "motion", "select previous match"),
  m("g*", "motion", "search word forward"),
  m("g#", "motion", "search word backward"),
  m("g~", "operator", "toggle case"),
  m("gu", "operator", "lowercase"),
  m("gU", "operator", "uppercase"),
  m("gq", "operator", "hard wrap"),
  m("gw", "operator", "hard wrap, keep cursor"),
  m("g?", "operator", "rot13"),
  m("gi", "action", "insert at last edit", "normal"),
  m("gI", "action", "insert at column 1", "normal"),
  m("gv", "action", "reselect last selection"),
  m("gJ", "action", "join lines without spaces"),
  // Obsidian
  m("g+", "action", "grow image", "normal"),
  m("g-", "action", "shrink image", "normal"),
  m("g=", "action", "reset image size", "normal"),
  m("g<CR>", "action", "edit image", "normal"),
  // Vimrc Support
  m("gl", "motion", "next link"),
  m("gL", "motion", "previous link"),
  m("gf", "action", "follow link"),

  // z
  m("zz", "action", "scroll: cursor to center"),
  m("zt", "action", "scroll: cursor to top"),
  m("zb", "action", "scroll: cursor to bottom"),
  m("z.", "action", "center, to first non-blank"),
  m("z<CR>", "action", "top, to first non-blank"),
  m("z-", "action", "bottom, to first non-blank"),
  // Vimrc Support
  m("zj", "action", "down, skipping folds"),
  m("zk", "action", "up, skipping folds"),

  // [ and ]
  m("]`", "motion", "next mark"),
  m("[`", "motion", "previous mark"),
  m("]'", "motion", "next mark's line"),
  m("['", "motion", "previous mark's line"),
  m("]p", "action", "paste after, match indent"),
  m("[p", "action", "paste before, match indent"),
  m("]<character>", "motion", "next unmatched ) } ]"),
  m("[<character>", "motion", "previous unmatched ( { ["),
  // Vimrc Support
  m("]]", "motion", "next heading"),
  m("[[", "motion", "previous heading"),

  // Commands that take any key
  m("f<character>", "motion", "to char forward"),
  m("F<character>", "motion", "to char backward"),
  m("t<character>", "motion", "till char forward"),
  m("T<character>", "motion", "till char backward"),
  m("'<register>", "motion", "to mark's line"),
  m("`<register>", "motion", "to mark"),
  m("r<character>", "action", "replace with char"),
  m("m<register>", "action", "set mark"),
  m("@<register>", "action", "replay macro"),
  m("q<register>", "action", "record macro"),

  // Text objects
  ...TEXT_OBJECTS.flatMap(([key, what]) => [
    m(`i${key}`, "textObject", `inner ${what}`),
    m(`a${key}`, "textObject", `around ${what}`),
  ]),
];

/** Names for the built-in prefixes, used when no override or section names the group. */
export const BUILTIN_GROUP_NAMES: ReadonlyMap<string, string> = new Map([
  ["g", "+g commands"],
  ["z", "+scroll"],
  ["[", "+previous"],
  ["]", "+next"],
  ["i", "+inner"],
  ["a", "+around"],
]);

/**
 * The built-in table as mappings, one per mode it applies in, minus commands the vimrc unmapped.
 * Put these before the vimrc's mappings so the user's win.
 */
export function builtinMappings(unmapped: readonly { lhs: string; context?: Context }[] = []): Mapping[] {
  const removed = new Set(unmapped.map((u) => `${u.context ?? ""}\u0000${u.lhs}`));
  const out: Mapping[] = [];
  for (const spec of BUILTIN_SPECS) {
    if (removed.has(`${spec.context ?? ""}\u0000${spec.keys}`)) continue;
    const modes = spec.context ? [spec.context] : KIND_MODES[spec.kind];
    for (const mode of modes) {
      out.push({
        lhs: spec.keys,
        keys: splitKeys(spec.keys),
        context: mode,
        rhs: "",
        noremap: true,
        label: spec.label,
        source: "builtin",
      });
    }
  }
  return out;
}
