/**
 * The only module that touches undocumented internals: Obsidian's Vim (CodeMirrorAdapter.Vim),
 * per-editor Vim state, app.plugins, app.commands and the vault's "raw" event.
 * Shapes checked live on Obsidian 1.15.1.
 */
import type { App, EventRef } from "obsidian";
import type { EditorView } from "@codemirror/view";
import { stripCount, type Mode } from "./keytree";

export const VIMRC_SUPPORT_ID = "obsidian-vimrc-support";
export const DEFAULT_VIMRC = ".obsidian.vimrc";

export interface VimInputState {
  keyBuffer: string[];
  /** Operator name, e.g. "delete" (not the key). */
  operator?: string | null;
  registerName?: string | null;
}

interface Bookmark {
  find(): { line: number; ch: number } | undefined | null;
}

export interface VimState {
  inputState: VimInputState;
  /** Marks set in this editor, by name (`a`, `A`, `0`, `<`, `>`). */
  marks?: Record<string, Bookmark | undefined>;
  insertMode: boolean;
  visualMode: boolean;
  expectLiteralNext?: boolean;
}

/** The CodeMirror 5 style adapter at `EditorView.cm`. */
export interface VimCm {
  state: { vim?: VimState };
  getLine?(line: number): string | undefined;
  getLastEditEnd?(): { line: number; ch: number } | undefined | null;
  on(event: string, handler: (...args: unknown[]) => void): void;
  off(event: string, handler: (...args: unknown[]) => void): void;
}

interface VimApi {
  findKey: (cm: VimCm, key: string, origin?: string) => unknown;
  handleKey: (cm: VimCm, key: string, origin?: string) => unknown;
  getVimGlobalState_?: () => {
    jumpList?: { find?(cm: VimCm, offset: number): { line: number; ch: number } | undefined | null };
    macroModeState?: { isRecording?: boolean };
  };
}

export const VIM_KEYPRESS = "vim-keypress";
export const VIM_COMMAND_DONE = "vim-command-done";
export const VIM_MODE_CHANGE = "vim-mode-change";

function getVimApi(): VimApi | undefined {
  return (window as unknown as { CodeMirrorAdapter?: { Vim?: VimApi } }).CodeMirrorAdapter?.Vim;
}

/** Returns a reason if the Vim API this plugin relies on is missing. */
export function checkVimApi(): string | undefined {
  const vim = getVimApi();
  if (!vim) return "CodeMirrorAdapter.Vim was not found";
  if (typeof vim.findKey !== "function") return "Vim.findKey was not found";
  return undefined;
}

export function getCm(view: EditorView): VimCm | undefined {
  const cm = (view as unknown as { cm?: VimCm }).cm;
  return cm && typeof cm.on === "function" ? cm : undefined;
}

/** Returns a reason if the editor's Vim state does not have the expected shape. Undefined state is fine (Vim not started). */
export function checkVimState(cm: VimCm): string | undefined {
  const vim = cm.state.vim;
  if (!vim) return undefined;
  if (!vim.inputState || !Array.isArray(vim.inputState.keyBuffer)) return "cm.state.vim.inputState.keyBuffer was not found";
  return undefined;
}

export interface Pending {
  mode: Mode;
  /** The chord to look up: keyBuffer minus any count. Never includes the operator. */
  keys: string[];
  /** Operator name if one is pending. */
  operator: string | null;
  /** Length of the raw keyBuffer, count included. */
  bufferLength: number;
}

export function readPending(cm: VimCm): Pending | undefined {
  const vim = cm.state.vim;
  const input = vim?.inputState;
  if (!vim || !input || !Array.isArray(input.keyBuffer)) return undefined;
  const operator = input.operator ?? null;
  const mode: Mode = vim.insertMode ? "insert" : vim.visualMode ? "visual" : operator ? "operatorPending" : "normal";
  // In insert mode digits are typed text, not a count.
  const keys = mode === "insert" ? [...input.keyBuffer] : stripCount(input.keyBuffer);
  return { mode, keys, operator, bufferLength: input.keyBuffer.length };
}

export type ProbeResult = "none" | "partial" | "full";

/** Returns a reason the editor cannot be probed now, or undefined. */
export function probeProblem(cm: VimCm): string | undefined {
  const vim = cm.state.vim;
  if (!vim) return "Vim has not started in this editor";
  if (vim.insertMode || vim.visualMode) return "Run it from normal mode";
  if (vim.inputState.keyBuffer.length || vim.inputState.operator) return "Finish the pending command first";
  if (safe(() => getVimApi()?.getVimGlobalState_?.().macroModeState?.isRecording)) return "Stop recording the macro first";
  return undefined;
}

/**
 * Asks Vim how it would classify `prefix` followed by each candidate, without running anything:
 * swaps in a fresh input state, feeds the keys to `findKey` and reads what is left. A replaced
 * input state means no match, an emptied key buffer a full match. Everything is restored after.
 * Returns undefined if `prefix` itself is not a partial match. Each no-match fires vim-command-done.
 */
export function probeKeys(cm: VimCm, prefix: readonly string[], candidates: Iterable<string>, visual: boolean): Map<string, ProbeResult> | undefined {
  const api = getVimApi();
  const vim = cm.state.vim;
  if (!api || !vim) return undefined;
  const saved = { inputState: vim.inputState, expectLiteralNext: vim.expectLiteralNext, visualMode: vim.visualMode };
  const InputState = (saved.inputState as object).constructor as new () => VimInputState;

  const feed = (keys: readonly string[]): ProbeResult => {
    const fresh = new InputState();
    vim.inputState = fresh;
    vim.expectLiteralNext = false;
    for (const key of keys) {
      api.findKey(cm, key, "mapping");
      if (vim.inputState !== fresh) return "none";
    }
    return fresh.keyBuffer.length ? "partial" : "full";
  };

  try {
    vim.visualMode = visual;
    if (feed(prefix) !== "partial") return undefined;
    const results = new Map<string, ProbeResult>();
    for (const key of candidates) results.set(key, feed([...prefix, key]));
    return results;
  } finally {
    vim.inputState = saved.inputState;
    vim.expectLiteralNext = saved.expectLiteralNext;
    vim.visualMode = saved.visualMode;
  }
}

export interface MarkInfo {
  name: string;
  /** 0-based line number. */
  line: number;
  text: string;
}

/**
 * The marks `'` and `` ` `` can jump to, as vim.js resolves them: the editor's own marks,
 * `'`/`` ` `` from the jump list and `.` from the last edit.
 */
export function readMarks(cm: VimCm): MarkInfo[] {
  const found: [string, { line: number } | undefined | null][] = [];
  for (const [name, mark] of Object.entries(cm.state.vim?.marks ?? {})) found.push([name, safe(() => mark?.find())]);
  const previous = safe(() => getVimApi()?.getVimGlobalState_?.().jumpList?.find?.(cm, -1));
  found.push(["'", previous], ["`", previous]);
  found.push([".", safe(() => cm.getLastEditEnd?.())]);

  const marks: MarkInfo[] = [];
  for (const [name, pos] of found) {
    if (!pos || typeof pos.line !== "number") continue;
    marks.push({ name, line: pos.line, text: safe(() => cm.getLine?.(pos.line)) ?? "" });
  }
  return marks;
}

function safe<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

interface PluginsInternal {
  plugins: Record<string, { settings?: { vimrcFileName?: string } } | undefined>;
  enabledPlugins: Set<string>;
}

function plugins(app: App): PluginsInternal | undefined {
  return (app as unknown as { plugins?: PluginsInternal }).plugins;
}

/** Path of the vimrc that vimrc-support loads, or undefined if vimrc-support is not enabled. */
export function getVimrcPath(app: App): string | undefined {
  const p = plugins(app);
  if (!p?.enabledPlugins.has(VIMRC_SUPPORT_ID)) return undefined;
  return p.plugins[VIMRC_SUPPORT_ID]?.settings?.vimrcFileName || DEFAULT_VIMRC;
}

export function getCommandName(app: App, id: string): string | undefined {
  return (app as unknown as { commands?: { commands: Record<string, { name?: string } | undefined> } }).commands?.commands[id]?.name;
}

/**
 * Fires for every file change, including files the vault does not index
 * (dotfiles such as `.obsidian.vimrc` and anything under `.obsidian/`).
 */
export function onRawChange(app: App, handler: (path: string) => void): EventRef {
  const vault = app.vault as unknown as { on(name: "raw", cb: (path: string) => void): EventRef };
  return vault.on("raw", handler);
}
