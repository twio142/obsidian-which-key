import type { Entry } from "./keytree";
import { truncateLabel } from "./labels";

const COLUMN_WIDTH = 220;

/** The hint panel, drawn inside one editor's own DOM so it works in popout windows. */
export class Popup {
  private el: HTMLElement | null = null;

  constructor(private readonly host: HTMLElement) {}

  get visible(): boolean {
    return this.el !== null;
  }

  show(header: readonly string[], entries: readonly Entry[], showDetail: boolean): void {
    const doc = this.host.ownerDocument;
    if (!this.el) {
      this.el = doc.createElement("div");
      this.el.className = "vwk-popup";
      this.el.setAttribute("aria-hidden", "true");
      this.host.appendChild(this.el);
    }
    const el = this.el;

    const head = doc.createElement("div");
    head.className = "vwk-header";
    head.textContent = header.join(" ");

    const body = doc.createElement("div");
    body.className = "vwk-body";
    const columns = Math.max(1, Math.floor(this.host.clientWidth / COLUMN_WIDTH));
    body.style.setProperty("--vwk-rows", String(Math.max(1, Math.ceil(entries.length / columns))));

    for (const entry of entries) {
      const row = doc.createElement("div");
      row.className = entry.kind === "command" ? "vwk-entry" : `vwk-entry vwk-${entry.kind}`;

      const key = doc.createElement("span");
      key.className = "vwk-key";
      key.textContent = entry.key;

      const arrow = doc.createElement("span");
      arrow.className = "vwk-arrow";
      arrow.textContent = "→";

      const label = doc.createElement("span");
      label.className = "vwk-label";
      label.textContent = truncateLabel(entry.label);
      label.title = entry.detail ? `${entry.label}\n${entry.detail}` : entry.label;

      row.append(key, arrow, label);
      if (showDetail && entry.detail) {
        const detail = doc.createElement("span");
        detail.className = "vwk-detail";
        detail.textContent = entry.detail;
        row.append(detail);
      }
      body.append(row);
    }

    el.replaceChildren(head, body);
  }

  hide(): void {
    this.el?.remove();
    this.el = null;
  }
}
