import { Modal, type App } from "obsidian";
import { MODES, type KeyTree, type Mode } from "./keytree";
import type { Mapping } from "./vimrc";

const MODE_NAMES: Record<Mode, string> = {
  normal: "Normal",
  visual: "Visual",
  operatorPending: "Operator-pending",
  insert: "Insert",
};

interface Section {
  title: string;
  mappings: Mapping[];
}

/** The whole table for one mode, one section per top-level group, filterable. */
export class MappingsModal extends Modal {
  private mode: Mode = "normal";
  private filter = "";
  private listEl!: HTMLElement;

  constructor(
    app: App,
    private readonly tree: KeyTree,
  ) {
    super(app);
  }

  override onOpen(): void {
    this.setTitle("Vim mappings");
    this.modalEl.addClass("vwk-all");
    const controls = this.contentEl.createDiv({ cls: "vwk-all-controls" });

    const select = controls.createEl("select", { cls: "dropdown" });
    for (const mode of MODES) select.createEl("option", { value: mode, text: `${MODE_NAMES[mode]} (${this.tree.size(mode)})` });
    select.addEventListener("change", () => {
      this.mode = select.value as Mode;
      this.renderList();
    });

    const input = controls.createEl("input", { type: "search", placeholder: "Filter by keys, label or target" });
    input.addEventListener("input", () => {
      this.filter = input.value.trim().toLowerCase();
      this.renderList();
    });

    this.listEl = this.contentEl.createDiv({ cls: "vwk-all-list" });
    this.renderList();
    input.focus();
  }

  override onClose(): void {
    this.contentEl.empty();
  }

  private sections(): Section[] {
    const single: Mapping[] = [];
    const groups: Section[] = [];
    for (const entry of this.tree.next(this.mode, [])) {
      if (entry.kind === "group") groups.push({ title: `${entry.key}  ${entry.label}`, mappings: this.tree.under(this.mode, [entry.key]) });
      else if (entry.mapping) single.push(entry.mapping);
    }
    return single.length ? [{ title: "Single keys", mappings: single }, ...groups] : groups;
  }

  private matches(m: Mapping): boolean {
    if (!this.filter) return true;
    return [m.lhs, m.label, m.detail ?? "", m.rhs].some((s) => s.toLowerCase().includes(this.filter));
  }

  private renderList(): void {
    this.listEl.empty();
    let shown = 0;
    for (const section of this.sections()) {
      const rows = section.mappings.filter((m) => this.matches(m));
      if (!rows.length) continue;
      shown += rows.length;
      this.listEl.createDiv({ cls: "vwk-all-section", text: section.title });
      for (const m of rows) {
        const row = this.listEl.createDiv({ cls: "vwk-all-row" });
        row.createSpan({ cls: "vwk-key", text: m.lhs });
        const text = row.createDiv({ cls: "vwk-all-text" });
        text.createSpan({ cls: "vwk-label", text: m.label });
        if (m.detail) text.createSpan({ cls: "vwk-detail", text: m.detail });
        if (m.source === "builtin") row.createSpan({ cls: "vwk-all-tag", text: "built-in" });
      }
    }
    if (!shown) this.listEl.createDiv({ cls: "vwk-all-empty", text: this.filter ? "No mapping matches." : "No mappings in this mode." });
  }
}
