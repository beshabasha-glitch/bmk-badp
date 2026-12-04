// Draft step: objective -> a small patch that applies cleanly to the real source.
// Portable: the model, the file listing and the file reader are passed in, so
// this runs unchanged outside this app.
//
// Token discipline: the model first sees only file paths and names the few
// files it needs; it then sees those files (capped) and answers with
// search/replace blocks. A refused patch gets exactly one repair attempt.
import { applyEdits, formatPatch, isSafePath, parsePatch, type Edit } from "./patch";

export type ModelRequest = { system: string; user: string; maxOutputTokens: number };
export type ModelReply =
  | {
      ok: true;
      text: string;
      provider: string;
      model: string;
      inputTokens: number | null;
      outputTokens: number | null;
    }
  | { ok: false; reason: string };

export type DraftDeps = {
  complete: (request: ModelRequest) => Promise<ModelReply>;
  /** Every file path in the source, or null when the source cannot be read. */
  listPaths: () => Promise<string[] | null>;
  /** Full text of one file, or null when it cannot be read as text. */
  readFile: (path: string) => Promise<string | null>;
};

export type DraftResult = {
  outcome: "applies" | "refused";
  /** Why a draft was refused; null when it applies. */
  reason: string | null;
  patch: string;
  files: string[];
  provider: string | null;
  model: string | null;
  modelCalls: number;
  inputTokens: number | null;
  outputTokens: number | null;
};

export const MAX_CONTEXT_FILES = 4;
export const MAX_FILE_CHARS = 5000;
export const MAX_CONTEXT_CHARS = 14000;
export const MAX_PATHS_CHARS = 6000;
export const MAX_PATCH_CHARS = 40000;
const MAX_EXTRA_READS = 3;

const SKIPPED = /\.(png|jpe?g|gif|ico|webp|avif|pdf|zip|gz|woff2?|ttf|eot|mp[34]|lock|map|snap)$|(^|\/)(package-lock\.json|pnpm-lock\.yaml|bun\.lockb)$/i;

const SELECT_SYSTEM =
  "You choose which files a code change needs. Reply with at most 4 paths from the list, one per line, nothing else. " +
  "Choose the files that must be edited, or that show the conventions a new file must follow.";

const DRAFT_SYSTEM = [
  "You change code by returning edit blocks only: no prose, no code fences.",
  "One block per edit:",
  "*** File: path/to/file",
  "<<<<<<< SEARCH",
  "exact existing lines",
  "=======",
  "replacement lines",
  ">>>>>>> REPLACE",
  "Rules: SEARCH is copied character for character from the file shown and must occur exactly once in that file; keep it short.",
  "To create a new file leave SEARCH empty. Make the smallest change that meets the objective.",
  "Edit only files shown, or create new files.",
].join("\n");

function depth(path: string): number {
  return path.split("/").length;
}

/** Paths the model may see: safe, textual, shallow first, cut to the size limit. */
export function visiblePaths(paths: readonly string[]): string[] {
  const usable = paths.filter((path) => isSafePath(path) && !SKIPPED.test(path));
  usable.sort((a, b) => depth(a) - depth(b) || a.localeCompare(b));
  const shown: string[] = [];
  let used = 0;
  for (const path of usable) {
    used += path.length + 1;
    if (used > MAX_PATHS_CHARS) break;
    shown.push(path);
  }
  return shown;
}

/** Existing files the objective names outright (longest first): these need no selection call. */
export function mentionedPaths(objective: string, paths: readonly string[]): string[] {
  const named: string[] = [];
  const usable = paths.filter((path) => isSafePath(path) && !SKIPPED.test(path)).sort((a, b) => b.length - a.length);
  for (const path of usable) {
    const pattern = new RegExp(`(^|[^\\w./-])${path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w/-])`);
    if (pattern.test(objective)) named.push(path);
    if (named.length === MAX_CONTEXT_FILES) break;
  }
  return named;
}

/** Reads the model's file choice, keeping only real paths. */
export function parseSelection(text: string, known: ReadonlySet<string>): string[] {
  const picked: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const path = line.replace(/^[\s\-*\d.)]+/, "").replace(/[`"']/g, "").trim();
    if (known.has(path) && !picked.includes(path)) picked.push(path);
    if (picked.length === MAX_CONTEXT_FILES) break;
  }
  return picked;
}

type Check = { ok: true; edits: Edit[] } | { ok: false; reason: string; detail: string };

export async function draftPatch(objective: string, deps: DraftDeps): Promise<DraftResult> {
  const result: DraftResult = {
    outcome: "refused",
    reason: null,
    patch: "",
    files: [],
    provider: null,
    model: null,
    modelCalls: 0,
    inputTokens: null,
    outputTokens: null,
  };
  const refuse = (reason: string): DraftResult => ({ ...result, outcome: "refused", reason });

  const ask = async (request: ModelRequest): Promise<string | null> => {
    result.modelCalls += 1;
    const reply = await deps.complete(request);
    if (!reply.ok) {
      result.reason = reply.reason === "over_budget" || reply.reason === "rate_limited" ? reply.reason : "model_unavailable";
      return null;
    }
    result.provider = reply.provider;
    result.model = reply.model;
    if (reply.inputTokens !== null) result.inputTokens = (result.inputTokens ?? 0) + reply.inputTokens;
    if (reply.outputTokens !== null) result.outputTokens = (result.outputTokens ?? 0) + reply.outputTokens;
    return reply.text;
  };

  const allPaths = await deps.listPaths();
  if (allPaths === null) return refuse("source_unavailable");
  const shown = visiblePaths(allPaths);
  const known = new Set(shown);

  // Files the objective names are used as they are; the model is asked to choose only when it names none.
  let chosen = mentionedPaths(objective, allPaths);
  if (chosen.length === 0) {
    const selection = await ask({
      system: SELECT_SYSTEM,
      user: `Objective:\n${objective}\n\nFiles:\n${shown.join("\n")}`,
      maxOutputTokens: 400,
    });
    if (selection === null) return refuse(result.reason ?? "model_unavailable");
    chosen = parseSelection(selection, known);
  }

  const files = new Map<string, string>();
  const sections: string[] = [];
  let used = 0;
  for (const path of chosen) {
    const content = await deps.readFile(path);
    if (content === null) continue;
    files.set(path, content);
    const room = Math.min(MAX_FILE_CHARS, MAX_CONTEXT_CHARS - used);
    if (room <= 0) continue;
    const view = content.length > room ? `${content.slice(0, room)}\n[... file continues, not shown]` : content;
    used += view.length;
    sections.push(`--- ${path} ---\n${view}`);
  }
  if (chosen.length > 0 && files.size === 0) return refuse("source_unavailable");

  // No existing file is involved (a task that only adds a file): the draft continues without file context.
  const context = sections.length > 0 ? sections.join("\n\n") : "(no existing file was selected; create new files only)";
  const baseUser = `Objective:\n${objective}\n\nFiles:\n${context}`;
  let extraReads = 0;

  const check = async (text: string): Promise<Check> => {
    const parsed = parsePatch(text);
    if (!parsed.ok) return { ok: false, reason: parsed.reason, detail: `${parsed.reason} near line ${parsed.line}` };
    // A file the model edits without having seen it is read now, so the check runs against the real text.
    for (const edit of parsed.edits) {
      if (files.has(edit.path) || !allPaths.includes(edit.path) || extraReads >= MAX_EXTRA_READS) continue;
      extraReads += 1;
      const content = await deps.readFile(edit.path);
      if (content !== null) files.set(edit.path, content);
    }
    const applied = applyEdits(files, parsed.edits);
    if (!applied.ok) {
      return {
        ok: false,
        reason: applied.reason,
        detail: `${applied.reason} in edit ${applied.editIndex + 1} (${applied.path})`,
      };
    }
    return { ok: true, edits: parsed.edits };
  };

  const first = await ask({ system: DRAFT_SYSTEM, user: baseUser, maxOutputTokens: 1500 });
  if (first === null) return refuse(result.reason ?? "model_unavailable");
  let answer = first;
  let checked = await check(answer);

  if (!checked.ok) {
    const repaired = await ask({
      system: DRAFT_SYSTEM,
      user: `${baseUser}\n\nYour previous answer:\n${answer.slice(0, 3000)}\n\nIt was refused: ${checked.detail}. Return corrected blocks only.`,
      maxOutputTokens: 1500,
    });
    if (repaired === null) return { ...refuse(checked.reason), patch: answer.slice(0, MAX_PATCH_CHARS) };
    answer = repaired;
    checked = await check(answer);
  }

  if (!checked.ok) return { ...refuse(checked.reason), patch: answer.slice(0, MAX_PATCH_CHARS) };
  const patch = formatPatch(checked.edits);
  if (patch.length > MAX_PATCH_CHARS) return refuse("too_large");
  return {
    ...result,
    outcome: "applies",
    reason: null,
    patch,
    files: [...new Set(checked.edits.map((edit) => edit.path))],
  };
}