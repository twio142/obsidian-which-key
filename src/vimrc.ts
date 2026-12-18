export type Context = "normal" | "visual" | "operatorPending" | "insert";

export interface Mapping {
  /** Key notation as written, after `<leader>` replacement, e.g. "<Space>fn". */
  lhs: string;
  /** `lhs` split into keys: ["<Space>", "f", "n"]. */
  keys: string[];
  /** undefined = map/noremap. */
  context?: Context;
  /** Raw target. */
  rhs: string;
  noremap: boolean;
  label: string;
  /** Second line, e.g. Obsidian command name or raw ex command. */
  detail?: string;
  /** Nearest preceding section comment, e.g. "FILE". */
  section?: string;
  source: "vimrc" | "builtin";
}

export interface Exmap {
  name: string;
  /** Everything after the name, e.g. "obcommand editor:save-file". */
  body: string;
  /** First word of the body: obcommand, jsfile, jscommand, surround, ... */
  kind: string;
  /** Rest of the body after the kind, e.g. the Obsidian command id. */
  arg: string;
}

export interface Vimrc {
  /** In source order. Later entries win over earlier ones with the same keys. */
  mappings: Mapping[];
  exmaps: Map<string, Exmap>;
  /** `" wk: <lhs> <text>` overrides, keyed by lhs. Text starting with `+` names a group. */
  overrides: Map<string, string>;
  leader: string;
  /** Unmaps that matched no vimrc mapping. In vim.js these remove a built-in command. */
  unmappedBuiltins: { lhs: string; context?: Context }[];
}

export interface ParseOptions {
  /** Reads a file named by a `source` line. Return undefined if it does not exist. */
  readFile?: (path: string) => Promise<string | undefined>;
}

export const DEFAULT_LEADER = "\\";

const MAP_COMMANDS = new Map<string, { context?: Context; noremap: boolean }>([
  ["map", { noremap: false }],
  ["nmap", { context: "normal", noremap: false }],
  ["vmap", { context: "visual", noremap: false }],
  ["omap", { context: "operatorPending", noremap: false }],
  ["imap", { context: "insert", noremap: false }],
  ["noremap", { noremap: true }],
  ["nnoremap", { context: "normal", noremap: true }],
  ["vnoremap", { context: "visual", noremap: true }],
  ["onoremap", { context: "operatorPending", noremap: true }],
  ["inoremap", { context: "insert", noremap: true }],
]);

const UNMAP_COMMANDS = new Map<string, Context | undefined>([
  ["unmap", undefined],
  ["nunmap", "normal"],
  ["vunmap", "visual"],
  ["iunmap", "insert"],
]);

/** vimrc-support's own pattern: case-insensitive, any quotes, a non-empty value. The line is not passed to Vim. */
const LEADER_DIRECTIVE = /^\s*let\s+mapleader\s*=\s*["'](.+?)["']\s*$/i;

const SPECIAL_KEY = /^<(?:(?:[ACDMSacdms]-)+[^>\s]|(?:[ACDMSacdms]-)*[A-Za-z][A-Za-z0-9]+)>/;

/** Splits key notation into keys: "<Space>fn" → ["<Space>", "f", "n"]. A `<` that does not start a key name is a key itself. */
export function splitKeys(lhs: string): string[] {
  const keys: string[] = [];
  let i = 0;
  while (i < lhs.length) {
    const special = lhs[i] === "<" ? SPECIAL_KEY.exec(lhs.slice(i)) : null;
    const key = special ? special[0] : lhs[i]!;
    keys.push(key);
    i += key.length;
  }
  return keys;
}

interface ParseState {
  mappings: Mapping[];
  exmaps: Map<string, Exmap>;
  overrides: Map<string, string>;
  leader: string;
  unmappedBuiltins: { lhs: string; context?: Context }[];
  section?: string;
}

export async function parseVimrc(text: string, options: ParseOptions = {}): Promise<Vimrc> {
  const state: ParseState = { mappings: [], exmaps: new Map(), overrides: new Map(), leader: DEFAULT_LEADER, unmappedBuiltins: [] };
  await parseText(text, state, options, 0);
  return {
    mappings: state.mappings,
    exmaps: state.exmaps,
    overrides: state.overrides,
    leader: state.leader,
    unmappedBuiltins: state.unmappedBuiltins,
  };
}

async function parseText(text: string, state: ParseState, options: ParseOptions, depth: number): Promise<void> {
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('"')) {
      parseComment(line, state);
      continue;
    }
    const leader = LEADER_DIRECTIVE.exec(line);
    if (leader) {
      state.leader = leader[1]!;
      continue;
    }
    const command = line.split(/\s+/, 1)[0]!;
    const rest = line.slice(command.length).trim();

    if (command === "source") {
      if (depth === 0 && rest && options.readFile) {
        const sourced = await options.readFile(rest);
        if (sourced !== undefined) await parseText(sourced, state, options, depth + 1);
      }
      continue;
    }

    if (command === "exmap") {
      const name = rest.split(/\s+/, 1)[0];
      const body = name ? rest.slice(name.length).trim() : "";
      if (name && body) {
        const kind = body.split(/\s+/, 1)[0]!;
        state.exmaps.set(name, { name, body, kind, arg: body.slice(kind.length).trim() });
      }
      continue;
    }

    const map = MAP_COMMANDS.get(command);
    if (map) {
      // vim.js trims the arguments, splits them on whitespace and uses only the first two.
      const [lhs, rhs] = args(replaceLeader(rest, state.leader));
      // A lhs starting with ":" is an ex-to-ex mapping, not a key mapping.
      if (lhs && rhs && !(lhs !== ":" && lhs.startsWith(":"))) {
        const mapping: Mapping = { lhs, keys: splitKeys(lhs), rhs, noremap: map.noremap, label: rhs, source: "vimrc" };
        if (map.context) mapping.context = map.context;
        if (state.section) mapping.section = state.section;
        // vim.js keeps the older entry behind the new one, so an unmap can bring it back.
        state.mappings.push(mapping);
      }
      continue;
    }

    if (UNMAP_COMMANDS.has(command)) {
      const context = UNMAP_COMMANDS.get(command);
      const [lhs] = args(replaceLeader(rest, state.leader));
      if (lhs && !removeLast(state.mappings, lhs, context)) {
        state.unmappedBuiltins.push(context ? { lhs, context } : { lhs });
      }
      continue;
    }
    // Anything else is ignored.
  }
}

function parseComment(line: string, state: ParseState): void {
  const body = line.slice(1).trim();
  const wk = /^wk:\s*(\S+)\s+(.+)$/.exec(body);
  if (wk) {
    state.overrides.set(replaceLeader(wk[1]!, state.leader), wk[2]!.trim());
    return;
  }
  if (/^[A-Z][A-Z0-9 &/_-]*$/.test(body)) state.section = body;
}

/** Splits ex command arguments as vim.js does. A space leader therefore disappears: `<leader>f` maps `f`. */
function args(text: string): string[] {
  return text.trim().split(/\s+/);
}

function replaceLeader(text: string, leader: string): string {
  return text.replace(/<leader>/gi, () => leader);
}

/** Like vim.js unmap: removes the most recent entry with exactly this lhs and context. */
function removeLast(mappings: Mapping[], lhs: string, context: Context | undefined): boolean {
  for (let i = mappings.length - 1; i >= 0; i--) {
    const m = mappings[i]!;
    if (m.lhs === lhs && m.context === context) {
      mappings.splice(i, 1);
      return true;
    }
  }
  return false;
}
