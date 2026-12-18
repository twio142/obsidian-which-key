import type { Entry } from "./keytree";
import { truncateLabel } from "./labels";

/**
 * The hint panel for one editor. It lives in the body of the editor's own document (so it works in
 * popout windows) with `position: fixed` over the bottom of the editor: inside the editor it would
 * sit under the status bar, which floats over the workspace.
 */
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
      doc.body.appendChild(this.el);
    }
    const el = this.el;

    const head = doc.createElement("div");
    head.className = "vwk-header";
    head.textContent = header.join(" ");

    const body = doc.createElement("div");
    body.className = "vwk-body";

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
    this.place(el);
    fitRows(body, entries.length);
  }

  /** Lines the popup up with the bottom of the editor. */
  private place(el: HTMLElement): void {
    const h = this.host.getBoundingClientRect();
    const viewportHeight = this.host.ownerDocument.documentElement.clientHeight;
    el.style.left = `${h.left}px`;
    el.style.width = `${h.width}px`;
    el.style.bottom = `${Math.max(0, viewportHeight - h.bottom)}px`;
    el.style.maxHeight = `${Math.round(h.height / 2)}px`;
  }

  hide(): void {
    this.el?.remove();
    this.el = null;
  }
}

/**
 * Columns are as wide as their longest entry (up to a CSS max-width), so how many fit depends on
 * the entries. Uses the fewest rows whose columns fit the popup's width.
 */
function fitRows(body: HTMLElement, count: number): void {
  for (let rows = Math.max(1, Math.ceil(count / 12)); rows <= count; rows++) {
    body.style.setProperty("--vwk-rows", String(rows));
    if (body.scrollWidth <= body.clientWidth) return;
  }
}
