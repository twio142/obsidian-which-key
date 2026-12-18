import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseVimrc, type Vimrc } from "../src/vimrc";

export const FIXTURE = readFileSync(fileURLToPath(new URL("./fixtures/sample.vimrc", import.meta.url)), "utf8");

export const SOURCED: Record<string, string> = {
  "extra.vimrc": ["map <Space>fE :save<cr>", "source nested.vimrc"].join("\n"),
  "nested.vimrc": "map <Space>fZ :save<cr>",
};

export function parseFixture(): Promise<Vimrc> {
  return parseVimrc(FIXTURE, { readFile: async (p) => SOURCED[p] });
}

export const COMMAND_NAMES: Record<string, string> = {
  "file-explorer:new-file": "Create new note",
  "note-composer:extract": "Note composer: Extract current selection",
};
