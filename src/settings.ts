import { PluginSettingTab, Setting, type App, type Plugin } from "obsidian";

/** bottom: a panel across the bottom of the editor, in columns. corner: one column in the bottom right corner. */
export type Layout = "bottom" | "corner";

export interface Settings {
  delay: number;
  layout: Layout;
  showVisual: boolean;
  showOperatorPending: boolean;
  showInsert: boolean;
  /** List the marks that are set after `'` and `` ` ``. */
  showMarks: boolean;
  showBuiltins: boolean;
  showDetail: boolean;
  /** Comma separated prefixes, e.g. "i, a". */
  ignorePrefixes: string;
}

export const DEFAULT_SETTINGS: Settings = {
  delay: 300,
  layout: "bottom",
  showVisual: true,
  showOperatorPending: true,
  showInsert: true,
  showMarks: true,
  showBuiltins: true,
  showDetail: false,
  ignorePrefixes: "",
};

export interface SettingsHost extends Plugin {
  settings: Settings;
  saveSettings(): Promise<void>;
  /** Called after a setting that changes the table or the ignored prefixes. */
  settingsChanged(rebuild: boolean): void;
}

export class VimWhichKeySettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly host: SettingsHost,
  ) {
    super(app, host);
  }

  override display(): void {
    const { containerEl, host } = this;
    containerEl.empty();
    const s = host.settings;
    const save = async (rebuild = false) => {
      await host.saveSettings();
      host.settingsChanged(rebuild);
    };

    new Setting(containerEl)
      .setName("Delay")
      .setDesc("Milliseconds to wait after a key before the popup shows.")
      .addText((t) => {
        t.inputEl.type = "number";
        t.inputEl.min = "0";
        t.setValue(String(s.delay)).onChange(async (v) => {
          const n = Number(v);
          if (!Number.isFinite(n) || n < 0) return;
          s.delay = Math.round(n);
          await save();
        });
      });

    new Setting(containerEl)
      .setName("Layout")
      .setDesc("A panel across the bottom of the editor with the keys in columns, or a single column in the bottom right corner.")
      .addDropdown((d) =>
        d
          .addOption("bottom", "Bottom panel")
          .addOption("corner", "Corner list")
          .setValue(s.layout)
          .onChange(async (v) => {
            s.layout = v === "corner" ? "corner" : "bottom";
            await save();
          }),
      );

    const toggle = (name: string, desc: string, key: "showVisual" | "showOperatorPending" | "showInsert" | "showMarks" | "showBuiltins" | "showDetail", rebuild = false) =>
      new Setting(containerEl)
        .setName(name)
        .setDesc(desc)
        .addToggle((t) =>
          t.setValue(s[key]).onChange(async (v) => {
            s[key] = v;
            await save(rebuild);
          }),
        );

    toggle("Show in visual mode", "Show the popup for chords typed in visual mode.", "showVisual");
    toggle("Show in operator-pending mode", "Show the popup after an operator such as d or c.", "showOperatorPending");
    toggle("Show in insert mode", "Show the popup for insert mode mappings that start with a special key, such as <C-x>.", "showInsert");
    toggle("Show marks", "After ' and `, list the marks set in the note.", "showMarks");
    toggle("Show Vim built-ins", "Include Vim's own commands under g, z, [, ] and the text objects, next to your mappings.", "showBuiltins", true);
    toggle("Show details", "Show the Obsidian command or ex command next to each label.", "showDetail");

    new Setting(containerEl)
      .setName("Prefixes to ignore")
      .setDesc("Comma separated chords that never show the popup, such as: i, a, <leader>x")
      .addText((t) =>
        t.setValue(s.ignorePrefixes).onChange(async (v) => {
          s.ignorePrefixes = v;
          await save();
        }),
      );
  }
}
