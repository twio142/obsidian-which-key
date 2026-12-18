import type { Exmap, Mapping, Vimrc } from "./vimrc";

/** Looks up an Obsidian command's display name by id. */
export type CommandNameLookup = (id: string) => string | undefined;

export const GROUP_MAJORITY = 0.6;

/** "prevListItem" → "prev list item", "copyURL" → "copy url", "surround_wiki" → "surround wiki". */
export function splitCamel(name: string): string {
  return name
    .replace(/[_-]+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

const EX_RHS = /^:(\w+)(?:<cr>)?$/i;

export function resolveLabel(
  mapping: Mapping,
  vimrc: Pick<Vimrc, "exmaps" | "overrides">,
  commandName?: CommandNameLookup,
): { label: string; detail?: string } {
  let label: string;
  let detail: string | undefined;

  const ex = EX_RHS.exec(mapping.rhs);
  const exmap = ex ? vimrc.exmaps.get(ex[1]!) : embeddedExmap(mapping.rhs, vimrc.exmaps);
  if (exmap) {
    label = splitCamel(exmap.name);
    detail = exmap.kind === "obcommand" ? (commandName?.(exmap.arg) ?? exmap.arg) : exmap.body;
  } else if (ex) {
    label = `:${ex[1]}`;
  } else {
    label = mapping.rhs;
  }

  const override = vimrc.overrides.get(mapping.lhs);
  if (override !== undefined && !override.startsWith("+")) label = override;

  return detail === undefined ? { label } : { label, detail };
}

/** The exmap a key sequence runs when it calls exactly one, e.g. `<Esc>:insertFootnote<cr>a`. */
function embeddedExmap(rhs: string, exmaps: Vimrc["exmaps"]): Exmap | undefined {
  const found = [...rhs.matchAll(/:(\w+)<cr>/gi)].map((m) => exmaps.get(m[1]!)).filter((e) => e !== undefined);
  return found.length === 1 ? found[0] : undefined;
}

/** Returns the mappings with `label` and `detail` filled in. */
export function applyLabels(vimrc: Vimrc, commandName?: CommandNameLookup): Mapping[] {
  return vimrc.mappings.map((m) => {
    const { label, detail } = resolveLabel(m, vimrc, commandName);
    const out: Mapping = { ...m, label };
    if (detail !== undefined) out.detail = detail;
    else delete out.detail;
    return out;
  });
}

/**
 * Names a group from the mappings under it (in the current mode):
 * a `" wk: <prefix> +name` override, else the section most of them share, else `fallback`
 * (a built-in group's name), else "+N keys".
 */
export function groupName(
  prefix: string,
  mappings: Mapping[],
  overrides: Map<string, string>,
  fallback?: string,
): string {
  const override = overrides.get(prefix);
  if (override?.startsWith("+")) return override;

  const counts = new Map<string, number>();
  for (const m of mappings) {
    if (m.section) counts.set(m.section, (counts.get(m.section) ?? 0) + 1);
  }
  let best: string | undefined;
  let bestCount = 0;
  for (const [section, count] of counts) {
    if (count > bestCount) {
      best = section;
      bestCount = count;
    }
  }
  if (best && mappings.length > 0 && bestCount / mappings.length >= GROUP_MAJORITY) {
    return `+${best.toLowerCase()}`;
  }
  return fallback ?? `+${mappings.length} keys`;
}

export const MAX_LABEL_LENGTH = 32;

export function truncateLabel(label: string, max = MAX_LABEL_LENGTH): string {
  return label.length > max ? `${label.slice(0, max - 1)}…` : label;
}
