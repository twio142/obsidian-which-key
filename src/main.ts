import { Notice, Plugin, debounce, normalizePath, type Editor } from "obsidian";
import { ViewPlugin, type EditorView, type PluginValue, type ViewUpdate } from "@codemirror/view";
import { BUILTIN_GROUP_NAMES, builtinMappings } from "./builtins";
import { KeyTree, parsePrefixes, startsWithAny, type Entry, type Mode } from "./keytree";
import { applyLabels } from "./labels";
import { MappingsModal } from "./mappings-modal";
import { MARK_JUMP_KEYS, markEntries } from "./marks";
import { Popup } from "./popup";
import { DEFAULT_SETTINGS, VimWhichKeySettingTab, type Settings, type SettingsHost } from "./settings";
import { PROBE_KEYS, compareProbe } from "./verify";
import {
  VIM_COMMAND_DONE,
  VIM_KEYPRESS,
  VIM_MODE_CHANGE,
  checkVimApi,
  checkVimState,
  getCm,
  getCommandName,
  getVimrcPath,
  probeKeys,
  probeProblem,
  onRawChange,
  readMarks,
  readPending,
  type Pending,
  type VimCm,
} from "./vim-bridge";
import { DEFAULT_LEADER, parseVimrc } from "./vimrc";

export default class VimWhichKey extends Plugin implements SettingsHost {
  override settings: Settings = { ...DEFAULT_SETTINGS };
  tree: KeyTree | null = null;
  /** False once an internal we rely on turned out missing; the popup then stays off. */
  active = true;
  readonly controllers = new Set<EditorController>();
  /** Chords from the "Prefixes to ignore" setting, split into keys. */
  ignored: string[][] = [];
  /** True while Verify mappings probes Vim; its no-matches fire vim-command-done. */
  probing = false;
  private leader = DEFAULT_LEADER;

  private vimrcPath: string | null = null;
  private sourcedPaths = new Set<string>();
  private readonly noticesShown = new Set<string>();
  private readonly reloadSoon = debounce(() => void this.reload(false), 200, true);

  override async onload(): Promise<void> {
    await this.loadSettings();

    const apiProblem = checkVimApi();
    if (apiProblem) {
      this.disable(apiProblem);
      return;
    }

    this.addCommand({ id: "reload-mappings", name: "Reload mappings", callback: () => void this.reload(true) });
    this.addCommand({
      id: "show-all-mappings",
      name: "Show all mappings",
      callback: () => {
        if (this.tree) new MappingsModal(this.app, this.tree).open();
        else new Notice("Vim Which Key: no mappings loaded");
      },
    });
    this.addCommand({ id: "verify-mappings", name: "Verify mappings", editorCallback: (editor) => this.verify(editor) });
    this.addSettingTab(new VimWhichKeySettingTab(this.app, this));

    const plugin = this;
    this.registerEditorExtension(ViewPlugin.define((view) => new EditorController(view, plugin)));

    this.registerEvent(
      onRawChange(this.app, (path) => {
        if (path === this.vimrcPath || this.sourcedPaths.has(path)) this.reloadSoon();
      }),
    );
    this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.hideAll()));

    this.app.workspace.onLayoutReady(() => void this.reload(false));
  }

  override onunload(): void {
    for (const c of [...this.controllers]) c.destroy();
  }

  async loadSettings(): Promise<void> {
    this.settings = { ...DEFAULT_SETTINGS, ...((await this.loadData()) as Partial<Settings> | null) };
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  /** Shows a notice once per session for each distinct message. */
  notifyOnce(message: string): void {
    if (this.noticesShown.has(message)) return;
    this.noticesShown.add(message);
    new Notice(`Vim Which Key: ${message}`);
  }

  disable(reason: string): void {
    this.active = false;
    this.hideAll();
    this.notifyOnce(`${reason}. The popup is off.`);
  }

  settingsChanged(rebuild: boolean): void {
    this.ignored = parsePrefixes(this.settings.ignorePrefixes, this.leader);
    if (rebuild) void this.reload(false);
    else this.hideAll();
  }

  hideAll(): void {
    for (const c of this.controllers) c.hide();
  }

  modeEnabled(mode: Mode): boolean {
    switch (mode) {
      case "normal":
        return true;
      case "visual":
        return this.settings.showVisual;
      case "operatorPending":
        return this.settings.showOperatorPending;
      case "insert":
        return this.settings.showInsert;
    }
  }

  async reload(manual: boolean): Promise<void> {
    const path = getVimrcPath(this.app);
    if (!path) {
      this.tree = null;
      this.vimrcPath = null;
      this.notifyOnce("Vimrc Support is not enabled, nothing to show");
      return;
    }
    this.vimrcPath = normalizePath(path);

    const adapter = this.app.vault.adapter;
    if (!(await adapter.exists(this.vimrcPath))) {
      this.tree = null;
      this.notifyOnce(`${this.vimrcPath} was not found`);
      return;
    }

    const sourced = new Set<string>();
    const vimrc = await parseVimrc(await adapter.read(this.vimrcPath), {
      readFile: async (file) => {
        const p = normalizePath(file);
        sourced.add(p);
        return (await adapter.exists(p)) ? adapter.read(p) : undefined;
      },
    });
    this.sourcedPaths = sourced;

    this.leader = vimrc.leader;
    this.ignored = parsePrefixes(this.settings.ignorePrefixes, this.leader);
    const mappings = applyLabels(vimrc, (id) => getCommandName(this.app, id));
    this.tree = this.settings.showBuiltins
      ? new KeyTree([...builtinMappings(vimrc.unmappedBuiltins), ...mappings], vimrc.overrides, BUILTIN_GROUP_NAMES)
      : new KeyTree(mappings, vimrc.overrides);
    this.hideAll();
    if (manual) new Notice(`Vim Which Key: loaded ${mappings.length} mappings`);
  }

  /** Compares the table with what Vim accepts after each prefix, in normal and visual mode, and logs the differences. */
  verify(editor: Editor): void {
    const view = (editor as unknown as { cm?: EditorView }).cm;
    const cm = view && getCm(view);
    const tree = this.tree;
    if (!cm || !tree) {
      new Notice("Vim Which Key: nothing to verify");
      return;
    }
    const problem = probeProblem(cm);
    if (problem) {
      new Notice(`Vim Which Key: ${problem}`);
      return;
    }

    const lines: string[] = [];
    let differences = 0;
    this.probing = true;
    try {
      for (const mode of ["normal", "visual"] as const) {
        for (const prefix of tree.prefixes(mode)) {
          const name = `${mode} ${prefix.keys.join("")}`;
          // A command here takes any key, so every candidate matches and the probe says nothing.
          if (prefix.any) continue;
          const results = probeKeys(cm, prefix.keys, new Set([...PROBE_KEYS, ...prefix.next]), mode === "visual");
          if (!results) {
            differences++;
            lines.push(`${name}: not a prefix in Vim`);
            continue;
          }
          const c = compareProbe(prefix.next, results);
          if (c.anyKey) continue;
          if (c.missing.length) lines.push(`${name}: Vim also accepts ${c.missing.join(" ")}`);
          if (c.extra.length) lines.push(`${name}: Vim does not accept ${c.extra.join(" ")}`);
          differences += c.missing.length + c.extra.length;
        }
      }
    } finally {
      this.probing = false;
    }
    console.log(`Vim Which Key: verify mappings, ${differences} differences${lines.length ? "\n" + lines.join("\n") : ""}`);
    new Notice(differences ? `Vim Which Key: ${differences} differences, see the developer console` : "Vim Which Key: the table matches Vim");
  }
}

/** One per editor: listens to Vim's events and drives that editor's popup. */
class EditorController implements PluginValue {
  private cm: VimCm | null = null;
  private timer: number | null = null;
  private readonly popup: Popup;
  /** Keys received since the last vim-command-done, for the header. */
  private typed: string[] = [];

  constructor(
    private readonly view: EditorView,
    private readonly plugin: VimWhichKey,
  ) {
    this.popup = new Popup(view.dom);
    plugin.controllers.add(this);
    this.tryAttach();
  }

  update(update: ViewUpdate): void {
    if (!this.cm) this.tryAttach();
    if (update.focusChanged && !update.view.hasFocus) this.hide();
  }

  destroy(): void {
    this.cancel();
    this.popup.hide();
    if (this.cm) {
      this.cm.off(VIM_KEYPRESS, this.onKeypress);
      this.cm.off(VIM_COMMAND_DONE, this.onDone);
      this.cm.off(VIM_MODE_CHANGE, this.onModeChange);
      this.cm = null;
    }
    this.plugin.controllers.delete(this);
  }

  hide(): void {
    this.cancel();
    this.popup.hide();
  }

  /** `view.cm` may not exist yet when the extension is constructed. */
  private tryAttach(): void {
    if (!this.plugin.active) return;
    const cm = getCm(this.view);
    if (!cm) return;
    const problem = checkVimState(cm);
    if (problem) {
      this.plugin.disable(problem);
      return;
    }
    this.cm = cm;
    cm.on(VIM_KEYPRESS, this.onKeypress);
    cm.on(VIM_COMMAND_DONE, this.onDone);
    cm.on(VIM_MODE_CHANGE, this.onModeChange);
  }

  private readonly onKeypress = (key: unknown): void => {
    if (this.plugin.probing) return;
    if (typeof key === "string") this.typed.push(key);
    this.schedule();
  };

  private readonly onDone = (): void => {
    if (this.plugin.probing) return;
    this.typed = [];
    this.hide();
  };

  private readonly onModeChange = (): void => this.schedule();

  /** The event may fire before Vim has updated its state, so read it on the next tick. */
  private schedule(): void {
    window.setTimeout(() => this.evaluate(), 0);
  }

  /** The pending chord and what can follow it, or undefined if there is nothing to show. */
  private pending(): { p: Pending; entries: Entry[] } | undefined {
    const { plugin, cm } = this;
    const tree = plugin.tree;
    if (!cm || !plugin.active || !tree || !this.view.hasFocus) return undefined;
    const p = readPending(cm);
    if (!p || !plugin.modeEnabled(p.mode)) return undefined;
    // An empty chord is only worth showing right after an operator.
    if (p.keys.length === 0 && p.mode !== "operatorPending") return undefined;
    if (startsWithAny(p.keys, plugin.ignored)) return undefined;
    const last = p.keys[p.keys.length - 1];
    const any = tree.anyAfter(p.mode, p.keys);
    if (plugin.settings.showMarks && last !== undefined && MARK_JUMP_KEYS.has(last) && any?.keys[any.keys.length - 1] === "<register>") {
      const entries = markEntries(readMarks(cm), tree.next(p.mode, p.keys));
      return entries.length ? { p, entries } : undefined;
    }
    return tree.isPending(p.mode, p.keys) ? { p, entries: tree.next(p.mode, p.keys) } : undefined;
  }

  private evaluate(): void {
    const shown = this.pending();
    if (!shown) {
      this.hide();
      return;
    }
    if (this.popup.visible) {
      this.render(shown);
      return;
    }
    if (this.timer !== null) return;
    this.timer = window.setTimeout(() => {
      this.timer = null;
      const q = this.pending();
      if (q) this.render(q);
    }, this.plugin.settings.delay);
  }

  private cancel(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
  }

  private render({ p, entries }: { p: Pending; entries: Entry[] }): void {
    this.popup.show(this.header(p), entries, this.plugin.settings.showDetail, this.plugin.settings.layout);
  }

  /** The chord, preceded by the operator key in operator-pending mode (`inputState.operator` holds only its name). */
  private header(p: Pending): string[] {
    if (p.mode !== "operatorPending") return p.keys;
    const before = this.typed.slice(0, Math.max(0, this.typed.length - p.bufferLength));
    // Drop a register (`"a`) and counts typed before the operator.
    let i = 0;
    while (i < before.length) {
      if (before[i] === '"' && i + 1 < before.length) i += 2;
      else if (/^[0-9]$/.test(before[i]!)) i++;
      else break;
    }
    const operatorKeys = before.slice(i);
    return [...(operatorKeys.length ? [operatorKeys.join("")] : [p.operator ?? ""]), ...p.keys];
  }
}
