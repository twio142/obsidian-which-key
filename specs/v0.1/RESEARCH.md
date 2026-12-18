# Research: which-key for Obsidian vim mode

Date: 2026-12-18. Checked against Obsidian 1.15.1 and obsidian-vimrc-support 0.10.2 (the copy installed in the vault, updated 2026-12-18).

## Verdict

Feasible. Every hook we need exists. One part needs a workaround: Vim's mapping table is private, so the plugin reads the vimrc file itself.

## Summary

| Question | Answer |
| --- | --- |
| Can we detect a half-typed chord? | Yes, via the `vim-keypress` event and `inputState.keyBuffer` |
| Can we read Vim's mapping table? | No, it is a private variable; we parse the vimrc instead |
| Can we label mappings? | Yes, 220 of 221 mappings point to a named `exmap` |
| Can we name groups? | Yes, from the vimrc's section comments |
| Which modes work? | Normal, visual, operator-pending, insert `<C-x>` |
| Does something already exist? | No plugin covers arbitrary vimrc prefixes |
| Main risk | Relies on undocumented internals, like vimrc-support does |

## 1. Obsidian's Vim engine

- Obsidian does **not** use upstream `@replit/codemirror-vim`. It ships its own `vim.js` inside `obsidian.asar`, a CodeMirror 5 port based on CodeMirror commit `793c9e6` (2021-12-04).
- The API object is `window.CodeMirrorAdapter.Vim`. vimrc-support reaches it the same way.
- The per-editor adapter is `markdownView.editMode.editor.cm.cm` (a CM6 `EditorView` has a `.cm` property).
- Per-editor state lives at `cm.state.vim`:
    - `inputState.keyBuffer`: array of keys typed so far in a pending chord, e.g. `["<Space>", "f"]`
    - `inputState.operator`: name of the pending operator (`delete`, not `d`), which means operator-pending mode. Keys typed after the operator go into `keyBuffer` without it.
    - `visualMode`, `insertMode`: current mode

## 2. Detecting a pending chord

- The CM6 adapter's key handler fires `vim-keypress` with the key name for **every key Vim accepts**, including keys that only partly match a mapping.
- `vim-command-done` fires whenever the input state is cleared: command run, no match, or `<Esc>`.
- Keys replayed by a mapping (`doKeyToKey`) go through `Vim.handleKey` directly and do **not** fire `vim-keypress`.
- Timeouts:
    - Normal and visual mode: a partial match waits **forever**. There is no `timeoutlen`.
    - Insert mode: a partial match of plain characters (e.g. `jh`) times out after `insertModeEscKeysTimeout` (200 ms) and the characters are typed. A partial match starting with a special key such as `<C-x>` waits.
- A count before a chord (`3<Space>f`) appears in `keyBuffer` as leading digits, also after an operator (`d2s` → `["2", "s"]`). `findKey` treats a run of digits as a count only if it starts with `1`-`9`.

## 3. Reading the mappings

### Vim's table is private

- Mappings are stored in `defaultKeymap`, a local variable inside `initVimMode()`. User mappings are `unshift`ed to the front; a later mapping wins.
- No exposed function returns it. `Vim._mapCommand` is exposed but the `:map` ex command calls the private copy, so wrapping it catches nothing.
- `Vim.mapclear(ctx)` re-adds surviving mappings through `this._mapCommand`, so it could be used to read the table. Rejected: it rebuilds the user's mappings and an error midway would lose them.

### vimrc-support's `customVimKeybinds` is not enough

`app.plugins.plugins['obsidian-vimrc-support'].customVimKeybinds` is `{ "<lhs>": true }`, built for the status-bar chord display.

- Stores the keys only, not the target, so there is nothing to label.
- Stores no mode.
- Records only `map`, `nmap`, `noremap` lines, so it misses the 61 `vmap`/`omap`/`imap`/`nnoremap`/`unmap` lines in this vimrc.
- Also records `nunmap`/`vunmap`/`iunmap` lines, so removed keys look mapped.

### Chosen approach: parse the vimrc

- Path: `app.plugins.plugins['obsidian-vimrc-support'].settings.vimrcFileName` (here `.obsidian/.vimrc`).
- vimrc-support feeds the file to `Vim.handleEx` line by line, skipping blank lines and lines starting with `"`.
- New in the 2026-12-18 update: `let mapleader = "x"` lines are consumed by vimrc-support, and `<leader>` in mapping lines is replaced before the line reaches Vim. Default leader is `\`. The current value is `plugin.leaderKey`.
- Rules to copy from `vim.js`:

| Command | Context stored | Applies in |
| --- | --- | --- |
| `map`, `noremap` | none | normal, visual, operator-pending (never insert) |
| `nmap`, `nnoremap` | `normal` | normal |
| `vmap`, `vnoremap` | `visual` | visual |
| `omap`, `onoremap` | `operatorPending` | operator-pending |
| `imap`, `inoremap` | `insert` | insert |

- `unmap lhs` removes only an entry whose context is exactly none. `nunmap`/`vunmap`/`iunmap` (defined by vimrc-support) remove only entries with that context.
- Matching is exact string comparison on the key notation (`<Space>`, `<C-d>`), so the vimrc spelling is the runtime spelling.

### Optional cross-check: probing

`Vim.findKey(cm, key, 'mapping')` classifies a key sequence without running it. Swap in a fresh `InputState`, feed the prefix plus one candidate key, read the result, restore the original state.

| After probing | Meaning |
| --- | --- |
| `cm.state.vim.inputState` was replaced | no match |
| same object, `keyBuffer` empty | full match (a command) |
| same object, `keyBuffer` not empty | partial match (a group) |

- This also reveals Vim's built-in commands and anything mapped from code.
- Side effects: each "no match" fires `vim-command-done`; `vim.expectLiteralNext` must be saved and restored; skip `q` while a macro is recording. Pass origin `'mapping'` so probed keys are not logged into a macro.
- `findKey` only returns a function for a full match; it never runs the command.
- In insert mode a partial match of plain characters starts the `insertModeEscKeysTimeout` timer and writes to `changeQueue`, so never probe there.
- The fresh state is `new (cm.state.vim.inputState.constructor)()`. Set its `operator` to probe operator-pending mode.

Tested 2026-12-18 in the live app, 128 candidate keys per prefix (printable ASCII, `<Space>`, `<CR>`, `<Tab>`, `<BS>`, `<C-a>`-`<C-z>`); state restored afterwards:

| Prefix | Full | Partial |
| --- | --- | --- |
| `<Space>` | 0 | 13 (`a b c d f h l m p s t u w`) |
| `<Space>f` | 18 | 0 |
| `S` | 20 | 0 |
| `g` | 32 | 2 (`<`, `c`) |
| operator `delete`, empty chord | 55 | 25 |
| operator `delete`, `s` | 14 | 0 |
| operator `delete`, `i` | 96 | 0 |

- `<Space>f` has 19 mapping lines but 18 keys per mode: `fn` is `nmap` and `vmap`.
- After an operator, `i` and `a` match every key, because Vim's text objects are `i<character>`. Probing cannot list text objects; they come from the tables.

## 4. Labels

Coverage in the current vimrc (221 mappings, 186 exmaps):

| Mapping target | Count | Label source |
| --- | --- | --- |
| `:name<cr>` → `exmap … jsfile` | 107 | exmap name |
| `:name<cr>` → `exmap … obcommand` | 72 | exmap name, or Obsidian command name |
| key-to-key (`H` → `^`) | 21 | raw target |
| `:name<cr>` → `exmap … surround` | 18 | exmap name |
| `:name<cr>` → `exmap … jscommand` | 2 | exmap name |
| `:nohl<cr>` (built-in ex command) | 1 | raw target |

- Exmap names are descriptive camelCase (`prevListItem`), so splitting them gives readable labels.
- Obsidian command names come from `app.commands.commands[id].name`.

## 5. Group names

Section comments (`" FILE`, `" LIST`, ...) line up with `<Space>` prefixes:

| Prefix | Majority section |
| --- | --- |
| `<Space>f` | FILE (19/19) |
| `<Space>l` | LIST (10/11) |
| `<Space>h` | HEADING (10/10) |
| `<Space>w` | WINDOW (7/7) |
| `<Space>t` | STYLE (8/8) |
| `<Space>u` | URL (9/9) |
| `<Space>m` | MISC (8/8) |
| `<Space>p` | PROJECT (6/6) |
| `<Space>s` | SEARCH (5/5) |
| `<Space>a` | AI (3/3) |
| `<Space>c`, `<Space>d`, `<Space>b` | too few to infer |

Other prefixes in use: `S` (20), `s` (14, operator-pending), `\` (12), `[` (9), `]` (8), `i`/`a` (text objects), `z`, `g`, `<C-x>` (insert).

## 6. Same keys, different modes

These need a mode-aware lookup: `s`, `\p`, `<Space>fn`, `<Space>ll`, `il`, `al`, `ah`, `ih`, `iq`, `aq`, `Q`, `C`, `(`, `)`.

## 7. Plugin lifecycle

- vimrc-support loads the vimrc on the first `active-leaf-change` and sets `Vim.loadedVimrc = true`.
- Lazy Plugins loads vimrc-support at startup ("instant"); the new plugin should be set the same way.
- `registerEditorExtension` with a CM6 `ViewPlugin` sees every editor, including splits and popout windows. `view.cm` may not exist when the extension is constructed, so attach lazily.

## 8. Prior art

| Plugin | Why it does not fit |
| --- | --- |
| [Vim Layer](https://community.obsidian.md/plugins/vim-layer) | Hints only after `g`, `z`, `[`, `]`. Replaces vimrc-support and drops `jsfile`, `jscommand`, `sendkeys`, `surround` (127 of the 221 mappings here). |
| [Neokeys](https://community.obsidian.md/plugins/neokeys) | Which-key style menu, but from its own config, not the vimrc |
| [Vim Commands](https://community.obsidian.md/plugins/vim-commands) | Own mapping file, no hint popup found |
| [Leader Hotkeys](https://community.obsidian.md/plugins/leader-hotkeys-obsidian) | Own leader config, not vim mode |

## 9. Risks

- `cm.state.vim`, `inputState`, `findKey` and `window.CodeMirrorAdapter` are undocumented and could change in any Obsidian update. vimrc-support depends on the same internals.
- vimrc-support was rewritten in place on 2026-12-18 (49 KB → 193 KB, same version number). Its parsing rules may keep changing.

## 10. Testing in a live Obsidian with the CLI

The Obsidian CLI (`obsidian`, shipped in `Obsidian.app/Contents/MacOS/obsidian-cli`) is available. Its `eval` command evaluates a JavaScript **expression** inside the running app and prints the result (`return` at top level is a syntax error):

```sh
obsidian eval code="app.plugins.plugins['obsidian-vimrc-support'].settings.vimrcFileName"
```

For several statements or `await`, wrap them in an async IIFE; the promise is awaited:

```sh
obsidian eval code="(async () => { const x = await Promise.resolve(41); return x + 1; })()"
```

This makes every runtime check scriptable (the table writes checks as bodies; wrap them as above):

| Check | How |
| --- | --- |
| Vim API exists | `return typeof CodeMirrorAdapter?.Vim?.findKey` |
| Editor state shape | `return Object.keys(app.workspace.activeEditor.editor.cm.cm.state.vim.inputState)` |
| Probe a prefix | run the probe from section 3 for `['<Space>', 'f']` and return the result |
| Pending chord tracking | feed keys with `Vim.handleKey(cm, key, 'user')`, then return `inputState.keyBuffer` |
| `vim-keypress` firing | dispatch synthetic `keydown` events on `editor.cm.contentDOM` and collect events in a listener |
| Plugin loaded | `return !!app.plugins.plugins['vim-which-key']` |
| Reload after a build | `await app.plugins.disablePlugin('vim-which-key'); await app.plugins.enablePlugin('vim-which-key')` |

Notes:

- `Vim.handleKey` skips the CM6 adapter, so it does not fire `vim-keypress`. Only the synthetic `keydown` route tests the event path.
- Checks need a Markdown note open in an editor; open one first with `app.workspace.openLinkText(path, '')`.

Results, 2026-12-18:

| Check | Result |
| --- | --- |
| Vim API exists | `findKey` is a function |
| Editor state shape | `inputState` has `keyBuffer`, `operator`, `prefixRepeat`, `motionRepeat`, `registerName`, ...; `cm.state.vim` has `insertMode`, `visualMode`, `expectLiteralNext` |
| vimrc-support | `vimrcFileName` is `.obsidian/.vimrc`, `leaderKey` is `\`, `Vim.loadedVimrc` is true |
| Pending chord tracking | as described in section 2 |
| Probe | works, see section 3 |
| `vim-keypress` firing | synthetic `keydown` for Space, `f`, Escape gave `vim-keypress <Space>`, `vim-keypress f`, buffer `["<Space>", "f"]`, then `vim-command-done` and an empty buffer |

## 11. Open items

- None.
