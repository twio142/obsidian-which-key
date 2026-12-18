import type { ProbeResult } from "./vim-bridge";

const CONTROL_KEYS = Array.from({ length: 26 }, (_, i) => `<C-${String.fromCharCode(97 + i)}>`);

/** Keys tried after each prefix: printable ASCII, a few named keys and Ctrl-letters. */
export const PROBE_KEYS: readonly string[] = [
  ...Array.from({ length: 126 - 33 + 1 }, (_, i) => String.fromCharCode(33 + i)),
  "<Space>",
  "<CR>",
  "<Tab>",
  "<BS>",
  ...CONTROL_KEYS,
];

/** Share of single-character candidates that must match for a prefix to count as taking any key. */
const ANY_KEY_SHARE = 0.9;

export interface Comparison {
  /** Keys Vim accepts after the prefix that the table does not list. */
  missing: string[];
  /** Keys the table lists that Vim does not accept. */
  extra: string[];
  /** Vim accepts nearly every key here (`i` in visual mode), so the probe says nothing. */
  anyKey: boolean;
}

export function compareProbe(listed: readonly string[], results: ReadonlyMap<string, ProbeResult>): Comparison {
  const chars = [...results].filter(([key]) => key.length === 1);
  const accepted = chars.filter(([, r]) => r !== "none").length;
  if (chars.length && accepted / chars.length >= ANY_KEY_SHARE) return { missing: [], extra: [], anyKey: true };

  const table = new Set(listed);
  const missing: string[] = [];
  const extra: string[] = [];
  for (const [key, result] of results) {
    // vim.js matches by string prefix, so any `g<…>` command (`g<CR>`, `g<Up>`) makes `g<` a partial match.
    const artifact = key === "<" && result === "partial";
    if (result !== "none" && !table.has(key) && !artifact) missing.push(key);
    if (result === "none" && table.has(key)) extra.push(key);
  }
  return { missing, extra, anyKey: false };
}
