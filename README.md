# Vim Which Key

An Obsidian plugin that shows the keys that can follow a pending Vim chord, like [which-key.nvim](https://github.com/folke/which-key.nvim). Press `<Space>` (or `g`, `z`, `[`, `d`, ...) and wait: a popup lists what comes next.

The mappings are read from the vimrc that [Vimrc Support](https://github.com/esm7/obsidian-vimrc-support) loads, so that plugin is required, along with Vim key bindings in Obsidian's settings. Desktop only.

## Install

- With [BRAT](https://github.com/TfTHacker/obsidian42-brat): add `twio142/obsidian-which-key`.
- By hand: download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/twio142/obsidian-which-key/releases/latest) into `<vault>/.obsidian/plugins/vim-which-key/`, then enable the plugin.

## What it shows

- Your mappings for the current mode: normal, visual, operator-pending (after `d`, `c`, `y`, ...) and insert (only chords that start with a special key, such as `<C-x>`).
- Vim's built-in commands under `g`, `z`, `[`, `]`, and the text objects after an operator. Turn them off in the settings.
- The marks that are set, after `'` and `` ` ``.
- Groups (keys that lead to more keys) first, in the accent color, then single keys.

## Labels

Each mapping is labelled from its target, in this order:

1. A `" wk:` comment in the vimrc (see below).
2. The name of the `exmap` it runs, split into words: `:prevListItem<CR>` → "prev list item".
3. The ex command: `:nohl<CR>` → ":nohl".
4. The raw keys it maps to.

Groups are named after the vimrc section that holds most of their mappings, or "+N keys". A section is an all-caps comment line such as `" FILE`.

To set a label or a group name yourself, add a comment to the vimrc, with the keys written as in the mapping:

```vim
" wk: <Space>ff find file
" wk: <Space>f +file
```

`<leader>` works in mappings, in `" wk:` comments and in the settings, and follows `let mapleader`.

## Settings

| Setting                                         | Default      |                                                                                                                        |
| ----------------------------------------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------- |
| Delay                                           | 300 ms       | How long to wait after a key before the popup shows.                                                                   |
| Layout                                          | Bottom panel | **Bottom panel**: across the bottom of the editor, in columns. **Corner list**: one column in the bottom right corner. |
| Show in visual / operator-pending / insert mode | on           |                                                                                                                        |
| Show marks                                      | on           | List the marks after `'` and `` ` ``.                                                                                  |
| Show Vim built-ins                              | on           |                                                                                                                        |
| Show details                                    | off          | Show the Obsidian command or ex command next to each label.                                                            |
| Prefixes to ignore                              | empty        | Comma separated chords that never show the popup, such as `i, a, <leader>x`.                                           |

## Commands

- **Show all mappings**: browse and filter every mapping for a mode.
- **Reload mappings**: re-read the vimrc. Edits to it are picked up automatically, so this is rarely needed.
- **Verify mappings**: compare the popup's table with what Vim actually accepts and log the differences to the developer console. Useful when a mapping seems missing.

## Styling

The popup uses the theme's colors and fonts. To change it in a CSS snippet, override these on `body`:

| Variable                 | Default                          |
| ------------------------ | -------------------------------- |
| `--vwk-background`       | the sidebars' background         |
| `--vwk-border`           | the theme's border color, faded  |
| `--vwk-column-max-width` | `24em` (bottom panel)            |
| `--vwk-column-gap`       | `var(--size-4-8)` (bottom panel) |
| `--vwk-corner-max-width` | `28em` (corner list)             |

The parts have classes for finer changes: `.vwk-popup`, `.vwk-header`, `.vwk-key`, `.vwk-arrow`, `.vwk-label`, `.vwk-group`.
