// Server-only GitHub writes: open a pull request from a stored patch and merge it.
// Used only on the owner's click; the key is read by the caller from process.env.
import { applyEdits, parsePatch } from "./engine/patch";

export type GithubFailure = "github_refused" | "github_forbidden" | "checks_failed" | "checks_pending" | "stale";
export type GithubResult<T> = { ok: true; data: T } | { ok: false; reason: GithubFailure };
export type CheckRun = { status: string; conclusion: string | null };

const PASSING = new Set(["success"]);

/** A pull request is merged only when no check is still running and none failed. */
export function mergeDecision(runs: readonly CheckRun[]): "merge" | "checks_pending" | "checks_failed" {
  if (runs.length === 0) return "checks_pending";
  if (runs.some((run) => run.status !== "completed")) return "checks_pending";
  if (runs.some((run) => run.conclusion === null || !PASSING.has(run.conclusion))) return "checks_failed";
  return "merge";
}

type Reply = { status: number; body: Record<string, unknown> | unknown[] | null };

function client(repository: string, token: string, fetchFn: typeof fetch) {
  return async (method: string, path: string, payload?: unknown): Promise<Reply> => {
    const response = await fetchFn(`https://api.github.com/repos/${repository}${path}`, {
      method,
      headers: {
        "User-Agent": "badp-control-plane",
        "X-GitHub-Api-Version": "2022-11-28",
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        ...(payload === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
      signal: AbortSignal.timeout(20_000),
    });
    const body: unknown = await response.json().catch(() => null);
    return { status: response.status, body: typeof body === "object" ? (body as Reply["body"]) : null };
  };
}

function field(body: Reply["body"], key: string): unknown {
  return body !== null && !Array.isArray(body) ? body[key] : undefined;
}

const refused = (step: string, status: number): { ok: false; reason: GithubFailure } => {
  console.error(`[badp] GitHub refused ${step}: ${status}`);
  // 401/403: the saved key is not allowed to write here (a fine-grained key needs Contents and Pull requests: read and write).
  return { ok: false, reason: status === 401 || status === 403 ? "github_forbidden" : "github_refused" };
};

export async function openPullRequest(
  input: { repository: string; baseCommit: string; patch: string; branch: string; title: string; body: string },
  token: string,
  fetchFn: typeof fetch = fetch,
): Promise<GithubResult<{ number: number }>> {
  const parsed = parsePatch(input.patch);
  if (!parsed.ok) return { ok: false, reason: "stale" };

  // Re-apply the stored patch to the exact commit it was drafted against.
  const files = new Map<string, string>();
  for (const path of new Set(parsed.edits.map((edit) => edit.path))) {
    const encoded = path.split("/").map(encodeURIComponent).join("/");
    const response = await fetchFn(
      `https://raw.githubusercontent.com/${input.repository}/${input.baseCommit}/${encoded}`,
      { headers: { "User-Agent": "badp-control-plane", Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000) },
    );
    if (response.ok) files.set(path, await response.text());
    else if (response.status !== 404) return refused("file read", response.status);
  }
  const applied = applyEdits(files, parsed.edits);
  if (!applied.ok) return { ok: false, reason: "stale" };

  const call = client(input.repository, token, fetchFn);
  const repo = await call("GET", "");
  const base = field(repo.body, "default_branch");
  if (repo.status !== 200 || typeof base !== "string") return refused("repository read", repo.status);

  const commit = await call("GET", `/git/commits/${input.baseCommit}`);
  const baseTree = field(commit.body, "tree");
  const baseTreeSha = typeof baseTree === "object" && baseTree !== null ? (baseTree as Record<string, unknown>)["sha"] : undefined;
  if (commit.status !== 200 || typeof baseTreeSha !== "string") return refused("commit read", commit.status);

  const tree = await call("POST", "/git/trees", {
    base_tree: baseTreeSha,
    tree: [...applied.changed].map(([path, content]) => ({ path, mode: "100644", type: "blob", content })),
  });
  const treeSha = field(tree.body, "sha");
  if (tree.status !== 201 || typeof treeSha !== "string") return refused("tree write", tree.status);

  const created = await call("POST", "/git/commits", { message: input.title, tree: treeSha, parents: [input.baseCommit] });
  const commitSha = field(created.body, "sha");
  if (created.status !== 201 || typeof commitSha !== "string") return refused("commit write", created.status);

  // 422 means the branch already exists from an earlier attempt for the same draft.
  const ref = await call("POST", "/git/refs", { ref: `refs/heads/${input.branch}`, sha: commitSha });
  if (ref.status !== 201 && ref.status !== 422) return refused("branch write", ref.status);

  const pull = await call("POST", "/pulls", { title: input.title, head: input.branch, base, body: input.body });
  const number = field(pull.body, "number");
  if (pull.status === 201 && typeof number === "number") return { ok: true, data: { number } };
  if (pull.status === 422) {
    const owner = input.repository.split("/")[0] ?? "";
    const existing = await call("GET", `/pulls?state=all&head=${encodeURIComponent(`${owner}:${input.branch}`)}`);
    const first = Array.isArray(existing.body) ? existing.body[0] : undefined;
    const found = typeof first === "object" && first !== null ? (first as Record<string, unknown>)["number"] : undefined;
    if (typeof found === "number") return { ok: true, data: { number: found } };
  }
  return refused("pull request", pull.status);
}

export async function mergePullRequest(
  input: { repository: string; number: number },
  token: string,
  fetchFn: typeof fetch = fetch,
): Promise<GithubResult<{ checks: number }>> {
  const call = client(input.repository, token, fetchFn);
  const pull = await call("GET", `/pulls/${input.number}`);
  if (pull.status !== 200) return refused("pull request read", pull.status);

  const head = field(pull.body, "head");
  const sha = typeof head === "object" && head !== null ? (head as Record<string, unknown>)["sha"] : undefined;
  if (typeof sha !== "string") return refused("pull request read", pull.status);
  const checks = await call("GET", `/commits/${sha}/check-runs`);
  const list = field(checks.body, "check_runs");
  if (checks.status !== 200 || !Array.isArray(list) || field(checks.body, "total_count") !== list.length) return refused("checks read", checks.status);
  const runs: CheckRun[] = list.map((item: unknown) => {
    const run = (typeof item === "object" && item !== null ? item : {}) as Record<string, unknown>;
    const conclusion = run["conclusion"];
    return { status: String(run["status"]), conclusion: typeof conclusion === "string" ? conclusion : null };
  });

  if (field(pull.body, "merged") === true) return { ok: true, data: { checks: runs.length } };
  // A fixed required check must exist; generic successful checks are not sufficient.
  const required = list.filter((item) => typeof item === "object" && item !== null && (item as Record<string, unknown>).name === "policy-tests");
  if (required.length !== 1) return { ok: false, reason: "checks_pending" };
  const decision = mergeDecision(runs);
  if (decision !== "merge") return { ok: false, reason: decision };

  const merged = await call("PUT", `/pulls/${input.number}/merge`, { merge_method: "squash", sha });
  if (merged.status !== 200 || field(merged.body, "merged") !== true) return refused("merge", merged.status);
  return { ok: true, data: { checks: runs.length } };
}