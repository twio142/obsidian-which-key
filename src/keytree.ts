import { WILDCARD_KEYS } from "./builtins";
import { groupName } from "./labels";
import { splitKeys, type Context, type Mapping } from "./vimrc";

export type Mode = Context;
export const MODES: readonly Mode[] = ["normal", "visual", "operatorPending", "insert"];

export interface Entry {
  key: string;
  /** "any" stands for every key: the command takes any key here. */
  kind: "command" | "group" | "any";
  label: string;
  detail?: string;
  /** The mapping a command entry runs. */
  mapping?: Mapping;
  /** Number of mappings under a group entry; 1 for a command. */
  count: number;
}

interface Node {
  children: Map<string, Node>;
  /** The mapping that ends at this node, if any. A full match wins over longer mappings in vim.js. */
  mapping?: Mapping;
  /** A command that takes any key after this node (`f<character>`). */
  any?: Mapping;
  /** Every mapping at or below this node. */
  below: Mapping[];
}

/** Key shown for an "any" entry. */
export const ANY_KEY = "…";

/** `map`/`noremap` (no context) apply in normal, visual and operator-pending mode, never insert. */
export function appliesIn(context: Context | undefined, mode: Mode): boolean {
  return context === undefined ? mode !== "insert" : context === mode;
}

export function isSpecialKey(key: string): boolean {
  return key.length > 1 && key.startsWith("<") && key.endsWith(">");
}

/** Drops a leading count: a run of digits starting with 1-9. A leading 0 is the `0` motion. */
export function stripCount(keys: readonly string[]): string[] {
  let i = 0;
  if (keys.length && /^[1-9]$/.test(keys[0]!)) {
    i = 1;
    while (i < keys.length && /^[0-9]$/.test(keys[i]!)) i++;
  }
  return keys.slice(i);
}

function newNode(): Node {
  return { children: new Map(), below: [] };
}

export class KeyTree {
  private readonly roots = new Map<Mode, Node>();

  constructor(
    mappings: readonly Mapping[],
    private readonly overrides: Map<string, string> = new Map(),
    /** Names for groups that no override or section names, keyed by prefix. */
    private readonly fallbackNames: ReadonlyMap<string, string> = new Map(),
  ) {
    for (const mode of MODES) {
      // Later mappings win, whatever their context (vim.js puts new mappings first).
      const effective = new Map<string, Mapping>();
      for (const m of mappings) {
        if (!appliesIn(m.context, mode) || m.keys.length === 0) continue;
        // In insert mode a pending plain-character chord (`jh`) types itself after a timeout; skip it.
        if (mode === "insert" && !isSpecialKey(m.keys[0]!)) continue;
        effective.delete(m.lhs);
        effective.set(m.lhs, m);
      }
      const root = newNode();
      for (const m of effective.values()) {
        let node = root;
        node.below.push(m);
        const last = m.keys[m.keys.length - 1]!;
        const wildcard = WILDCARD_KEYS.has(last);
        for (const key of wildcard ? m.keys.slice(0, -1) : m.keys) {
          let child = node.children.get(key);
          if (!child) node.children.set(key, (child = newNode()));
          node = child;
          node.below.push(m);
        }
        if (wildcard) node.any = m;
        else node.mapping = m;
      }
      this.roots.set(mode, root);
    }
  }

  private find(mode: Mode, keys: readonly string[]): Node | undefined {
    let node = this.roots.get(mode);
    for (const key of keys) {
      node = node?.children.get(key);
      if (!node) return undefined;
    }
    return node;
  }

  /** True if `keys` is a strict prefix that Vim would wait on. The empty chord is a prefix if anything is mapped. */
  isPending(mode: Mode, keys: readonly string[]): boolean {
    const node = this.find(mode, keys);
    // A prefix that only takes any key (`f`, `m`) has nothing to list, so it does not count.
    return !!node && !node.mapping && node.children.size > 0;
  }

  /** The command that takes any key right after `keys` (`'` → `'<register>`), unless a mapping ends at `keys`. */
  anyAfter(mode: Mode, keys: readonly string[]): Mapping | undefined {
    const node = this.find(mode, keys);
    return node && !node.mapping ? node.any : undefined;
  }

  /** The keys that can follow `keys`, sorted for display. */
  next(mode: Mode, keys: readonly string[]): Entry[] {
    const node = this.find(mode, keys);
    if (!node || node.mapping) return [];
    const prefix = keys.join("");
    const entries: Entry[] = [];
    for (const [key, child] of node.children) {
      if (child.mapping) {
        entries.push(commandEntry(key, child.mapping));
      } else if (child.children.size === 0 && child.any) {
        // Only takes any key, like `f`: show it as the command it starts.
        entries.push(commandEntry(key, child.any));
      } else {
        entries.push({
          key,
          kind: "group",
          label: groupName(prefix + key, child.below, this.overrides, this.fallbackNames.get(prefix + key)),
          count: child.below.length,
        });
      }
    }
    if (node.any) entries.push({ key: ANY_KEY, kind: "any", label: node.any.label, mapping: node.any, count: 1 });
    return entries.sort(compareEntries);
  }

  /** Every mapping that starts with `keys`, sorted by lhs. */
  under(mode: Mode, keys: readonly string[]): Mapping[] {
    const below = this.find(mode, keys)?.below ?? [];
    return [...below].sort((a, b) => (a.lhs < b.lhs ? -1 : a.lhs > b.lhs ? 1 : 0));
  }

  /** Every non-empty prefix that lists keys: its keys, the keys that can follow it, and whether a command there takes any key. */
  prefixes(mode: Mode): { keys: string[]; next: string[]; any: boolean }[] {
    const out: { keys: string[]; next: string[]; any: boolean }[] = [];
    const walk = (node: Node, keys: string[]): void => {
      if (keys.length && !node.mapping && node.children.size) out.push({ keys, next: [...node.children.keys()], any: !!node.any });
      if (node.mapping) return;
      for (const [key, child] of node.children) walk(child, [...keys, key]);
    };
    const root = this.roots.get(mode);
    if (root) walk(root, []);
    return out;
  }

  /** Number of mappings that apply in a mode. */
  size(mode: Mode): number {
    return this.roots.get(mode)?.below.length ?? 0;
  }
}

function commandEntry(key: string, mapping: Mapping): Entry {
  const entry: Entry = { key, kind: "command", label: mapping.label, mapping, count: 1 };
  if (mapping.detail !== undefined) entry.detail = mapping.detail;
  return entry;
}

/** Display order: groups, then lowercase, uppercase, digits, symbols, special keys, then "any". */
export function keyClass(key: string): number {
  if (isSpecialKey(key)) return 4;
  if (/^[a-z]$/.test(key)) return 0;
  if (/^[A-Z]$/.test(key)) return 1;
  if (/^[0-9]$/.test(key)) return 2;
  return 3;
}

export function compareEntries(a: Entry, b: Entry): number {
  if (a.kind !== b.kind) {
    const rank = { group: 0, command: 1, any: 2 } as const;
    return rank[a.kind] - rank[b.kind];
  }
  const byClass = keyClass(a.key) - keyClass(b.key);
  if (byClass !== 0) return byClass;
  return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
}

/** Parses the "Prefixes to ignore" setting: comma separated chords, `<leader>` allowed. */
export function parsePrefixes(text: string, leader: string): string[][] {
  return text
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => splitKeys(p.replace(/<leader>/gi, leader)));
}

export function startsWithAny(keys: readonly string[], prefixes: readonly (readonly string[])[]): boolean {
  return prefixes.some((p) => p.length > 0 && p.length <= keys.length && p.every((k, i) => keys[i] === k));
}
