export interface Settings {
  delay: number;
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
  showVisual: true,
  showOperatorPending: true,
  showInsert: true,
  showMarks: true,
  showBuiltins: true,
  showDetail: false,
  ignorePrefixes: "",
};
