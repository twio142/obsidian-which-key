import type { Entry } from "./keytree";
import { truncateLabel } from "./labels";
import type { Layout } from "./settings";

/**
 * The hint panel for one editor. It lives in the body of the editor's own document (so it works in
 * popout windows) with `position: fixed` over the bottom of the editor: inside the editor it would
 * sit under the status bar, which floats over the workspace.
 *
 * Two layouts: "bottom" spans the editor's width with the keys in columns; "corner" is one column
 * in the editor's bottom right corner, as wide as its longest entry.
 */
export class Popup {
  private el: HTMLElement | null = null;

  constructor(private readonly host: HTMLElement) {}

  get visible(): boolean {
    return this.el !== null;
  }

  show(header: readonly string[], entries: readonly Entry[], showDetail: boolean, layout: Layout): void {
    const doc = this.host.ownerDocument;
    if (!this.el) {
      this.el = doc.createElement("div");
      this.el.setAttribute("aria-hidden", "true");
      doc.body.appendChild(this.el);
    }
    const el = this.el;
    el.className = `vwk-popup vwk-layout-${layout}`;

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
    this.place(el, layout);
    if (layout === "bottom") fitRows(body, entries.length);
  }

  /** Lines the popup up with the bottom (and, in the corner layout, the right) of the editor. */
  private place(el: HTMLElement, layout: Layout): void {
    const h = this.host.getBoundingClientRect();
    const root = this.host.ownerDocument.documentElement;
    el.style.bottom = `${Math.max(0, root.clientHeight - h.bottom)}px`;
    if (layout === "corner") {
      el.style.left = "";
      el.style.width = "";
      el.style.right = `${Math.max(0, root.clientWidth - h.right)}px`;
      el.style.maxWidth = `min(var(--vwk-corner-max-width), ${h.width}px)`;
      el.style.maxHeight = `${Math.round(h.height)}px`;
    } else {
      el.style.right = "";
      el.style.maxWidth = "";
      el.style.left = `${h.left}px`;
      el.style.width = `${h.width}px`;
      el.style.maxHeight = `${Math.round(h.height / 2)}px`;
    }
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
