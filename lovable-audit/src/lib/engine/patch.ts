// Micro-patch engine: the model returns small search/replace blocks instead of
// whole files, so a change costs tokens in proportion to its size, not the file's.
// Pure and portable: no I/O, no framework imports.
//
// Block format (text outside blocks is ignored):
//   *** File: src/example.ts
//   <<<<<<< SEARCH
//   exact existing text (empty to create a new file)
//   =======
//   replacement text
//   >>>>>>> REPLACE

export type Edit = { path: string; search: string; replace: string };

export type PatchFailure =
  | "empty"
  | "malformed"
  | "too_many_edits"
  | "unsafe_path"
  | "file_missing"
  | "file_exists"
  | "search_not_found"
  | "search_ambiguous"
  | "no_change";

export type ParseResult = { ok: true; edits: Edit[] } | { ok: false; reason: PatchFailure; line: number };
export type ApplyResult =
  | { ok: true; changed: Map<string, string> }
  | { ok: false; reason: PatchFailure; editIndex: number; path: string };

export const MAX_EDITS = 40;

const FILE_MARK = "*** File: ";
const SEARCH_MARK = "<<<<<<< SEARCH";
const SPLIT_MARK = "=======";
const REPLACE_MARK = ">>>>>>> REPLACE";

// Paths a generated patch may never touch: repository metadata, secrets, and
// the database and generated-client folders that are managed outside the engine.
const PROTECTED_PREFIXES = [".git/", "drizzle/", "supabase/", "src/integrations/supabase/", "node_modules/"];

export function isSafePath(path: string): boolean {
  if (path.length === 0 || path.length > 300 || path !== path.trim()) return false;
  if (path.startsWith("/") || path.includes("\\") || path.includes("\0")) return false;
  const segments = path.split("/");
  for (const segment of segments) {
    if (segment === "" || segment === "." || segment === "..") return false;
    if (segment === ".git" || segment.startsWith(".env")) return false;
  }
  // Default deny: only documentation and bounded static presentation files.
  if (!/^(?:README\.md|docs\/[a-zA-Z0-9/_-]+\.md|public\/[a-zA-Z0-9/_-]+\.css)$/.test(path)) return false;
  if (/(?:blueprint|charter|policy|governance|security|acceptance|runbook)/i.test(path)) return false;
  return !PROTECTED_PREFIXES.some((prefix) => path.startsWith(prefix));
}

export function parsePatch(text: string): ParseResult {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const edits: Edit[] = [];
  let path: string | null = null;
  let state: "idle" | "search" | "replace" = "idle";
  let search: string[] = [];
  let replace: string[] = [];

  for (const [index, line] of lines.entries()) {
    if (state === "idle") {
      if (line.startsWith(FILE_MARK)) {
        // Models often close the marker line with a second "***"; it is not part of the path.
        path = line.slice(FILE_MARK.length).replace(/\s*\*+\s*$/, "").trim();
      } else if (line === SEARCH_MARK) {
        if (path === null) return { ok: false, reason: "malformed", line: index + 1 };
        state = "search";
        search = [];
        replace = [];
      }
    } else if (state === "search") {
      if (line === SPLIT_MARK) state = "replace";
      else search.push(line);
    } else if (line === REPLACE_MARK) {
      if (path === null) return { ok: false, reason: "malformed", line: index + 1 };
      edits.push({ path, search: search.join("\n"), replace: replace.join("\n") });
      if (edits.length > MAX_EDITS) return { ok: false, reason: "too_many_edits", line: index + 1 };
      state = "idle";
    } else {
      replace.push(line);
    }
  }

  if (state !== "idle") return { ok: false, reason: "malformed", line: lines.length };
  if (edits.length === 0) return { ok: false, reason: "empty", line: lines.length };
  return { ok: true, edits };
}

/**
 * Applies every edit or none. A search text must occur exactly once, so an
 * edit can never land in the wrong place; anything else is refused.
 */
export function applyEdits(files: ReadonlyMap<string, string>, edits: readonly Edit[]): ApplyResult {
  const changed = new Map<string, string>();

  for (const [editIndex, edit] of edits.entries()) {
    const refuse = (reason: PatchFailure): ApplyResult => ({ ok: false, reason, editIndex, path: edit.path });
    if (!isSafePath(edit.path)) return refuse("unsafe_path");

    const current = changed.has(edit.path) ? changed.get(edit.path) : files.get(edit.path);
    if (edit.search === "") {
      if (current !== undefined) return refuse("file_exists");
      changed.set(edit.path, edit.replace);
      continue;
    }
    if (current === undefined) return refuse("file_missing");
    if (edit.search === edit.replace) return refuse("no_change");

    const first = current.indexOf(edit.search);
    if (first === -1) return refuse("search_not_found");
    if (current.indexOf(edit.search, first + 1) !== -1) return refuse("search_ambiguous");

    changed.set(edit.path, current.slice(0, first) + edit.replace + current.slice(first + edit.search.length));
  }

  return { ok: true, changed };
}

/** Writes edits back in the block format, so stored patches contain blocks only. */
export function formatPatch(edits: readonly Edit[]): string {
  return edits
    .map((edit) =>
      [FILE_MARK + edit.path, SEARCH_MARK, ...(edit.search === "" ? [] : [edit.search]), SPLIT_MARK, edit.replace, REPLACE_MARK].join("\n"),
    )
    .join("\n");
}