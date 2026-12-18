# Spec: Vim Which Key for Obsidian

An Obsidian plugin that shows a popup of possible next keys while a vim key chord is pending, like which-key.nvim. It reads the mappings that obsidian-vimrc-support loads. Background and evidence: [RESEARCH.md](RESEARCH.md).

## Goals

- Show the keys that can follow a pending prefix (`<Space>`, `<Space>f`, `S`, `g`, ...), with a label for each.
- Mark keys that open a further group, with a group name (`+file`).
- Stay out of the way: appear only after a short delay, never take focus, never change what a key does.
- Work alongside obsidian-vimrc-support, with no extra config required.

## Non-goals

- Defining or changing mappings. vimrc-support stays in charge.
- Hints outside the editor (Reading view, file explorer, other views).
- Running commands from the popup with the mouse (v1).

## Behaviour

### When the popup shows

1. A key is accepted by Vim (`vim-keypress`).
2. The pending chord is read from `cm.state.vim.inputState`: `keyBuffer` (an array of keys), minus any leading count (see Edge cases). A pending `operator` is not part of the chord: it only puts the lookup in operator-pending mode, because `omap` mappings are stored without it (after `d`, `keyBuffer` for `ds(` is `["s", "("]`).
3. A timer starts (default 300 ms) if the chord is a non-empty prefix of at least one mapping in the current mode, or if an operator is pending and the chord is empty (the popup then lists everything that can follow the operator).
4. When the timer fires and the chord is still pending, the popup shows the next keys for the current mode.

### When it hides

- `vim-command-done` fires (command ran, no match, `<Esc>`).
- The chord changes; the popup redraws for the new prefix instead of hiding.
- The editor loses focus, the active leaf changes, or Vim leaves the mode.

### Modes

| Mode | Shows |
| --- | --- |
| Normal | mappings with context none or `normal` |
| Visual (all kinds) | mappings with context none or `visual`, plus built-ins (text objects included) |
| Operator-pending (after `d`, `c`, `y`, ...) | mappings with context none or `operatorPending`, plus built-in motions and text objects |
| Insert | only prefixes starting with a special key (`<C-x>`); plain-character chords like `jh` are skipped |

## Data

### Mapping table

Built by parsing the vimrc. Each entry:

```ts
interface Mapping {
  lhs: string;          // key notation as written, e.g. "<Space>fn"
  keys: string[];       // lhs split into keys: ["<Space>", "f", "n"]
  context?: "normal" | "visual" | "operatorPending" | "insert"; // undefined = map/noremap
  rhs: string;          // raw target
  noremap: boolean;
  label: string;
  detail?: string;      // second line, e.g. Obsidian command name or raw ex command
  section?: string;     // nearest preceding section comment, e.g. "FILE"
  source: "vimrc" | "builtin";
}
```

### Parsing the vimrc

- Path: `app.plugins.plugins['obsidian-vimrc-support'].settings.vimrcFileName`, default `.obsidian.vimrc`.
- Re-parse when that file or a sourced file changes, and on the command "Reload mappings". The vault does not index dotfiles or `.obsidian/`, so `modify` never fires for the vimrc; listen to the vault's undocumented `raw` event instead.
- Skip blank lines. A line whose first non-space character is `"` is a comment:
    - `" WORD` (all caps) sets the current section.
    - `" wk: <lhs> <label>` sets a label override, see below.
- Handle `let mapleader = "x"` and replace `<leader>` (any case) in mapping lines, like vimrc-support. Default leader `\`. Use vimrc-support's pattern: `let mapleader` in any case, single or double quotes, a non-empty value. A leader applies to the lines after it. The arguments are then trimmed and split on whitespace as vim.js does, so `"<Space>"` works as a leader but a literal `" "` disappears (`<leader>f` maps `f`).
- Mapping lines: `map nmap vmap omap imap noremap nnoremap vnoremap onoremap inoremap`. Contexts as in RESEARCH.md section 3.
    - Arguments are split on whitespace and only the first two are used, like vim.js: `map x :foo bar<cr>` maps `x` to `:foo`.
    - A `lhs` starting with `:` is an ex-to-ex mapping and is skipped.
- Mappings are kept in source order, including several for the same `lhs` and context. For each mode the newest one that applies wins, whatever its context (vim.js puts new mappings in front and leaves older ones in place).
- Unmap lines remove only the newest entry with exactly that `lhs` and context: `unmap` context none, `nunmap`, `vunmap`, `iunmap` their own. An older entry then applies again (`map x a`, `map x b`, `unmap x` leaves `x` → `a`). An unmap that matches no vimrc entry is recorded; in vim.js it removes a built-in.
- A key that ends one mapping and starts a longer one runs the shorter mapping; the longer one is unreachable (vim.js prefers a full match).
- `exmap name rest` lines go into a separate table used for labels.
- `source file` lines: parse the sourced file in place (one level, no loops).
- Unknown lines are ignored.

### Built-in table

A static table with hand-written labels. Contents:

- Vim's commands under `g`, `z`, `[`, `]`, from `defaultKeymap` in Obsidian's `vim.js` (arrow-key entries left out).
- Commands mapped at runtime: Obsidian's image commands `g+ g- g= g<CR>` (normal mode), and vimrc-support's `]] [[ gl gL gf zj zk`.
- Text objects `i` and `a` followed by `w W s p t ( ) b { } B [ ] < > ' " ``.
- Commands that take any key: `f F t T ' `` r m @ q`, and `[`/`]` followed by any key (jump to unmatched symbol). `"` is left out, see Edge cases.

Where an entry applies, as vim.js matches it:

| Kind | Modes |
| --- | --- |
| Motion | normal, visual, operator-pending |
| Action, operator | normal, visual (an action or a different operator after an operator does nothing) |
| Text object | visual, operator-pending (in normal mode `i`/`a` enter insert mode first) |
| Registered with a context | that context only |

- An `unmap` that matches no vimrc mapping removes the built-in with the same keys and exactly the same context.
- User mappings win over built-ins with the same keys.
- "Show Vim built-ins" off removes the whole table.
- Built-in groups with no override or section get a fixed name: `g` "+g commands", `z` "+scroll", `[` "+previous", `]` "+next", `i` "+inner", `a` "+around".
- Not included: repeating the operator for the whole line (`dd`, `gugu`).

## Labels

For each mapping, in order:

1. A `" wk:` override for that `lhs`.
2. `rhs` is `:name<cr>` and `name` is an exmap: the exmap name split from camelCase and lowercased (`prevListItem` → "prev list item"). `detail` is the Obsidian command name for `obcommand` targets (`app.commands.commands[id].name`), otherwise the exmap body.
3. `rhs` is a key sequence that contains exactly one `:name<cr>` naming an exmap (`<Esc>:insertFootnote<cr>a`): as in 2, from that exmap.
4. `rhs` is `:cmd<cr>` with no exmap: the ex command (`:nohl`).
5. Otherwise: the raw `rhs` (`"+p`).

Labels are cut at 32 characters in the popup. The full text and `detail` are set as the element's `title`, but the popup has `pointer-events: none`, so the tooltip only appears if a snippet turns pointer events back on; the "Show all mappings" modal is where full labels are read.

## Groups

A key is a group if at least one mapping in the current mode extends the prefix past it. Its name, in order:

1. A `" wk: <prefix> +name` override.
2. The section that holds the majority of the group's mappings, if at least 60% share it (`<Space>f` → "+file"). Built-ins have no section and count against the majority.
3. A built-in group's fixed name (see Built-in table).
4. Otherwise "+N keys".

## Popup

- Two layouts, chosen in the settings. Bottom panel: anchored to the bottom of the active editor, full editor width, at most half the editor's height. Corner list: anchored to the editor's bottom right corner, one column as wide as its longest entry, up to `--vwk-corner-max-width` (and the editor's width), at most the editor's height.
- Either way the popup is drawn over the status bar. The status bar floats over the workspace (`position: fixed`), so the popup is a `position: fixed` child of the document body, placed over the editor's rectangle each time it draws.
- Header: the pending chord in key notation, e.g. `<Space> f`. In operator-pending mode the operator is shown first for context, e.g. `d s`. `inputState.operator` holds the operator's name (`delete`), not its key, so the plugin keeps the keys received by `vim-keypress` since the last `vim-command-done` and takes the operator key from there.
- Body (bottom panel): entries in columns, filled top to bottom. Each entry shows `key → label`. Groups are styled differently and listed first.
- Each column is as wide as its longest entry, up to a max width (`--vwk-column-max-width`), with a fixed gap (`--vwk-column-gap`); longer text is cut with `…`. The popup uses the fewest rows whose columns fit the editor's width.
- Body (corner list): one entry per row, with keys, arrows and labels lined up in their own columns, and denser rows (`--line-height-tight`, no row gap).
- Sort: groups first, then lowercase letters, uppercase letters, digits, symbols, special keys.
- Only Obsidian CSS variables are used, so themes apply. Each part has a class name (`.vwk-popup`, `.vwk-key`, `.vwk-label`, `.vwk-group`) for snippets.
- Look: the sidebars' background (`--background-secondary`, or `--workspace-background-translucent` with a backdrop blur when the window is translucent), a faded border on the top and left only, the theme's menu radius on the top-left corner, no shadow, no line under the header. Keys and group names use `--text-accent`. `--vwk-background` and `--vwk-border` can be overridden in a snippet.
- The element sits in the editor's own document, so it works in popout windows.
- Never focusable; `pointer-events: none` by default.

## Settings

| Setting | Default |
| --- | --- |
| Delay before showing (ms) | 300 |
| Layout: bottom panel or corner list | bottom panel |
| Show in visual mode | on |
| Show in operator-pending mode | on |
| Show in insert mode (`<C-x>` style prefixes) | on |
| Show marks after `'` and `` ` `` | on |
| Show Vim built-ins | on |
| Show `detail` line | off |
| Prefixes to ignore (comma separated, e.g. `i, a`; `<leader>` allowed): no popup for a chord that starts with one | empty |

## Commands

- **Reload mappings**: re-parse the vimrc.
- **Show all mappings**: open a modal listing the whole table for one mode, with a section per top-level group (single keys first), filterable by keys, label, detail or target.
- **Verify mappings** (debug): probe Vim with `findKey` for each known prefix and log keys that exist at runtime but not in the table, and the reverse. Method in RESEARCH.md section 3. Rules:
    - Probe only in normal and visual mode, never in insert mode (a partial match there starts a timer and changes `changeQueue`).
    - Each "no match" fires `vim-command-done`. The plugin's own listener ignores events while a probe runs, or the popup would hide.
    - Skip prefixes that end in a `<character>` command, such as `i` and `a` after an operator: every key matches, so the probe says nothing. Also skip a prefix where Vim accepts 90% or more of the single-character candidates.
    - Candidates: printable ASCII, `<Space> <CR> <Tab> <BS>`, `<C-a>` to `<C-z>`, and the keys the table lists after the prefix.
    - A partial match on `<` is ignored: vim.js matches by string prefix, so any `g<…>` command (`g<CR>`, or the left-out `g<Up>`) makes `g<` partial.
    - Run only from normal mode with nothing pending and no macro recording. Results go to the developer console, with a notice giving the count.
    - Mappings from an earlier load of the vimrc stay in Vim (vimrc-support does not clear them), so they show up here until Obsidian restarts.

## Architecture

```
src/
    main.ts          plugin entry: settings, commands, editor extension
    vimrc.ts         vimrc parser → Mapping[] and exmap table
    labels.ts        label and group-name resolution
    builtins.ts      static built-in table
    keytree.ts       prefix tree per mode, lookup of next keys
    vim-bridge.ts    access to CodeMirrorAdapter.Vim, cm.state.vim, events, probing
    popup.ts         DOM rendering
    marks.ts         the marks list after ' and `
    mappings-modal.ts  Show all mappings
    verify.ts        comparison for Verify mappings
    settings.ts      settings tab
styles.css
manifest.json
```

- `vim-bridge.ts` is the only file that touches undocumented internals. On load it checks for `window.CodeMirrorAdapter.Vim`, `findKey` and `cm.state.vim.inputState`. If any is missing it shows one notice and disables the popup.
- Editors are reached through `registerEditorExtension` with a CM6 `ViewPlugin`. It attaches `vim-keypress` and `vim-command-done` listeners to `view.cm` once it exists, and detaches on destroy.
- The plugin does not depend on vimrc-support's load order. If vimrc-support is missing or disabled, show one notice and stay idle.

## Edge cases

- Count before a chord (`3<Space>f`, `10<Space>f`): strip the leading count, a run of digits whose first digit is `1`-`9`. A leading `0` is the `0` motion, not a count, so it is never stripped.
- Keys replayed by a mapping go through `Vim.handleKey` and fire no `vim-keypress`. If a mapping's target ends partway through another chord, no popup shows for it. Accepted for v1.
- Register before a chord (`"a`): no popup until the register is chosen.
- Commands that take any key (`<character>` and `<register>` in vim.js, e.g. `f`, `t`, `r`, `m`): no popup after them, since there is nothing to list. They still appear as entries in other lists (after `d`). Where a prefix also has listed keys (`[`), a "…" entry with the command's label comes last. Exception: `i` and `a` after an operator take any key in Vim too, but the popup lists only the known text objects.
- Marks: after `'` and `` ` `` the popup lists the marks set in the editor, each with its line number and line text: the editor's own marks (`vim.marks`, including `<` and `>`), `'` and `` ` `` from the jump list, and `.` for the last edit. A mapping that starts with the same keys wins over a mark of the same name. No popup when no mark is set. Off with the "Show marks" setting.
- Macro recording: no probing of `q`.
- Vim mode turned off in Obsidian settings: stay idle.
- Mobile: not a target; set `isDesktopOnly: true` for v1.

## Testing

- Unit tests (vitest) for `vimrc.ts`, `labels.ts`, `keytree.ts`, using a fixture copied from the real vimrc. Fixtures use synthetic content where possible.
- Manual checks in Obsidian:
    - `<Space>` shows the groups with names; `<Space>f` shows 18 entries (19 mappings, but `fn` is split into `nmap` and `vmap`).
    - `<Space>fn` is labelled "enew" in normal mode and "extract selection" in visual mode.
    - `d` then wait shows `s(`, `iq`, `il`, `ah` and built-in text objects.
    - Typing a full chord fast never flashes the popup.
    - Editing the vimrc updates the popup without reloading Obsidian.

## Milestones

1. **Spike**: `vim-bridge.ts` logs the pending chord and probe results in a live Obsidian. Confirms RESEARCH.md section 3.
2. **Core**: parser, key tree, labels, plain popup for normal mode.
3. **Modes and groups**: visual, operator-pending, insert; group names; built-in table.
4. **Polish**: settings, "Show all mappings" modal, "Verify mappings", styles.

## Install

Built with esbuild into `main.js`, `manifest.json`, `styles.css`. Copied or symlinked by the user into `<vault>/.obsidian/plugins/vim-which-key/`; the sandbox cannot write to the vault.
