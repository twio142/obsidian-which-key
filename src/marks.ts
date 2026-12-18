import { compareEntries, type Entry } from "./keytree";
import type { MarkInfo } from "./vim-bridge";

/** Keys after which Vim takes a mark name. */
export const MARK_JUMP_KEYS: ReadonlySet<string> = new Set(["'", "`"]);

export function markLabel(mark: MarkInfo): string {
  const text = mark.text.trim();
  return text ? `${mark.line + 1}: ${text}` : `${mark.line + 1}`;
}

/**
 * The entries after a mark jump key: the marks that are set, then any mappings that also start
 * there (a mapping wins over a mark of the same key). The "any" entry is dropped: the marks replace it.
 */
export function markEntries(marks: readonly MarkInfo[], mapped: readonly Entry[]): Entry[] {
  const entries = mapped.filter((e) => e.kind !== "any");
  const taken = new Set(entries.map((e) => e.key));
  for (const mark of marks) {
    if (taken.has(mark.name)) continue;
    taken.add(mark.name);
    entries.push({ key: mark.name, kind: "command", label: markLabel(mark), count: 1 });
  }
  return entries.sort(compareEntries);
}
